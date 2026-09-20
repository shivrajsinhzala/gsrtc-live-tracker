/**
 * The one-time "why live tracking is gone" notice.
 *
 * On 2026-09-19 GSRTC put its live bus feed behind app attestation (Play Integrity on Android,
 * App Attest on iOS), which only its own official app can satisfy. That is not an outage we can
 * wait out or route around, so riders deserve a plain explanation rather than a permanently
 * spinning map — shown once, dismissible, and never nagged again.
 *
 * Versioned key: if the situation changes (say official access arrives), bump SEEN_KEY to speak
 * to everyone again.
 */

import { openSheet } from './ui.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import { esc } from './ui.js';

const SEEN_KEY = 'st.notice.attestation.v1';

function seen() {
  try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return false; }
}
function markSeen() {
  try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* private mode: it will show again, fine */ }
}

function body() {
  const items = [t('noticeStill1'), t('noticeStill2'), t('noticeStill3'), t('noticeStill4')];
  return `
    <div class="notice-sheet">
      <p class="notice-p">${esc(t('noticeBody1'))}</p>
      <p class="notice-p">${esc(t('noticeBody2'))}</p>
      <div class="notice-still">
        <div class="notice-still-title">${icon('check', 'i i-sm')}<span>${esc(t('noticeStillTitle'))}</span></div>
        <ul class="notice-list">
          ${items.map((x) => `<li>${esc(x)}</li>`).join('')}
        </ul>
      </div>
      <button type="button" class="btn brand block" data-act="notice-ok">${esc(t('noticeDismiss'))}</button>
    </div>
  `;
}

/** Show the notice once. Call after the first screen has settled. */
export function maybeShow() {
  if (seen()) return;
  // Let the app finish painting and the splash clear before overlaying anything.
  setTimeout(() => {
    if (seen()) return;
    markSeen();
    openSheet({
      title: t('noticeTitle'),
      body: body(),
      compact: true,
      onClose: () => {},
    });
    const ok = document.querySelector('[data-act="notice-ok"]');
    ok?.addEventListener('click', () => {
      import('./ui.js').then((ui) => ui.closeSheet());
    });
  }, 1200);
}
