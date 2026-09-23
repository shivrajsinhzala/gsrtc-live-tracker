/**
 * Web Push — arrival alerts that arrive with the app closed.
 *
 * This is the piece the in-page alerts could never be. Until now an alert only fired while a
 * tab was open, which is exactly when you do not need it: the point of "tell me when my bus is
 * close" is that you have put the phone in your pocket.
 *
 * How it fits together:
 *   1. the browser subscribes and hands us an endpoint + two keys (see web/js/push.js)
 *   2. that subscription and its alert go in the database
 *   3. `evaluate()` runs on the tracker's own polling loop — no extra upstream traffic — and
 *      compares each fresh position against the pending alerts for that plate
 *   4. when one is within its radius we push, mark it fired, and never fire it twice
 *
 * Payload encryption is RFC 8291 (ECDH + HKDF + AES-128-GCM) and the VAPID header is a signed
 * ES256 JWT. That is done by `web-push` rather than by hand: it is the one dependency the
 * server has, and cryptography implemented from the spec by eye fails silently — the push
 * service returns 201 and the browser quietly cannot decrypt the message.
 */

import webpush from 'web-push';
import { subscriptions, alerts, ownerSubs } from './db.mjs';
import { haversineKm } from '../web/js/insight.js';

const env = process.env;

export const config = {
  publicKey: env.VAPID_PUBLIC_KEY || '',
  privateKey: env.VAPID_PRIVATE_KEY || '',
  subject: env.VAPID_SUBJECT || 'mailto:noreply@example.com',
};

export const enabled = Boolean(config.publicKey && config.privateKey);

if (enabled) {
  webpush.setVapidDetails(config.subject, config.publicKey, config.privateKey);
}

const counters = { sent: 0, failed: 0, expired: 0 };

/** The browser needs this to subscribe; it is public by design. */
export function publicKey() {
  return config.publicKey;
}

/**
 * Sends one notification. Returns false when the subscription is dead, so the caller can
 * stop carrying it around.
 */
async function send(sub, payload, { store = subscriptions, ttl = 900 } = {}) {
  if (!enabled) return false;
  try {
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload),
      { TTL: ttl, urgency: 'high' },   // a bus alert is worthless fifteen minutes later
    );
    try { store.markOk(sub.sub_id); } catch {}
    counters.sent += 1;
    return true;
  } catch (e) {
    // 404/410 mean the browser has thrown the subscription away — it is gone for good.
    //
    // A 403 naming the VAPID credentials is the same verdict reached differently: the
    // subscription was created against a key we no longer hold, the push service checks the
    // signature against that key and nothing else, and so this endpoint can never be delivered
    // to again. Counting it as a transient failure meant retrying it on every alert for weeks —
    // observed live against FCM — while the rider saw a normal "alert set" and was never told
    // anything. Dropping it is what lets the browser mint a replacement on the next subscribe.
    const credentialsRejected = e.statusCode === 403
      && /vapid|credential/i.test(String(e.body || e.message || ''));
    if (e.statusCode === 404 || e.statusCode === 410 || credentialsRejected) {
      try { store.remove(sub.endpoint); } catch {}
      counters.expired += 1;
      return false;
    }
    try { store.markFailure(sub.sub_id); } catch {}
    counters.failed += 1;

    // Say why. A push that fails is invisible from both ends — the rider is simply not told
    // their bus is coming — so the only place the reason can ever surface is here. The endpoint
    // host identifies the push service (FCM, Apple, Mozilla) without logging the token, which
    // is the secret half of the URL.
    let host = 'unknown';
    try { host = new URL(sub.endpoint).host; } catch { /* malformed endpoint */ }
    // AggregateError (a dual-stack connect failure racing dead and live addresses, seen against
    // web.push.apple.com) stringifies to just "AggregateError" with nothing useful — its real
    // detail is in .errors, not .message, so that gets logged separately or this is undiagnosable.
    console.error(JSON.stringify({
      at: new Date().toISOString(), level: 'error', msg: 'push send failed',
      host, status: e.statusCode ?? null, error: e.body || e.message || String(e),
      causes: Array.isArray(e.errors) ? e.errors.map((x) => x.message || String(x)) : undefined,
    }));
    return false;
  }
}

/**
 * Tells the owner something about the service itself.
 *
 * A longer TTL than a rider's alert and the opposite reasoning: "your bus is two stops away" is
 * worthless fifteen minutes later, while "the site has been broken since 03:00" is worth having
 * whenever the phone next comes online. `requireInteraction` keeps it on screen until it is
 * actually looked at, and the tag makes a repeat replace the previous one rather than stack.
 *
 * Returns how many devices it reached, so a caller can tell "nothing to alert" apart from
 * "nobody is listening" — the second is its own kind of outage.
 */
export async function notifyOwner({ title, body, tag = 'st-ops', url = '/admin' }) {
  const devices = ownerSubs.all();
  if (!enabled || !devices.length) return 0;
  const payload = {
    title, body, url, tag, kind: 'ops', ops: true, requireInteraction: true,
  };
  let reached = 0;
  for (const device of devices) {
    // eslint-disable-next-line no-await-in-loop
    if (await send(device, payload, { store: ownerSubs, ttl: 6 * 60 * 60 })) reached += 1;
  }
  return reached;
}

/** A one-off "does this device actually receive anything" check from the dashboard. */
export async function sendOwnerTest() {
  return notifyOwner({
    title: 'ST Tracker alerts are on',
    body: 'This device will be told when the site or the operator’s API goes wrong.',
    tag: 'st-ops-test',
  });
}

