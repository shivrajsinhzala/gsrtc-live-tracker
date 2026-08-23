/* "Add to Home Screen".
 *
 * Two different worlds:
 *   - Chrome/Android fires `beforeinstallprompt`, which we hold onto and fire on a tap.
 *   - iOS Safari has no install API at all, so the only honest option is to show the rider
 *     where the button is. And only Safari can do it — Chrome or Firefox on iOS cannot add
 *     to the home screen, so those users get told to open the site in Safari instead.
 *
 * Neither works over plain http beyond localhost, and iOS needs a real HTTPS origin.
 *
 * It asks once, politely: after the app has been used a little, never on first paint, and a
 * dismissal is remembered for weeks. A nagging install banner is how apps get closed.
 */

import { icon } from './icons.js';
import { t } from './i18n.js';
import { $, esc } from './ui.js';

const DISMISS_KEY = 'st.install.dismissed';
const DISMISS_DAYS = 21;
const SHOW_AFTER_MS = 25000;   // give them time to actually use the thing first

let deferredPrompt = null;
let shown = false;
let timer = null;

const ua = navigator.userAgent || '';
const isIOS = /iphone|ipad|ipod/i.test(ua)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isIOSSafari = isIOS && !/crios|fxios|edgios|opios/i.test(ua);

export function isInstalled() {
  return matchMedia('(display-mode: standalone)').matches
    || matchMedia('(display-mode: minimal-ui)').matches
    || navigator.standalone === true;
}

/** True when there is any route to installing on this device. */
export function canInstall() {
  return !isInstalled() && (!!deferredPrompt || isIOS);
}

function dismissedRecently() {
  const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
  return at > 0 && Date.now() - at < DISMISS_DAYS * 86400000;
}

export function init() {
  if (isInstalled()) return;

  window.addEventListener('beforeinstallprompt', (e) => {
    // Holding the event is what lets us ask at a sensible moment rather than Chrome's.
    e.preventDefault();
    deferredPrompt = e;
    scheduleBanner();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    hide();
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
  });

  // iOS never fires the event, so its banner is scheduled unconditionally.
  if (isIOS) scheduleBanner();
}

function scheduleBanner() {
  if (shown || timer || dismissedRecently() || isInstalled()) return;
  timer = setTimeout(() => { timer = null; show(); }, SHOW_AFTER_MS);
}

/** Opens the prompt straight away — used by the Settings screen's button. */
export async function promptNow() {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice.catch(() => ({ outcome: 'dismissed' }));
    deferredPrompt = null;
    if (outcome === 'accepted') hide();
    return outcome;
  }
  show(true);
  return 'instructions';
}

export function show(force = false) {
  if (isInstalled() || (!force && (shown || dismissedRecently()))) return;
  shown = true;

  const host = $('#install-banner');
  host.innerHTML = deferredPrompt ? androidBanner() : iosBanner();
  host.classList.add('on');
  host.addEventListener('click', onClick);
}

function androidBanner() {
  return card(`
    <button class="btn sm" data-act="install">${icon('download', 'i i-sm')}${esc(t('install'))}</button>`);
}

function iosBanner() {
  // Chrome and Firefox on iOS genuinely cannot do this; sending them to Safari is the only
  // instruction that works.
  const steps = isIOSSafari
    ? `<span class="ib-steps">${esc(t('iosStep1'))} ${icon('share', 'i i-sm')} ${esc(t('iosStep2'))}</span>`
    : `<span class="ib-steps">${esc(t('iosOpenInSafari'))}</span>`;
  return card(steps);
}

function card(action) {
  return `<div class="install-card" role="dialog" aria-label="${esc(t('installTitle'))}">
    <span class="ib-icon">${icon('download')}</span>
    <span class="ib-body">
      <span class="ib-title">${esc(t('installTitle'))}</span>
      <span class="ib-sub">${esc(t('installBody'))}</span>
      ${action}
    </span>
    <button class="iconbtn ib-close" data-act="dismiss"
      aria-label="${esc(t('close'))}">${icon('x')}</button>
  </div>`;
}

function onClick(e) {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'dismiss') {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
    hide();
  }
  if (act === 'install') promptNow();
}

function hide() {
  shown = false;
  const host = $('#install-banner');
  host.classList.remove('on');
  setTimeout(() => { if (!host.classList.contains('on')) host.innerHTML = ''; }, 250);
}

/** For Settings: what this device can actually be told. */
export function installState() {
  if (isInstalled()) return 'installed';
  if (deferredPrompt) return 'available';
  if (isIOS) return isIOSSafari ? 'ios' : 'ios-wrong-browser';
  return 'unsupported';
}
