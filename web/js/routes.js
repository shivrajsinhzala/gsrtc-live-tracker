/* Routes screen: every bus between two stations on a date, with the filters a commuter
   reaches for first — running now, service class, and how to order the list. */

import { api } from './api.js';
import { icon } from './icons.js';
import { t, localName, getLang, occupancyLabel } from './i18n.js';
import * as store from './store.js';
import { emit } from './events.js';
import * as stats from './stats.js';
import * as install from './install.js';
import * as routemap from './routemap.js';
import * as clarity from './clarity.js';
import { calcDestinationTime } from './insight.js';
import * as ads from './ads.js';
import {
  $, esc, clean, duration, timeToMinutes, untilDeparture, ymd,
  toast, autocomplete, emptyState, errorState, skeletons,
  openSheet, closeSheet,
} from './ui.js';

const PAGE_SIZE = 80;

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_GU = ['જાન્યુ', 'ફેબ્રુ', 'માર્ચ', 'એપ્રિલ', 'મે', 'જૂન', 'જુલાઈ', 'ઓગસ્ટ', 'સપ્ટે', 'ઓક્ટો', 'નવે', 'ડિસે'];
const FULL_MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const FULL_MONTHS_GU = ['જાન્યુઆરી', 'ફેબ્રુઆરી', 'માર્ચ', 'એપ્રિલ', 'મે', 'જૂન', 'જુલાઈ', 'ઓગસ્ટ', 'સપ્ટેમ્બર', 'ઓક્ટોબર', 'નવેમ્બર', 'ડિસેમ્બર'];
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_GU = ['રવિ', 'સોમ', 'મંગળ', 'બુધ', 'ગુરુ', 'શુક્ર', 'શનિ'];
const WEEKDAY_INITIALS_EN = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const WEEKDAY_INITIALS_GU = ['ર', 'સો', 'મં', 'બુ', 'ગુ', 'શુ', 'શ'];

const toGuDigits = (n) => {
  const guDigits = ['૦', '૧', '૨', '૩', '૪', '૫', '૬', '૭', '૮', '૯'];
  return String(n).replace(/\d/g, (d) => guDigits[+d]);
};

function formatDateLabel(isoDate) {
  if (!isoDate) isoDate = ymd();
  const parts = isoDate.split('-').map(Number);
  const y = parts[0];
  const m = parts[1];
  const d = parts[2];
  const dt = new Date(y, m - 1, d);
  const isGu = getLang() === 'gu';
  const todayStr = ymd();
  const tmrwStr = ymd(new Date(Date.now() + 86400000));
  const dayAfterStr = ymd(new Date(Date.now() + 172800000));

  const dayNum = isGu ? toGuDigits(d) : d;
  const monthName = isGu ? MONTHS_GU[m - 1] : MONTHS_EN[m - 1];
  const weekday = isGu ? WEEKDAYS_GU[dt.getDay()] : WEEKDAYS_EN[dt.getDay()];

  if (isoDate === todayStr) {
    return `${t('today')} · ${dayNum} ${monthName}`;
  }
  if (isoDate === tmrwStr) {
    return `${t('tomorrow')} · ${dayNum} ${monthName}`;
  }
  if (isoDate === dayAfterStr) {
    return `${t('dayAfterTomorrow')} · ${dayNum} ${monthName}`;
  }
  return `${weekday}, ${dayNum} ${monthName}`;
}

export function updateDateButtonDisplay() {
  const val = $('#date')?.value || ymd();
  const labelEl = $('#routes-date-label');
  const badgeEl = $('#routes-date-badge');
  // The day filter moved inside this button's sheet, so the button has to say when one is
  // active — otherwise results are being filtered by a control with nothing on screen to show
  // for it, which reads as missing buses.
  const dayLabel = { today: t('filterToday'), tomorrow: t('filterTomorrow'), daily: t('filterDaily') }[filter.day];
  if (labelEl) {
    labelEl.textContent = (dayLabel && dayCounts().hasMulti)
      ? `${formatDateLabel(val)} · ${dayLabel}`
      : formatDateLabel(val);
  }
  if (badgeEl) {
    const isAdv = val !== ymd();
    badgeEl.textContent = t('advanceBadge');
    badgeEl.style.display = isAdv ? 'inline-flex' : 'none';
  }
}

