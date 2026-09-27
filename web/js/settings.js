/* Settings, plus the part every transit app should have and most do not:
   a plain statement of where the data comes from and what stays on your device. */

import { api } from './api.js';
import { icon } from './icons.js';
import { t, setLang, getLang } from './i18n.js';
import * as store from './store.js';
import { emit } from './events.js';
import { $, esc, toast, positionSegIndicator } from './ui.js';
import * as install from './install.js';
import * as permissions from './permissions.js';
import * as tour from './tour.js';
import * as helpline from './helpline.js';
import * as feedback from './feedback.js';
import * as push from './push.js';
import * as stats from './stats.js';
import * as chime from './chime.js';
import * as haptics from './haptics.js';
import * as clarity from './clarity.js';
import * as changelog from './changelog.js';
import { APP_VERSION } from './version.js';
import { MAP_STYLES, styleId, getTileCacheStats, clearTileCache } from './map.js';

// Shared with the crash reporter (stats.js) so the version shown here and the version stamped
// on a crash report can never disagree — they drifted once, and the crash log lost its stamp.
const SCRIPT_V = stats.appVersion() || APP_VERSION;

/**
 * The Founders Edition lives on its own host and is linked from here rather than advertised.
 *
 * It is the same tracker with the maker's own design and no ads — worth finding, not worth
 * interrupting anyone with. Settings, under the build number, is where the people who go
 * looking already are. The link hides itself when the app is already running that edition.
 */
const FOUNDERS_URL = 'https://dev-tracker.shivrajsinh.in';
const isFoundersEdition = () => document.documentElement.dataset.edition === 'founders';
let version = SCRIPT_V;
let updateStatusText = '';

export function init() {
  $('#settings-body').addEventListener('click', onClick);
  // install.js owns beforeinstallprompt; re-render when the option appears or goes away.
  window.addEventListener('beforeinstallprompt', () => setTimeout(render, 0));
  window.addEventListener('appinstalled', render);

  api.health().then((h) => { version = h?.version || version || APP_VERSION; render(); }).catch(() => {});
  render();
}

export function onShow() { render(); }

function seg(name, options, current) {
  return `<div class="seg" role="group"><span class="seg-indicator"></span>${options.map(([value, label]) =>
    `<button class="${value === current ? 'on' : ''}" data-set="${name}" data-value="${esc(value)}">${
      esc(label)}</button>`).join('')}</div>`;
}

