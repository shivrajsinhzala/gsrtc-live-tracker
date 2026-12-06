/**
 * Dedicated Conductor Contact Finder Sheet (Gated Reveal Flow).
 *
 * Phone numbers are never returned or shown directly on initial lookup. Commuters check bus
 * crew availability (masked), optionally try the Depot Helpline first, request a timed server
 * verification challenge (4s wait + SHA-256 PoW + math check), and only then receive the single-
 * session conductor phone number inside this sheet.
 */

import { api } from './api.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { $, esc, openSheet, toast, clean, normalisePlate, formatPlateInput, emptyState, skeletons } from './ui.js';
import * as store from './store.js';
import * as clarity from './clarity.js';
import * as helpline from './helpline.js';

const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/** Pure-JS UTF-8 SHA-256 hex digest (used for PoW so non-HTTPS local tests work too). */
export function sha256Hex(str) {
  const bytes = new TextEncoder().encode(str);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((x) => x.toString(16).padStart(8, '0')).join('');
}

export function solvePow(token, prefix = '000') {
  if (!prefix) return '0';
  for (let i = 0; i < 2_000_000; i += 1) {
    const nonce = i.toString(36);
    if (sha256Hex(`${token}:${nonce}`).startsWith(prefix)) return nonce;
  }
  return '0';
}

function metaBlock(data) {
  const depot = clean(data?.depot);
  const division = clean(data?.division);
  const cls = clean(data?.serviceClass);
  const startPlace = clean(data?.startPlace);
  const endPlace = clean(data?.endPlace);
  const tripCode = clean(data?.tripCode);
  if (!depot && !cls && !startPlace && !tripCode) return '';
  return `
    <div class="conductor-meta-list">
      ${depot ? `<div class="kv"><span class="k">${esc(t('depot'))}</span><span class="v">${esc(depot)}${division ? ` (${esc(division)})` : ''}</span></div>` : ''}
      ${cls ? `<div class="kv"><span class="k">${esc(t('serviceType'))}</span><span class="v">${esc(cls)}</span></div>` : ''}
      ${(startPlace && endPlace) ? `<div class="kv"><span class="k">${esc(t('route'))}</span><span class="v">${esc(startPlace)} → ${esc(endPlace)}</span></div>` : ''}
      ${tripCode ? `<div class="kv"><span class="k">Trip Code</span><span class="v num">${esc(tripCode)}</span></div>` : ''}
    </div>
  `;
}