function openDatePickerSheet() {
  const todayYmd = ymd();
  const selectedYmd = $('#date')?.value || todayYmd;
  const tmrwYmd = ymd(new Date(Date.now() + 86400000));
  const dayAfterYmd = ymd(new Date(Date.now() + 172800000));

  const minDt = new Date();
  minDt.setHours(0, 0, 0, 0);
  const maxDt = new Date(minDt.getTime() + 30 * 86400000);
  maxDt.setHours(23, 59, 59, 999);

  const selParts = selectedYmd.split('-').map(Number);
  let viewYear = selParts[0];
  let viewMonth = selParts[1] - 1;

  const isGu = getLang() === 'gu';

  const container = document.createElement('div');
  container.className = 'custom-date-picker';

  function renderPicker() {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const monthTitle = isGu
      ? `${FULL_MONTHS_GU[viewMonth]} ${toGuDigits(viewYear)}`
      : `${FULL_MONTHS_EN[viewMonth]} ${viewYear}`;

    const prevMonthDate = new Date(viewYear, viewMonth, 0);
    const canPrev = prevMonthDate >= new Date(minDt.getFullYear(), minDt.getMonth(), 1);
    const nextMonthDate = new Date(viewYear, viewMonth + 1, 1);
    const canNext = nextMonthDate <= maxDt;

    const weekdayHeaders = (isGu ? WEEKDAY_INITIALS_GU : WEEKDAY_INITIALS_EN)
      .map((w) => `<span class="cdp-th">${esc(w)}</span>`).join('');

    let daysHtml = '';
    for (let i = 0; i < firstDay; i++) {
      daysHtml += '<span class="cdp-day cdp-empty"></span>';
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const cellDt = new Date(viewYear, viewMonth, day);
      cellDt.setHours(12, 0, 0, 0);
      const cellYmd = ymd(cellDt);
      const isPast = cellDt < minDt;
      const isTooFar = cellDt > maxDt;
      const isDisabled = isPast || isTooFar;
      const isTodayCell = cellYmd === todayYmd;
      const isSelectedCell = cellYmd === selectedYmd;

      const classes = ['cdp-day'];
      if (isDisabled) classes.push('cdp-disabled');
      if (isTodayCell) classes.push('cdp-today');
      if (isSelectedCell) classes.push('cdp-selected');

      const dayText = isGu ? toGuDigits(day) : day;
      daysHtml += `
        <button type="button" class="${classes.join(' ')}"
          data-ymd="${esc(cellYmd)}"
          ${isDisabled ? 'disabled' : ''}
          aria-label="${esc(cellYmd)}">
          <span class="cdp-num">${dayText}</span>
          ${isTodayCell && !isSelectedCell ? '<span class="cdp-today-dot"></span>' : ''}
        </button>`;
    }

    const isAdvanceSelected = selectedYmd !== todayYmd;

    // The day filter used to sit in the main chips bar. It belongs here: picking "tomorrow
    // only" is the same decision as picking a date, and it was one of the fifteen chips that
    // made that bar unreadable.
    const counts = dayCounts();
    const dayChip = (key, labelKey, glyph, n) => `
      <button type="button" class="chip${filter.day === key ? ' on' : ''}" data-day-filter="${key}">
        ${icon(glyph, 'i i-sm')}${esc(t(labelKey))} <span class="chip-count">${n}</span></button>`;
    const dayFilterHtml = counts.hasMulti ? `
      <div class="cdp-day-filter">
        ${dayChip('all', 'filterAllDays', 'route', results.length)}
        ${counts.today > 0 ? dayChip('today', 'filterToday', 'play', counts.today) : ''}
        ${counts.tomorrow > 0 ? dayChip('tomorrow', 'filterTomorrow', 'calendar', counts.tomorrow) : ''}
        ${counts.daily > 0 ? dayChip('daily', 'filterDaily', 'clock', counts.daily) : ''}
      </div>` : '';

    container.innerHTML = `
      <div class="cdp-quick-pills" role="radiogroup" aria-label="${esc(t('selectJourneyDate'))}">
        <button type="button" class="cdp-pill${selectedYmd === todayYmd ? ' on' : ''}" data-ymd="${esc(todayYmd)}" role="radio" aria-checked="${selectedYmd === todayYmd}">
          <span class="cdp-pill-text">${esc(t('today'))}</span>
        </button>
        <button type="button" class="cdp-pill${selectedYmd === tmrwYmd ? ' on' : ''}" data-ymd="${esc(tmrwYmd)}" role="radio" aria-checked="${selectedYmd === tmrwYmd}">
          <span class="cdp-pill-text">${esc(t('tomorrow'))}</span>
        </button>
        <button type="button" class="cdp-pill${selectedYmd === dayAfterYmd ? ' on' : ''}" data-ymd="${esc(dayAfterYmd)}" role="radio" aria-checked="${selectedYmd === dayAfterYmd}">
          <span class="cdp-pill-text">${esc(t('dayAfterTomorrow'))}</span>
        </button>
      </div>

      <div class="cdp-calendar">
        <div class="cdp-header">
          <button type="button" class="iconbtn sm ghost cdp-nav" data-nav="prev" ${!canPrev ? 'disabled' : ''} aria-label="${esc(t('prevMonth'))}">
            ${icon('left', 'i i-sm')}
          </button>
          <strong class="cdp-month-title">${esc(monthTitle)}</strong>
          <button type="button" class="iconbtn sm ghost cdp-nav" data-nav="next" ${!canNext ? 'disabled' : ''} aria-label="${esc(t('nextMonth'))}">
            ${icon('right', 'i i-sm')}
          </button>
        </div>
        <div class="cdp-weekdays">
          ${weekdayHeaders}
        </div>
        <div class="cdp-grid">
          ${daysHtml}
        </div>
      </div>

      ${dayFilterHtml}

      ${isAdvanceSelected ? `
        <div class="note cal-advance-notice">
          <span class="cal-notice-icon">${icon('info', 'i i-sm')}</span>
          <div class="cal-notice-body">
            <strong class="cal-notice-title">${esc(t('advanceNoticeTitle'))}</strong>
            <p class="cal-notice-text">${esc(t('advanceNoticeBody'))}</p>
          </div>
        </div>
      ` : ''}
    `;
  }

  renderPicker();

  container.addEventListener('click', (e) => {
    const navBtn = e.target.closest('[data-nav]');
    if (navBtn) {
      if (navBtn.dataset.nav === 'prev') {
        viewMonth -= 1;
        if (viewMonth < 0) { viewMonth = 11; viewYear -= 1; }
      } else {
        viewMonth += 1;
        if (viewMonth > 11) { viewMonth = 0; viewYear += 1; }
      }
      renderPicker();
      return;
    }

    const dayFilterBtn = e.target.closest('[data-day-filter]');
    if (dayFilterBtn) {
      filter.day = dayFilterBtn.dataset.dayFilter;
      renderFilters();
      if (results.length) renderResults();
      renderPicker();
      return;
    }

    const dayBtn = e.target.closest('[data-ymd]');
    if (dayBtn && !dayBtn.disabled) {
      const chosen = dayBtn.dataset.ymd;
      if (!chosen) return;
      if ($('#date')) $('#date').value = chosen;
      updateDateButtonDisplay();
      closeSheet();

      const from = $('#from')?.dataset.val;
      const to = $('#to')?.dataset.val;
      if (from && to) {
        search({ reset: true });
      }
    }
  });

  openSheet({
    title: t('selectJourneyDate'),
    subtitle: formatDateLabel(selectedYmd),
    body: container,
    compact: true,
    sheetClass: 'sheet-date-picker',
  });
}

let serviceTypes = [];
let filter = { type: '0', runningOnly: false, departedOnly: false, sort: 'time', day: 'all' };
let results = [];
let totalPages = 1;
let page = 1;
let lastQuery = null;
let busy = false;
let view = 'list';   // 'list' | 'map'
let crowd = {};      // plate -> what riders have said, for the rows on screen
let suggestedParent = null;
let suggestedHub = null;    // { side, hub: {id,name,nameGu,distanceKm}, originalName }

export function init() {
  stationField('#from', '#from-ac');
  stationField('#to', '#to-ac');

  if ($('#date')) {
    $('#date').value = ymd();
  }
  $('#routes-date-btn')?.addEventListener('click', openDatePickerSheet);
  updateDateButtonDisplay();

  $('#route-swap').addEventListener('click', swap);
  $('#find').addEventListener('click', () => search({ reset: true }));
  $('#routes-filters').addEventListener('click', onFilterClick);
  $('#routes-results').addEventListener('click', onResultClick);
  // Leaflet renders popups outside the results container, so catch their taps at the screen.
  $('#s-routes').addEventListener('click', (e) => {
    if (view === 'map' && e.target.closest('[data-track-plate]')) routemap.handleClick(e);
  });

  loadServiceTypes();
  renderFilters();
  renderIdle();
}

export function onShow() {
  if (view === 'map') return routemap.onShow();
  updateDateButtonDisplay();
  renderIdle(true);
}

export function onHide() { routemap.onHide(); }

/**
 * Repaint everything on this screen whose text comes from the dictionary.
 *
 * onShow() deliberately does not do this — it calls renderIdle(keep) and leaves a result list
 * alone, which is right when you are merely returning to the screen. But a language change has
 * to reach screens that are not currently visible, and the filter chips are built once and then
 * only rebuilt by a search, so "Map", "Running now" and the service-type names stayed in
 * whichever language they were first drawn in.
 */
export function relabel() {
  updateDateButtonDisplay();
  renderFilters();
  if (results.length || lastQuery) renderResults();
  else renderIdle();
}

