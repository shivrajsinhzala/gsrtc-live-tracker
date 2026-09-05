/* Subtle haptic feedback for user interactions across the entire app. */

import * as store from './store.js';

let lastHapticTime = 0;
const COOLDOWN_MS = 35;

function canVibrate() {
  if (typeof navigator === 'undefined' || !navigator.vibrate) return false;
  try {
    const s = store.settings.get();
    return s.vibrations !== false && s.haptics !== false;
  } catch {
    return true;
  }
}

function getScale() {
  try {
    const strength = store.settings.get().hapticStrength || 'medium';
    if (strength === 'light') return 0.6;
    if (strength === 'strong') return 1.6;
    return 1.0;
  } catch {
    return 1.0;
  }
}

function scalePattern(pattern) {
  const scale = getScale();
  if (typeof pattern === 'number') {
    return Math.max(4, Math.round(pattern * scale));
  }
  if (Array.isArray(pattern)) {
    return pattern.map((ms, idx) => idx % 2 === 0 ? Math.max(4, Math.round(ms * scale)) : ms);
  }
  return pattern;
}

function buzz(pattern) {
  if (!canVibrate()) return;
  const now = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  if (now - lastHapticTime < COOLDOWN_MS) return;
  lastHapticTime = now;
  try {
    navigator.vibrate(scalePattern(pattern));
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
 * Map touches (tiles, panes, markers, controls, panning, pinching) are explicitly ignored.
 */
export function init() {
  if (typeof document === 'undefined') return;

  // Use capture 'click' rather than 'pointerdown' so swipe gestures, list scrolls,
  // and map pans never vibrate — only actual completed taps and button clicks trigger haptics.
  document.addEventListener('click', (e) => {
    if (e.button !== 0 && e.button !== undefined) return;
    const target = e.target;
    if (!target) return;

    // NEVER vibrate on map interactions (tiles, panes, markers, lines, zoom, or map canvas)
    if (target.closest('.leaflet-container, .map, .leaflet-pane, .leaflet-control-container, [class*="leaflet-"]')) {
      return;
    }

    const el = target.closest(
      'button, a, input[type="checkbox"], input[type="radio"], ' +
      '[data-act], [data-set], [role="button"], ' +
      '.tabbar button, .chip, .ac-item, .pill, .fab, .seg button, .fav-btn, .map-style-card'
    );
    if (!el) return;

    // Safety guard: ensure element is not inside a map container
    if (el.closest('.leaflet-container, .map')) return;

    if (el.matches('.btn-track, [data-act="track"], [data-set="refresh"]')) {
      medium();
    } else if (el.matches('[data-set], input[type="checkbox"], input[type="radio"]')) {
      selection();
    } else {
      tap();
    }
  }, { capture: true, passive: true });
}