export function open(initialPlate = '') {
  const body = document.createElement('div');
  body.className = 'flow pad-3 conductor-finder-body';

  const recentPlates = (store.recents?.plates?.() || [])
    .map((r) => (typeof r === 'string' ? r : r?.plate))
    .filter((p) => typeof p === 'string' && p.length > 0);
  const savedPlates = (store.buses?.list?.() || [])
    .map((b) => (typeof b === 'string' ? b : b?.plate))
    .filter((p) => typeof p === 'string' && p.length > 0);
  const recents = [...new Set([...recentPlates, ...savedPlates])].slice(0, 5);

  body.innerHTML = `
    <div class="conductor-search-box">
      <div class="row">
        <div class="field grow">
          <span class="lead">${icon('bus', 'i i-sm')}</span>
          <input id="conductor-plate-input" class="input plate" type="text"
                 placeholder="GJ-18-Z-1028"
                 value="${esc(initialPlate)}"
                 autocomplete="off" autocapitalize="characters" spellcheck="false"
                 aria-label="${esc(t('conductorFinderPrompt'))}" />
        </div>
        <button class="btn conductor-search-btn" type="button">
          ${icon('search', 'i i-sm')} <span>${esc(t('searchConductor'))}</span>
        </button>
      </div>
    </div>

    ${recents.length ? `
      <div class="conductor-recents">
        <span class="fine">${esc(t('recentBuses'))}:</span>
        <div class="chips-row">
          ${recents.map((p) => `<button class="chip conductor-chip num" type="button" data-plate="${esc(p)}">${icon('bus', 'i i-xs')}<span>${esc(p)}</span></button>`).join('')}
        </div>
      </div>
    ` : ''}

    <div id="conductor-results" class="conductor-results"></div>
  `;

  let waitTimer = null;
  const clearTimer = () => {
    if (waitTimer) {
      clearInterval(waitTimer);
      waitTimer = null;
    }
  };

  openSheet({
    title: t('conductorFinderTitle'),
    subtitle: t('conductorFinderHint'),
    body,
    compact: true,
    onClose: clearTimer,
  });

  const input = $('#conductor-plate-input', body);
  const searchBtn = $('.conductor-search-btn', body);
  const resultsEl = $('#conductor-results', body);

  const renderRevealedCard = (data, plate) => {
    clearTimer();
    const phone = clean(data?.conductorMobile);
    if (!phone) return renderMaskedCard(data, plate);

    resultsEl.innerHTML = `
      <div class="card conductor-result-card">
        <div class="conductor-head">
          <span class="conductor-badge">${icon('phone', 'i i-xs')} ${esc(t('conductorAssigned'))}</span>
          <span class="conductor-plate num">${esc(data.plateFormatted || plate)}</span>
        </div>

        <div class="conductor-phone-display">
          <a href="tel:${esc(phone)}" class="conductor-phone-link num">${esc(phone)}</a>
        </div>

        <div class="conductor-actions">
          <a href="tel:${esc(phone)}" class="btn conductor-call-btn" role="button">
            ${icon('phone', 'i i-sm')} <span>${esc(t('callConductor'))}</span>
          </a>
          <button class="btn ghost conductor-copy-btn" type="button" data-phone="${esc(phone)}">
            ${icon('copy', 'i i-sm')} <span>${esc(t('copyPhone'))}</span>
          </button>
        </div>

        ${metaBlock(data)}
      </div>
    `;

    $('.conductor-copy-btn', resultsEl)?.addEventListener('click', (e) => {
      const p = e.currentTarget?.dataset?.phone || phone;
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(p).then(() => {
          toast(t('phoneCopied'), 'check');
        }).catch(() => {});
      } else {
        toast(p, 'phone');
      }
    });
  };

  const renderChallengeStep = async (baseData, plate, searchId) => {
    clearTimer();
    const wrap = $('.conductor-verify-slot', resultsEl);
    if (!wrap) return;
    wrap.innerHTML = `<div class="conductor-verify-box"><span class="fine">${esc(t('conductorPreparing'))}</span></div>`;

    try {
      const res = await api.conductorChallenge({ plate });
      if (searchId !== activeSearchId || !document.body.contains(wrap)) return;
      if (!res?.available || !res?.challenge) {
        renderNotFound();
        return;
      }

      const ch = res.challenge;
      const powNonce = solvePow(ch.token, ch.powPrefix || '');
      const unlockAt = Date.now() + Number(ch.minWaitMs || 4000);

      wrap.innerHTML = `
        <div class="conductor-verify-box">
          <div class="conductor-timer" id="conductor-wait-msg"></div>
          <label class="conductor-prompt" for="conductor-verify-answer">
            ${esc(t('conductorVerifyPrompt', { q: ch.prompt }))}
          </label>
          <div class="row conductor-verify-row">
            <input id="conductor-verify-answer" class="input num" type="text" inputmode="numeric"
                   pattern="[0-9]*" autocomplete="off" placeholder="${esc(t('conductorAnswerPlaceholder'))}" />
            <button id="conductor-reveal-btn" class="btn conductor-unlock-btn" type="button" disabled>
              ${icon('eye', 'i i-sm')} <span>${esc(t('conductorRevealBtn'))}</span>
            </button>
          </div>
          <div id="conductor-verify-err" class="conductor-error-note" hidden></div>
        </div>
      `;

      const waitMsg = $('#conductor-wait-msg', wrap);
      const ansInput = $('#conductor-verify-answer', wrap);
      const revealBtn = $('#conductor-reveal-btn', wrap);
      const errEl = $('#conductor-verify-err', wrap);

      const syncState = () => {
        const remMs = unlockAt - Date.now();
        const readyTime = remMs <= 0;
        const hasAns = /^\d{1,3}$/.test(String(ansInput?.value || '').trim());
        if (waitMsg) {
          if (readyTime) {
            waitMsg.hidden = true;
          } else {
            waitMsg.hidden = false;
            waitMsg.textContent = t('conductorWaitLabel', { s: Math.ceil(remMs / 1000) });
          }
        }
        if (revealBtn) revealBtn.disabled = !readyTime || !hasAns;
      };

      syncState();
      waitTimer = setInterval(() => {
        if (!document.body.contains(wrap)) {
          clearTimer();
          return;
        }
        syncState();
        if (Date.now() >= unlockAt) clearTimer();
      }, 250);

      ansInput?.addEventListener('input', syncState);
      setTimeout(() => ansInput?.focus(), 60);

      const submitReveal = async () => {
        if (!ansInput || !revealBtn || revealBtn.disabled) return;
        revealBtn.disabled = true;
        if (errEl) errEl.hidden = true;
        try {
          const revealed = await api.conductorReveal({
            plate,
            token: ch.token,
            answer: String(ansInput.value || '').trim(),
            powNonce,
          });
          if (searchId !== activeSearchId) return;
          clarity.event?.('conductor_revealed');
          renderRevealedCard(revealed, plate);
        } catch (err) {
          if (!document.body.contains(wrap)) return;
          const code = err?.body?.code;
          if (code === 'too_fast') {
            if (errEl) {
              errEl.textContent = err.message;
              errEl.hidden = false;
            }
            syncState();
            return;
          }
          if (errEl) {
            errEl.textContent = err?.message || t('errNetwork');
            errEl.hidden = false;
          }
          if (code === 'wrong_answer' || code === 'expired' || code === 'replayed' || code === 'bad_pow') {
            wrap.insertAdjacentHTML('beforeend', `
              <button class="btn ghost sm" type="button" data-act="retry-conductor-check">${esc(t('conductorNewCheck'))}</button>
            `);
            $('[data-act="retry-conductor-check"]', wrap)?.addEventListener('click', () => {
              renderChallengeStep(baseData, plate, searchId);
            });
          }
        }
      };

      revealBtn?.addEventListener('click', submitReveal);
      ansInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !revealBtn?.disabled) submitReveal();
      });
    } catch (err) {
      if (searchId !== activeSearchId || !document.body.contains(wrap)) return;
      wrap.innerHTML = `<div class="conductor-error-note">${esc(err?.message || t('errNetwork'))}</div>`;
    }
  };

  const renderNotFound = () => {
    clearTimer();
    resultsEl.innerHTML = emptyState({
      glyph: 'phone',
      title: t('conductorNotFound'),
      body: t('conductorNotFoundB'),
      action: { act: 'open-depot-help', icon: 'phone', label: t('helplineDir') },
    });
    $('[data-act="open-depot-help"]', resultsEl)?.addEventListener('click', () => {
      helpline.open();
    });
  };

  const renderMaskedCard = (data, plate, searchId = activeSearchId) => {
    clearTimer();
    if (!data?.available) {
      renderNotFound();
      return;
    }

    const masked = clean(data.maskedMobile) || '••••••••••';
    resultsEl.innerHTML = `
      <div class="card conductor-result-card">
        <div class="conductor-head">
          <span class="conductor-badge">${icon('shield', 'i i-xs')} ${esc(t('conductorProtected'))}</span>
          <span class="conductor-plate num">${esc(data.plateFormatted || plate)}</span>
        </div>

        <div class="conductor-masked-box">
          <div class="conductor-masked-num num">${esc(masked)}</div>
          <div class="fine">${esc(t('conductorHiddenHint', { masked }))}</div>
        </div>

        <p class="conductor-notice">${esc(t('conductorPrivacyNote'))}</p>

        <div class="conductor-verify-slot">
          <div class="conductor-actions">
            <button class="btn conductor-call-btn" type="button" data-act="start-conductor-verify">
              ${icon('shield', 'i i-sm')} <span>${esc(t('conductorUnlockBtn'))}</span>
            </button>
            <button class="btn ghost" type="button" data-act="open-depot-help">
              ${icon('phone', 'i i-sm')} <span>${esc(t('conductorUseHelpline'))}</span>
            </button>
          </div>
        </div>

        ${metaBlock(data)}
      </div>
    `;

    $('[data-act="open-depot-help"]', resultsEl)?.addEventListener('click', () => {
      helpline.open();
    });
    $('[data-act="start-conductor-verify"]', resultsEl)?.addEventListener('click', () => {
      renderChallengeStep(data, plate, searchId);
    });
  };

  let activeSearchId = 0;

  const updateActiveChip = (activePlate) => {
    const norm = normalisePlate(activePlate || '');
    body.querySelectorAll('.conductor-chip').forEach((c) => {
      const isMatch = !!norm && normalisePlate(c.dataset.plate || '') === norm;
      c.classList.toggle('on', isMatch);
      c.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
    });
  };

  const doSearch = async (plateQuery) => {
    clearTimer();
    const raw = String(plateQuery || input.value || '').trim();
    if (!raw) {
      input.focus();
      return;
    }
    const plate = normalisePlate(raw);
    input.value = plate;
    updateActiveChip(plate);

    const searchId = ++activeSearchId;
    clarity.event?.(clarity.SmartEvents?.TRACK_CONDUCTOR_LOOKUP || 'conductor_lookup');

    const hasExistingContent = resultsEl.children.length > 0;
    if (hasExistingContent) {
      resultsEl.style.minHeight = `${Math.max(260, resultsEl.offsetHeight)}px`;
      resultsEl.classList.add('loading-fade');
    } else {
      resultsEl.style.minHeight = '260px';
      resultsEl.innerHTML = `<div class="pad-3 flow" style="min-height:260px">${skeletons(3)}</div>`;
    }

    if (searchBtn) {
      searchBtn.disabled = true;
      searchBtn.classList.add('loading');
    }

    try {
      const data = await api.conductor({ plate });
      if (searchId !== activeSearchId) return;

      if (searchBtn) {
        searchBtn.disabled = false;
        searchBtn.classList.remove('loading');
      }
      resultsEl.classList.remove('loading-fade');
      renderMaskedCard(data, plate, searchId);
      requestAnimationFrame(() => {
        if (resultsEl) resultsEl.style.minHeight = '';
      });
    } catch {
      if (searchId !== activeSearchId) return;

      if (searchBtn) {
        searchBtn.disabled = false;
        searchBtn.classList.remove('loading');
      }
      resultsEl.classList.remove('loading-fade');
      resultsEl.innerHTML = emptyState({
        glyph: 'wifiOff',
        title: t('errNetwork'),
      });
      requestAnimationFrame(() => {
        if (resultsEl) resultsEl.style.minHeight = '';
      });
    }
  };

  searchBtn?.addEventListener('click', () => doSearch());
  input?.addEventListener('input', () => {
    input.value = formatPlateInput(input.value);
    updateActiveChip(input.value);
  });
  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') doSearch();
  });

  body.addEventListener('click', (e) => {
    const chip = e.target.closest('.conductor-chip');
    if (chip) {
      const p = chip.dataset.plate;
      if (p) {
        input.value = p;
        doSearch(p);
      }
    }
  });

  if (initialPlate) {
    doSearch(initialPlate);
  } else {
    setTimeout(() => input?.focus(), 150);
  }
}