function render() {
  const s = store.settings.get();
  const installable = install.installState();

  $('#settings-body').innerHTML = `
    <div class="fb-card" id="settings-rating"></div>

    <h2 class="sec-title">${esc(t('secAppearance'))}</h2>
    <div class="list">
      <div class="list-row">
        <span class="row-glyph">${icon('globe')}</span>
        <span class="lbl">${esc(t('language'))}</span>
        ${seg('lang', [['en', 'English'], ['gu', 'ગુજરાતી']], getLang())}
      </div>
      <div class="list-row">
        <span class="row-glyph">${icon(s.theme === 'dark' ? 'moon' : s.theme === 'light' ? 'sun' : 'monitor')}</span>
        <span class="lbl">${esc(t('theme'))}</span>
        ${seg('theme', [['system', t('themeSystem')], ['light', t('themeLight')], ['dark', t('themeDark')]], s.theme)}
      </div>
      <div class="list-row">
        <span class="row-glyph">${icon('type')}</span>
        <span class="lbl">${esc(t('fontStyle'))}</span>
        ${seg('fontStyle', [['default', t('fontDefault')], ['crisp', t('fontCrisp')], ['warm', t('fontWarm')]], s.fontStyle || 'default')}
      </div>
    </div>

    <h2 class="sec-title">${esc(t('secUpdates'))}</h2>
    <div class="list">
      <div class="list-row">
        <span class="row-glyph">${icon('refresh')}</span>
        <span class="lbl">${esc(t('appUpdates'))}
          <span class="hint" id="update-status-hint">${esc(updateStatusText || t('currentVersion', { v: version || APP_VERSION }))}</span>
        </span>
        <button class="btn ghost sm" data-act="check-update" type="button" id="btn-check-update" aria-label="${esc(t('checkUpdates'))}">
          ${icon('refresh', 'i i-xs')} ${esc(t('checkNow'))}
        </button>
      </div>
      <button class="list-row" data-act="changelog" type="button">
        <span class="row-glyph">${icon('clock')}</span>
        <span class="lbl">${esc(t('changelog'))}
          <span class="hint">${esc(t('changelogHint'))}</span>
        </span>
        <span class="badge" style="font-size:11px;font-weight:700;margin-right:4px;">v${esc(version || APP_VERSION)}</span>
        <span class="row-tail">${icon('right')}</span>
      </button>
    </div>

    <h2 class="sec-title">${esc(t('secLive'))}</h2>
    <div class="list">
      <!-- A sound that fires unasked on a quiet bus is worse than no sound, so this is a real
           switch rather than something buried. It only governs the chime the app plays itself:
           a notification arriving with the app closed uses the system sound, which no site can
           choose. -->
      <div class="list-row">
        <span class="row-glyph">${icon('bell')}</span>
        <span class="lbl">${esc(t('alertSound'))}</span>
        ${seg('alertSound', [['on', t('on')], ['off', t('off')]], s.alertSound === false ? 'off' : 'on')}
      </div>
      <div class="list-row">
        <span class="row-glyph">${icon('radar')}</span>
        <span class="lbl">${esc(t('vibrations'))}
          <span class="hint">${esc(t('vibrationsHint'))}</span>
        </span>
        ${seg('vibrations', [['on', t('on')], ['off', t('off')]], (s.vibrations === false || s.haptics === false) ? 'off' : 'on')}
      </div>
      <div class="list-row${(s.vibrations === false || s.haptics === false) ? ' dimmed' : ''}" style="${(s.vibrations === false || s.haptics === false) ? 'opacity:0.45;pointer-events:none;' : ''}">
        <span class="row-glyph">${icon('gauge')}</span>
        <span class="lbl">${esc(t('hapticStrength'))}</span>
        ${seg('hapticStrength', [['light', t('strengthLight')], ['medium', t('strengthMedium')], ['strong', t('strengthStrong')]], s.hapticStrength || 'medium')}
      </div>
      <div class="list-row">
        <span class="row-glyph">${icon('refresh')}</span>
        <span class="lbl">${esc(t('refreshRate'))}</span>
        ${seg('refresh', [['10', t('seconds', { n: 10 })], ['20', t('seconds', { n: 20 })], ['60', t('seconds', { n: 60 })]], String(s.refresh))}
      </div>
    </div>

    <h2 class="sec-title">${esc(t('secBattery'))}</h2>
    <div class="list">
      <div class="list-row">
        <span class="row-glyph">${icon('zap')}</span>
        <span class="lbl">${esc(t('batterySaver'))}
          <span class="hint">${esc(t('batterySaverHint'))}</span>
        </span>
        ${seg('batterySaver', [['off', t('off')], ['on', t('on')]], s.batterySaver ? 'on' : 'off')}
      </div>
      <div class="list-row">
        <span class="row-glyph">${icon('eye')}</span>
        <span class="lbl">${esc(t('keepAwake'))}
          <span class="hint">${esc(t('keepAwakeHint'))}</span>
        </span>
        ${seg('keepAwake', [['off', t('off')], ['on', t('on')]], s.keepAwake ? 'on' : 'off')}
      </div>
    </div>

    <h2 class="sec-title">${esc(t('secMap'))}</h2>
    <div class="list">
      <div class="map-style-row">
        <div class="map-style-head">
          <span class="row-glyph">${icon('layers')}</span>
          <span class="lbl">${esc(t('mapStyle'))}</span>
        </div>
        <div class="map-style-grid">
          ${[
            { id: 'standard', title: t('mapStandard'), img: 'icons/map-standard.png' },
            { id: 'detailed', title: t('mapDetailed'), img: 'icons/map-detailed.png' },
            { id: 'satellite', title: t('mapSatellite'), img: 'icons/map-satellite.png' },
          ].map((m) => `
            <button class="map-style-card${(s.mapStyle || 'standard') === m.id ? ' active' : ''}" data-set="mapStyle" data-value="${m.id}" type="button" aria-label="${esc(m.title)}">
              <div class="map-style-thumb" style="background-image: url('${m.img}')">
                <span class="map-style-check">${icon('check', 'i i-xs')}</span>
              </div>
              <span class="map-style-label">${esc(m.title)}</span>
            </button>
          `).join('')}
        </div>
      </div>
      <div class="list-row">
        <span class="row-glyph">${icon('moon')}</span>
        <span class="lbl">${esc(t('mapMode'))}
          <span class="hint">${esc(t('mapModeHint'))}</span>
        </span>
        ${seg('mapMode', [['auto', t('mapModeAuto')], ['light', t('mapModeLight')], ['dark', t('mapModeDark')]], s.mapMode || 'light')}
      </div>
      <div class="list-row map-cache-row">
        <span class="row-glyph">${icon('compass')}</span>
        <span class="lbl">${esc(t('mapCache'))}
          <span class="hint" id="map-cache-stat">${esc(t('mapCacheHint'))}</span>
        </span>
        <button class="btn ghost sm" data-act="clear-map-cache" type="button" aria-label="${esc(t('mapCacheClear'))}">
          ${icon('trash', 'i i-xs')} ${esc(t('mapCacheClear'))}
        </button>
      </div>
    </div>

    ${installable === 'installed' ? '' : `
    <h2 class="sec-title">${esc(t('install'))}</h2>
    <button class="btn block" data-act="install">${
      icon('download', 'i i-sm')}${esc(t('install'))}</button>`}

    <h2 class="sec-title">${esc(t('secHelp'))}</h2>
    <div class="list">
      <button class="list-row" data-act="feedback">
        <span class="row-glyph">${icon('star')}</span>
        <span class="lbl">${esc(t('fbRow'))}
          <span class="hint">${esc(t('fbRowHint'))}</span></span>
        <span class="row-tail">${icon('right')}</span>
      </button>
      <button class="list-row" data-act="tour">
        <span class="row-glyph">${icon('info')}</span>
        <span class="lbl">${esc(t('tourReplay'))}
          <span class="hint">${esc(t('tourReplayHint'))}</span></span>
        <span class="row-tail">${icon('right')}</span>
      </button>
    </div>

    <h2 class="sec-title">${esc(t('secAlerts'))}</h2>
    <div class="list">
      <button class="list-row" data-act="permissions">
        <span class="row-glyph">${icon('shield')}</span>
        <span class="lbl">${esc(t('permManage'))}
          <span class="hint">${esc(t('permManageHint'))}</span></span>
        <span class="badge" id="settings-perm-badge" style="font-size:11px;font-weight:700;margin-right:4px;display:none;"></span>
        <span class="row-tail">${icon('right')}</span>
      </button>
      ${/* Only when a notification could actually arrive — a button that cannot work is worse
            than no button. An arrival alert is not something you find out is broken until the
            bus has already gone past, so it is worth being able to check on purpose. */
      push.supported() && permissions.notificationState() === 'granted' ? `
      <button class="list-row" data-act="push-test">
        <span class="row-glyph">${icon('bell')}</span>
        <span class="lbl">${esc(t('pushTest'))}
          <span class="hint">${esc(t('pushTestHint'))}</span></span>
        <span class="row-tail">${icon('right')}</span>
      </button>` : ''}
    </div>

    <h2 class="sec-title">${esc(t('dataAndPrivacy'))}</h2>
    <div class="list">
      <a class="list-row" href="privacy.html" target="_blank" rel="noopener">
        <span class="row-glyph">${icon('shield')}</span>
        <span class="lbl">${esc(t('privacyPolicy'))}
          <span class="hint">${esc(t('privacyPolicyHint'))}</span></span>
        <span class="row-tail">${icon('external')}</span>
      </a>
      <button class="list-row" data-act="clear-cache">
        <span class="row-glyph">${icon('refresh')}</span>
        <span class="lbl">${esc(t('clearCache'))}
          <span class="hint">${esc(t('clearCacheHint'))}</span></span>
        <span class="row-tail">${icon('right')}</span>
      </button>
      <button class="list-row" data-act="clear">
        <span class="row-glyph danger">${icon('trash')}</span>
        <span class="lbl danger">${esc(t('clearData'))}
          <span class="hint">${esc(t('clearDataHint'))}</span></span>
      </button>
    </div>

    <!--
      The featured card at the bottom of Settings, and what earns it.
      
      This was the Buy Me a Coffee ask: a 40px glyph, a heading, a paragraph, a filled button
      and a footnote, for something a rider taps once at most and most never tap at all. The
      Founders Edition is the thing worth finding down here — a whole other build of the app —
      and it was a one-line link underneath. They have swapped places. The coffee link stays,
      as a line of text next to the byline, which is the size of the ask.
    -->
    ${FOUNDERS_URL && !isFoundersEdition() ? `
      <a class="fe-card" href="${esc(FOUNDERS_URL)}" target="_blank" rel="noopener noreferrer">
        <span class="fe-glyph">${icon('zap')}</span>
        <span class="fe-body">
          <span class="fe-title">${esc(t('foundersEdition'))}</span>
          <span class="fe-text">${esc(t('foundersEditionHint'))}</span>
          <span class="fe-cta">${esc(t('foundersEditionCta'))}${icon('external', 'i i-sm')}</span>
        </span>
      </a>` : ''}

    <div class="app-version">
      <span>${esc(t('appName'))} · ${esc(t('version'))} ${esc(version || APP_VERSION)}</span>
      <span class="av-by">${esc(t('builtBy'))}
        <a href="https://shivrajsinh.in" target="_blank" rel="noopener noreferrer"
          >shivrajsinh.in${icon('external', 'i i-xs')}</a></span>
      <a class="av-coffee" href="https://buymeacoffee.com/shivrajsinh.sh"
        target="_blank" rel="noopener noreferrer"
        >${icon('coffee', 'i i-xs')}<span>${esc(t('supportCta'))}</span></a>
    </div>`;

  updateMapCacheStat();
  updatePermBadge();

  // After the markup, and after every re-render — the badge lives inside the HTML this
  // function replaces, so painting it only on first show loses it to the next render.
  feedback.paintRating();

  document.querySelectorAll('#settings-body .seg').forEach((s) => positionSegIndicator(s, { animate: false }));
}

