/* "Add to Home Screen".
 *
 * The actual dialog is `<pwa-install>` (vendored in vendor/pwa-install/, no CDN, matching how
 * Leaflet is vendored) — it already knows the per-platform truth this file used to hand-roll:
 * a real Chrome/Android prompt, iOS Safari's screenshot-illustrated instructions, the
 * "open in Safari" redirect for Chrome/Firefox on iOS, and a generic fallback for everything
 * else (desktop before Chrome's engagement heuristics fire, Firefox, Opera). This file now only
 * owns *when* to show it: after the app has been used a little, never on first paint, never on
 * top of another sheet, and not again for weeks after a dismissal. A nagging install prompt is
 * how apps get closed, however good the dialog behind it is.
 */

import { t } from './i18n.js';
import { isSheetOpen } from './ui.js';
import * as stats from './stats.js';

const DISMISS_KEY = 'st.install.dismissed';
const DISMISS_DAYS = 21;
const SHOW_AFTER_MS = 12000;   // long enough not to ambush, short enough to still be there
const RETRY_MS = 4000;         // how often to re-check when something else owns the screen
/**
 * How long to wait for the app to prove itself before asking anyway.
 *
 * The prompt used to fire on the 12s timer alone, which on a quick first session lands before
 * the rider has seen a bus move — asking someone to install something they have not yet watched
 * work. Measured: 242 prompts shown against 27 accepted. So it now waits for one real result —
 * a bus found, or a timetable returned — and only falls back to the timer if neither happens,
 * because someone who opened the app and never got an answer is not a lost install, and a
 * prompt that never appears at all cannot be accepted either.
 */
const PATIENT_MS = 120000;

let shown = false;
let timer = null;
let engaged = false;
const openedAt = Date.now();

/** Called when the app has actually answered something — a bus located, or a route found. */
export function markEngaged() { engaged = true; }

function el() {
  return document.getElementById('pwa-install');
}

export function isInstalled() {
  return matchMedia('(display-mode: standalone)').matches
    || matchMedia('(display-mode: minimal-ui)').matches
    || navigator.standalone === true;
}

/** True when there is any route to installing on this device. */
export function canInstall() {
  return !isInstalled() && !!el();
}

/** Exposed for debugging a device that is behaving unexpectedly. */
export function platform() {
  const e = el();
  return {
    isAppleMobile: !!e?.isAppleMobilePlatform,
    isAppleDesktop: !!e?.isAppleDesktopPlatform,
    installAvailable: !!e?.isInstallAvailable,
    standalone: !!e?.isUnderStandaloneMode,
    state: installState(),
  };
}

function dismissedRecently() {
  const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
  return at > 0 && Date.now() - at < DISMISS_DAYS * 86400000;
}

export function init() {
  if (isInstalled()) return;

  const e = el();
  if (e) {
    e.installDescription = t('installBody');
    // Chrome's real accept/decline choice, and the generic "how to" dialogs' own close button,
    // both land here — accepted clears the dismiss memory path entirely (appinstalled fires
    // next), anything else remembers the dismissal for DISMISS_DAYS same as before.
    e.addEventListener('pwa-user-choice-result-event', (ev) => {
      if (ev.detail?.message === 'accepted') { stats.track('onboard:install-accepted'); hide(); }
      else { localStorage.setItem(DISMISS_KEY, String(Date.now())); hide(); }
    });
  }

  // Scheduled regardless of platform — the component itself decides what it has to offer once
  // asked, so there is no "no route to install yet" case left to wait out.
  scheduleBanner();

  window.addEventListener('appinstalled', async () => {
    hide();
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
    // The only place the primer is offered. Installing is the first moment notifications can
    // be granted at all on iOS, and the moment the app has most earned the right to ask.
    const permissions = await import('./permissions.js');
    if (permissions.shouldOfferPrimer()) setTimeout(() => permissions.openPrimer(), 1200);
  });
}

function scheduleBanner() {
  if (shown || timer || dismissedRecently() || isInstalled()) return;
  timer = setTimeout(() => { timer = null; show(); }, SHOW_AFTER_MS);
}

/** Opens the dialog straight away — used by the Settings screen's button. */
export async function promptNow() {
  show(true);
  return 'shown';
}

/**
 * True when something modal already has the rider's attention — the walkthrough, the permission
 * primer, or any other sheet.
 */
function somethingElseIsAsking() {
  return isSheetOpen() || document.body.classList.contains('tour-open');
}

export function show(force = false) {
  if (isInstalled() || (!force && (shown || dismissedRecently())) || !el()) return;

  // The banner used to arrive purely on a timer, so it landed on top of the permission primer
  // and covered its Allow button: the rider was asked two things at once and could not finish
  // answering either. Wait for a free screen rather than dropping the banner altogether —
  // whatever is open now is the more important question, and this one keeps.
  if (!force && somethingElseIsAsking()) {
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; show(); }, RETRY_MS);
    return;
  }

  // Wait for the app to have worked at least once — but not for ever.
  if (!force && !engaged && Date.now() - openedAt < PATIENT_MS) {
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; show(); }, RETRY_MS);
    return;
  }

  shown = true;
  stats.track('onboard:install-shown');
  el().showDialog(true);
}

function hide() {
  shown = false;
  el()?.hideDialog();
}

/** For Settings: whether to offer the install row at all. */
export function installState() {
  return isInstalled() ? 'installed' : 'available';
}