/**
 * Broadcast an announcement notification to all registered riders.
 */
export async function broadcastRiders({ title, body, tag = 'st-broadcast', url = './' }, onProgress = null) {
  const allSubscribers = subscriptions.all();
  if (!enabled || !allSubscribers.length) return { total: 0, sent: 0, failed: 0 };
  const payload = {
    title, body, url, tag, kind: 'approaching',
  };
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < allSubscribers.length; i += 1) {
    const sub = allSubscribers[i];
    // eslint-disable-next-line no-await-in-loop
    const ok = await send(sub, payload, { store: subscriptions, ttl: 24 * 60 * 60 });
    if (ok) sent += 1;
    else failed += 1;
    if (onProgress && (i % 10 === 0 || i === allSubscribers.length - 1)) {
      onProgress({ total: allSubscribers.length, current: i + 1, sent, failed });
    }
    // eslint-disable-next-line no-await-in-loop
    await new Promise((r) => setTimeout(r, 25));
  }
  return { total: allSubscribers.length, sent, failed };
}

/**
 * Checks a fresh position against every alert waiting on that plate.
 *
 * Called from the tracker on each new fix, so it costs no extra upstream requests — the
 * positions are already being collected for everyone watching the map.
 */
export async function evaluate(plate, position, context = {}) {
  if (!enabled || !position) return 0;

  let pending;
  try {
    pending = alerts.pendingFor(plate);
  } catch {
    return 0;   // never let a database hiccup take down the tracker loop
  }
  if (!pending.length) return 0;

  let fired = 0;
  for (const alert of pending) {
    const km = haversineKm(position, { lat: alert.lat, lng: alert.lng });
    const isDepartedType = alert.alert_type === 'departed';

    if (isDepartedType) {
      // If the bus is close to the station (within station radius), flag that it was near
      if (km <= Math.max(1, alert.radius_km)) {
        if (!alert.was_near) alerts.markNear(alert.id);
        continue;
      }
      // If it was near and has now moved away beyond threshold (>1.3x radius), fire departure alert
      if (alert.was_near && km > alert.radius_km * 1.3) {
        alerts.markFired(alert.id);
        fired += 1;
        const away = km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
        await send(
          { endpoint: alert.endpoint, p256dh: alert.p256dh, auth: alert.auth, sub_id: alert.sub_id },
          {
            title: `${plate} has departed`,
            body: alert.label ? `Departed from ${alert.label} (${away} away)` : `Departed from station (${away} away)`,
            plate,
            // Picks the vibration pattern in sw.js — the only part of how a background
            // notification announces itself that the platform lets a site choose.
            kind: 'departed',
            url: `/?plate=${encodeURIComponent(plate)}`,
            nextStop: context.nextStop || '',
          },
        );
      }
      continue;
    }

    // Default: Approaching alert
    if (km > alert.radius_km * 1.2) {
      if (alert.was_near) alerts.markFar(alert.id);
      continue;
    }
    if (km > alert.radius_km) continue;

    // If bus was initially inside station radius and remains stationary (speed 0), do not fire
    const speed = context.speed ?? 0;
    if (alert.was_near && (speed <= 2) && (Date.now() - alert.created_at < 60 * 60 * 1000)) {
      continue;
    }

    // Mark it fired before awaiting the send: a slow push must not let the next poll fire
    // the same alert a second time.
    alerts.markFired(alert.id);
    fired += 1;

    const away = km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
    await send(
      { endpoint: alert.endpoint, p256dh: alert.p256dh, auth: alert.auth, sub_id: alert.sub_id },
      {
        title: `${plate} is approaching`,
        body: alert.label ? `${away} from ${alert.label}` : `${away} away`,
        plate,
        kind: 'approaching',
        url: `/?plate=${encodeURIComponent(plate)}`,
        nextStop: context.nextStop || '',
      },
    );
  }
  return fired;
}

/**
 * Sends a test notification to one subscription, on demand.
 *
 * Arrival alerts are the kind of feature nobody finds out is broken until the moment they were
 * relying on it — the bus goes past while the phone stays silent, and there is nothing to see
 * afterwards. This lets someone prove the whole chain works, on their own phone, before they
 * trust it with a journey. It is also the only way the final hop (FCM or APNs actually waking a
 * locked device) can be checked at all, since everything before it is testable in CI.
 *
 * The caller must present the subscription's own keys, which only the browser that owns it
 * has, so this cannot be used to send a notification to somebody else.
 */
export async function sendTest(sub) {
  if (!enabled) return { ok: false, reason: 'disabled' };
  const ok = await send(sub, {
    title: 'ST Tracker alerts are working',
    body: 'This is what an arrival alert will look like. Close the app — they still arrive.',
    plate: '',
    // A hash route, not `?screen=`: the app's deep-link handler understands `plate`, `from`/`to`
    // and the hash, and nothing else — `?screen=settings` quietly landed on the home screen.
    // The hash also survives being clicked while the app is already open, since a fragment
    // navigation fires popstate, which the router listens for.
    url: '/#settings',
    test: true,
  });
  return { ok, reason: ok ? '' : 'send-failed' };
}

/** Everything the tracker must keep watching so that pending alerts can actually fire. */
export function platesToWatch() {
  if (!enabled) return [];
  try {
    return alerts.pendingPlates();
  } catch {
    return [];
  }
}

export function stats() {
  return { enabled, ...counters };
}
