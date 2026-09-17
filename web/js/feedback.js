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
import * as clarity from './clarity.js';
import { $, esc, openSheet, closeSheet, isSheetOpen, toast } from './ui.js';

const KINDS = ['suggestion', 'bug', 'feature', 'praise'];
const MAX = 1000;

let rating = 0;
let kind = 'suggestion';
let screenshot = null;

/** Compresses user screenshot via canvas to a lightweight JPEG to preserve user bandwidth. */
function compressImage(file, maxDimension = 1200, quality = 0.75) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Failed to parse image'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * The version stamp the app was loaded with, so a report can be tied to a build.
 * One definition, in stats.js — this file had its own copy that still looked for the old
 * `js/app.js` entry point and so stamped every report with ''.
 */
const appVersion = () => stats.appVersion();

/** How long a nudge rating is held before sending, so a mis-tap can be taken back. */
const RATE_UNDO_MS = 6000;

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
    <div class="fb-block fb-screenshot-block">
      <input type="file" id="fb-file-input" accept="image/*" style="display:none">
      <div id="fb-screenshot-preview" class="fb-screenshot-preview" style="${screenshot ? '' : 'display:none'}">
        <img id="fb-preview-img" src="${screenshot ? esc(screenshot) : ''}" alt="Screenshot preview" class="fb-thumb">
        <div class="fb-preview-info">
          <span class="fb-preview-label">${esc(t('fbScreenshotAttached'))}</span>
          <button type="button" class="fb-remove-screenshot" id="fb-remove-screenshot">
            ${icon('x', 'i')} <span>${esc(t('fbRemoveScreenshot'))}</span>
          </button>
        </div>
      </div>
      <button type="button" class="fb-attach-btn" id="fb-attach-btn" style="${screenshot ? 'display:none' : ''}">
        ${icon('camera', 'i')} <span>${esc(t('fbAttachScreenshot'))}</span>
      </button>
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

  const fileInput = body.querySelector('#fb-file-input');
  const attachBtn = body.querySelector('#fb-attach-btn');
  const previewDiv = body.querySelector('#fb-screenshot-preview');
  const previewImg = body.querySelector('#fb-preview-img');
  const removeBtn = body.querySelector('#fb-remove-screenshot');

  attachBtn.addEventListener('click', () => fileInput.click());

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      attachBtn.textContent = t('loading');
      screenshot = await compressImage(file);
      previewImg.src = screenshot;
      previewDiv.style.display = 'flex';
      attachBtn.style.display = 'none';
    } catch {
      toast(t('errGeneric'), 'alert');
    } finally {
      attachBtn.innerHTML = `${icon('camera', 'i')} <span>${esc(t('fbAttachScreenshot'))}</span>`;
    }
  });

  removeBtn.addEventListener('click', () => {
    screenshot = null;
    fileInput.value = '';
    previewImg.src = '';
    previewDiv.style.display = 'none';
    attachBtn.style.display = 'inline-flex';
  });

  body.querySelector('#fb-message').addEventListener('input', (e) => {
    body.querySelector('#fb-count').textContent = String(e.target.value.length);
  });

  return body;
}

async function submit(body) {
  const btn = body.querySelector('#fb-send');
  const message = body.querySelector('#fb-message').value.trim();
  if (!rating && !message && !screenshot) return toast(t('fbEmpty'), 'info');

  btn.disabled = true;
  btn.textContent = t('fbSending');
  try {
    const res = await api.feedback({
      kind,
      rating: rating || null,
      message,
      screenshot: screenshot || null,
      appVersion: appVersion(),
      screen: location.hash.slice(1) || 'home',
      device: stats.deviceId(),
      // `reporter` is the key reporterFor() reads; it is the local random id crowd reports
      // already use, and only ever gates the per-minute limit.
      reporter: store.reporterId(),
    });
    stats.track('act:feedback-sent');
    clarity.event(clarity.SmartEvents.FEEDBACK_SUBMITTED);
    closeSheet();
    // "counted: false" is the rate limiter, not a failure — say the honest thing rather than
    // claiming a submission that was not stored.
    toast(res?.counted === false ? t('fbAlready') : t('fbThanks'), 'check');
    rating = 0;
    kind = 'suggestion';
    screenshot = null;
  } catch {
    btn.disabled = false;
    btn.textContent = t('fbSend');
    toast(t('fbFailed'), 'alert');
  }
}

export function open() {
  screenshot = null;
  stats.track('act:feedback-open');
  clarity.event(clarity.SmartEvents.FEEDBACK_OPEN);
  openSheet({ title: t('fbTitle'), subtitle: t('fbSubtitle'), body: render() });
}

/**
 * The rating card at the top of Settings.
 *
 * First thing on the screen, and prominent, for two reasons. Ratings are the main way a
 * commuter finds this app, so asking has to be visible rather than buried under the theme
 * switch — and the same figure is published as schema.org AggregateRating for search results,
 * which search engines only accept when the marked-up content is genuinely visible to the
 * people reading the page. A rating that lives only in a meta tag is the thing that earns a
 * manual action.
 *
 * With no ratings yet it becomes the ask rather than disappearing: an empty state that invites
 * the first rating is worth more here than a blank space.
 */
let ratingCache = null;
let ratingFetchedAt = 0;

function starRow(average) {
  const filled = Math.round(average);
  return `<div class="fbc-stars" aria-hidden="true">${
    [1, 2, 3, 4, 5].map((n) => `<span class="fbc-star${n <= filled ? ' on' : ''}">${
      icon('star', 'i')}</span>`).join('')}</div>`;
}

