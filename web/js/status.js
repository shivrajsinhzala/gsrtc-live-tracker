/**
 * Whether the operator's system is answering, shown as one dot.
 *
 * This app is a window onto somebody else's backend. When that backend stops answering the app
 * looks broken — the screens are empty, nothing loads, and the rider concludes the app is
 * rubbish and stops opening it. A dot that says "GSRTC is not responding" turns a mystery into
 * an explanation, and costs one small line on the home screen to do it.
 *
 * Quiet when everything is fine, on purpose. A status indicator that shouts while healthy is
 * one people stop reading, and then it cannot tell them anything when it matters.
 */

import { api } from './api.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { $, esc, openSheet, since } from './ui.js';
import * as install from './install.js';

const REFRESH_MS = 60000;

let snapshot = null;
let timer = null;

const LABEL = {
  ok: 'statusOk', recovering: 'statusRecovering', degraded: 'statusDegraded', down: 'statusDown', unknown: 'statusUnknown',
  limited: 'statusLimited',
};

/**
 * A banner the rider has already dismissed, remembered by its own text.
 *
 * Keyed on the message rather than a flag, so switching one off and a different one on shows
 * the new one — and so re-enabling the same notice after an hour does not re-nag someone who
 * has read it. Cleared when the owner takes the banner down.
 */
const DISMISS_KEY = 'st.broadcast.dismissed';

export function init() {
  $('#status-dot')?.addEventListener('click', open);
  $('#header-status-dot')?.addEventListener('click', open);
  $('#broadcast-x')?.addEventListener('click', () => {
    const el = $('#broadcast');
    try { localStorage.setItem(DISMISS_KEY, el?.dataset.sig || ''); } catch { /* private mode */ }
    if (el) el.hidden = true;
  });
  refresh();
  // Paused while hidden: a backgrounded tab polling a status endpoint every minute is pure
  // waste, and the answer is refetched the moment it matters again.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop(); else { refresh(); start(); }
  });
  window.addEventListener('online', () => { refresh(); });
  window.addEventListener('offline', () => { paint(); });
  start();
}

const start = () => { stop(); timer = setInterval(refresh, REFRESH_MS); };
const stop = () => { clearInterval(timer); timer = null; };

async function refresh() {
  try {
    snapshot = await api.status();
    paint();
  } catch {
    // Our own server being unreachable is its own kind of down, and the offline bar already
    // says so — claiming the operator is at fault would be a guess.
  }
}

/** Repaints the dots after a language change; their text is written by paint(), not markup. */
export function relabel() { paint(); }

/**
 * Decides which of the two dots is the live one, and whether the header offers Install.
 *
 * The header has room for exactly one of these. Somebody who has not installed yet is better
 * served by the install button there, so the dot stays in the page — where it now shows on
 * every screen rather than only Home. Once installed, that button has nothing left to offer
 * and the slot goes to the dot, which frees the page of it entirely.
 *
 * Exported because the answer changes without a status refresh: `appinstalled` fires while the
 * app is open, and iOS only becomes "installed" on a later launch in standalone mode.
 */
export function applyPlacement() {
  const installed = install.isInstalled();
  const headerDot = $('#header-status-dot');
  const pageDot = $('#status-dot');
  const installBtn = $('#header-install');

  if (installBtn) installBtn.hidden = installed;

  // While offline the browser cannot reach /api/status, so any cached 'ok' label would be
  // misleading. The offline bar already communicates the connection state — showing
  // "All systems normal" on top of it is a direct contradiction. Both dots stay hidden
  // until we are back online AND have a fresh answer.
  const isOffline = !navigator.onLine;

  // Neither dot appears before the first answer arrives — a status indicator with nothing to
  // say yet is worse than no indicator, because an empty chip reads as a fault.
  if (headerDot) headerDot.hidden = isOffline || !installed || !snapshot;
  if (pageDot) pageDot.hidden = isOffline || installed || !snapshot;
}

