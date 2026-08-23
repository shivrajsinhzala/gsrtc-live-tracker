/**
 * Anonymous feature counters.
 *
 * This is the one thing in the app that sends anything about *use* rather than about a bus, so
 * it is worth being precise about what it is and is not.
 *
 * It sends event **names** from a fixed list the server also holds — "someone opened Routes",
 * "someone armed an alert" — and nothing else. No identifier, no session, no device string, no
 * location, no plate, no route, no timestamp beyond the day the server counts it on. Two people
 * doing the same thing are indistinguishable, and so are the same person doing it twice.
 *
 * It exists because the alternative is guessing. Whether the Gujarati translation is worth
 * maintaining, whether anyone finishes the walkthrough, whether iOS users are numerous enough
 * to justify the install work — these decide what gets built next, and every one of them is
 * unanswerable from the code.
 *
 * Riders can turn it off in Settings, and turning it off stops the sending rather than merely
 * asking the server to ignore it.
 */

import { api } from './api.js';
import * as store from './store.js';

const MAX_QUEUE = 24;
const FLUSH_AFTER_MS = 15000;

let queue = [];
let timer = null;

const enabled = () => store.settings.get().stats !== false;

/**
 * Records one event.
 *
 * Names are deduplicated within a batch: the interesting figure is "how many people use the
 * routes screen", and someone flicking between tabs twenty times should not read as twenty
 * people. Counting sessions rather than taps is also the weaker signal, which is the right way
 * for the error to fall.
 */
export function track(name) {
  if (!enabled() || !name) return;
  if (!queue.includes(name)) queue.push(name);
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
  if (!enabled() || !queue.length) return;

  const events = queue;
  queue = [];

  // sendBeacon survives the page being closed, which is exactly when the last few events of a
  // session are recorded. It also cannot be waited on, which is fine — nothing depends on the
  // answer, and a lost batch costs a tally rather than anything a rider would notice.
  const payload = JSON.stringify({ events });
  if (navigator.sendBeacon?.(`${api.base}/api/stat`, new Blob([payload], { type: 'application/json' }))) {
    return;
  }
  api.stat({ events }).catch(() => { /* counters are never worth a retry storm */ });
}

/** Records the things that are true at startup rather than in response to a tap. */
export function init() {
  const s = store.settings.get();
  const standalone = matchMedia('(display-mode: standalone)').matches
    || navigator.standalone === true;

  track(standalone ? 'app:standalone' : 'app:browser');
  track(`set:lang-${s.lang === 'gu' ? 'gu' : 'en'}`);
  track(`set:theme-${s.theme || 'system'}`);
  if (s.text === 'large') track('set:text-large');
  track(`set:map-${s.mapStyle || 'standard'}`);
  if (!navigator.onLine) track('app:offline');

  // The end of a visit is the only moment the whole batch is known, and on a phone it usually
  // arrives as the tab being hidden rather than as a proper unload.
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  window.addEventListener('pagehide', flush);
}