export async function paintRating() {
  const el = $('#settings-rating');
  if (!el) return;

  // Cached, because settings.render() runs more than once — again when api.health() resolves,
  // and again on beforeinstallprompt — and each rebuilds the innerHTML this card lives in.
  // Repainting from a cached value is what makes it survive those.
  if (Date.now() - ratingFetchedAt > 300_000) {
    try {
      ratingCache = await api.ratings();
    } catch {
      ratingCache = null;
    } finally {
      ratingFetchedAt = Date.now();
    }
  }

  // The element may have been replaced by a re-render while that request was in flight.
  const target = $('#settings-rating');
  if (!target) return;

  const r = ratingCache;
  const rated = Boolean(r?.average);
  el.className = `fb-card${rated ? ' rated' : ''}`;
  el.innerHTML = rated
    ? `<div class="fbc-score">
         <span class="fbc-num num">${esc(String(r.average))}</span>
         <span class="fbc-of">${esc(t('fbCardRated'))}</span>
       </div>
       ${starRow(r.average)}
       <div class="fbc-sub">${esc(t('fbCardRatedSub', { n: r.count }))}</div>
       <button class="btn ghost block" data-act="feedback">${esc(t('fbCardCtaRated'))}</button>`
    : `<div class="fbc-empty-mark">${icon('star', 'i')}</div>
       <div class="fbc-title">${esc(t('fbCardEmptyT'))}</div>
       <div class="fbc-sub">${esc(t('fbCardEmptyB'))}</div>
       <button class="btn block" data-act="feedback">${esc(t('fbCardCta'))}</button>`;
}

/* ------------------------------------------------------------------ the nudge */

/** Days of use before asking. Three separate days is a habit; one is a visit. */
const REGULAR_DAYS = 3;
/** How long after the app opens, so the ask never lands on someone mid-lookup. */
const NUDGE_DELAY_MS = 45_000;
/** If they said "not now", leave them alone for this long. */
const ASK_AGAIN_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * Asks a regular for a rating, once.
 *
 * Everything here is a reason NOT to show it. A first-time rider is the worst person to ask —
 * they have no opinion yet and the interruption is all cost — so the gate is three distinct
 * days of use, not three launches: checking a bus three times while waiting at a stop is one
 * journey, not three visits. Beyond that it waits for a quiet moment (nothing else modal
 * open, not mid-typing, not on Settings where the card already asks), and it never asks twice
 * — a dismissal is remembered for ninety days and a rating ends it for good.
 */
export function maybeNudge() {
  const seen = store.ratePrompt.get();
  if (seen.done) return;
  if (seen.askedAt && Date.now() - seen.askedAt < ASK_AGAIN_MS) return;
  if (store.usage.distinctDays() < REGULAR_DAYS) return;

  setTimeout(function tryShow() {
    // A quiet moment, or wait for one. The walkthrough, the permission primer, the install
    // banner and the trip sheet all have a better claim on the screen than this does.
    const busy = isSheetOpen()
      || document.body.classList.contains('tour-open')
      || ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)
      || (location.hash.slice(1) || 'home') === 'settings';
    if (busy) return setTimeout(tryShow, 15_000);
    show();
  }, NUDGE_DELAY_MS);
}

function show() {
  store.ratePrompt.markAsked();
  stats.track('act:rate-nudge-shown');
  clarity.event(clarity.SmartEvents.RATE_NUDGE_SHOWN);

  const body = document.createElement('div');
  body.className = 'flow sheet-pad fb-nudge';
  body.innerHTML = `
    <p class="fb-nudge-lead">${esc(t('fbNudgeBody'))}</p>
    ${stars(0)}
    <button class="btn ghost block" id="fb-nudge-later">${esc(t('fbNudgeLater'))}</button>`;

  body.addEventListener('click', async (e) => {
    if (e.target.closest('#fb-nudge-later')) {
      stats.track('act:rate-nudge-later');
      clarity.event(clarity.SmartEvents.RATE_NUDGE_LATER);
      return closeSheet();
    }
    const star = e.target.closest('[data-star]');
    if (!star) return;

    // The tap IS the rating — a nudge that only opens another form loses most of the people
    // who were willing. Anything they want to add comes after, on a screen they chose.
    const n = Number(star.dataset.star);
    body.querySelectorAll('.fb-star').forEach((b, i) => b.classList.toggle('on', i < n));

    /*
     * The tap still is the rating — but it is now held for a few seconds first.
     *
     * Five 44px targets in a row, submitted on touch with no confirm and no way back, means a
     * stray thumb is a permanent verdict: the score is published as part of an average other
     * riders read, and the rater has no route to correcting it. Rather than adding the
     * confirmation step this nudge deliberately avoids, the send simply waits, and the toast
     * that would have said "thanks" offers the way out instead. Undo re-opens the nudge rather
     * than swallowing the intent to rate.
     */
    let undone = false;
    const send = async () => {
      if (undone) return;
      store.ratePrompt.markDone();
      try {
        await api.feedback({
          kind: 'praise', rating: n, message: '',
          appVersion: appVersion(), screen: location.hash.slice(1) || 'home',
          device: stats.deviceId(), reporter: store.reporterId(),
        });
        stats.track('act:rate-nudge-rated');
        clarity.event(clarity.SmartEvents.RATE_NUDGE_RATED);
      } catch { /* the rating is a nicety; never bother them about it failing */ }
    };
    const timer = setTimeout(send, RATE_UNDO_MS);

    setTimeout(() => {
      closeSheet();
      toast(t('fbThanks'), 'check', {
        label: t('undoReport'),
        ms: RATE_UNDO_MS,
        onAction: () => {
          undone = true;
          clearTimeout(timer);
          stats.track('act:rate-nudge-undone');
          show();
        },
      });
    }, 260);
  });

  openSheet({ title: t('fbNudgeTitle'), body, compact: true });
}
