/* App shell: appearance, navigation, deep links, offline handling, service worker. */

import { icon } from './icons.js';
import { t, setLang, detectLang } from './i18n.js';
import * as store from './store.js';
import { on, emit } from './events.js';
import { $, $$, esc, closeSheet, isSheetOpen, toast } from './ui.js';
import { refreshTiles } from './map.js';

import * as home from './home.js';
import * as track from './track.js';
import * as routes from './routes.js';
import * as nearby from './nearby.js';
import * as settings from './settings.js';
import * as stats from './stats.js';
import * as trip from './trip.js';
import * as install from './install.js';
import * as tour from './tour.js';

const SCREENS = { home, track, routes, nearby, settings };
const TABS = ['home', 'track', 'routes', 'nearby'];
let current = 'home';

/* ------------------------------------------------------------------ appearance */
const media = matchMedia('(prefers-color-scheme: dark)');

function applyAppearance() {
  const s = store.settings.get();
  const theme = s.theme === 'system' ? (media.matches ? 'dark' : 'light') : s.theme;
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.text = s.text;
  const bar = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim();
  $('meta[name="theme-color"]').setAttribute('content', bar || (theme === 'dark' ? '#111a2c' : '#ffffff'));
  refreshTiles();
}
media.addEventListener('change', () => { if (store.settings.get().theme === 'system') applyAppearance(); });

function applyLanguage() {
  const s = store.settings.get();
  setLang(s.lang || detectLang());
  paintStaticText();
}

/** Text that lives in index.html rather than inside a screen's render function. */
function paintStaticText() {
  document.title = `${t('appName')} — ${t('tagline')}`;
  $('#app-title').textContent = t('appName');
  $('#app-sub').textContent = t('tagline');
  $('#plate').placeholder = t('platePlaceholder');
  $('#plate').setAttribute('aria-label', t('plateLabel'));
  $('#track-go').textContent = t('track');
  $('#pnr').placeholder = t('pnrPlaceholder');
  $('#pnr').setAttribute('aria-label', t('pnrLabel'));
  $('#pnr-go').textContent = t('lookup');
  $('#from').placeholder = t('fromPlaceholder');
  $('#from').setAttribute('aria-label', t('from'));
  $('#to').placeholder = t('toPlaceholder');
  $('#to').setAttribute('aria-label', t('to'));
  $('#find').textContent = t('findBuses');
  $('#date').setAttribute('aria-label', t('date'));
  $('#route-swap').setAttribute('aria-label', t('swap'));
  $('#locate').innerHTML = icon('crosshair', 'i i-sm') + esc(t('useLocation'));
  $('#nearby-title').textContent = t('nearbyT');
  $('#settings-btn').setAttribute('aria-label', t('settings'));
  $('#sheet-close').setAttribute('aria-label', t('close'));
  $('#offline-bar').textContent = t('offline');
  TABS.forEach((name) => {
    const cap = $(`.tabbar button[data-screen="${name}"] .cap`);
    if (cap) cap.textContent = t(`nav${name[0].toUpperCase()}${name.slice(1)}`);
  });
}

/* ------------------------------------------------------------------ navigation */
function go(name, { push = true } = {}) {
  if (!SCREENS[name]) return;
  if (name === current) { SCREENS[name].onShow?.(); return; }
  SCREENS[current]?.onHide?.();
  current = name;
  $$('.screen').forEach((s) => s.classList.toggle('on', s.id === `s-${name}`));
  $$('.tabbar button').forEach((b) => {
    const on = b.dataset.screen === name;
    b.classList.toggle('on', on);
    b.setAttribute('aria-current', on ? 'page' : 'false');
  });
  $('#settings-btn').classList.toggle('on', name === 'settings');
  document.querySelector('.wrap').scrollTop = 0;
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  SCREENS[name].onShow?.();
  stats.track(`screen:${name}`);
  if (push) history.pushState({ screen: name }, '', screenUrl(name));
}

function screenUrl(name) {
  const url = new URL(location.href);
  url.hash = name === 'home' ? '' : `#${name}`;
  return url.toString();
}

window.addEventListener('popstate', (e) => {
  if (isSheetOpen()) { closeSheet(); history.pushState({ screen: current }, '', screenUrl(current)); return; }
  const name = e.state?.screen || (location.hash.slice(1) || 'home');
  go(SCREENS[name] ? name : 'home', { push: false });
});

/* ------------------------------------------------------------------ boot */
const START_AT = performance.now();

