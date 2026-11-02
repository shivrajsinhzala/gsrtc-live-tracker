/* App shell: appearance, navigation, deep links, offline handling, service worker. */

import './shield.js';
import { icon } from './icons.js';
import { t, setLang, detectLang } from './i18n.js';
import * as store from './store.js';
import { on, emit } from './events.js';
import { $, $$, esc, since, closeSheet, isSheetOpen, toast, initSegIndicators, initChipFades, parseUniversalQuery } from './ui.js';
import { refreshTiles } from './map.js';

import * as home from './home.js';
import * as track from './track.js';
import * as routes from './routes.js';
import * as nearby from './nearby.js';
import * as settings from './settings.js';
import * as stats from './stats.js';
import * as trip from './trip.js';
import * as install from './install.js';
import * as ga from './ga.js';
import * as clarity from './clarity.js';
import * as ads from './ads.js';
import * as sponsor from './sponsor.js';
import * as status from './status.js';
import * as services from './services.js';
import * as feedback from './feedback.js';
import * as haptics from './haptics.js';
import * as changelog from './changelog.js';
import * as ban from './ban.js';

if (ban.isBanned()) {
  ban.enforceBan();
}

const SCREENS = { home, track, routes, nearby, settings, services };
const TABS = ['services', 'track', 'home', 'routes', 'nearby'];
let current = 'home';

/* ------------------------------------------------------------------ appearance */
const media = matchMedia('(prefers-color-scheme: dark)');

