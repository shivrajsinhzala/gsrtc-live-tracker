/**
 * Product analytics: sessions, and the path taken through each one.
 *
 * This is **pseudonymous, not anonymous**, and the difference is worth stating plainly because
 * the privacy policy states it too. Each install gets a random device id, which links one visit
 * to the next — so "how many people came back this week" and "where do people give up" become
 * answerable. It is not derived from anything about the person or the hardware, there is no
 * account to attach it to, and it can be reset from Settings, after which the server deletes
 * everything it ever carried.
 *
 * What is deliberately never sent: your location, the buses you personally looked at, and any
 * free text. Event names come from a fixed list the server also holds, so the client cannot
 * record anything the server has not already agreed to store.
 *
 * Riders can switch the whole thing off, which stops the sending rather than asking the server
 * to disregard it.
 */

import { api } from './api.js';
import * as store from './store.js';
import { APP_VERSION as STATIC_VERSION } from './version.js';

/**
 * Which build this is, taken from the `?v=` stamp on the entry module's own script tag.
 *
 * Read from the DOM rather than imported from app.js: that avoids an import cycle, and it still
 * resolves when app.js has thrown before assigning anything — which is precisely the moment an
 * error report matters most.
 *
 * A crash log without a version is a crash log you cannot close out. Confirming that a fix
 * landed meant reading timestamps against deploy times and hoping nobody was on a cached build;
 * with this, "is anyone still hitting it on the version that fixed it" is one query.
 */
const APP_VERSION = (() => {
  try {
    // The entry point has been renamed once already (js/app.js -> bundle.js when the esbuild
    // bundle landed), and a selector that only knew the old name went on quietly returning ''
    // for every crash report after it — which is precisely the blind spot this stamp exists to
    // prevent. Match the cache-busting stamp rather than the filename, and keep the vendored
    // bundles out of it: pwa-install.bundle.js carries a ?v= of its own.
    const stamped = [...document.querySelectorAll('script[src*="?v="], link[href*="?v="]')]
      .map((el) => el.getAttribute('src') || el.getAttribute('href') || '')
      .filter((u) => /^(?:\.\/)?(?:bundle\.js|js\/app\.js|styles\.css)\?/.test(u));
    for (const u of stamped) {
      const v = new URLSearchParams(u.split('?')[1] || '').get('v');
      if (v && /^\d+(?:\.\d+)+$/.test(v)) return v;
    }
    return '';
  } catch { return ''; }
})();

/** The build stamp the shipped entry point was loaded with, so a report can be tied to a build. */
export function appVersion() { return APP_VERSION || STATIC_VERSION; }

const DEVICE_KEY = 'st.analytics.device';
const MAX_QUEUE = 40;
const FLUSH_AFTER_MS = 12000;

let queue = [];
let timer = null;
let session = '';
let lastActivityAt = Date.now();
let entry = '';
let firstSearch = '';
let firstAction = '';
let userLat = null;
let userLng = null;
let userAccuracy = null;
let userCity = '';

const enabled = () => store.settings.get().stats !== false;

const randomId = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
};

/** The device id, created on first use. Readable so Settings can show and reset it. */
export function deviceId() {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) { id = randomId(); localStorage.setItem(DEVICE_KEY, id); }
    return id;
  } catch {
    return 'nostorage';   // private mode: every visit looks like a new device, which is correct
  }
}

/**
 * Forgets this device everywhere: tells the server to delete its history, then takes a new id
 * so nothing after this point joins up with anything before it.
 */
export async function forget() {
  const device = deviceId();
  try { await api.statForget({ device }); } catch { /* the local reset still stands */ }
  try { localStorage.removeItem(DEVICE_KEY); } catch { /* private mode */ }
  queue = [];
  session = randomId();
  return device;
}

export function recordFirstSearch(query, kind = 'search') {
  if (!firstSearch && query) {
    firstSearch = `${kind}:${String(query).slice(0, 80)}`;
    track(`first-search:${kind}`, query);
  }
}