async function updatePermBadge() {
  const badgeEl = $('#settings-perm-badge');
  if (!badgeEl) return;
  try {
    const notif = permissions.notificationState();
    const loc = await permissions.locationState();
    if (notif === 'granted' && loc === 'granted') {
      badgeEl.textContent = t('permGranted');
      badgeEl.className = 'badge live';
      badgeEl.style.display = '';
    } else if (notif === 'denied' || loc === 'denied') {
      badgeEl.textContent = t('permBlocked');
      badgeEl.className = 'badge warn';
      badgeEl.style.display = '';
    } else {
      badgeEl.style.display = 'none';
    }
  } catch (_) {
    badgeEl.style.display = 'none';
  }
}

async function updateMapCacheStat() {
  const el = $('#map-cache-stat');
  if (!el) return;
  const stats = await getTileCacheStats();
  const currentEl = $('#map-cache-stat');
  if (currentEl) currentEl.textContent = stats.text || t('mapCacheEmpty');
}

function handleCheckUpdate(btn) {
  if (!btn || btn.disabled) return;
  btn.disabled = true;
  const svg = btn.querySelector('svg');
  svg?.classList.add('spin');
  const hintEl = $('#update-status-hint');
  if (hintEl) hintEl.textContent = t('checkingUpdate');

  let responded = false;
  const timer = setTimeout(() => {
    if (!responded) {
      responded = true;
      svg?.classList.remove('spin');
      btn.disabled = false;
      if (hintEl) hintEl.textContent = t('currentVersion', { v: version || APP_VERSION });
    }
  }, 10000);

  emit('check-update-request', (res) => {
    if (responded) return;
    responded = true;
    clearTimeout(timer);
    svg?.classList.remove('spin');
    if (res?.status === 'offline') {
      updateStatusText = t('updateOffline');
      if (hintEl) hintEl.textContent = updateStatusText;
      btn.disabled = false;
      toast(t('updateOffline'), 'alert');
    } else if (res?.status === 'updated') {
      updateStatusText = t('updateFound');
      if (hintEl) hintEl.textContent = updateStatusText;
    } else {
      const v = res?.version || version || APP_VERSION;
      updateStatusText = t('upToDate');
      if (hintEl) hintEl.textContent = updateStatusText + (v ? ` (v${v})` : '');
      toast(t('toastUpToDate', { v: v || 'latest' }), 'check');
      setTimeout(() => {
        if (btn) btn.disabled = false;
      }, 2000);
    }
  });
}

