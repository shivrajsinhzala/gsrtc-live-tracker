/**
 * Dedicated Conductor Contact Finder Sheet.
 *
 * Allows commuters to look up live crew contact (conductor phone number, depot,
 * division, service class, and trip assignment) for any Gujarat ST bus plate.
 */

import { api } from './api.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { $, esc, openSheet, toast, clean, normalisePlate, formatPlateInput, emptyState, skeletons } from './ui.js';
import * as store from './store.js';
import * as clarity from './clarity.js';
import * as helpline from './helpline.js';

export function open(initialPlate = '', preloadedData = null) {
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

  openSheet({
    title: t('conductorFinderTitle'),
    subtitle: t('conductorFinderHint'),
    body,
    compact: true,
  });

  const input = $('#conductor-plate-input', body);
  const searchBtn = $('.conductor-search-btn', body);
  const resultsEl = $('#conductor-results', body);

  const renderCard = (data, plate) => {
    if (!data?.conductorMobile) {
      resultsEl.innerHTML = emptyState({
        glyph: 'phone',
        title: t('conductorNotFound'),
        body: t('conductorNotFoundB'),
        action: { act: 'open-depot-help', icon: 'phone', label: t('helplineDir') },
      });
      $('[data-act="open-depot-help"]', resultsEl)?.addEventListener('click', () => {
        helpline.open();
      });
      return;
    }

    const phone = clean(data.conductorMobile);
    const depot = clean(data.depot);
    const division = clean(data.division);
    const cls = clean(data.serviceClass);
    const startPlace = clean(data.startPlace);
    const endPlace = clean(data.endPlace);
    const tripCode = clean(data.tripCode);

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

        ${(depot || cls || startPlace) ? `
          <div class="conductor-meta-list">
            ${depot ? `<div class="kv"><span class="k">${esc(t('depot'))}</span><span class="v">${esc(depot)}${division ? ` (${esc(division)})` : ''}</span></div>` : ''}
            ${cls ? `<div class="kv"><span class="k">${esc(t('serviceType'))}</span><span class="v">${esc(cls)}</span></div>` : ''}
            ${(startPlace && endPlace) ? `<div class="kv"><span class="k">${esc(t('route'))}</span><span class="v">${esc(startPlace)} → ${esc(endPlace)}</span></div>` : ''}
            ${tripCode ? `<div class="kv"><span class="k">Trip Code</span><span class="v num">${esc(tripCode)}</span></div>` : ''}
          </div>
        ` : ''}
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
      // Lock container height and fade content so switching buses never causes layout jerk
      resultsEl.style.minHeight = `${Math.max(260, resultsEl.offsetHeight)}px`;
      resultsEl.classList.add('loading-fade');
    } else {
      // First search on empty sheet: maintain stable height with skeletons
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
      renderCard(data, plate);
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

  if (preloadedData?.conductorMobile) {
    renderCard(preloadedData, initialPlate);
    updateActiveChip(initialPlate);
  } else if (initialPlate) {
    doSearch(initialPlate);
  } else {
    setTimeout(() => input?.focus(), 150);
  }
}