function applyAppearance() {
  const s = store.settings.get();
  const theme = s.theme === 'system' ? (media.matches ? 'dark' : 'light') : s.theme;
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.font = s.fontStyle || 'default';
  if (s.batterySaver) {
    document.body.classList.add('battery-saver');
  } else if (!document.body.classList.contains('battery-saver-auto')) {
    document.body.classList.remove('battery-saver');
  }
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

/**
 * Writes the offline bar text with an optional data-freshness suffix.
 *
 * "You are offline · last data from 4 min ago" is more useful to a commuter than just
 * "You are offline", because they can decide whether a 2-minute-old cache is still worth
 * acting on while waiting at a stop. Exported so track.js can refresh it after a new
 * lastSeen entry is written (matching the bar to the data on screen).
 */
export function paintOfflineBar() {
  const el = $('#offline-bar');
  if (!el) return;
  try {
    // Find the most recent lastSeen entry across all cached plates.
    const all = Object.values(store.lastSeen.all?.() ?? {});
    const latest = all.length
      ? all.reduce((a, b) => (b.at > a.at ? b : a), all[0])
      : null;
    if (latest?.at) {
      el.textContent = t('offlineSince', { ago: since(latest.at) });
    } else {
      el.textContent = t('offline');
    }
  } catch {
    el.textContent = t('offline');
  }
}

let placeholderRotator = null;

function getSearchExamples(mode = 'plate') {
  const prefix = t('searchExamplePrefix') || '';
  if (mode === 'plate') {
    return [
      prefix + (t('searchExample1') || 'GJ-18-ZT-1028'),
      prefix + (t('searchExample5') || 'GJ-18-ZT-2258'),
      prefix + 'GJ-18-Z-9479',
      prefix + 'GJ-01-CZ-1234',
    ];
  }
  return [
    prefix + t('searchExample1'),
    prefix + t('searchExample2'),
    prefix + t('searchExample3'),
    prefix + t('searchExample4'),
    prefix + t('searchExample5'),
    prefix + t('searchExample6'),
  ].filter(Boolean);
}

function inputSearchMode(el) {
  if (!el) return 'plate';
  if (el.dataset.mode) return el.dataset.mode;
  const screen = el.closest('.screen');
  const segOn = screen?.querySelector('.seg button.on');
  return segOn?.dataset.mode || 'plate';
}

function initPlaceholderRotator() {
  if (placeholderRotator) return placeholderRotator;

  const elements = new Set();
  let exampleIdx = 0;
  let charIdx = 0;
  let isDeleting = false;
  let timer = null;

  function activeInputs() {
    const list = [];
    for (const el of elements) {
      if (document.body.contains(el)) list.push(el);
      else elements.delete(el);
    }
    return list;
  }

  function tick() {
    if (document.hidden) {
      timer = setTimeout(tick, 1000);
      return;
    }

    const inputs = activeInputs();
    if (!inputs.length) {
      timer = setTimeout(tick, 1000);
      return;
    }

    // Determine current mode from the first active input
    const mode = inputSearchMode(inputs[0]);
    const examples = getSearchExamples(mode);
    if (!examples.length) return;
    if (exampleIdx >= examples.length) exampleIdx = 0;
    const current = examples[exampleIdx];

    const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      for (const el of inputs) {
        if (document.activeElement !== el && !el.value) {
          el.placeholder = current;
        }
      }
      exampleIdx = (exampleIdx + 1) % examples.length;
      timer = setTimeout(tick, 3500);
      return;
    }

    let delay = 50;
    if (isDeleting) {
      charIdx = Math.max(0, charIdx - 1);
      const text = current.slice(0, charIdx);
      for (const el of inputs) {
        if (document.activeElement !== el && !el.value) {
          const m = inputSearchMode(el);
          const defaultHint = m === 'plate' ? (t('platePlaceholderEg') || 'e.g. GJ-18-ZT-1028') : t('universalSearchHintCompact');
          el.placeholder = text || defaultHint;
        }
      }
      delay = 25;
      if (charIdx === 0) {
        isDeleting = false;
        exampleIdx = (exampleIdx + 1) % examples.length;
        delay = 400;
      }
    } else {
      charIdx = Math.min(current.length, charIdx + 1);
      const text = current.slice(0, charIdx);
      for (const el of inputs) {
        if (document.activeElement !== el && !el.value) {
          el.placeholder = text;
        }
      }
      delay = 55;
      if (charIdx === current.length) {
        isDeleting = true;
        delay = 2600;
      }
    }

    timer = setTimeout(tick, delay);
  }

  function register(el) {
    if (!el) return;
    elements.add(el);
    if (!el._rotatorWired) {
      el._rotatorWired = true;
      el.addEventListener('focus', () => {
        if (!el.value) {
          const m = inputSearchMode(el);
          el.placeholder = m === 'plate' ? (t('platePlaceholderEg') || 'e.g. GJ-18-ZT-1028') : t('universalSearchHintCompact');
        }
      });
      el.addEventListener('blur', () => {
        if (!el.value) {
          const m = inputSearchMode(el);
          const examples = getSearchExamples(m);
          const curr = examples[exampleIdx] || (m === 'plate' ? (t('platePlaceholderEg') || 'e.g. GJ-18-ZT-1028') : t('universalSearchHintCompact'));
          el.placeholder = curr.slice(0, charIdx) || curr;
        }
      });
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !timer) {
      timer = setTimeout(tick, 200);
    }
  });

  timer = setTimeout(tick, 1000);

  placeholderRotator = {
    register,
    restart() {
      exampleIdx = 0;
      charIdx = 0;
      isDeleting = false;
      if (timer) clearTimeout(timer);
      timer = setTimeout(tick, 200);
    },
  };
  return placeholderRotator;
}

/**
 * The universal search hint, at whatever length actually fits the field.
 */
function setUniversalPlaceholder(el) {
  if (!el) return;
  const isPlate = inputSearchMode(el) === 'plate';
  const full = isPlate ? (t('platePlaceholderEg') || 'e.g. GJ-18-ZT-1028') : t('universalSearchHint');
  const compact = isPlate ? (t('platePlaceholderEg') || 'e.g. GJ-18-ZT-1028') : t('universalSearchHintCompact');
  try {
    const cs = getComputedStyle(el);
    const avail = el.clientWidth
      - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0);
    if (!(avail > 0)) { el.placeholder = compact; }
    else {
      setUniversalPlaceholder._c = setUniversalPlaceholder._c
        || document.createElement('canvas').getContext('2d');
      const ctx = setUniversalPlaceholder._c;
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      el.placeholder = ctx.measureText(full).width <= avail ? full : compact;
    }
  } catch {
    el.placeholder = full;
  }
  const rotator = initPlaceholderRotator();
  rotator.register(el);
}