function stationField(inputSel, popSel) {
  const input = $(inputSel);
  autocomplete(input, $(popSel), {
    fetcher: (q) => api.stations(q),
    render: (s) => `<span class="glyph">${icon('signpost', 'i i-sm')}</span>
      <span class="grow"><span class="t1">${esc(s.StationName)}</span>
      <span class="t2">${esc([clean(s.StationNameGuj), clean(s.CityName)].filter(Boolean).join(' · '))}</span></span>`,
    onPick: (s) => {
      input.value = localName(s.StationName, s.StationNameGuj);
      input.dataset.val = s.StationId;
      input.dataset.en = s.StationName;
      input.dataset.gu = s.StationNameGuj || '';
      if ($('#from').dataset.val && $('#to').dataset.val) search({ reset: true });
    },
  });
}

function swap() {
  clarity.event(clarity.SmartEvents.ROUTES_SWAP_STATIONS);
  const a = $('#from'), b = $('#to');
  for (const key of ['value']) { const tmp = a[key]; a[key] = b[key]; b[key] = tmp; }
  for (const key of ['val', 'en', 'gu']) {
    const tmp = a.dataset[key] || ''; a.dataset[key] = b.dataset[key] || ''; b.dataset[key] = tmp;
  }
  if (a.dataset.val && b.dataset.val) search({ reset: true });
}

/** Fills the two fields from outside (home commutes, nearby stations). */
export async function setStations({ fromId, fromName, fromGu, toId, toName, toGu }, autoSearch = true) {
  let fromNotFound = false, toNotFound = false;
  if (!fromId && fromName) {
    try {
      const list = await api.stations(fromName);
      if (list?.length) {
        fromId = list[0].id || list[0].StationId;
        fromName = list[0].name || list[0].StationName;
        fromGu = list[0].nameGu || list[0].StationNameGuj;
      } else {
        fromNotFound = true;
      }
    } catch {}
  }
  if (!toId && toName) {
    try {
      const list = await api.stations(toName);
      if (list?.length) {
        toId = list[0].id || list[0].StationId;
        toName = list[0].name || list[0].StationName;
        toGu = list[0].nameGu || list[0].StationNameGuj;
      } else {
        toNotFound = true;
      }
    } catch {}
  }

  // A name that didn't resolve to a real station is shown as what was typed, not filled in as
  // if it were a picked value — dataset.val staying empty is what the code below (and the
  // field's own "open" styling) reads as "nothing selected yet".
  if (fromId) {
    $('#from').value = localName(fromName, fromGu);
    Object.assign($('#from').dataset, { val: fromId, en: fromName || '', gu: fromGu || '' });
  } else if (fromName) {
    $('#from').value = fromName;
    Object.assign($('#from').dataset, { val: '', en: '', gu: '' });
  }
  if (toId) {
    $('#to').value = localName(toName, toGu);
    Object.assign($('#to').dataset, { val: toId, en: toName || '', gu: toGu || '' });
  } else if (toName) {
    $('#to').value = toName;
    Object.assign($('#to').dataset, { val: '', en: '', gu: '' });
  }
  emit('nav', 'routes');
  if (fromNotFound) toast(t('stationNotFound', { query: fromName }), 'alert');
  else if (toNotFound) toast(t('stationNotFound', { query: toName }), 'alert');
  // Focus follows the field the rider has to fix. When a lookup actually failed that is the
  // field it failed for — otherwise the toast names one station while the cursor sits in the
  // other, which reads as the app blaming the wrong box. Only when nothing failed does this
  // fall back to "whichever is still empty", with `to` first as the usual next thing to fill.
  if (autoSearch && $('#from').dataset.val && $('#to').dataset.val) search({ reset: true });
  else if (fromNotFound) $('#from').focus();
  else if (toNotFound) $('#to').focus();
  else if (!$('#to').dataset.val) $('#to').focus();
  else if (!$('#from').dataset.val) $('#from').focus();
}

async function loadServiceTypes() {
  try {
    serviceTypes = (await api.serviceTypes()).filter((s) => clean(s.ServiceTypeName));
    renderFilters();
  } catch { /* filters simply stay minimal */ }
}

/* ------------------------------------------------------------------ search */
/** Whether the date box is still on today, which is the only day "tomorrow" makes sense from. */
function isToday(value) {
  return !value || value === ymd();
}

async function search({ reset = false, forceReference = false } = {}) {
  const from = $('#from').dataset.val, to = $('#to').dataset.val;
  if (!from || !to) return toast(t('pickBoth'), 'alert');
  if (from === to) return toast(t('sameStationAlert'), 'alert');
  if (busy) return;

  if (reset) { page = 1; results = []; crowd = {}; suggestedParent = null; suggestedHub = null; filter.day = 'all'; }
  busy = true;
  const container = $('#routes-results');
  if (reset) container.innerHTML = skeletons(4);

  const fromName = $('#from').dataset.en || $('#from').value;
  const toName = $('#to').dataset.en || $('#to').value;
  const dateVal = $('#date')?.value || ymd();
  lastQuery = { from, to, date: dateVal, type: filter.type, fromName, toName };
  stats.recordFirstSearch(`${fromName} to ${toName}`, 'route');
  stats.recordFirstAction('search-route');
  stats.track('act:search-route', `${from}>${to}`);
  clarity.event(clarity.SmartEvents.ROUTES_SEARCH_SUBMIT);
  try {
    const rows = await api.timetable({ ...lastQuery, page, pageSize: PAGE_SIZE, fromName, toName, reference: forceReference ? 1 : 0, combine: 1 });
    totalPages = Math.max(1, parseInt(rows[0]?.TotalPage, 10) || 1);
    results = page === 1 ? rows : results.concat(rows);
    if (!rows.length && page === 1) {
      stats.track('inactive:no-buses-found', `${from}>${to}`);
      clarity.event(clarity.SmartEvents.ROUTES_SEARCH_NO_BUSES);
    } else if (rows.length && page === 1) {
      clarity.event(clarity.SmartEvents.ROUTES_SEARCH_SUCCESS);
    }

    if (page === 1 && rows.length <= 2) {
      try {
        const [pTo, pFrom] = await Promise.all([
          to ? api.stationParent(to, toName, { exclude: from }) : null,
          from ? api.stationParent(from, fromName, { exclude: to }) : null,
        ]);
        const pToId = pTo?.parent?.id || pTo?.parent?.StationID || pTo?.parent?.StationId;
        const pFromId = pFrom?.parent?.id || pFrom?.parent?.StationID || pFrom?.parent?.StationId;
        if (pTo?.parent && String(pToId) !== String(to)) {
          suggestedParent = { side: 'to', station: pTo.parent, originalName: toName };
        } else if (pFrom?.parent && String(pFromId) !== String(from)) {
          suggestedParent = { side: 'from', station: pFrom.parent, originalName: fromName };
        }
        // Hub suggestion: when 0 results and no direct parent station was found.
        // If both endpoints have hubs, choose the one with the closer distance.
        if (!rows.length && !suggestedParent) {
          const hubFrom = pFrom?.hub;
          const hubTo   = pTo?.hub;
          if (hubFrom && hubTo) {
            if (hubFrom.distanceKm <= hubTo.distanceKm) {
              suggestedHub = { side: 'from', hub: hubFrom, originalName: fromName };
            } else {
              suggestedHub = { side: 'to', hub: hubTo, originalName: toName };
            }
          } else if (hubFrom && String(hubFrom.id) !== String(from) && String(hubFrom.id) !== String(to)) {
            suggestedHub = { side: 'from', hub: hubFrom, originalName: fromName };
          } else if (hubTo && String(hubTo.id) !== String(to) && String(hubTo.id) !== String(from)) {
            suggestedHub = { side: 'to', hub: hubTo, originalName: toName };
          }
        }
      } catch {
        suggestedParent = null;
        suggestedHub = null;
      }
    }
    // Both scripts, because this row is redrawn long after the search: a recent search stored
    // only in English kept showing "Morbi -> Rajkot" in Latin text on an otherwise Gujarati
    // screen. The ids stay the identity; the names are only ever labels.
    store.recents.pushRoute({
      fromId: from, fromName, fromGu: $('#from').dataset.gu || '',
      toId: to, toName, toGu: $('#to').dataset.gu || '',
    });
    if (view === 'map') routemap.open({ from, to, date: lastQuery.date });
    else renderResults();
    // After the list is on screen, never before it: this is an extra on top of the departures,
    // and the departures must not wait on it. Called from here rather than from renderResults,
    // which it calls back into.
    loadCrowd();
  } catch (e) {
    if (view !== 'map') container.innerHTML = errorState(e, 'search');
  } finally {
    busy = false;
    // Redrawn here rather than on success alone: the chips are a function of whether there are
    // results, so a search that failed or came back empty has to take them away again.
    renderFilters();
  }
}