function onClick(e) {
  const setter = e.target.closest('[data-set]');
  if (setter) {
    const { set, value } = setter.dataset;
    if (set === 'lang') {
      updateStatusText = '';
      setLang(value);
      localStorage.setItem('st.lang', value);
      store.settings.set({ lang: value });
      clarity.event(clarity.SmartEvents.SETTINGS_CHANGE_LANG);
      clarity.tag('lang', value);
      emit('lang-changed', value);
    } else if (set === 'theme') {
      store.settings.set({ theme: value });
      clarity.event(clarity.SmartEvents.SETTINGS_CHANGE_THEME);
      clarity.tag('theme', value);
      emit('appearance-changed');
    } else if (set === 'fontStyle') {
      store.settings.set({ fontStyle: value });
      clarity?.event?.(clarity.SmartEvents?.SETTINGS_CHANGE_FONT || 'settings_change_font');
      clarity?.tag?.('font', value);
      emit('appearance-changed');
      render();
      requestAnimationFrame(() => {
        document.querySelectorAll('.seg').forEach((s) => positionSegIndicator(s, { animate: false }));
      });
      document.fonts?.ready?.then(() => {
        document.querySelectorAll('.seg').forEach((s) => positionSegIndicator(s, { animate: false }));
      });
    } else if (set === 'refresh') {
      store.settings.set({ refresh: +value });
      clarity.event(clarity.SmartEvents.SETTINGS_CHANGE_REFRESH);
    } else if (set === 'alertSound') {
      const on = value === 'on';
      chime.setEnabled(on);
      clarity.event(clarity.SmartEvents.SETTINGS_TOGGLE_SOUND);
      // Switching it on is a tap, which is the one moment audio may be started — and playing
      // the tone here doubles as the only way to find out what it sounds like before a bus is
      // actually coming.
      if (on) { chime.unlock(); chime.play('approaching'); }
    } else if (set === 'vibrations' || set === 'haptics') {
      const on = value === 'on';
      store.settings.set({ vibrations: on, haptics: on });
      clarity.event(clarity.SmartEvents.SETTINGS_TOGGLE_VIBRATION);
      if (on) haptics.tap();
    } else if (set === 'hapticStrength') {
      store.settings.set({ hapticStrength: value });
      clarity.event(clarity.SmartEvents.SETTINGS_CHANGE_HAPTIC_STRENGTH);
      haptics.tap();
    } else if (set === 'mapStyle') {
      store.settings.set({ mapStyle: value });
      clarity.event(clarity.SmartEvents.SETTINGS_CHANGE_MAP_STYLE);
      emit('appearance-changed');
    } else if (set === 'mapMode') {
      try { localStorage.setItem('st.mapMode.explicit', '1'); } catch {}
      store.settings.set({ mapMode: value });
      emit('appearance-changed');
    } else if (set === 'googleMaps') {
      store.settings.set({ googleMaps: value === 'on' });
      clarity.event(clarity.SmartEvents.SETTINGS_TOGGLE_GOOGLE_MAPS);
      emit('appearance-changed');
    } else if (set === 'batterySaver') {
      const on = value === 'on';
      store.settings.set({ batterySaver: on });
      document.body.classList.toggle('battery-saver', on);
      emit('appearance-changed');
    } else if (set === 'keepAwake') {
      const on = value === 'on';
      store.settings.set({ keepAwake: on });
    } else {
      store.settings.set({ [set]: value });
      emit('appearance-changed');
    }
    render();
    return;
  }

  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'check-update') {
    handleCheckUpdate(e.target.closest('button'));
  }
  if (act === 'changelog') changelog.open();
  if (act === 'feedback') feedback.open();
  if (act === 'helpline') helpline.open();
  if (act === 'permissions') permissions.openPrimer({ force: true }).then(() => updatePermBadge());
  if (act === 'tour') tour.start();
  if (act === 'install') install.promptNow().finally(render);
  if (act === 'push-test') {
    clarity.event(clarity.SmartEvents.ALERT_TEST_SENT);
    sendTestNotification(e.target.closest('.list-row'));
  }
  if (act === 'clear-map-cache') {
    clarity.event(clarity.SmartEvents.SETTINGS_CLEAR_MAP_CACHE);
    const btn = e.target.closest('button');
    if (btn) btn.disabled = true;
    clearTileCache().then(() => {
      toast(t('mapCacheCleared'), 'check');
      updateMapCacheStat();
    }).finally(() => {
      if (btn) btn.disabled = false;
    });
  }
  if (act === 'clear-cache') {
    clarity.event(clarity.SmartEvents.SETTINGS_CLEAR_CACHE);
    const btn = e.target.closest('.list-row');
    if (btn) btn.disabled = true;
    (async () => {
      try {
        if (typeof caches !== 'undefined') {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
        toast(t('cacheCleared'), 'check');
        updateMapCacheStat();
      } catch {
        toast(t('cacheCleared'), 'check');
      } finally {
        if (btn) btn.disabled = false;
      }
    })();
  }
  if (act === 'clear') {
    clarity.event(clarity.SmartEvents.SETTINGS_CLEAR_ALL_DATA);
    store.clearAll();
    localStorage.removeItem('st.alerts.v1');
    toast(t('cleared'), 'check');
    emit('data-cleared');
    render();
  }
}

/**
 * Fires one real notification at this device, through the push service.
 *
 * Deliberately the whole round trip rather than a local `showNotification` — a local one proves
 * only that the tab is awake, which is never the case when an arrival alert matters. This goes
 * out to FCM or APNs and comes back, so a success here means alerts will genuinely arrive with
 * the app closed and the phone locked.
 */
async function sendTestNotification(row) {
  // Feedback goes through the toast, and the row is only disabled — rewriting its label would
  // destroy the nested hint element inside it.
  if (row) row.disabled = true;

  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription()
      // No subscription yet: this device has permission but has never armed an alert.
      || await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: await push.serverKeyBytes(),
      });

    const result = await api.pushTest({ subscription: sub.toJSON() });
    if (result?.ok) toast(t('pushTestSent'));
    else if (result?.reason === 'wait') toast(t('pushTestWait', { sec: result.retryInSec }));
    else toast(t('pushTestFailed'));
  } catch {
    toast(t('pushTestFailed'));
  } finally {
    if (row) row.disabled = false;
  }
}