/** Text that lives in index.html rather than inside a screen's render function. */
function paintStaticText() {
  /*
   * Wrapped, because this runs on the first line of boot() and a throw here takes the whole app
   * with it.
   *
   * A returning rider's first load after a deploy runs the NEW app code against the PREVIOUS
   * shell's markup: navigations are cache-first, so index.html can be one launch behind, while
   * app code is network-first and is always current. Any element added to index.html in a
   * release therefore does not exist yet on that one load. 1.63.0 added the Route button and
   * painted its label unguarded, so every returning rider got `Cannot set properties of null`
   * before registerServiceWorker() had run — which is the one thing that would have replaced
   * the stale shell and healed it. Observed live.
   *
   * Labels are best-effort and the next load repaints them all. Booting is not optional.
   */
  try {
  // The search wording, not the header's — this string is what Google and a shared
  // WhatsApp link show, and it has to carry the words people type to find the app.
  document.title = `${t('appName')} — ${t('seoTagline')}`;
  $('#app-title').textContent = t('appName');
  $('#app-sub').textContent = t('tagline');
  /* These four were the only user-facing strings in the app that never went through t(): three
     group labels a screen reader announces, and the skip link — which is the very first thing a
     keyboard user hears on the page. All of them stayed English in a Gujarati UI. */
  const skip = document.querySelector('.skip-link');
  if (skip) skip.textContent = t('skipToContent');
  $('#home-mode')?.setAttribute('aria-label', t('lookUpBy'));
  $('#track-mode')?.setAttribute('aria-label', t('lookUpBy'));
  $('#nearby-mode')?.setAttribute('aria-label', t('nearbyMode'));
  // Both of these take a plate, a PNR or a route — parseUniversalQuery routes on what was
  // typed — so the placeholder names all three. Relabel runs after the static markup and after
  // setHomeMode, so this is the line that decides what a rider actually sees.
  setUniversalPlaceholder($('#plate'));
  $('#plate').setAttribute('aria-label', t('universalSearchHintLong'));
  $('#track-go').textContent = t('track');
  $('#track-mode-plate').textContent = t('trackByPlate');
  if ($('#track-mode-route')) $('#track-mode-route').textContent = t('trackByRoute');
  $('#track-mode-pnr').textContent = t('trackByPnr');
  $('#pnr').placeholder = t('pnrPlaceholder');
  $('#pnr').setAttribute('aria-label', t('pnrLabel'));
  $('#pnr-go').textContent = t('lookup');
  setUniversalPlaceholder($('#home-plate'));
  $('#home-plate').setAttribute('aria-label', t('universalSearchHintLong'));
  placeholderRotator?.restart();
  // A rotate changes the field's width, so the choice between the two lengths is re-made — and
  // so is the first pass above, which ran before there was a layout to measure.
  const remeasure = () => {
    setUniversalPlaceholder($('#plate'));
    setUniversalPlaceholder($('#home-plate'));
  };
  requestAnimationFrame(() => requestAnimationFrame(remeasure));
  document.fonts?.ready?.then(remeasure).catch(() => {});
  if (!paintStaticText._resizeWired) {
    paintStaticText._resizeWired = true;
    window.addEventListener('resize', remeasure);
  }
  $('#home-track-go').textContent = t('track');
  $('#home-mode-plate').textContent = t('trackByPlate');
  $('#home-mode-route').textContent = t('trackByRoute');
  $('#home-mode-pnr').textContent = t('trackByPnr');
  $('#home-pnr').placeholder = t('pnrPlaceholder');
  $('#home-pnr').setAttribute('aria-label', t('pnrLabel'));
  $('#home-pnr-go').textContent = t('lookup');
  $('#home-route-from').placeholder = t('routeFromPlaceholder');
  $('#home-route-to').placeholder = t('routeToPlaceholder');
  $('#home-route-swap').setAttribute('aria-label', t('swapStations'));
  $('#home-route-go').textContent = t('searchRoute');
  $('#from').placeholder = t('fromPlaceholder');
  $('#from').setAttribute('aria-label', t('from'));
  $('#to').placeholder = t('toPlaceholder');
  $('#to').setAttribute('aria-label', t('to'));
  $('#find').textContent = t('findBuses');
  $('#date').setAttribute('aria-label', t('date'));
  $('#routes-date-btn')?.setAttribute('aria-label', t('selectJourneyDate'));
  routes.updateDateButtonDisplay?.();
  $('#route-swap').setAttribute('aria-label', t('swap'));
  $('#locate').innerHTML = icon('crosshair', 'i i-sm') + esc(t('useLocation'));
  $('#nearby-title').textContent = t('nearbyT');
  // These two live in index.html with English text and were never repainted, so the Nearby
  // switch stayed in English for every Gujarati rider — on a fresh load too, not just after a
  // language change. Every other .seg on the app is painted here; this one was simply missed.
  if ($('#nearby-mode-stations')) $('#nearby-mode-stations').textContent = t('nearbyModeStations');
  if ($('#nearby-mode-buses')) $('#nearby-mode-buses').textContent = t('nearbyModeBuses');
  $('#nearby-q').placeholder = t('nearbySearchPh');
  $('#nearby-q').setAttribute('aria-label', t('nearbySearchPh'));
  $('#settings-btn').setAttribute('aria-label', t('settings'));
  $('#sheet-close').setAttribute('aria-label', t('close'));
  // The banner's own text is the owner's, in whatever language they wrote it — only the control
  // around it is ours to translate.
  $('#broadcast-x')?.setAttribute('aria-label', t('close'));
  paintOfflineBar();
  TABS.forEach((name) => {
    const cap = $(`.tabbar button[data-screen="${name}"] .cap`);
    if (cap) cap.textContent = t(`nav${name[0].toUpperCase()}${name.slice(1)}`);
  });
  // Optional-chained like the broadcast control above: these are the newest elements in the
  // shell, so they are exactly the ones a returning rider's one stale load will not have yet.
  $('#services-title')?.replaceChildren(t('servicesT'));
  $('#services-sub')?.replaceChildren(t('servicesB'));
  $('#brandmark-line')?.replaceChildren(t('tagline'));
  $('#brandmark-name')?.replaceChildren(t('appName'));
  // The button carries its own visible word now, so the label is the word — no aria-label
  // override, which would only duplicate it. The two status pills are labelled by status.js,
  // which is the only thing that knows what state they are in.
  $('#header-install-label')?.replaceChildren(t('install'));
  ads.updateAdLabels?.();
  sponsor.relabel?.();
  } catch (e) {
    // Not silent: a stale shell is expected exactly once after a deploy, anything else is a bug.
    console.warn('paintStaticText: element missing (stale shell?) — labels left unpainted', e);
  }
}