/* ------------------------------------------------------------------ render */
function renderIdle(keep = false) {
  if (results.length && keep) return;
  if (results.length) return;
  const recent = store.recents.routes().slice(0, 4);
  $('#routes-results').innerHTML = recent.length
    ? `<h2 class="sec-title">${esc(t('recent'))}</h2>` + recent.map((r) =>
      `<button class="tile" data-recent='${esc(JSON.stringify(r))}'>
        <span class="glyph">${icon('route', 'i i-sm')}</span>
        <span class="body"><span class="t1">${esc(localName(r.fromName, r.fromGu))} → ${esc(localName(r.toName, r.toGu))}</span>
        <span class="t2">${esc(t('nextDepartures'))}</span></span>
        <span class="end">${icon('right', 'i i-sm')}</span>
      </button>`).join('')
    : emptyState({ glyph: 'route', title: t('navRoutes'), body: t('routesIntroB') });
}

const isRunning = (row) => /run|progress|depart|track/i.test(clean(row.BusRunningStatus));
const isPremium = (row) => /volvo|sleeper|luxur|a\/?c|deluxe|intercity|super/i.test(
  clean(row.ServiceType) || clean(row.BusServiceType));
const hasDeparted = (row) => {
  if (row.dayStatus && row.dayStatus !== 'today') return false;
  const when = untilDeparture(row.ArrivalTime);
  return Boolean(when) && when.minutes < 0;
};

/**
 * For today, "sort by departure" has to mean *how soon*, not what the clock reads. Sorting on
 * the raw time puts the 12:30 AM service at the top of a list opened at two in the afternoon,
 * when it is really the last bus of the night — ten hours away, above buses leaving in minutes.
 * Non-today services (tomorrow / daily) sort by clock time after today's departures.
 */
function departureRank(row) {
  const isTodayRow = !row.dayStatus || row.dayStatus === 'today';
  if (!isTodayRow) return 200000 + timeToMinutes(row.ArrivalTime);
  const when = untilDeparture(row.ArrivalTime);
  if (!when) return Number.MAX_SAFE_INTEGER;
  if (filter.departedOnly) return -when.minutes;
  return when.minutes >= -10 ? when.minutes : 100000 - when.minutes;
}

/**
 * Two filters, not fifteen.
 *
 * This bar rendered a view toggle, four day chips, Running, Departed, three sort chips and up
 * to ten service types — routinely 15+ chips on one horizontally scrolling line, where the
 * chip that mattered was usually scrolled off the right-hand edge. Sorting stays at its
 * default and the day filter moves inside the date button, which is where someone already
 * goes to change the day; what is left is the two axes riders actually filter on.
 */
function renderFilters() {
  const hasSearched = Boolean(lastQuery);
  const types = hasSearched
    ? [{ ServiceTypeID: '0', ServiceTypeName: t('all') }, ...serviceTypes.filter((s) => s.ServiceTypeID !== '0')]
    : [];

  const runningCount = results.filter(isRunning).length;
  if (filter.runningOnly && runningCount === 0) filter.runningOnly = false;

  $('#routes-filters').innerHTML = `
    ${hasSearched ? `<button class="chip${view === 'map' ? ' on' : ''}" data-view="${view === 'map' ? 'list' : 'map'}">
      ${icon(view === 'map' ? 'layers' : 'pin', 'i i-sm')}${esc(view === 'map' ? t('viewList') : t('viewMap'))}</button>` : ''}
    ${hasSearched && runningCount > 0 ? `<button class="chip${filter.runningOnly ? ' on' : ''}" data-running>
      ${icon('play', 'i i-sm')}${esc(t('onlyRunning'))} <span class="chip-count">${runningCount}</span></button>` : ''}
    ${types.slice(0, 8).map((s) => `<button class="chip${filter.type === String(s.ServiceTypeID) ? ' on' : ''}"
      data-type="${esc(s.ServiceTypeID)}">${esc(getLang() === 'gu' && clean(s.ServiceTypeNameGuj)
    ? s.ServiceTypeNameGuj : s.ServiceTypeName)}</button>`).join('')}`;

  updateDateButtonDisplay();
}

/** Day counts for the results in hand — used by the date sheet's day filter and its label. */
function dayCounts() {
  const today = results.filter((r) => !r.dayStatus || r.dayStatus === 'today').length;
  const tomorrow = results.filter((r) => r.dayStatus === 'tomorrow').length;
  const daily = results.filter((r) => r.dayStatus === 'daily').length;
  // Only a genuine mix earns the filter. A tomorrow-only search has every row in one bucket,
  // and offering "All 63 / Tomorrow 63" there is two chips that do the same thing.
  const buckets = [today, tomorrow, daily].filter((n) => n > 0).length;
  return { today, tomorrow, daily, hasMulti: buckets > 1 };
}

function visibleRows() {
  let rows = results.slice();
  if (filter.day && filter.day !== 'all') {
    rows = rows.filter((r) => (r.dayStatus || 'today') === filter.day);
  }
  if (filter.runningOnly) rows = rows.filter(isRunning);
  // Only meaningful for today; on another date nothing has "already left".
  if (filter.departedOnly) rows = rows.filter(hasDeparted);
  const by = {
    time: (a, b) => departureRank(a) - departureRank(b),
    running: (a, b) => (isRunning(b) - isRunning(a)) || (departureRank(a) - departureRank(b)),
    fast: (a, b) => (parseDur(a.SchDuration) - parseDur(b.SchDuration)) || (departureRank(a) - departureRank(b)),
  };
  return rows.sort(by[filter.sort] || by.time);
}