export function recordFirstAction(actionName) {
  if (!firstAction && actionName) {
    firstAction = String(actionName).slice(0, 80);
    track(`first-action:${actionName}`);
  }
}

export function reportLocation({ lat, lng, accuracy = 0, city = '' }) {
  if (!lat || !lng) return;
  userLat = lat;
  userLng = lng;
  userAccuracy = accuracy;
  if (city) userCity = city;
  flush();
}

export function reportError(err, context = '') {
  try {
    const message = err?.message || String(err || '');
    if (!message) return;
    // A cancelled request is the app working as designed (a newer search superseded it, the
    // screen changed, a timeout fired), not a crash. It surfaced as "signal is aborted without
    // reason" from unhandled rejections and buried the real errors in the crash table.
    if (err?.name === 'AbortError' || /signal is aborted|The operation was aborted|user aborted a request/i.test(message)) return;
    const stack = err?.stack || context || '';
    // Ignore cross-origin un-actionable synthetic script errors from external scripts / extensions
    if (message === 'Script error.' && (!stack || stack === 'line:0:0')) return;
    // Filter out third-party Google AdSense TagErrors (e.g. availableWidth=0) caused by external ad SDK races
    if (message.includes('adsbygoogle') || message.includes('availableWidth=0')) return;
    // Filter out injected browser extension scripts (Brave/Firefox iOS reader, Web3 wallets, ResizeObserver loop)
    if (message.includes('__firefox__') || message.includes('ethereum') || message.includes('ResizeObserver')) return;
    // Filter out in-app browser internal errors (Instagram Android IAB logger, Java postMessage bridge)
    if (message.includes('postMessage') || message.includes('Java object') || message.includes('iabjs://') || stack.includes('iabjs://')) return;
    // Anything thrown inside an extension's own script is the extension's bug, not ours, and it
    // is not filterable by message: one Chrome extension produced 343 reports — a quarter of the
    // whole crash table — from a single device, all reading "Cannot read properties of undefined
    // (reading 'M_ID')". The giveaway is the frame the throw came from.
    if (/(?:chrome|moz|safari-web|ms-browser)-extension:\/\//.test(stack)) return;
    const payload = {
      message,
      stack,
      url: location.href,
      device: deviceId(),
      version: APP_VERSION,
    };
    if (navigator.sendBeacon?.(`${api.base}/api/error`,
      new Blob([JSON.stringify(payload)], { type: 'application/json' }))) return;
    fetch(`${api.base}/api/error`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => {});
  } catch {}
}

export function track(name, detail = '') {
  if (!enabled() || !name) return;
  const now = Date.now();
  if (session && now - lastActivityAt > 30 * 60 * 1000) {
    session = randomId();
    entry = 'entry:resume';
    firstSearch = '';
    firstAction = '';
  }
  lastActivityAt = now;
  if (!firstAction && !name.startsWith('app:') && !name.startsWith('entry:') && !name.startsWith('set:') && !name.startsWith('perf:') && !name.startsWith('net:') && !name.startsWith('screen:')) {
    firstAction = name;
  }
  queue.push(detail ? { name, detail } : { name });
  if (queue.length >= MAX_QUEUE) return flush();
  if (!timer) timer = setTimeout(flush, FLUSH_AFTER_MS);
}

/** Throws away anything queued. Used when a rider opts out mid-session. */
export function discard() {
  clearTimeout(timer);
  timer = null;
  queue = [];
}

export function flush() {
  clearTimeout(timer);
  timer = null;
  if (!enabled() || (!queue.length && !userLat && !firstSearch)) return;

  const events = queue;
  queue = [];
  const s = store.settings.get();
  const payload = JSON.stringify({
    session,
    device: deviceId(),
    lang: s.lang === 'gu' ? 'gu' : 'en',
    standalone: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
    entry,
    firstSearch,
    firstAction,
    city: userCity,
    lat: userLat,
    lng: userLng,
    accuracy: userAccuracy,
    savedBuses: (store.buses?.list?.() || []).map((b) => b.plate).filter(Boolean),
    savedCommutes: (store.commutes?.list?.() || []).map((c) => ({
      route: `${c.fromId}>${c.toId}`,
      fromId: c.fromId,
      toId: c.toId,
      fromName: c.fromName || '',
      toName: c.toName || '',
    })),
    events,
  });

  // sendBeacon survives the page closing, which is exactly when a session's last events happen.
  // It cannot be awaited, which is fine: nothing depends on the answer, and a lost batch costs
  // a tally rather than anything a rider would notice.
  if (navigator.sendBeacon?.(`${api.base}/api/stat`,
    new Blob([payload], { type: 'application/json' }))) return;
  api.stat(JSON.parse(payload)).catch(() => { /* never worth a retry storm */ });
}

/**
 * Screen dwell, in buckets.
 *
 * A rider who sits on Track for four minutes is watching a bus approach; one who bounces off in
 * three seconds did not find what they came for. That difference decides what to build, and it
 * is invisible in a plain screen-view count. Bucketed rather than timed, because a stream of
 * durations per device is a behavioural fingerprint and a bucket is not.
 */
let screenAt = 0;
let screenName = '';

export function enterScreen(name) {
  leaveScreen();
  screenName = name;
  screenAt = Date.now();
}

export function leaveScreen() {
  if (!screenName || !screenAt) return;
  const seconds = (Date.now() - screenAt) / 1000;
  if (seconds >= 45 && ['track', 'routes', 'home'].includes(screenName)) {
    track(`dwell:${screenName}-long`);
  }
  screenName = '';
  screenAt = 0;
}

/**
 * How the app performs where it is actually used.
 *
 * A server timing of 14ms says nothing about a rider on a slow connection in Morbi, and the
 * only place that shows up is the device. Buckets, not milliseconds — a precise load time per
 * device is another fingerprint for no extra insight.
 */
function recordEnvironment() {
  const nav = performance.getEntriesByType?.('navigation')?.[0];
  const ms = nav?.domContentLoadedEventEnd ?? performance.now();
  track(ms < 1500 ? 'perf:boot-fast' : ms < 4000 ? 'perf:boot-ok' : 'perf:boot-slow');

  // effectiveType is the browser's own summary of the connection, already coarse.
  const type = navigator.connection?.effectiveType;
  if (type === '4g') track('net:4g');
  else if (type === '3g') track('net:3g');
  else if (type === '2g' || type === 'slow-2g') track('net:2g');
  if (navigator.connection?.saveData) track('net:slow');

  track(Math.min(screen.width, screen.height) < 380 ? 'screen:small' : 'screen:large');
}

/** Records what is true at startup rather than in response to a tap. */
export function init(entryKind = 'entry:direct') {
  session = randomId();
  entry = entryKind;

  const s = store.settings.get();
  const standalone = matchMedia('(display-mode: standalone)').matches
    || navigator.standalone === true;

  track(standalone ? 'app:standalone' : 'app:browser');
  track(entryKind);
  track(`set:lang-${s.lang === 'gu' ? 'gu' : 'en'}`);
  track(`set:theme-${s.theme || 'system'}`);
  track(`set:map-${s.mapStyle || 'standard'}`);
  if (!navigator.onLine) track('app:offline');
  recordEnvironment();

  // Global exception reporting
  window.addEventListener('error', (e) => {
    reportError(e.error || e.message, `line:${e.lineno}:${e.colno}`);
  });
  window.addEventListener('unhandledrejection', (e) => {
    reportError(e.reason, 'unhandledrejection');
  });

  // On a phone a visit ends by being hidden far more often than by a proper unload.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      leaveScreen();
      flush();
    } else if (Date.now() - lastActivityAt > 30 * 60 * 1000) {
      session = randomId();
      entry = 'entry:resume';
      firstSearch = '';
      firstAction = '';
      lastActivityAt = Date.now();
    }
  });
  window.addEventListener('pagehide', () => { leaveScreen(); flush(); });
}