/* ------------------------------------------------------------------ navigation */
function go(name, { push = true } = {}) {
  if (!SCREENS[name]) return;
  // Re-showing the current screen still counts as a view — and crucially, the very first
  // `go('home')` on boot lands here, because `current` already starts as 'home'. Without this
  // the opening screen was never recorded at all, so "where people start" showed Track for
  // everyone and Home for nobody.
  if (name === current) {
    document.querySelector('.wrap')?.scrollTo({ top: 0, behavior: 'smooth' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    SCREENS[name].onShow?.();
    // The ad slots need initialising here too, not only on the branch below. Boot's first
    // `go('home')` lands in *this* branch (current already starts as 'home'), so leaving the
    // call out meant a rider who opened the app and stayed on Home never had an ad requested
    // at all — `data-adsenseRequested` was still null on a fresh load.
    if (name !== 'settings') ads.initAds?.(name);
    ads.setAnchorScreen?.(name);
    sponsor.show?.(name);
    stats.track(`screen:${name}`); stats.enterScreen(name); ga.trackScreen(name);
    clarity?.event?.(clarity.SmartEvents?.[`SCREEN_${name.toUpperCase()}`] || `screen_${name}`);
    clarity?.tag?.('screen', name);
    return;
  }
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
  // Every screen carries a slot except Settings, which deliberately does not: it is where
  // someone goes to change a preference or open the privacy policy, and an ad in among those
  // rows reads as a dark pattern.
  //
  // `refresh` is passed only here, on a real change of screen. The branch above is a re-tap of
  // the tab already showing, which scrolls to the top rather than changing the content — not
  // something that should be able to request a new ad, and the one path a rider could otherwise
  // drum on. ads.js applies a dwell floor and a per-position ceiling on top of this.
  if (name !== 'settings') ads.initAds?.(name, { refresh: true });
  // The sponsor banner sits above every screen; refresh it on navigation so a rotation actually
  // rotates and the banner reflects the screen it is on.
  sponsor.show?.(name);
  ads.setAnchorScreen?.(name);
  stats.track(`screen:${name}`);
  stats.enterScreen(name);
  ga.trackScreen(name);
  clarity?.event?.(clarity.SmartEvents?.[`SCREEN_${name.toUpperCase()}`] || `screen_${name}`);
  clarity?.tag?.('screen', name);
  if (push) history.pushState({ screen: name }, '', screenUrl(name));
}

function screenUrl(name) {
  const url = new URL(location.href);
  url.hash = name === 'home' ? '' : `#${name}`;
  return url.toString();
}

window.addEventListener('popstate', (e) => {
  if (isSheetOpen()) { closeSheet(); history.pushState({ screen: current }, '', screenUrl(current)); return; }

  const stateScreen = e.state?.screen;
  const hash = location.hash.slice(1);

  if (hash === 'changelog') {
    go('settings', { push: false });
    changelog.open();
    return;
  }

  // A history entry this app did not create, carrying a hash that is not one of our screens.
  //
  // Google's vignette and anchor ads push `#google_vignette` before they open, so dismissing
  // one pops that entry — with a null state, because we never wrote it — and the fallback
  // below used to read the ad's own hash, fail to match a screen, and send the rider to Home.
  // Closing an ad threw away whatever they were doing: the bus they were tracking, the
  // timetable they had just searched, the filters they had set.
  //
  // Staying put is the whole fix. The hash is rewritten back to the current screen so the
  // address bar does not keep the ad's marker, and `replaceState` rather than `pushState` so
  // this does not add an entry of its own and make Back need two presses.
  if (!stateScreen && hash && !SCREENS[hash]) {
    history.replaceState({ screen: current }, '', screenUrl(current));
    return;
  }

  const name = stateScreen || hash || 'home';
  go(SCREENS[name] ? name : 'home', { push: false });
});

/* ------------------------------------------------------------------ boot */
const START_AT = performance.now();

function initBatteryMonitoring() {
  if (typeof navigator !== 'undefined' && 'getBattery' in navigator) {
    navigator.getBattery().then((battery) => {
      function checkBattery() {
        const s = store.settings.get();
        if (battery.level <= 0.20 && !battery.charging) {
          document.body.classList.add('battery-saver-auto', 'battery-saver');
        } else {
          document.body.classList.remove('battery-saver-auto');
          if (!s.batterySaver) document.body.classList.remove('battery-saver');
        }
      }
      checkBattery();
      battery.addEventListener('levelchange', checkBattery);
      battery.addEventListener('chargingchange', checkBattery);
    }).catch(() => {});
  }
}

/**
 * iOS Safari & Mobile Viewport Lockdown:
 * - Prevents Safari page-level pinch-to-zoom (maps handle their own gestures).
 * - Suppresses accidental double-tap zoom on UI elements.
 */
function initGestureLockdown() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  // 1. Prevent Safari viewport pinch-to-zoom on document (Leaflet handles its own gestures)
  ['gesturestart', 'gesturechange', 'gestureend'].forEach((ev) => {
    document.addEventListener(ev, (e) => {
      if (!e.target?.closest?.('.leaflet-container, .map')) {
        e.preventDefault();
      }
    }, { passive: false });
  });

  // 2. Prevent accidental double-tap zoom on iOS Safari outside of inputs
  let lastTouchEnd = 0;
  document.addEventListener('touchend', (e) => {
    const now = Date.now();
    if (now - lastTouchEnd <= 300) {
      const tag = e.target?.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && !e.target?.closest?.('.leaflet-container, .map')) {
        e.preventDefault();
      }
    }
    lastTouchEnd = now;
  }, { passive: false });
}