function paint() {
  paintBanner();
  applyPlacement();
  if (!snapshot) return;

  const state = snapshot.overall;
  const label = t(LABEL[state] || LABEL.unknown);

  // In the page there is a whole line to spend, so the pill says what is actually happening.
  const pageDot = $('#status-dot');
  if (pageDot) {
    pageDot.className = `status-dot page-status ${state}`;
    pageDot.querySelector('.sd-text').textContent = label;
    pageDot.setAttribute('aria-label', label);
  }

  // In the header it sits beside the title and the settings gear, so the text has to be a
  // fixed width — "All systems normal" already crowds it, and the states it would grow into
  // ("Some services are slow", "GSRTC is not responding") are longer still, so the one moment
  // it matters most is the moment it would break the header. The colour carries the state and
  // the sheet carries the sentence. The full wording stays in `aria-label`, because a coloured
  // dot on its own says nothing to a screen reader.
  const headerDot = $('#header-status-dot');
  if (headerDot) {
    headerDot.className = `status-dot compact ${state}`;
    headerDot.querySelector('.sd-text').textContent = t('status');
    headerDot.setAttribute('aria-label', `${t('statusTitle')}: ${label}`);
  }
}

function paintBanner() {
  const el = $('#broadcast');
  if (!el) return;

  const b = snapshot?.banner;
  if (!b?.message) {
    el.hidden = true;
    // Forget the dismissal once the notice is withdrawn, so the same words used again later
    // are treated as something new to say rather than something already read.
    try { localStorage.removeItem(DISMISS_KEY); } catch { /* private mode */ }
    return;
  }

  const sig = `${b.type}:${b.message}`;
  el.dataset.sig = sig;

  let dismissed = null;
  try { dismissed = localStorage.getItem(DISMISS_KEY); } catch { /* private mode */ }
  if (dismissed === sig) { el.hidden = true; return; }

  // textContent, not innerHTML: this is operator-authored free text and the only string in the
  // app that arrives already written by a person rather than chosen from the dictionary.
  $('#broadcast-msg').textContent = b.message;
  el.className = `broadcast ${['alert', 'warn', 'success', 'ok'].includes(b.type) ? b.type : 'info'}`;
  el.hidden = false;
}

function open() {
  if (!snapshot) return;

  const rows = snapshot.services.map((s) => {
    const known = s.samples > 0;
    // The heartbeat, oldest on the left. A percentage alone cannot tell a brief blip from a
    // service that has been failing for the last ten minutes, and those need opposite reactions
    // from a rider deciding whether to wait at the stop.
    const beats = (s.beats || []).map((b) =>
      `<i class="${b ? 'up' : 'down'}"></i>`).join('')
      || '<i class="idle"></i>'.repeat(8);

    return `<div class="svc">
      <span class="svc-pct ${esc(s.state)}">${known ? `${s.uptimePct}%` : '—'}</span>
      <span class="svc-name">${esc(s.name)}</span>
      <span class="beats" aria-hidden="true">${beats}</span>
    </div>
    <div class="svc-meta">${esc(known
    ? [
      t('statusChecks', { n: s.samples }),
      s.medianMs != null ? `${s.medianMs} ms` : '',
      (s.state === 'down' || s.state === 'degraded') && s.lastOkAt
        ? t('statusLastOk', { ago: since(s.lastOkAt) }) : '',
      s.state === 'recovering' ? t('statusRecoveringNote') : '',
    ].filter(Boolean).join(' · ')
    : t('statusNotChecked'))}</div>`;
  }).join('');

  const isHealthy = snapshot.overall === 'ok' || snapshot.overall === 'recovering';
  const body = document.createElement('div');
  body.className = 'flow sheet-pad';
  body.innerHTML = `
    <div class="note${isHealthy ? (snapshot.overall === 'recovering' ? ' recovering' : ' ok') : ' warn'}">
      ${icon(isHealthy ? 'check' : 'alert', 'i i-sm')}
      <div>${esc(t(`statusBlurb_${snapshot.overall}`))}</div>
    </div>
    <div class="svc-list">${rows}</div>
    <p class="hint">${esc(t('statusFootnote'))}</p>`;

  openSheet({ title: t('statusTitle'), subtitle: t('statusSubtitle'), body, compact: true });
}
