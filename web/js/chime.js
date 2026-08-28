/* The sound an arrival alert makes, and the buzz that goes with it.
 *
 * Why this exists at all: the Notification API has no way to choose a sound. There was a `sound`
 * member in an early draft, it never shipped in any browser, and it is gone from the spec — a
 * notification plays whatever the operating system has set for the browser, and a site cannot
 * change that. So a recognisable alert can only be built on the two things the platform does
 * hand over: a vibration pattern, and audio the page plays itself.
 *
 * The page-played half only works while ST Tracker is open. That is a smaller limitation here
 * than it sounds: 9 of 249 devices have a push subscription, so for almost everybody the alert
 * already fires through the in-page watcher in alerts.js, with the tab in front of them.
 *
 * The tone is synthesised rather than shipped as a file. A two-note motif is a few lines of
 * WebAudio, needs no binary added to the service worker's precache list, is identical offline,
 * and can be pitched differently per alert type without shipping a second file.
 */

import * as store from './store.js';

/**
 * Vibration patterns, in ms: buzz, pause, buzz…
 *
 * Different shapes rather than different lengths, so the two are told apart in a pocket: a bus
 * arriving is two quick taps rising to a longer one; a bus leaving is one long buzz falling to
 * two short. Android only — iOS Safari ignores `vibrate` entirely, on a notification and on
 * navigator.vibrate alike.
 *
 * NOTE: sw.js carries its own copy for push notifications, because a classic service worker
 * cannot import this module. Change both together.
 */
export const VIBRATE = {
  approaching: [90, 50, 90, 50, 200],
  departed: [200, 90, 90, 50, 90],
};

/** Two notes, in Hz: up for arriving, down for leaving. */
const NOTES = {
  approaching: [660, 880],
  departed: [880, 587],
};

let ctx = null;
let unlocked = false;

export function enabled() {
  return store.settings.get().alertSound !== false;
}

export function setEnabled(on) {
  store.settings.set({ alertSound: Boolean(on) });
}

/**
 * Wakes the audio context on a real user gesture.
 *
 * Mobile browsers refuse to start audio that no tap asked for, and an AudioContext created
 * without one is born 'suspended' — it would stay silent at the moment the alert fires, which
 * is long after any tap. Arming an alert *is* a tap, so that is where this is called from, and
 * the context is alive by the time it is needed.
 */
export function unlock() {
  if (unlocked) return;
  try {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return;
    ctx = ctx || new Ctor();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    unlocked = true;
  } catch { /* no audio on this device; the vibration and the notification still happen */ }
}

/**
 * Plays the motif for an alert type. Silent, without throwing, whenever it cannot: the setting
 * is off, no WebAudio, or no gesture ever unlocked it. A missing sound must never be the reason
 * an alert fails to arrive.
 */
export function play(kind = 'approaching') {
  if (!enabled() || !ctx || ctx.state !== 'running') return;
  const notes = NOTES[kind] || NOTES.approaching;
  try {
    const now = ctx.currentTime;
    notes.forEach((hz, i) => {
      const at = now + i * 0.17;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      // A triangle rather than a sine: it carries over road noise without being harsh, and
      // reads as a signal rather than a game sound.
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, at);
      // Shaped, not switched. A square-edged note clicks at both ends on small speakers.
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.22, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.24);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.26);
    });
  } catch { /* never let the sound take the alert down with it */ }
}

/** The sound and the buzz together — what an alert firing in the page should do. */
export function signal(kind = 'approaching') {
  play(kind);
  try { navigator.vibrate?.(VIBRATE[kind] || VIBRATE.approaching); } catch { /* unsupported */ }
}