function boot() {
  if (ban.isBanned()) {
    ban.enforceBan();
    return;
  }
  initGestureLockdown();
  // First, before any DOM painting that a stale shell could throw on. Whatever else goes wrong
  // on this load, the worker still installs, re-caches the shell and reloads when safe — so a
  // mismatched build is one bad load rather than a permanently dead app.
  registerServiceWorker();
  applyLanguage();
  applyAppearance();
  initBatteryMonitoring();
  ga.init();
  clarity.init();

  Object.values(SCREENS).forEach((s) => s.init?.());
  initSegIndicators();
  initChipFades();

  $$('.tabbar button').forEach((b) => b.addEventListener('click', () => go(b.dataset.screen)));
  $('#settings-btn').addEventListener('click', () => go(current === 'settings' ? 'home' : 'settings'));
  $('#header-brand')?.addEventListener('click', (e) => {
    e.preventDefault();
    go('home');
  });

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
  // Every screen, not just the visible one. A screen that was rendered in English and then left
  // keeps that DOM until something rebuilds it, and several rebuild only on a real interaction
  // (routes' filter chips on a search, nearby's idle body never) — so switching to Gujarati and
  // navigating left English text stranded on screens the rider had already opened.
  on('lang-changed', () => {
    paintStaticText();
    home.invalidate();
    Object.values(SCREENS).forEach((s) => s.relabel?.());
    status.relabel?.();
    SCREENS[current].onShow?.();
  });
  on('appearance-changed', applyAppearance);
  on('data-cleared', () => { home.invalidate(); applyAppearance(); applyLanguage(); });
  on('check-update-request', async (respond) => {
    const res = await checkForUpdateNow();
    respond?.(res);
  });

  window.addEventListener('online', () => {
    $('#offline-bar').classList.remove('on');
    status.applyPlacement?.();
    SCREENS[current].onShow?.();
    clarity?.event?.(clarity.SmartEvents?.APP_ONLINE || 'app_online');
  });
  window.addEventListener('offline', () => {
    $('#offline-bar').classList.add('on');
    paintOfflineBar();
    status.applyPlacement?.();
    clarity?.event?.(clarity.SmartEvents?.APP_OFFLINE || 'app_offline');
  });
  if (!navigator.onLine) { $('#offline-bar').classList.add('on'); paintOfflineBar(); }

  // The header's install button. Distinct from the timed banner install.js schedules on its
  // own: this one is always there for someone who goes looking, and `force` skips the
  // "asked recently" memory precisely because a deliberate tap is not a nag.
  // Optional-chained deliberately. This element is new in this release, and a returning rider's
  // first load runs this code against the PREVIOUS shell — navigations are cache-first, app
  // code is network-first — so on that one load the button does not exist yet. Binding it
  // unguarded threw before registerServiceWorker() could replace the stale shell, which is the
  // one thing that would have healed it. That exact mistake cost this app 13.5 hours once.
  $('#header-install')?.addEventListener('click', () => {
    stats.track('act:install-from-header');
    clarity?.event?.(clarity.SmartEvents?.PWA_INSTALL_CLICKED_HEADER || 'pwa_install_clicked_header');
    install.show(true);
  });
  // The header slot swaps from Install to the status dot the moment the app is installed, and
  // that can happen with the app still open.
  window.addEventListener('appinstalled', () => status.applyPlacement?.());

  handleDeepLink();
  // Counts this visit before anything decides whether the rider is a regular.
  store.usage.noteToday();
  feedback.maybeNudge();
  ads.initAnchor?.();
  install.init();
  haptics.init();
  status.applyPlacement?.();
  dismissSplash();
  maybeOnboard();
}

