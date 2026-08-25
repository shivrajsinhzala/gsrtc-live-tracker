/* Arrival alerts.
 *
 * Two kinds, both evaluated on the live polls the app is already doing:
 *   - 'me'   : fire when the bus comes within N km of where you are standing
 *   - 'stop' : fire when the bus comes within N km of a chosen stop on its route
 *
 * Honest about its limits: this runs in the page, so it works while ST Tracker is open
 * (including as an installed app in the background on desktop). There is no server push.
 */

import { t } from './i18n.js';
import { haversineKm, toast } from './ui.js';

const KEY = 'st.alerts.v1';
const DEFAULT_RADIUS_KM = 0.5;

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
function save(a) {
  try { localStorage.setItem(KEY, JSON.stringify(a)); } catch { /* ignore */ }
}

let alerts = load();

export function supported() { return 'Notification' in window; }
export function permission() { return supported() ? Notification.permission : 'unsupported'; }

export async function requestPermission() {
  if (!supported()) return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  try { return await Notification.requestPermission(); } catch { return 'denied'; }
}

/** alert = { plate, kind:'me'|'stop', lat, lng, label, radiusKm, alertType:'approaching'|'departed', currentPos } */
export function set(alert) {
  const currentPos = alert.currentPos;
  let initiallyInside = false;
  if (currentPos && Number.isFinite(currentPos.lat) && Number.isFinite(currentPos.lng)) {
    const initialKm = haversineKm(currentPos, { lat: alert.lat, lng: alert.lng });
    if (initialKm <= (alert.radiusKm || DEFAULT_RADIUS_KM)) {
      initiallyInside = true;
    }
  }

  alerts[alert.plate] = {
    radiusKm: DEFAULT_RADIUS_KM,
    alertType: 'approaching',
    wasNear: initiallyInside,
    initiallyInside,
    wasAway: !initiallyInside,
    ...alert,
    at: Date.now(),
  };
  save(alerts);
  return alerts[alert.plate];
}

export function get(plate) { return alerts[plate] || null; }
export function clear(plate) { delete alerts[plate]; save(alerts); }
export function list() { return Object.values(alerts); }

function fire(alert, km) {
  const isDeparted = alert.alertType === 'departed';
  const body = isDeparted
    ? t('alertDepartedFired', { plate: alert.plate, stop: alert.label })
    : t('alertFired', { plate: alert.plate, stop: alert.label });
  const detail = isDeparted ? t('alertDeparted') : `${km.toFixed(1)} ${t('km')}`;
  if (permission() === 'granted') {
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      navigator.serviceWorker.ready.then((reg) => {
        reg.showNotification(body, {
          body: detail,
          icon: 'icons/icon-192.png',
          badge: 'icons/icon-96.png',
          tag: `st-${alert.plate}`,
          renotify: true,
          vibrate: [120, 60, 120],
          data: { url: `/?plate=${encodeURIComponent(alert.plate)}` },
        });
      }).catch(() => {
        try {
          new Notification(body, { body: detail, icon: 'icons/icon-192.png', badge: 'icons/icon-96.png', tag: `st-${alert.plate}` });
        } catch { toast(body); }
      });
    } else {
      try {
        new Notification(body, { body: detail, icon: 'icons/icon-192.png', badge: 'icons/icon-96.png', tag: `st-${alert.plate}` });
      } catch { toast(body); }
    }
  } else {
    toast(body, 'bell');
  }
  if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
  clear(alert.plate);
}

/**
 * Call on every fresh fix. Returns the distance to the alert target, or null when
 * no alert is set for this plate.
 */
export function check(plate, pos, speed = 0) {
  const alert = alerts[plate];
  if (!alert || !pos) return null;
  const km = haversineKm(pos, { lat: alert.lat, lng: alert.lng });
  if (alert.alertType === 'departed') {
    if (km <= Math.max(1, alert.radiusKm)) {
      if (!alert.wasNear) { alert.wasNear = true; save(alerts); }
      return km;
    }
    if (alert.wasNear && km > alert.radiusKm * 1.2) {
      fire(alert, km);
    }
    return km;
  }

  // Approaching alert:
  if (alert.initiallyInside && !alert.wasAway) {
    if (km > alert.radiusKm * 1.2) {
      alert.wasAway = true;
      save(alerts);
    } else if (speed <= 2 || speed == null) {
      // Stationary at initial station; do not false alarm
      return km;
    }
  }

  if (km <= alert.radiusKm) {
    if (alert.initiallyInside && !alert.wasAway && (speed <= 2 || speed == null)) {
      return km;
    }
    fire(alert, km);
  }
  return km;
}