function boot() {
  applyLanguage();
  applyAppearance();

  Object.values(SCREENS).forEach((s) => s.init?.());

  $$('.tabbar button').forEach((b) => b.addEventListener('click', () => go(b.dataset.screen)));
  $('#settings-btn').addEventListener('click', () => go(current === 'settings' ? 'home' : 'settings'));

  $('#sheet-close').addEventListener('click', closeSheet);
  $('#sheet-backdrop').addEventListener('click', closeSheet);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isSheetOpen()) closeSheet(); });

  on('nav', (name) => go(name));
  on('track', (plate, ctx) => { track.start(plate, ctx); go('track'); });
  on('set-stations', (stations, auto) => { routes.setStations(stations, auto); go('routes'); });
  on('open-trip', (payload) => trip.open(
    { ...payload, myStopIndex: track.targetStopIndex() },
    (stop) => track.setStopAlert(stop),
  ));
  on('lang-changed', () => { paintStaticText(); home.invalidate(); SCREENS[current].onShow?.(); });
  on('appearance-changed', applyAppearance);
  on('data-cleared', () => { home.invalidate(); applyAppearance(); applyLanguage(); });

  window.addEventListener('online', () => { $('#offline-bar').classList.remove('on'); SCREENS[current].onShow?.(); });
  window.addEventListener('offline', () => $('#offline-bar').classList.add('on'));
  if (!navigator.onLine) $('#offline-bar').classList.add('on');

  handleDeepLink();
  registerServiceWorker();
  install.init();
  dismissSplash();
  maybeRunTour();
}

/**
 * Takes the boot splash down once the first screen is actually rendered.
 *
 * A minimum on screen, not just a fade: a splash that flashes for 80ms on a warm load reads as
 * a glitch rather than as a brand, and the app is not ready to be *looked* at any sooner than
 * it is ready to be used. The CSS carries its own fallback timer, so this failing to run costs
 * a few hundred milliseconds rather than leaving the app behind a permanent logo.
 */
function dismissSplash() {
  const splash = document.getElementById('splash');
  if (!splash) return;
  const MIN_MS = 550;
  const wait = Math.max(0, MIN_MS - (performance.now() - START_AT));
  setTimeout(() => {
    splash.classList.add('done');
    setTimeout(() => splash.remove(), 400);
  }, wait);
}

/**
 * First run only, and never when arriving via a deep link — someone who followed a link to a
 * specific bus wants that bus, not an introduction.
 */
function maybeRunTour() {
  if (tour.hasSeen()) return;
  const params = new URLSearchParams(location.search);
  if (params.get('plate') || params.get('from')) { return; }

  setTimeout(() => tour.start({
    onDone: async () => {
      // The tour has just explained why the app would want these, which is the moment to ask.
      const permissions = await import('./permissions.js');
      if (permissions.shouldOfferPrimer()) setTimeout(() => permissions.openPrimer(), 500);
    },
  }), 900);
}

function handleDeepLink() {
  const params = new URLSearchParams(location.search);
  const plate = params.get('plate');
  // How the app was opened, decided before anything is recorded so it can label the session.
  // A shared link that works is the difference between the app growing and not.
  stats.init(location.hash === '#settings' && document.referrer === '' ? 'entry:notification'
    : plate ? 'entry:deep-link-plate'
      : params.get('from') ? 'entry:deep-link-route' : 'entry:direct');
  const from = params.get('from'), to = params.get('to');
  const hash = location.hash.slice(1);

  if (plate) {
    history.replaceState({ screen: 'track' }, '', `${location.pathname}#track`);
    go('track', { push: false });
    track.start(plate);
    return;
  }
  if (from && to) {
    history.replaceState({ screen: 'routes' }, '', `${location.pathname}#routes`);
    go('routes', { push: false });
    routes.setStations({
      fromId: from, fromName: params.get('fromName') || from,
      toId: to, toName: params.get('toName') || to,
    }, true);
    return;
  }
  const start = SCREENS[hash] ? hash : 'home';
  history.replaceState({ screen: start }, '', screenUrl(start));
  go(start, { push: false });
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    reg.addEventListener('updatefound', () => {
      const sw = reg.installing;
      sw?.addEventListener('statechange', () => {
        if (sw.state === 'installed' && navigator.serviceWorker.controller) {
          toast(t('updateReady'), 'refresh');
        }
      });
    });
  }).catch(() => { /* offline support is a bonus, never a blocker */ });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
