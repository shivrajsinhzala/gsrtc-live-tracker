/* The suggestion box.
 *
 * Anonymous by construction, and that is a design decision rather than a default: there is no
 * name field and no contact field. Asking for either would turn this into a personal record,
 * and the whole app is built so that it holds as little about a person as it can get away
 * with. The trade is real — a bug report with no way to ask a follow-up question is worth less
 * — and it is made deliberately.
 *
 * The message is the only free text this app stores anywhere. It is capped at the same 1000
 * characters the server enforces, so the limit a rider sees is the limit that applies, and it
 * is escaped everywhere it is later displayed.
 */

import { api } from './api.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import * as store from './store.js';
import * as stats from './stats.js';
import { $, esc, openSheet, closeSheet, toast } from './ui.js';

const KINDS = ['suggestion', 'bug', 'feature', 'praise'];
const MAX = 1000;

let rating = 0;
let kind = 'suggestion';

/** The version stamp app.js was loaded with, so a report can be tied to a build. */
function appVersion() {
  const src = document.querySelector('script[src*="js/app.js"]')?.getAttribute('src') || '';
  return new URLSearchParams(src.split('?')[1] || '').get('v') || '';
}

function stars(value) {
  return `<div class="fb-stars" role="radiogroup" aria-label="${esc(t('fbRateLabel'))}">${
    [1, 2, 3, 4, 5].map((n) => `
      <button type="button" class="fb-star${n <= value ? ' on' : ''}" data-star="${n}"
        role="radio" aria-checked="${n === value}"
        aria-label="${esc(t('fbStarsN', { n }))}">${icon('star', 'i')}</button>`).join('')}</div>`;
}

function render() {
  const body = document.createElement('div');
  body.className = 'flow sheet-pad fb-form';
  body.innerHTML = `
    <div class="fb-block">
      <div class="fb-legend">${esc(t('fbRateQ'))}</div>
      ${stars(rating)}
    </div>
    <div class="fb-block">
      <div class="fb-legend">${esc(t('fbKindQ'))}</div>
      <div class="chips no-bleed" role="group" id="fb-kinds">
        ${KINDS.map((k) => `<button type="button" class="chip${k === kind ? ' on' : ''}"
          data-kind="${k}">${esc(t(`fbKind_${k}`))}</button>`).join('')}
      </div>
    </div>
    <div class="fb-block">
      <label class="fb-legend" for="fb-message">${esc(t('fbMessageQ'))}</label>
      <textarea id="fb-message" class="input fb-textarea" rows="5" maxlength="${MAX}"
        placeholder="${esc(t('fbPlaceholder'))}"></textarea>
      <div class="fb-count"><span id="fb-count">0</span>/${MAX}</div>
    </div>
    <p class="hint">${esc(t('fbAnonNote'))}</p>
    <button class="btn block" id="fb-send">${esc(t('fbSend'))}</button>`;

  body.addEventListener('click', (e) => {
    const star = e.target.closest('[data-star]');
    if (star) {
      rating = Number(star.dataset.star);
      body.querySelectorAll('.fb-star').forEach((b, i) => {
        b.classList.toggle('on', i < rating);
        b.setAttribute('aria-checked', String(i + 1 === rating));
      });
      return;
    }
    const chip = e.target.closest('[data-kind]');
    if (chip) {
      kind = chip.dataset.kind;
      body.querySelectorAll('#fb-kinds .chip').forEach((c) =>
        c.classList.toggle('on', c.dataset.kind === kind));
      return;
    }
    if (e.target.closest('#fb-send')) submit(body);
  });

  body.querySelector('#fb-message').addEventListener('input', (e) => {
    body.querySelector('#fb-count').textContent = String(e.target.value.length);
  });

  return body;
}

async function submit(body) {
  const btn = body.querySelector('#fb-send');
  const message = body.querySelector('#fb-message').value.trim();
  if (!rating && !message) return toast(t('fbEmpty'), 'info');

  btn.disabled = true;
  btn.textContent = t('fbSending');
  try {
    const res = await api.feedback({
      kind,
      rating: rating || null,
      message,
      appVersion: appVersion(),
      screen: location.hash.slice(1) || 'home',
      device: stats.deviceId(),
      // `reporter` is the key reporterFor() reads; it is the local random id crowd reports
      // already use, and only ever gates the per-minute limit.
      reporter: store.reporterId(),
    });
    stats.track('act:feedback-sent');
    closeSheet();
    // "counted: false" is the rate limiter, not a failure — say the honest thing rather than
    // claiming a submission that was not stored.
    toast(res?.counted === false ? t('fbAlready') : t('fbThanks'), 'check');
    rating = 0;
    kind = 'suggestion';
  } catch {
    btn.disabled = false;
    btn.textContent = t('fbSend');
    toast(t('fbFailed'), 'alert');
  }
}

export function open() {
  stats.track('act:feedback-open');
  openSheet({ title: t('fbTitle'), subtitle: t('fbSubtitle'), body: render() });
}

/**
 * The live rating, rendered into Settings.
 *
 * It is shown because it is published: the same figure is marked up as schema.org
 * AggregateRating for search results, and Google requires that marked-up content be visible to
 * the people reading the page. A rating that only exists in a meta tag is the thing that earns
 * a manual action.
 */
let ratingCache = null;
let ratingFetchedAt = 0;

export async function paintRating() {
  const el = $('#settings-rating');
  if (!el) return;

  // Cached, because settings.render() runs more than once — again when api.health() resolves,
  // and again on beforeinstallprompt — and each one rebuilds the innerHTML this badge lives
  // in. Repainting from a cached value is what makes the badge survive those; fetching every
  // time would be three requests for a figure that moves once a day.
  if (Date.now() - ratingFetchedAt > 300_000) {
    try {
      ratingCache = await api.ratings();
      ratingFetchedAt = Date.now();
    } catch {
      ratingCache = null;
    }
    // The element may have been replaced by a re-render while that request was in flight.
    return paintRating();
  }

  const r = ratingCache;
  if (!r?.average) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `${icon('star', 'i i-sm')}<span class="num">${esc(String(r.average))}</span>
    <span class="fb-rating-count">${esc(t('fbRatingCount', { n: r.count }))}</span>`;
}
