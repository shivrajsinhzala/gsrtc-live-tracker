/* Services — the official GSRTC counter, kept apart from Settings.
 *
 * These lived at the bottom of Settings, below every preference, which is the wrong shape for
 * them twice over: nobody opens Settings to renew a bus pass, and a rider looking for a depot
 * phone number had to scroll past theme and refresh-interval controls to find it. They are
 * destinations, not preferences, so they get a tab.
 *
 * Two kinds of thing, and the split is deliberate. The helpline directory is ours and opens
 * inside the app; everything under "GSRTC Services" hands off to the operator's own website,
 * which is stated once at the top rather than repeated on thirteen rows.
 */

import { icon } from './icons.js';
import { t } from './i18n.js';
import { $, esc } from './ui.js';
import * as helpline from './helpline.js';
import * as conductorFinder from './conductor-finder.js';
import * as clarity from './clarity.js';

export function init() {
  // Guarded for the same reason as the header's install button: this whole screen is new in
  // this release, so a returning rider's first load has the previous shell's markup and none
  // of these elements. init() runs for every screen inside boot(), so an unguarded throw here
  // would take the entire app down for that one load.
  $('#services-body')?.addEventListener('click', onClick);
  render();
}

export function onShow() { render(); }

/** Repainted on a language change, like every other screen that renders from `t()`. */
export function relabel() { render(); }

