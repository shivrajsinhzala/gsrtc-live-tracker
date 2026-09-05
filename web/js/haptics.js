/* Subtle haptic feedback for user interactions across the entire app. */

import * as store from './store.js';

let lastHapticTime = 0;
const COOLDOWN_MS = 35;

function canVibrate() {
  if (typeof navigator === 'undefined' || !navigator.vibrate) return false;
  try {
    return store.settings.get().haptics !== false;
  } catch {
    return true;
  }
}

function buzz(pattern) {
  if (!canVibrate()) return;
  const now = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  if (now - lastHapticTime < COOLDOWN_MS) return;
  lastHapticTime = now;
  try {
    navigator.vibrate(pattern);
  } catch {}
}

export function light() { buzz(8); }
export function tap() { buzz(12); }
export function medium() { buzz(24); }
export function selection() { buzz(15); }
export function success() { buzz([15, 45, 20]); }
export function warning() { buzz([30, 60, 30]); }

/**
 * Initializes global interactive haptic feedback.
 * Detects pointerdown on buttons, links, tabs, chips, toggles, suggestions, etc.
 */
export function init() {
  if (typeof document === 'undefined') return;

  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.button !== undefined) return;
    const target = e.target;
    if (!target) return;

    const el = target.closest(
      'button, a, input[type="checkbox"], input[type="radio"], ' +
      '[data-act], [data-set], [role="button"], [tabindex="0"], ' +
      '.tabbar button, .chip, .ac-item, .pill, .fab, .seg button, .fav-btn, .map-style-card'
    );

    if (el) {
      if (el.matches('.btn-track, [data-act="track"], [data-set="refresh"]')) {
        medium();
      } else if (el.matches('[data-set], input[type="checkbox"], input[type="radio"]')) {
        selection();
      } else {
        tap();
      }
    }
  }, { passive: true });
}
