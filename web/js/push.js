/**
 * Arrival alerts that work with the app closed.
 *
 * The in-page alerts in alerts.js only ever fired while a tab was open, which is precisely
 * when you do not need them — the whole point of "tell me when my bus is near" is that the
 * phone is in your pocket. This registers a real push subscription instead, and the server
 * evaluates it against positions it is already collecting.
 *
 * Falls back to the in-page alert when push is unavailable: an older browser, a denied
 * permission, or iOS where web push needs the app installed to the home screen first.
 */

import { api } from './api.js';
import { t } from './i18n.js';
import * as permissions from './permissions.js';

let cachedKey = null;

export function supported() {
  return 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window
    && window.isSecureContext;
}

/**
 * iOS only allows web push once the app has been added to the home screen — asking in Safari
 * throws, so the UI has to say "install it first" rather than showing a dead button.
 */
export function needsInstallFirst() {
  const ua = navigator.userAgent || '';
  const isIOS = !/android/i.test(ua)
    && (/iphone|ipad|ipod/i.test(ua)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  return isIOS && !installed;
}

async function serverKey() {
  if (cachedKey !== null) return cachedKey;
  try {
    const { key, enabled } = await api.pushKey();
    cachedKey = enabled && key ? key : '';
  } catch {
    cachedKey = '';
  }
  return cachedKey;
}

/** VAPID keys travel as base64url; PushManager wants raw bytes. */
function urlBase64ToUint8Array(base64) {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

/**
 * The server's VAPID key as the bytes `PushManager.subscribe` wants. Exported so the settings
 * screen can raise a subscription for a test without duplicating the encoding.
 */
export async function serverKeyBytes() {
  const key = await serverKey();
  if (!key) throw new Error('push is not configured on this server');
  return urlBase64ToUint8Array(key);
}

async function currentSubscription() {
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

/**
 * The VAPID key a subscription was created with, base64url, or '' if the browser will not say.
 *
 * A push subscription is bound to the key that made it. The push service verifies the signed
 * JWT against that key and nothing else, so a subscription outliving a key rotation is not
 * merely stale — it is permanently undeliverable, and fails with a 403 that looks like a server
 * misconfiguration rather than an expired registration.
 */
function subscriptionKey(sub) {
  try {
    const raw = sub?.options?.applicationServerKey;
    if (!raw) return '';
    const bytes = new Uint8Array(raw);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch { return ''; }
}

/**
 * A subscription that the current server keys can actually deliver to.
 *
 * Reusing whatever `getSubscription()` returns is the obvious thing and it is wrong across a key
 * rotation: every alert that device ever asks for is accepted, stored, and then silently refused
 * by the push service for as long as the browser keeps that registration. Observed live — a
 * subscription from before a rotation produced "the VAPID credentials in the authorization
 * header do not correspond to the credentials used to create the subscriptions" on every send,
 * for weeks, while the rider saw a perfectly normal "alert set" confirmation.
 *
 * A browser that will not report the key (`options` is not universally exposed) keeps what it
 * has: churning a working subscription on every call would be the worse guess.
 */
async function usableSubscription(reg, key) {
  let sub = await reg.pushManager.getSubscription();
  if (sub) {
    const made = subscriptionKey(sub);
    if (!made || made === key) return sub;
    await sub.unsubscribe().catch(() => {});
    sub = null;
  }
  return reg.pushManager.subscribe({
    userVisibleOnly: true,                       // required by Chrome, and honest anyway
    applicationServerKey: urlBase64ToUint8Array(key),
  }).catch(() => null);
}

/**
 * Registers an alert for a plate. Returns 'push' when it will arrive with the app closed,
 * or a reason string the caller can explain to the rider.
 */
export async function subscribe({ plate, label, lat, lng, radiusKm = 1, alertType = 'approaching', wasNear = false }) {
  if (!supported()) return 'unsupported';
  if (needsInstallFirst()) return 'install-first';

  const key = await serverKey();
  if (!key) return 'server-disabled';

  // Never fires the native prompt cold — permissions.ensure explains itself first, because a
  // reflexive Deny cannot be undone from inside the app.
  const permission = await permissions.ensure('notifications');
  if (permission !== 'granted') return permission === 'needs-install' ? 'install-first' : 'denied';

  const reg = await navigator.serviceWorker.ready;
  const sub = await usableSubscription(reg, key);
  if (!sub) return 'denied';

  await api.pushSubscribe({
    subscription: sub.toJSON(),
    alert: { plate, label, lat, lng, radiusKm, alertType, wasNear },
  });
  return 'push';
}

/** Cancels the alert for one plate, leaving the subscription in place for other buses. */
export async function cancel(plate) {
  if (!supported()) return false;
  const sub = await currentSubscription().catch(() => null);
  if (!sub) return false;
  const json = sub.toJSON();
  await api.pushCancel({ endpoint: json.endpoint, keys: json.keys, plate }).catch(() => {});
  return true;
}

/** A human-readable reason, for the cases where push could not be set up. */
export function explain(reason) {
  switch (reason) {
    case 'push': return t('alertPushOn');
    case 'install-first': return t('alertNeedsInstall');
    case 'denied': return t('alertNeedsPermission');
    case 'server-disabled':
    case 'unsupported':
    default: return t('alertsWhileOpen');
  }
}