const parseDur = (s) => {
  const p = clean(s).split(':').map(Number);
  return p.length >= 2 && !p.some(Number.isNaN) ? p[0] * 60 + p[1] : 1e9;
};

function parentNoteHtml() {
  if (!suggestedParent) return '';
  const s = suggestedParent.station;
  const targetName = localName(clean(s.name || s.StationName), clean(s.nameGu || s.StationNameGuj));
  const origName = suggestedParent.originalName;
  const targetId = s.id || s.StationID || s.StationId;
  const targetEn = s.name || s.StationName || '';
  const targetGu = s.nameGu || s.StationNameGuj || '';
  return `
    <div class="note" style="margin-bottom: var(--space-3); align-items: center; justify-content: space-between; gap: 10px;">
      <div style="display: flex; align-items: center; gap: 8px; min-width: 0;">
        ${icon('info', 'i i-sm')}
        <span style="font-size: calc(12.5px * var(--step)); color: var(--ink-2);">${esc(t('fewBusesForSubstation', { name: origName }))}</span>
      </div>
      <button class="btn sm quiet" data-act="switch-parent" data-side="${esc(suggestedParent.side)}" data-id="${esc(targetId)}" data-name="${esc(targetEn)}" data-gu="${esc(targetGu)}" style="flex: none; padding: 0 10px; min-height: 32px; font-size: calc(12.5px * var(--step));">
        ${esc(targetName)} ${icon('right', 'i i-xs')}
      </button>
    </div>`;
}

function hubBoxHtml() {
  if (!suggestedHub || suggestedParent) return '';
  const { side, hub, originalName } = suggestedHub;
  const hubLocal = localName(clean(hub.name), clean(hub.nameGu));
  const origLocal = clean(originalName);

  const fromVal = $('#from').dataset.val, fromEn = $('#from').dataset.en || $('#from').value, fromGu = $('#from').dataset.gu || '';
  const toVal = $('#to').dataset.val, toEn = $('#to').dataset.en || $('#to').value, toGu = $('#to').dataset.gu || '';
  const fromLocal = localName(fromEn, fromGu);
  const toLocal = localName(toEn, toGu);

  let primaryLeg, secondaryLeg;
  if (side === 'from') {
    // Rider is at a small stop (e.g. Hardmatia -> Ahmedabad)
    // Primary: Search Rajkot -> Ahmedabad
    // Secondary: Search Hardmatia -> Rajkot
    primaryLeg = {
      fromId: hub.id, fromName: hub.name, fromGu: hub.nameGu,
      toId: toVal, toName: toEn, toGu,
      label: t('searchInstead', { from: hubLocal, to: toLocal }),
    };
    secondaryLeg = {
      fromId: fromVal, fromName: fromEn, fromGu,
      toId: hub.id, toName: hub.name, toGu: hub.nameGu,
      label: t('searchConnector', { from: fromLocal, to: hubLocal }),
    };
  } else {
    // Destination is a small stop (e.g. Morbi -> Bangavadi)
    // Primary: Search Morbi -> Tankara
    // Secondary: Search Tankara -> Bangavadi
    primaryLeg = {
      fromId: fromVal, fromName: fromEn, fromGu,
      toId: hub.id, toName: hub.name, toGu: hub.nameGu,
      label: t('searchInstead', { from: fromLocal, to: hubLocal }),
    };
    secondaryLeg = {
      fromId: hub.id, fromName: hub.name, fromGu: hub.nameGu,
      toId: toVal, toName: toEn, toGu,
      label: t('searchConnector', { from: hubLocal, to: toLocal }),
    };
  }

  return `
    <div class="note hub-suggestion-box" style="flex-direction: column; align-items: stretch; gap: var(--space-2); margin-bottom: var(--space-3); border: 1px solid var(--line-2);">
      <div style="display: flex; align-items: center; gap: var(--space-2);">
        ${icon('signpost', 'i i-sm')}
        <span style="font-weight: 650; color: var(--ink); font-size: calc(13.5px * var(--step));">
          ${esc(t('hubBoxTitle', { hub: hubLocal }))}
        </span>
      </div>
      <p style="font-size: calc(12.5px * var(--step)); color: var(--ink-2); line-height: 1.45; margin: 0;">
        ${esc(t('hubBoxDesc', { station: origLocal, hub: hubLocal, km: hub.distanceKm }))}
      </p>
      <div style="display: flex; flex-direction: column; gap: var(--space-2); margin-top: var(--space-1);">
        <button class="btn sm block" data-act="search-leg"
          data-from-id="${esc(primaryLeg.fromId)}" data-from-name="${esc(primaryLeg.fromName)}" data-from-gu="${esc(primaryLeg.fromGu)}"
          data-to-id="${esc(primaryLeg.toId)}" data-to-name="${esc(primaryLeg.toName)}" data-to-gu="${esc(primaryLeg.toGu)}">
          ${icon('search', 'i i-xs')}${esc(primaryLeg.label)}
        </button>
        <button class="btn sm ghost block" data-act="search-leg"
          data-from-id="${esc(secondaryLeg.fromId)}" data-from-name="${esc(secondaryLeg.fromName)}" data-from-gu="${esc(secondaryLeg.fromGu)}"
          data-to-id="${esc(secondaryLeg.toId)}" data-to-name="${esc(secondaryLeg.toName)}" data-to-gu="${esc(secondaryLeg.toGu)}">
          ${icon('arrowRight', 'i i-xs')}${esc(secondaryLeg.label)}
        </button>
      </div>
    </div>`;
}

function referenceNoteHtml() {
  const hasToday = results.some((r) => !r.dayStatus || r.dayStatus === 'today');
  if (hasToday) return '';
  const isRef = results[0]?.isReferenceSchedule || results.some((r) => r.dayStatus === 'daily');
  if (!isRef) return '';
  return `
    <div class="note" style="margin-bottom: var(--space-3); border-color: var(--line-2); align-items: flex-start; gap: 10px;">
      <span style="color: var(--brand); flex: none; margin-top: 2px;">${icon('clock', 'i i-sm')}</span>
      <div style="flex: 1; min-width: 0;">
        <div style="font-weight: 650; color: var(--ink); font-size: calc(13px * var(--step));">
          ${esc(t('regularTimetableTitle'))}
        </div>
        <div style="font-size: calc(12px * var(--step)); color: var(--ink-2); margin-top: 2px; line-height: 1.45;">
          ${esc(t('regularTimetableDesc'))}
        </div>
      </div>
    </div>`;
}