/**
 * Opens whatever the URL asked for: a bus, a route, or a screen.
 *
 * Also decides how the session began, before anything else is recorded — a shared link that
 * works is the difference between the app spreading and not, and there is no other way to see
 * it. `replaceState` rather than push, so Back leaves the app instead of returning to a
 * parameterised URL the rider never chose to visit.
 */
function handleDeepLink() {
  const params = new URLSearchParams(location.search);
  const plate = params.get('plate');
  const pnr = params.get('pnr');
  const from = params.get('from');
  const to = params.get('to');
  const sharedText = [params.get('title'), params.get('text'), params.get('q')].filter(Boolean).join(' ').trim();
  const hash = location.hash.slice(1);
  // Read before marking: a first-time visitor who lands on a deep link still counts as first
  // launch for stats purposes, but their opening screen is decided by the link, not by this.
  const isFirstLaunch = store.onboarding.isFirstLaunch();
  store.onboarding.markLaunched();

  if (sharedText) {
    clarity?.event?.(clarity.SmartEvents?.DEEPLINK_SHARE_TARGET || 'deeplink_share_target');
    const parsed = parseUniversalQuery(sharedText);
    if (parsed?.type === 'plate' && parsed.plate) {
      stats.init('entry:share-target');
      history.replaceState({ screen: 'track' }, '', `${location.pathname}#track`);
      go('track', { push: false });
      track.start(parsed.plate);
      return;
    }
    if (parsed?.type === 'pnr' && parsed.pnr) {
      clarity?.event?.(clarity.SmartEvents?.DEEPLINK_PNR || 'deeplink_pnr');
      stats.init('entry:share-target');
      history.replaceState({ screen: 'track' }, '', `${location.pathname}#track`);
      go('track', { push: false });
      if (typeof track?.lookupPnr === 'function') {
        track.lookupPnr(parsed.pnr);
      }
      return;
    }
    if (parsed?.type === 'route' && parsed.from && parsed.to) {
      stats.init('entry:share-target');
      history.replaceState({ screen: 'routes' }, '', `${location.pathname}#routes`);
      go('routes', { push: false });
      routes.setStations({ fromName: parsed.from, toName: parsed.to }, true);
      return;
    }
    if (parsed?.type === 'station' && parsed.station) {
      stats.init('entry:share-target');
      history.replaceState({ screen: 'routes' }, '', `${location.pathname}#routes`);
      go('routes', { push: false });
      routes.setStations({ fromName: parsed.station }, false);
      return;
    }
  }

  stats.init(hash === 'settings' && document.referrer === '' ? 'entry:notification'
    : plate ? 'entry:deep-link-plate'
      : from ? 'entry:deep-link-route' : 'entry:direct');

  if (plate) {
    clarity?.event?.(clarity.SmartEvents?.DEEPLINK_PLATE || 'deeplink_plate');
    history.replaceState({ screen: 'track' }, '', `${location.pathname}#track`);
    go('track', { push: false });
    track.start(plate);
    return;
  }

  if (pnr) {
    clarity?.event?.(clarity.SmartEvents?.DEEPLINK_PNR || 'deeplink_pnr');
    history.replaceState({ screen: 'track' }, '', `${location.pathname}#track`);
    go('track', { push: false });
    if (typeof track?.lookupPnr === 'function') {
      track.lookupPnr(pnr);
    }
    return;
  }

  if (from && to) {
    clarity?.event?.(clarity.SmartEvents?.DEEPLINK_ROUTE || 'deeplink_route');
    history.replaceState({ screen: 'routes' }, '', `${location.pathname}#routes`);
    go('routes', { push: false });
    routes.setStations({
      fromId: from, fromName: params.get('fromName') || from,
      toId: to, toName: params.get('toName') || to,
    }, true);
    return;
  }

  if (hash === 'changelog') {
    history.replaceState({ screen: 'settings' }, '', `${location.pathname}#settings`);
    go('settings', { push: false });
    changelog.open();
    return;
  }

  // Open the requested screen if deep-linked, or the Home dashboard by default.
  const start = SCREENS[hash] ? hash : 'home';
  history.replaceState({ screen: start }, '', screenUrl(start));
  go(start, { push: false });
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
 * Onboarding, in the order the permissions actually work.
 *
 * Install first, permissions second — and only once installed. On iOS notifications simply do
 * not exist until the app is on the home screen, so asking before that is asking for something
 * that cannot be granted; and a browser permission is a one-shot, where a single Deny kills the
 * API for the origin for good. Spending that one chance while the answer cannot stick is the
 * worst possible order.
 *
 * The walkthrough is switched off for now. It was reaching 40 devices and only 18 finished it,
 * with 19 explicitly skipping — a tour that more than half the people abandon is in the way,
 * not helping. It stays replayable from Settings for anyone who wants it.
 */
function maybeOnboard() {
  const params = new URLSearchParams(location.search);
  // Someone following a link to a specific bus wants that bus, not an introduction.
  if (params.get('plate') || params.get('from')) return;

  const installed = matchMedia('(display-mode: standalone)').matches
    || navigator.standalone === true;
  if (!installed) return;   // install.js owns the prompt; permissions wait for it to succeed

  setTimeout(async () => {
    const permissions = await import('./permissions.js');
    if (permissions.shouldOfferPrimer()) permissions.openPrimer();
  }, 2500);
}

/**
 * Keeping every rider on the current build.
 *
 * Three things have to be true, and only the first two are ours.
 *
 * **The script URL has to change.** `sw.js` is fetched by the browser like any other file, and
 * Cloudflare rewrites our `no-cache` to `max-age=14400` on the way out — so a browser will sit
 * on a four-hour-old service worker and never learn there is a new one. `index.html` is still
 * served `no-cache`, and it points at `js/app.js?v=<version>`, so the *app* updates promptly on
 * a release; it is the worker that goes stale. Registering it under the same version stamp makes
 * every release a new URL, which is a guaranteed update check rather than a cached miss.
 *
 * **Something has to ask.** Browsers only check for a new worker on navigation, and an installed
 * PWA that is never fully closed may not navigate for days. So we ask on the way back in, which
 * is when a commuter opens it for the evening bus.
 *
 * **And the page has to actually reload**, because `skipWaiting()` means the new worker takes
 * over a page still running the old code. Not mid-journey though: someone watching their bus
 * approach should not have the screen pulled out from under them, so it waits for them to leave
 * and come back, and offers the toast in the meantime.
 */
const SW_VERSION = new URL(import.meta.url).searchParams.get('v') || '';
const UPDATE_CHECK_THROTTLE = 60 * 1000;

let swRegistration = null;
let updatePending = false;
let retryTimer = null;

function applyWhenSafe() {
  if (!updatePending) return;
  // A reload during tracking loses the rider their live map for no reason they asked for.
  if (track.isActive?.()) return;
  // Same idea for anything they're mid-typing anywhere else — a search box, a plate field.
  const el = document.activeElement;
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return;
  updatePending = false;
  if (retryTimer) { clearInterval(retryTimer); retryTimer = null; }
  location.reload();
}

function scheduleApply() {
  updatePending = true;
  toast(t('updateReady'), 'refresh');
  if (!retryTimer) retryTimer = setInterval(applyWhenSafe, 5000);
  applyWhenSafe();
}

export async function checkForUpdateNow() {
  applyWhenSafe();
  if (!navigator.onLine) {
    return { status: 'offline', version: SW_VERSION };
  }

  let updated = false;

  if (swRegistration) {
    try {
      await swRegistration.update();
      if (swRegistration.waiting) {
        swRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
        updated = true;
      } else if (swRegistration.installing) {
        updated = true;
      }
    } catch {}
  }

  let serverVersion = null;
  try {
    const res = await fetch('/api/health', { cache: 'no-cache' });
    if (res.ok) {
      const data = await res.json();
      serverVersion = data?.version || null;
    }
  } catch {}

  // Falls back to the shared detector rather than a second, hand-rolled selector: the copy
  // that used to live here still looked for the pre-bundle `js/app.js` entry point, so it
  // resolved to '' and the version comparison below could never fire.
  const currentVersion = SW_VERSION || stats.appVersion();

  if (updated || (serverVersion && currentVersion && serverVersion !== currentVersion)) {
    scheduleApply();
    if (!track.isActive?.()) {
      setTimeout(() => location.reload(), 1000);
    }
    return { status: 'updated', version: serverVersion || currentVersion };
  }

  return { status: 'up-to-date', version: currentVersion || serverVersion };
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;

  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    scheduleApply();
  });

  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.type === 'SHELL_UPDATED') {
      scheduleApply();
    }
  });

  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    swRegistration = reg;
    let lastCheck = 0;

    reg.addEventListener('updatefound', () => {
      const sw = reg.installing;
      sw?.addEventListener('statechange', () => {
        if (sw.state === 'installed' && navigator.serviceWorker.controller) {
          scheduleApply();
        }
      });
    });

    const checkForUpdate = () => {
      applyWhenSafe();
      if (Date.now() - lastCheck < UPDATE_CHECK_THROTTLE) return;
      lastCheck = Date.now();
      reg.update().catch(() => { /* offline, or throttled */ });
    };

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      checkForUpdate();
    });

    setInterval(() => { if (!document.hidden) checkForUpdate(); }, 5 * 60 * 1000);
  }).catch(() => { /* offline support is a bonus, never a blocker */ });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
