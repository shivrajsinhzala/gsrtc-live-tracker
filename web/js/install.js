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
import * as clarity from './clarity.js';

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
      if (ev.detail?.message === 'accepted') {
        stats.track('onboard:install-accepted');
        clarity.event(clarity.SmartEvents.PWA_INSTALL_ACCEPTED);
        hide();
      } else {
        localStorage.setItem(DISMISS_KEY, String(Date.now()));
        clarity.event(clarity.SmartEvents.PWA_INSTALL_DISMISSED);
        hide();
      }
    });
    // Attach modern responsive styling to the component shadowRoot
    applyInstallDialogStyles();
  }

  window.addEventListener('appinstalled', async () => {
    hide();
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
    clarity.event(clarity.SmartEvents.PWA_APP_INSTALLED);
    clarity.tag('installed', 'true');
    // The only place the primer is offered. Installing is the first moment notifications can
    // be granted at all on iOS, and the moment the app has most earned the right to ask.
    const permissions = await import('./permissions.js');
    if (permissions.shouldOfferPrimer()) setTimeout(() => permissions.openPrimer(), 1200);
  });
}

/** Opens the dialog straight away — used by the header and Settings buttons. */
export async function promptNow() {
  show(true);
  return 'shown';
}

/** Injects modern design tokens and bottom sheet styling into the component ShadowRoot */
export function applyInstallDialogStyles() {
  const root = el()?.shadowRoot;
  if (!root || root.querySelector('#st-install-custom-style')) return;

  const style = document.createElement('style');
  style.id = 'st-install-custom-style';
  style.textContent = `
    /* Always hide the buggy bottom-sheet component */
    #pwa-install-element .install-dialog.chrome.mobile {
      display: none !important;
    }

    /* Clean modern floating card on all platforms (desktop & mobile) */
    #pwa-install-element .install-dialog.chrome {
      display: block !important;
      position: fixed !important;
      z-index: 2147483001 !important;
      box-sizing: border-box !important;
      border-radius: 20px !important;
      border: 1px solid var(--border-bottom-color, rgba(255, 255, 255, 0.12)) !important;
      box-shadow: 0 16px 44px rgba(0, 0, 0, 0.4) !important;
      padding: 16px 18px !important;
      opacity: 0 !important;
      visibility: hidden !important;
      transform: translateY(-8px) scale(0.98) !important;
      transition: opacity 0.25s ease, transform 0.25s cubic-bezier(0.16, 1, 0.3, 1) !important;
    }
    #pwa-install-element .install-dialog.chrome.available {
      opacity: 1 !important;
      visibility: visible !important;
      transform: translateY(0) scale(1) !important;
    }

    /* Desktop position: top-right */
    @media (min-width: 601px) {
      #pwa-install-element .install-dialog.chrome {
        top: 32px !important;
        right: 32px !important;
        left: auto !important;
        bottom: auto !important;
        width: 380px !important;
        max-width: calc(100vw - 64px) !important;
      }
    }

    /* Mobile position: floating rounded card above bottom nav */
    @media (max-width: 600px) {
      #pwa-install-element .install-dialog.chrome {
        top: auto !important;
        bottom: calc(24px + env(safe-area-inset-bottom, 0px)) !important;
        left: 14px !important;
        right: 14px !important;
        width: auto !important;
        max-width: calc(100vw - 28px) !important;
        margin: 0 auto !important;
        transform: translateY(16px) scale(0.98) !important;
      }
      #pwa-install-element .install-dialog.chrome.available {
        transform: translateY(0) scale(1) !important;
      }
    }

    /* App Icon */
    .dialog-body .icon .icon-image {
      border-radius: 16px !important;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.15) !important;
    }

    /* App Title & Description */
    .dialog-body .about .name {
      display: flex !important;
      align-items: center !important;
      justify-content: space-between !important;
      width: 100% !important;
      font-size: 17px !important;
      font-weight: 700 !important;
      letter-spacing: -0.2px !important;
    }
    .dialog-body .description {
      font-size: 13.5px !important;
      line-height: 1.5 !important;
      opacity: 0.88 !important;
    }

    /* Modern Action Buttons */
    .dialog-body .action-buttons {
      display: flex !important;
      gap: 10px !important;
      padding: 14px 0 0 0 !important;
    }
    .dialog-body .material-button {
      text-transform: none !important;
      letter-spacing: normal !important;
      font-weight: 650 !important;
      font-size: 14px !important;
      height: 42px !important;
      border-radius: 12px !important;
      box-shadow: none !important;
      transition: opacity 0.15s ease, transform 0.1s ease !important;
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      padding: 0 20px !important;
      cursor: pointer !important;
    }
    .dialog-body .material-button:active {
      transform: scale(0.97) !important;
      box-shadow: none !important;
    }
    .dialog-body .material-button.primary {
      background: #1b3c77 !important;
      color: #ffffff !important;
      flex: 1 1 auto !important;
    }
    .dialog-body .material-button.secondary {
      background: rgba(120, 120, 128, 0.14) !important;
      color: inherit !important;
      flex: 0 0 auto !important;
    }
    .dialog-body .material-button.secondary.close {
      width: 30px !important;
      height: 30px !important;
      min-width: 30px !important;
      max-width: 30px !important;
      padding: 0 !important;
      border-radius: 50% !important;
      background: rgba(120, 120, 128, 0.18) !important;
      display: grid !important;
      place-items: center !important;
      margin: 0 !important;
    }
    .dialog-body .material-button.secondary.close svg {
      width: 16px !important;
      height: 16px !important;
    }

    @media (prefers-color-scheme: dark) {
      .dialog-body .material-button.primary {
        background: #3b82f6 !important;
        color: #ffffff !important;
      }
      .dialog-body .material-button.secondary {
        background: rgba(255, 255, 255, 0.14) !important;
        color: #f1f5f9 !important;
      }
      .dialog-body .material-button.secondary.close {
        background: rgba(255, 255, 255, 0.18) !important;
      }
    }
  `;
  root.appendChild(style);
}

if (typeof customElements !== 'undefined' && customElements.whenDefined) {
  customElements.whenDefined('pwa-install').then(() => {
    applyInstallDialogStyles();
  });
}

export function show(force = false) {
  // Only show when user deliberately clicks an install button (force === true)
  if (!force || isInstalled() || !el()) return;

  applyInstallDialogStyles();
  shown = true;
  stats.track('onboard:install-shown');
  clarity.event(clarity.SmartEvents.PWA_INSTALL_PROMPT_SHOWN);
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