function advanceWarningHtml() {
  if (!lastQuery?.date || lastQuery.date === ymd()) return '';
  const dateFormatted = formatDateLabel(lastQuery.date);
  return `
    <div class="note info advance-results-banner" style="margin-bottom: var(--space-3); border-color: var(--line-2); align-items: flex-start; gap: 10px;">
      <span style="color: var(--brand); flex: none; margin-top: 2px;">${icon('calendar', 'i i-sm')}</span>
      <div style="flex: 1; min-width: 0;">
        <div style="font-weight: 650; color: var(--ink); font-size: calc(13px * var(--step));">
          ${esc(t('advanceSearchBanner', { date: dateFormatted }))}
        </div>
        <div style="font-size: calc(12px * var(--step)); color: var(--ink-2); margin-top: 2px; line-height: 1.45;">
          ${esc(t('advanceNoticeBody'))}
        </div>
        <div style="margin-top: var(--space-2);">
          <button type="button" class="btn sm ghost" data-act="search-today" style="min-height: 28px; padding: 0 var(--space-2); font-size: calc(12px * var(--step));">
            ${icon('clock', 'i i-xs')}${esc(t('searchTodayInstead'))}
          </button>
        </div>
      </div>
    </div>`;
}

function tomorrowFallbackBannerHtml() {
  if (!results.length || !results[0]?.isTomorrowFallback) return '';
  return `
    <div class="note info" style="margin-bottom: var(--space-3); border-color: var(--line-2); align-items: flex-start; gap: 10px;">
      <span style="color: var(--brand); flex: none; margin-top: 2px;">${icon('clock', 'i i-sm')}</span>
      <div style="flex: 1; min-width: 0;">
        <div style="font-weight: 650; color: var(--ink); font-size: calc(13px * var(--step));">
          ${esc(t('todayBusesFinishedTitle'))}
        </div>
        <div style="font-size: calc(12px * var(--step)); color: var(--ink-2); margin-top: 2px; line-height: 1.45;">
          ${esc(t('todayBusesFinishedDesc'))}
        </div>
      </div>
    </div>`;
}

function renderResults() {
  const rows = visibleRows();
  if (rows.length) install.markEngaged();
  const container = $('#routes-results');
  if (!rows.length) {
    if (lastQuery) stats.track('miss:no-buses', `${lastQuery.from}>${lastQuery.to}`);
    const type = filter.type !== '0'
      && serviceTypes.find((x) => String(x.ServiceTypeID) === String(filter.type));

    let parentBtn = '';
    if (suggestedParent) {
      const s = suggestedParent.station;
      const targetName = localName(clean(s.name || s.StationName), clean(s.nameGu || s.StationNameGuj));
      const targetId = s.id || s.StationID || s.StationId;
      const targetEn = s.name || s.StationName || '';
      const targetGu = s.nameGu || s.StationNameGuj || '';
      parentBtn = `<button class="btn ghost block" data-act="switch-parent" data-side="${esc(suggestedParent.side)}" data-id="${esc(targetId)}" data-name="${esc(targetEn)}" data-gu="${esc(targetGu)}">
        ${icon('search', 'i i-sm')}${esc(t('tryParentStation', { station: targetName }))}
      </button>`;
    }

    container.innerHTML = advanceWarningHtml() + (type
      ? emptyState({
        glyph: 'bus',
        title: t('noBusesFiltered', { type: localName(clean(type.ServiceTypeName), clean(type.ServiceTypeNameGuj)) }),
        body: t('noBusesFilteredB'),
      })
      : `${hubBoxHtml()}`
        + emptyState({ glyph: 'bus', title: t('noBuses'), body: t('noBusesB') })
        + `<div class="flow pad-3" style="padding-top:0">
          ${parentBtn}
          ${isToday($('#date').value)
            ? `<button class="btn ghost block" data-act="try-tomorrow">${icon('calendar', 'i i-sm')}${esc(t('tryTomorrow'))}</button>`
            : `<button class="btn ghost block" data-act="search-today">${icon('clock', 'i i-sm')}${esc(t('searchTodayInstead'))}</button>`}
          <button class="btn ghost block" data-act="swap-stations">${icon('refresh', 'i i-sm')}${esc(t('swapStations'))}</button>
          <a class="btn ghost block" href="https://gsrtc.in/site/" target="_blank" rel="noopener">
            ${icon('ticket', 'i i-sm')}${esc(t('bookTicket'))}
          </a>
          <p class="hint center" style="margin-top: var(--space-2);">${esc(t('hubTransferHint'))}</p>
          <p class="hint center">${esc(t('routeIntermediateTip'))}</p>
        </div>`);
    return;
  }

  const fromName = $('#from').value, toName = $('#to').value;
  const saved = store.commutes.has($('#from').dataset.val, $('#to').dataset.val);

  container.innerHTML = `
    ${referenceNoteHtml()}
    ${advanceWarningHtml()}
    ${tomorrowFallbackBannerHtml()}
    ${parentNoteHtml()}
    <h2 class="sec-title">
      <span class="sec-title-count">${esc(t('servicesFound', { n: rows.length }))}</span>
      <span class="sec-title-actions">
        ${saved
          ? `<span class="state">${icon('check', 'i i-sm')}<span class="act-text-full">${esc(t('commuteSaved'))}</span></span>`
          : `<button class="act" data-act="save-commute" aria-label="${esc(t('saveThisCommute'))}">
              ${icon('plus', 'i i-xs')}<span class="act-text-full">${esc(t('saveThisCommute'))}</span><span class="act-text-short">${esc(t('saveCommuteShort'))}</span>
            </button>`}
        <a class="act sec-booking-act" href="https://gsrtc.in/site/" target="_blank" rel="noopener" aria-label="${esc(t('bookOnline'))}">
          ${icon('ticket', 'i i-xs')}<span class="act-text-full">${esc(t('bookOnline'))}</span><span class="act-text-short">${esc(t('bookOnlineShort'))}</span>
        </a>
      </span>
    </h2>
    ${groupedResultsHtml(rows)}
    ${page < totalPages ? `<button class="btn ghost block" data-act="more">
      ${icon('down', 'i i-sm')}${esc(t('nextDepartures'))}</button>` : ''}
    <p class="hint center" style="margin: var(--space-3) var(--space-1) var(--space-1);">${esc(t('routeIntermediateTip'))}</p>`;

  container.dataset.from = fromName;
  container.dataset.to = toName;
  // The inline position is written by the template above, so it only exists once the list has
  // been rendered — and it is rebuilt from scratch on every search. Request it here rather than
  // leaving it to the router, which only fires on navigation.
  ads.initAds?.('routes');
  scrollToNextDeparture(rows, container);
}

/**
 * Automatic: a full-day timetable opened at noon should not start at midnight. Bring the
 * first service that has not gone yet to the top of the view — but only for today, and only
 * when there is actually something above it to skip.
 */