function render() {
  const body = $('#services-body');
  if (!body) return;
  body.innerHTML = `
<h2 class="sec-title">${esc(t('officialHelplines'))}</h2>
<div class="helpline-hero-grid">
  <div class="helpline-hero-card">
    <span class="hh-glyph">${icon('phone')}</span>
    <div class="hh-body">
      <strong class="hh-title">${esc(t('tollFree'))}</strong>
      <div class="hh-meta">
        <span class="hh-num num">1800 233 666666</span>
        <span class="hh-dot" aria-hidden="true">·</span>
        <span class="hh-sub">${esc(t('tollFreeSubtitle'))}</span>
      </div>
    </div>
    <a href="tel:1800233666666" class="btn sm" aria-label="${esc(t('callAction'))} 1800 233 666666">
      ${icon('phone', 'i i-xs')} <span>${esc(t('callAction'))}</span>
    </a>
  </div>
  <div class="helpline-hero-card">
    <span class="hh-glyph accent">${icon('ticket')}</span>
    <div class="hh-body">
      <strong class="hh-title">${esc(t('refundStatus'))}</strong>
      <div class="hh-meta">
        <span class="hh-num num">079-22835000</span>
        <span class="hh-dot" aria-hidden="true">·</span>
        <span class="hh-sub">${esc(t('refundDeskSubtitle'))}</span>
      </div>
    </div>
    <a href="tel:07922835000" class="btn sm ghost" aria-label="${esc(t('callAction'))} 079-22835000">
      ${icon('phone', 'i i-xs')} <span>${esc(t('callAction'))}</span>
    </a>
  </div>
</div>

<h2 class="sec-title">${esc(t('depotDirectory'))}</h2>
<div class="list">
  <button class="list-row" data-act="conductor-finder">
    <span class="row-glyph">${icon('phone')}</span>
    <span class="lbl">${esc(t('conductorFinder'))}
      <span class="hint">${esc(t('conductorFinderHint'))}</span></span>
    <span class="row-tail">${icon('right')}</span>
  </button>
  <button class="list-row" data-act="helpline">
    <span class="row-glyph">${icon('signpost')}</span>
    <span class="lbl">${esc(t('helplineDir'))}
      <span class="hint">${esc(t('helplineDirHint'))}</span></span>
    <span class="row-tail">${icon('right')}</span>
  </button>
</div>

<h2 class="sec-title">${esc(t('gsrtcServices'))}</h2>
<div class="note">${icon('external', 'i i-sm')}<div>${esc(t('gsrtcServicesHint'))}</div></div>
<div class="list">
  <a class="list-row list-row-highlight" href="https://gsrtc.in/site/" target="_blank" rel="noopener">
    <span class="row-glyph">${icon('ticket')}</span>
    <span class="lbl"><strong>${esc(t('bookTicket'))}</strong>
      <span class="hint">${esc(t('bookTicketHint'))}</span></span>
    <span class="row-tail">${icon('external')}</span>
  </a>
  <a class="list-row" href="https://www.gsrtc.in/OPRSOnline/prePrintTicket.do" target="_blank" rel="noopener">
    <span class="row-glyph">${icon('ticket')}</span>
    <span class="lbl">${esc(t('printTicket'))}</span>
    <span class="row-tail">${icon('external')}</span>
  </a>
  <a class="list-row" href="https://gsrtc.in/OPRSOnline/prePonePostPoneTicket.do" target="_blank" rel="noopener">
    <span class="row-glyph">${icon('calendar')}</span>
    <span class="lbl">${esc(t('rescheduleJourney'))}</span>
    <span class="row-tail">${icon('external')}</span>
  </a>
  <a class="list-row" href="https://www.gsrtc.in/OPRSOnline/preTicketCancellation.do?hiddenAction=TicketCancel&flag=C" target="_blank" rel="noopener">
    <span class="row-glyph">${icon('x')}</span>
    <span class="lbl">${esc(t('cancelTicket'))}</span>
    <span class="row-tail">${icon('external')}</span>
  </a>
  <a class="list-row" href="https://www.gsrtc.in/OPRSOnline/preWaitingListTicketStatus.do" target="_blank" rel="noopener">
    <span class="row-glyph">${icon('users')}</span>
    <span class="lbl">${esc(t('waitingListStatus'))}</span>
    <span class="row-tail">${icon('external')}</span>
  </a>
  <a class="list-row" href="https://www.gsrtc.in/OPRSPass/preOnlinePassengerNewBusPassSystem.do?hiddenAction=PassengerNewBussPass" target="_blank" rel="noopener">
    <span class="row-glyph">${icon('ticket')}</span>
    <span class="lbl">${esc(t('newBusPass'))}</span>
    <span class="row-tail">${icon('external')}</span>
  </a>
  <a class="list-row" href="https://www.gsrtc.in/OPRSPass/preOnlinePassengerNewBusPassSystem.do?hiddenAction=PassengerRenewalBussPass" target="_blank" rel="noopener">
    <span class="row-glyph">${icon('refresh')}</span>
    <span class="lbl">${esc(t('renewBusPass'))}</span>
    <span class="row-tail">${icon('external')}</span>
  </a>
  <a class="list-row" href="https://www.gsrtc.in/OPRSPass/preOnlinePassengerNewBusPassSystem.do?hiddenAction=PassengerApplicationStatus" target="_blank" rel="noopener">
    <span class="row-glyph">${icon('search')}</span>
    <span class="lbl">${esc(t('passStatus'))}</span>
    <span class="row-tail">${icon('external')}</span>
  </a>
  <a class="list-row" href="https://gsrtc.in/GSRTCPhonepe/preGatewayTransactionStatus.do" target="_blank" rel="noopener">
    <span class="row-glyph">${icon('clock')}</span>
    <span class="lbl">${esc(t('refundStatus'))}</span>
    <span class="row-tail">${icon('external')}</span>
  </a>
  <a class="list-row" href="https://yatradham.gujarat.gov.in/Booking" target="_blank" rel="noopener">
    <span class="row-glyph">${icon('signpost')}</span>
    <span class="lbl">${esc(t('shravanTirth'))}</span>
    <span class="row-tail">${icon('external')}</span>
  </a>
  <a class="list-row" href="https://gsrtc.in/OPRSOnline/preGsrtcWalletAccount.do" target="_blank" rel="noopener">
    <span class="row-glyph">${icon('shield')}</span>
    <span class="lbl">${esc(t('walletAccount'))}</span>
    <span class="row-tail">${icon('external')}</span>
  </a>
  <a class="list-row" href="https://gsrtc.in/OPRSOnline/preGsrtcWalletAccountSummary.do" target="_blank" rel="noopener">
    <span class="row-glyph">${icon('copy')}</span>
    <span class="lbl">${esc(t('walletPassbook'))}</span>
    <span class="row-tail">${icon('external')}</span>
  </a>
  <a class="list-row" href="https://gsrtc.in/" target="_blank" rel="noopener">
    <span class="row-glyph">${icon('info')}</span>
    <span class="lbl">${esc(t('pravasiHelpdesk'))}</span>
    <span class="row-tail">${icon('external')}</span>
  </a>
  <a class="list-row" href="https://feedback.gsrtc.org/" target="_blank" rel="noopener">
    <span class="row-glyph">${icon('star')}</span>
    <span class="lbl">${esc(t('feedback'))}</span>
    <span class="row-tail">${icon('external')}</span>
  </a>
</div>

<h2 class="sec-title">${esc(t('sisterTools'))}</h2>
<div class="list">
  <a class="list-row" href="https://gsrtc.shivrajsinh.in/" target="_blank" rel="noopener">
    <span class="row-glyph">${icon('compass')}</span>
    <span class="lbl">${esc(t('gsrtcGuidesTitle'))}
      <span class="hint">${esc(t('gsrtcGuidesHint'))}</span></span>
    <span class="row-tail">${icon('external')}</span>
  </a>
  <a class="list-row" href="https://bijli.shivrajsinh.in/calculator/ugvcl-electricity-bill-calculator" target="_blank" rel="noopener">
    <span class="row-glyph">${icon('zap')}</span>
    <span class="lbl">${esc(t('bijliMeterTitle'))}
      <span class="hint">${esc(t('bijliMeterHint'))}</span></span>
    <span class="row-tail">${icon('external')}</span>
  </a>
</div>
`;
}

function onClick(e) {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'conductor-finder') {
    clarity.event(clarity.SmartEvents.SERVICES_OPEN_CONDUCTOR);
    conductorFinder.open();
    return;
  }
  if (act === 'helpline') {
    clarity.event(clarity.SmartEvents.SERVICES_OPEN_HELPLINE);
    helpline.open();
    return;
  }
  const link = e.target.closest('a[href]');
  if (link) {
    if (link.classList.contains('list-row-highlight')) {
      clarity.event(clarity.SmartEvents.SERVICES_BOOK_TICKET);
    } else {
      clarity.event(clarity.SmartEvents.SERVICES_EXTERNAL_LINK);
    }
  }
}