function scrollToNextDeparture(rows, container) {
  if (lastQuery?.date !== ymd() || filter.sort !== 'time') return;
  const index = rows.findIndex((row) => {
    const when = untilDeparture(row.ArrivalTime);
    return when && when.minutes >= -10;
  });
  if (index <= 0) return;
  const target = container.querySelector(`[data-i="${index}"]`);
  if (!target) return;
  requestAnimationFrame(() => {
    const top = target.getBoundingClientRect().top + window.scrollY - 96;
    window.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
}

/**
 * One service. Three fixed lines, nothing wraps: plate + status, the facts, the route.
 * The right column answers "should I run for it" — the clock time plus how long that is
 * from right now, which is the number people actually act on.
 */
/**
 * What riders have said about this bus, on the line where the bus is chosen.
 *
 * Crowd reports used to be visible only after you had already picked a bus and opened it, which
 * is one screen too late — the question "which of these do I get on" is answered here. Silent
 * when nobody has said anything, because an absent report and an empty bus are not the same.
 */
function crowdChip(plate) {
  const c = crowd[plate];
  if (!c) return '';
  const cancelled = c.status?.cancelled;
  const replaced = c.status?.replaced;
  // Not running at all outranks how full it is: there is no point knowing a cancelled bus
  // had seats.
  if (cancelled) return `<span class="crowd-chip gone">${esc(t('reportCancelled'))}</span>`;
  if (replaced) return `<span class="crowd-chip gone">${esc(t('reportReplaced'))}</span>`;
  const label = occupancyLabel(c.level);
  if (!label) return '';
  return `<span class="crowd-chip lvl-${Number(c.level)}">${esc(label)}</span>`;
}

/**
 * Asks once for every bus on screen. Failure is silent by design — the departure list is the
 * point of the screen and it must not depend on an extra we are adding to it.
 */
async function loadCrowd() {
  const plates = [...new Set(results.map((r) => clean(r.BusNo)).filter(Boolean))];
  if (!plates.length) return;
  try {
    const next = await api.crowd(plates);
    if (!Object.keys(next || {}).length) return;
    crowd = next;
    if (view !== 'map') renderResults();
  } catch { /* the list is already on screen and stays there */ }
}

/*
 * Group a full day's timetable into the parts of the day people actually plan around.
 *
 * A Rajkot->Ahmedabad search returns a full page of 80 services spanning 1:28 AM to 9:50 PM as
 * one flat run — measured at 11,183px, about fourteen screens, on the connection and the phone
 * this app is built for. Someone looking for an evening bus scrolled the whole morning first,
 * holding "was that one AC?" in their head the entire way.
 *
 * Only the group holding the next departure starts open; the rest collapse to a count and open
 * on tap. Grouping applies only when sorting by time — under any other sort the order is the
 * answer and cutting it into time buckets would fight it — and only when there are enough rows
 * to be worth it.
 */
const GROUP_MIN_ROWS = 14;

function periodOf(row) {
  const mins = timeToMinutes(clean(row.ArrivalTime));
  if (!Number.isFinite(mins) || mins === Number.MAX_SAFE_INTEGER) return 'evening';
  if (mins < 5 * 60) return 'night';
  if (mins < 12 * 60) return 'morning';
  if (mins < 17 * 60) return 'afternoon';
  if (mins < 23 * 60) return 'evening';
  return 'night';
}

const PERIOD_ORDER = ['night', 'morning', 'afternoon', 'evening'];
const PERIOD_LABEL = {
  night: 'periodNight', morning: 'periodMorning', afternoon: 'periodAfternoon', evening: 'periodEvening',
};

function groupedResultsHtml(rows) {
  if (filter.sort !== 'time' || rows.length < GROUP_MIN_ROWS) {
    return rows.map((r, i) => rowHtml(r, i)).join('');
  }

  // Keep the original index: `data-i` addresses the row in `rows`, and scrollToNextDeparture
  // looks tiles up by it.
  const buckets = new Map(PERIOD_ORDER.map((k) => [k, []]));
  rows.forEach((r, i) => buckets.get(periodOf(r)).push({ r, i }));

  // The group to open is the one holding the first service that has not gone yet.
  let openIndex = rows.findIndex((row) => {
    const when = untilDeparture(row.ArrivalTime);
    return when && when.minutes >= -10;
  });
  if (openIndex < 0) openIndex = 0;
  const openPeriod = periodOf(rows[openIndex]);

  /*
   * The one inline position on this screen, anchored to the group that is open rather than to a
   * fixed index: that group holds the next departure, so it is the block a rider actually reads,
   * and it is the only place on a timetable where an ad is both seen and out of the way. The
   * other position sits under the whole list, which on a full day is several screens down —
   * measured at 56.3% viewable against the landing site's 60.3%.
   *
   * Which side of the group it goes on depends on whether anything follows. Late in the day the
   * open group is the last one, and trailing it there would put this unit directly against
   * `routes-bottom` with only a button between them — two ads in a row, which is worse than the
   * placement it was meant to improve. In that case it leads the group instead.
   */
  // The in-content inline ad on this screen was removed: only the single `routes-bottom` unit
  // under the whole list remains, so nothing interrupts the timetable a rider is reading.
  return PERIOD_ORDER.map((key) => {
    const items = buckets.get(key);
    if (!items.length) return '';
    const open = key === openPeriod;
    const count = items.length === 1 ? t('periodCountOne') : t('periodCount', { n: items.length });
    return `<details class="route-period"${open ? ' open' : ''}>
      <summary class="route-period-head">
        <span class="rp-name">${esc(t(PERIOD_LABEL[key]))}</span>
        <span class="rp-count">${esc(count)}</span>
        ${icon('down', 'i i-sm rp-chev')}
      </summary>
      <div class="route-period-body">${items.map(({ r, i }) => rowHtml(r, i)).join('')}</div>
    </details>`;
  }).join('');
}

function rowHtml(row, i) {
  const isTodayRow = !row.dayStatus || row.dayStatus === 'today';
  const running = isTodayRow && isRunning(row);
  const service = clean(row.ServiceType) || clean(row.BusServiceType);
  const facts = duration(row.SchDuration);
  const when = isTodayRow ? untilDeparture(row.ArrivalTime) : null;
  const destTime = calcDestinationTime(row.ArrivalTime, row.SchDuration);

  const rawRoute = localName(clean(row.RouteName), clean(row.RouteNameGuj));
  const routeDisplay = rawRoute ? rawRoute.replace(/\s+to\s+/i, ' → ') : '';
  const fromToFallback = (clean(row.FromStationName) && clean(row.ToStationName))
    ? `${clean(row.FromStationName)} → ${clean(row.ToStationName)}`
    : '';
  const routeTitle = routeDisplay || fromToFallback;

  const plate = clean(row.BusNo);
  const title = routeTitle || plate || service || t('dailyService');

  let statusBadge = '';
  if (running) {
    statusBadge = `<span class="badge live"><span class="dot pulse" aria-hidden="true"></span>${esc(t('running'))}</span>`;
  } else if (row.dayStatus === 'tomorrow') {
    statusBadge = `<span class="badge brand">${esc(t('badgeTomorrow'))}</span>`;
  } else if (row.dayStatus === 'daily' || row.isReferenceSchedule) {
    statusBadge = `<span class="badge badge-daily">${esc(t('badgeDaily'))}</span>`;
  }

  const metaParts = [];
  const crowd = crowdChip(plate);
  if (crowd) metaParts.push(crowd);
  if (service) metaParts.push(`<span class="${isPremium(row) ? 'meta-premium' : ''}">${esc(service)}</span>`);
  if (facts) metaParts.push(`<span>${esc(facts)}</span>`);
  /*
   * The leg the rider actually searched, named.
   *
   * The tile's title is the operator's own route — "Jamjodhpur - Gandhinagar" at the top of a
   * Rajkot->Ahmedabad search — and the arrival time sat here as a bare "-> 4:28" with nothing
   * saying where. A first-time rider reasonably read the title as the answer and concluded the
   * search had failed. Spelling out "<to> 4:28" costs one word and removes the doubt.
   */
  const legTo = clean(lastQuery?.toName) || clean(row.ToStationName);
  if (destTime && when) {
    metaParts.push(`<span class="meta-dest" title="${esc(t('scheduledArrival', { time: destTime }))}">→ ${
      legTo ? `${esc(legTo)} ` : ''}${esc(destTime)}</span>`);
  }
  if (plate) metaParts.push(`<span class="plate-ref">${esc(plate)}</span>`);

  return `<div class="tile bus-tile ${running ? 'live' : 'scheduled'}" data-i="${i}" tabindex="0" role="button" aria-label="${esc(title)}">
    <span class="glyph ${running ? 'live' : ''}">
      ${icon('bus', 'i i-sm')}
      ${running ? '<span class="live-dot pulse" aria-hidden="true"></span>' : ''}
    </span>
    <span class="body">
      <span class="line1">
        <span class="t1 route-title">${esc(title)}</span>
        ${statusBadge}
      </span>
      <span class="meta">
        ${metaParts.join(' · ')}
      </span>
    </span>
    <span class="end">
      <span class="time-col">
        <span class="big num">${esc(clean(row.ArrivalTime) || (running ? t('live') : '—'))}</span>
        ${(when && when.label) ? `<span class="small num ${esc(when.state)}">${esc(when.label)}</span>` : (destTime ? `<span class="small num dest-time">→ ${esc(destTime)}</span>` : '')}
      </span>
      ${icon('right', 'i i-sm')}
    </span>
  </div>`;
}

/* ------------------------------------------------------------------ events */
function onFilterClick(e) {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  if (chip.dataset.view) return setView(chip.dataset.view);
  if (chip.hasAttribute('data-running')) filter.runningOnly = !filter.runningOnly;
  else if (chip.dataset.type != null) {
    filter.type = chip.dataset.type;
    clarity.event(clarity.SmartEvents.ROUTES_FILTER_SERVICE);
    renderFilters();
    if (lastQuery) return search({ reset: true });
  }
  renderFilters();
  if (results.length) renderResults();
}

/** Switches between the timetable and the live map of the same query. */
function setView(next) {
  if (view === next) return;
  view = next;
  renderFilters();
  if (view === 'map') {
    if (!lastQuery) { view = 'list'; renderFilters(); return toast(t('pickBoth'), 'alert'); }
    stats.track('act:routes-map');
    clarity.event(clarity.SmartEvents.ROUTES_MAP_VIEW_OPEN);
    routemap.open({ from: lastQuery.from, to: lastQuery.to, date: lastQuery.date });
  } else {
    routemap.close();
    if (results.length) renderResults(); else renderIdle();
  }
}

function onResultClick(e) {
  if (view === 'map' && routemap.handleClick(e)) return;

  const recent = e.target.closest('[data-recent]');
  if (recent) {
    const r = JSON.parse(recent.dataset.recent);
    return setStations({ fromId: r.fromId, fromName: r.fromName, toId: r.toId, toName: r.toName });
  }

  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'switch-parent') {
    const btn = e.target.closest('[data-act="switch-parent"]');
    if (!btn) return;
    const side = btn.dataset.side;
    const id = btn.dataset.id;
    const name = btn.dataset.name;
    const gu = btn.dataset.gu || '';
    const target = side === 'from' ? $('#from') : $('#to');
    target.value = localName(name, gu);
    Object.assign(target.dataset, { val: id, en: name, gu });
    suggestedParent = null;
    return search({ reset: true });
  }
  if (act === 'search-leg') {
    const btn = e.target.closest('[data-act="search-leg"]');
    if (!btn) return;
    const { fromId, fromName, fromGu, toId, toName, toGu } = btn.dataset;
    suggestedHub = null;
    stats.track('act:search-hub-leg', `${fromId}>${toId}`);
    return setStations({ fromId, fromName, fromGu, toId, toName, toGu }, true);
  }
  if (act === 'view-standard-schedule') {
    return search({ reset: true, forceReference: true });
  }
  if (act === 'search') return search({ reset: true });
  if (act === 'swap-stations') {
    swap();
    stats.track('act:swap-stations');
    return search({ reset: true });
  }
  if (act === 'search-today') {
    if ($('#date')) $('#date').value = ymd();
    updateDateButtonDisplay();
    stats.track('act:search-today');
    return search({ reset: true });
  }
  if (act === 'try-tomorrow') {
    const next = new Date(Date.now() + 86400000);
    if ($('#date')) $('#date').value = ymd(next);
    updateDateButtonDisplay();
    stats.track('act:try-tomorrow');
    clarity.event(clarity.SmartEvents.ROUTES_TRY_TOMORROW);
    return search({ reset: true });
  }
  if (act === 'more') { page += 1; return search(); }
  if (act === 'save-commute') {
    const fromId = $('#from').dataset.val;
    const toId = $('#to').dataset.val;
    const added = store.commutes.add({
      fromId, fromName: $('#from').dataset.en || $('#from').value, fromGu: $('#from').dataset.gu,
      toId, toName: $('#to').dataset.en || $('#to').value, toGu: $('#to').dataset.gu,
    });
    if (added && fromId && toId) stats.track('act:commute-add', `${fromId}>${toId}`);
    clarity.event(added ? clarity.SmartEvents.ROUTES_COMMUTE_ADD : clarity.SmartEvents.ROUTES_COMMUTE_REMOVE);
    toast(t(added ? 'commuteSaved' : 'commuteRemoved'), added ? 'check' : 'trash');
    renderResults();
    return;
  }

  const tile = e.target.closest('[data-i]');
  if (!tile) return;
  const row = visibleRows()[+tile.dataset.i];
  if (!row) return;

  if (row.dayStatus === 'tomorrow') {
    return toast(t('tomorrowBusHint', {
      time: clean(row.ArrivalTime) || '',
    }), 'info');
  }

  if (row.dayStatus === 'daily') {
    return toast(t('dailyBusHint', {
      time: clean(row.ArrivalTime) || '',
    }), 'info');
  }

  if (lastQuery?.date && lastQuery.date !== ymd()) {
    return toast(t('futureBusTrackingHint', {
      date: lastQuery.date,
      time: clean(row.ArrivalTime) || '',
    }), 'info');
  }

  const plate = clean(row.BusNo);
  if (!plate) return toast(t('noDataToday'), 'alert');
  clarity.event(clarity.SmartEvents.TRACK_FROM_ROUTE_LIST);
  emit('track', plate, {
    trip: {
      tripId: clean(row.TripId),
      status: isRunning(row) ? 1 : 0,
      start: clean(row.ArrivalTimeAtBoarding),
      route: localName(clean(row.RouteName), clean(row.RouteNameGuj)),
      from: clean(row.FromStationName), to: clean(row.ToStationName),
    },
  });
}

