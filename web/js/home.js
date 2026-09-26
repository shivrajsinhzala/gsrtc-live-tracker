/* Home is the morning board: the trips you make every day and the buses you follow,
   already answered before you ask. Everything here is one tap from live tracking.

   It also reads the clock. A commuter's saved trip runs one way in the morning and the other
   way home, so after midday the card shows the return direction — labelled, never silently. */

import { api } from './api.js';
import { icon } from './icons.js';
import { t, localName } from './i18n.js';
import * as store from './store.js';
import { emit } from './events.js';
import {
  $, esc, clean, untilDeparture, ymd, toast, emptyState, skeletons, autocomplete, parseUniversalQuery,
  normalisePlate, normalisePnr, formatPlateInput, detectQueryMode,
} from './ui.js';
import * as status from './status.js';
import * as stats from './stats.js';
import * as clarity from './clarity.js';

const FRESH_MS = 60000;
const AUTO_REFRESH_MS = 60000;
const MAX_LIVE_LOOKUPS = 6;

const departures = new Map();          // directionKey -> { at, rows, error }

/**
 * Last known departures, kept across launches.
 *
 * The countdown on a commute card is clock arithmetic over `row.ArrivalTime` — `nextThree` and
 * `depRow` recompute it on every render, and a departure time is a published schedule that does
 * not change between launches. Holding these rows only in memory therefore threw away something
 * still perfectly good: a rider opening the app at the stand waited about four seconds on a
 * timetable round trip to be told a time the phone already knew. Cached here, the card paints
 * with correct minutes on the first frame and the live status refreshes in behind it.
 *
 * Kept deliberately small: only the fields the card renders, only today's rows, and dropped
 * outright when the date turns over so yesterday's schedule can never be shown as today's.
 */
const DEP_CACHE_KEY = 'st.home.departures.v1';
const DEP_FIELDS = ['BusNo', 'ServiceType', 'BusServiceType', 'BusRunningStatus',
  'ArrivalTime', 'TripId', 'ArrivalTimeAtBoarding', 'RouteName'];

function trimRow(row) {
  const out = {};
  for (const f of DEP_FIELDS) if (row[f] != null) out[f] = row[f];
  return out;
}

function saveDepartureCache() {
  try {
    const today = ymd();
    const out = {};
    for (const [key, val] of departures) {
      if (!val?.rows?.length || val.error) continue;
      // Keep the rows that are still ahead, not the first 24 in the response. The timetable
      // comes back ordered from midnight, so a plain slice cached 12:45 AM, 2:55 AM, 6:40 AM —
      // every one of them already gone by evening, and the restored card read "No buses found".
      const upcoming = val.rows
        .map((row) => ({ row, when: untilDeparture(row.ArrivalTime) }))
        .filter((e) => e.when && e.when.minutes >= -15)
        .sort((a, b) => a.when.minutes - b.when.minutes)
        .slice(0, 24)
        .map((e) => trimRow(e.row));
      if (upcoming.length) out[key] = { at: val.at, rows: upcoming };
    }
    localStorage.setItem(DEP_CACHE_KEY, JSON.stringify({ day: today, legs: out }));
  } catch { /* quota or private mode — the cache is an optimisation, never a requirement */ }
}

function hydrateDepartureCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(DEP_CACHE_KEY) || 'null');
    if (!raw || raw.day !== ymd()) {
      if (raw) localStorage.removeItem(DEP_CACHE_KEY);
      return;
    }
    for (const [key, val] of Object.entries(raw.legs || {})) {
      if (val?.rows?.length) departures.set(key, { at: val.at, rows: val.rows, stale: true });
    }
  } catch { /* ignored */ }
}
const statuses = new Map();            // plate -> { at, row }
const directionOverrides = new Map();  // commuteId -> 'forward' | 'reverse'
let loading = false;
let autoTimer = null;
let visible = false;
let homeMode = 'plate';

export function init() {
  $('#home-body').addEventListener('click', onClick);
  // The commute card is rendered into the priority slot above the search box, outside
  // #home-body, so it needs the same delegated handler or none of its buttons would respond.
  $('#home-priority')?.addEventListener('click', onClick);

  // The universal search box on the Home screen.
  const plate = $('#home-plate');
  autocomplete(plate, $('#home-plate-ac'), {
    fetcher: async (q) => {
      const mode = detectQueryMode(q);
      if (mode === 'plate' || mode === 'pnr') {
        return api.plates(q);
      }
      const stations = await api.stations(q);
      return stations.map((s) => ({
        _station: true, name: s.StationName, nameGu: s.StationNameGuj, id: s.StationId, city: s.CityName,
      }));
    },
    render: (r) => {
      if (r._station) {
        return `<span class="glyph">${icon('pin', 'i i-sm')}</span>
          <span class="grow"><span class="t1 marquee-if-long"><span>${esc(localName(r.name, r.nameGu))}</span></span>
          ${r.city ? `<span class="t2">${esc(r.city)}</span>` : ''}</span>`;
      }
      return `<span class="glyph">${icon('bus', 'i i-sm')}</span>
        <span class="grow"><span class="t1">${esc(r.plate)}</span>
        <span class="t2">${esc([clean(r.depot), clean(r.division)].filter(Boolean).join(' · '))}</span></span>`;
    },
    onPick: (r) => {
      if (r._station) {
        setHomeMode('route');
        const fromInput = $('#home-route-from');
        const toInput = $('#home-route-to');
        if (fromInput) {
          applyStationPick(fromInput, { StationId: r.id, StationName: r.name, StationNameGuj: r.nameGu });
        }
        plate.value = '';
        toInput?.focus();
        return;
      }
      plate.value = '';
      return trackFromHome(r.plate);
    },
  });

  plate.addEventListener('input', (e) => {
    const val = e.target.value;
    const mode = detectQueryMode(val);

    // In station mode: allow full free typing with spaces
    if (mode === 'station') return;

    // A route typed into the universal box ("Rajkot to Morbi") moves to the Route tab's two
    // fields the same way a PNR reference moves to the PNR tab — live, not just once Enter is
    // pressed, and carrying over what was already typed rather than discarding it.
    //
    // detectQueryMode's own 'route' classification is deliberately broad — it also fires for
    // "any input with a space in it", which is right for parseUniversalQuery at submit time but
    // far too eager here: it made this switch as soon as a rider typed "Rajkot " (before "to"
    // had even been typed), and since splitRouteText found no separator to split on yet, the
    // fields were populated with nothing and the original text was cleared — the typed text
    // simply vanished. Triggering on splitRouteText's own result instead means this only fires
    // once there is an actual "to"/"->"/etc. connector to split on, exactly the moment a route
    // is unambiguous rather than merely possible.
    if (mode === 'route') {
      const split = splitRouteText(val);
      if (split && split.from) {
        if (homeMode !== 'route') setHomeMode('route');
        const fromInput = $('#home-route-from'), toInput = $('#home-route-to');
        if (fromInput) fromInput.value = split.from;
        if (toInput) toInput.value = split.to.trimStart();
        toInput?.focus();
        e.target.value = '';
      }
      return;
    }

    // A PNR reference (G followed by digits or a long string of numbers) typed into the universal box
    // moves straight to the PNR tab with what was already typed, ensuring the leading 'G'.
    if (mode === 'pnr') {
      const norm = normalisePnr(val);
      if (e.target.value !== norm) e.target.value = norm;
      if (homeMode !== 'pnr') {
        setHomeMode('pnr');
        const pnrInput = $('#home-pnr');
        if (pnrInput) { pnrInput.value = norm; e.target.value = ''; }
      }
      return;
    }

    // In plate mode: format live
    if (e.inputType === 'deleteContentBackward') return;
    const formatted = formatPlateInput(val);
    if (formatted && formatted !== val && !val.endsWith('-')) {
      e.target.value = formatted;
    }
  });

  $('#home-track-go').addEventListener('click', () => trackFromHome(plate.value));
  plate.addEventListener('keydown', (e) => {
    // Checking aria-expanded here would swallow Enter the instant the dropdown opens with
    // results, even before anything is highlighted — the near-universal state right after
    // typing. aria-activedescendant is only set once a suggestion is actually selected via the
    // arrow keys, so that's the one that should defer to the autocomplete's own Enter handler.
    if (e.key === 'Enter' && !plate.hasAttribute('aria-activedescendant')) {
      trackFromHome(plate.value);
    }
  });

  $('#home-mode')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mode]');
    if (btn) setHomeMode(btn.dataset.mode);
  });
  $('#home-pnr')?.addEventListener('input', (e) => {
    const val = e.target.value;
    const norm = normalisePnr(val);
    if (norm !== val && norm.startsWith('G') && norm.length >= 8) {
      e.target.value = norm;
    }
  });
  $('#home-pnr')?.addEventListener('blur', (e) => {
    const norm = normalisePnr(e.target.value);
    if (norm) e.target.value = norm;
  });
  $('#home-pnr-go')?.addEventListener('click', () => lookupPnrFromHome($('#home-pnr').value));
  $('#home-pnr')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') lookupPnrFromHome($('#home-pnr').value);
  });

  initRouteFields();

  status.init();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && visible) refresh(false);
  });
  // Before the first render, so the commute card's first frame already carries real times
  // rather than a skeleton waiting on the network.
  hydrateDepartureCache();
  render();
}

export function onShow() {
  visible = true;
  render();
  refresh(false);
  startAutoRefresh();
}

export function onHide() {
  visible = false;
  clearInterval(autoTimer);
  autoTimer = null;
}

/** Automatic: keep the board current while it is on screen, and stop the moment it is not. */
function startAutoRefresh() {
  clearInterval(autoTimer);
  autoTimer = setInterval(() => {
    if (visible && !document.hidden) refresh(true);
  }, AUTO_REFRESH_MS);
}

/* ------------------------------------------------------------------ direction */
/**
 * A commute is shown the way it was saved, unless the rider flips it.
 *
 * It used to reverse itself after 14:00 on the theory that a commuter goes one way in the
 * morning and back in the evening. That guess was wrong in two ways at once. It silently
 * reversed a direction somebody had explicitly chosen, and it labelled the result "Return" from
 * the clock alone — so a rider with both directions saved saw two cards, pointing opposite
 * ways, each claiming to be the return journey. Neither claim was checked against anything.
 *
 * Anyone who wants the other direction can save it or tap swap; both are one action, and both
 * are the rider's decision rather than the app's assumption.
 */
function activeDirection(commute) {
  return directionOverrides.get(commute.id) || 'forward';
}

function resolve(commute) {
  const reversed = activeDirection(commute) === 'reverse';
  return {
    key: `${commute.id}:${reversed ? 'r' : 'f'}`,
    reversed,
    fromId: reversed ? commute.toId : commute.fromId,
    fromName: reversed ? commute.toName : commute.fromName,
    fromGu: reversed ? commute.toGu : commute.fromGu,
    toId: reversed ? commute.fromId : commute.toId,
    toName: reversed ? commute.fromName : commute.toName,
    toGu: reversed ? commute.fromGu : commute.toGu,
  };
}

/* ------------------------------------------------------------------ data */
async function refresh(force) {
  if (loading) return;
  loading = true;
  try {
    const jobs = [];
    for (const commute of store.commutes.list().slice(0, 4)) {
      const leg = resolve(commute);
      const cached = departures.get(leg.key);
      if (force || !cached || Date.now() - cached.at > FRESH_MS) jobs.push(loadDepartures(leg));
    }
    for (const bus of store.buses.list().slice(0, MAX_LIVE_LOOKUPS)) {
      const cached = statuses.get(bus.plate);
      if (force || !cached || Date.now() - cached.at > FRESH_MS) jobs.push(loadStatus(bus.plate));
    }
    await Promise.allSettled(jobs);
    render();   // the countdowns move even when the data does not
  } finally {
    loading = false;
  }
}

async function loadDepartures(leg) {
  try {
    const rows = await api.timetable({ from: leg.fromId, to: leg.toId, date: ymd(), pageSize: 60 });
    departures.set(leg.key, { at: Date.now(), rows });
    saveDepartureCache();
  } catch (e) {
    // A failed refresh must not erase a good cached schedule — offline at the stand is exactly
    // when the last known departures are worth the most.
    const prev = departures.get(leg.key);
    if (prev?.rows?.length) departures.set(leg.key, { ...prev, error: e });
    else departures.set(leg.key, { at: Date.now(), rows: [], error: e });
  }
}

async function loadStatus(plate) {
  try {
    const { vehicle } = await api.vehicle(plate);
    statuses.set(plate, { at: Date.now(), row: vehicle });
  } catch {
    statuses.set(plate, { at: Date.now(), row: null, error: true });
  }
}

/* ------------------------------------------------------------------ render */
function render() {
  const frequent = store.recents.frequentPlates();
  const commutes = store.commutes.list();
  const buses = store.buses.list();
  const recents = store.recents.plates();
  const isFirstRun = !frequent.length && !commutes.length && !buses.length && !recents.length;

  $('#home-body').innerHTML = [
    // Every section below has its own empty state explaining the one thing *it* is missing —
    // right on a genuinely first-ever launch, that stacked into a screen that was nothing but
    // instructions about features nobody had used yet, with no explanation of what the app
    // actually does before asking for that commitment. Only appears when every section below is
    // empty, so a returning rider never sees it again once any one of them has something in it.
    isFirstRun
      ? `<div class="card pad flow first-run">
          <span class="fr-glyph">${icon('bus')}</span>
          <span class="fr-title">${esc(t('firstRunTitle'))}</span>
          <span class="fr-body">${esc(t('firstRunBody'))}</span>
        </div>` : '',
    frequentSection(frequent),
    // Only rendered down here when there is no commute to promote — the empty state and the
    // popular-corridor chips belong with the other "you haven't done this yet" cards, not
    // above the search box.
    commutes.length ? '' : commuteSection(commutes),
    /*
     * On a genuinely first launch this is the third "you have nothing here yet" card in a row —
     * after the explainer and the commute prompt — and it describes a feature that cannot be
     * used until a bus has been tracked and starred. Three-quarters of a first-timer's Home was
     * setup instructions; the section below it that carries real tappable content (the popular
     * corridors) sat underneath all of it.
     *
     * It comes back the moment anything else on this screen has content, which is the point at
     * which "you can save buses here" is discoverability rather than another chore.
     */
    (isFirstRun && !buses.length) ? '' : busSection(buses),
    recentSection(recents, buses),
  ].filter(Boolean).join('');

  const priority = $('#home-priority');
  if (priority) priority.innerHTML = commutes.length ? commuteSection(commutes) : '';
}

/**
 * A one-line empty state.
 *
 * The full-height version is right when a screen has a single empty section to explain. Home
 * has two at once, and stacked they pushed everything real below the fold on a first run —
 * a screen that is mostly instructions about what is missing.
 */
function miniEmpty(glyph, title, body, act, label, actIcon) {
  return `<div class="card mini-empty">
    <span class="me-glyph">${icon(glyph)}</span>
    <span class="me-body">
      <span class="me-title">${esc(title)}</span>
      <span class="me-text">${esc(body)}</span>
    </span>
    ${act ? `<button class="btn ghost sm" data-act="${esc(act)}">${
    icon(actIcon, 'i i-sm')}${esc(label)}</button>` : ''}
  </div>`;
}

/**
 * The buses this phone keeps coming back to, above everything else.
 *
 * Five plates account for nearly half of all lookups in the app, and `act:save` was going
 * unused — people were typing the same number in every morning instead. This needs no server
 * data and no saving: the phone already knows, from its own history.
 */
function frequentSection(frequent) {
  if (!frequent.length) return '';
  return `<h2 class="sec-title">${esc(t('yourBuses'))}</h2>
    <div class="chips">${frequent.map((r) =>
    `<button class="chip strong" data-act="track" data-plate="${esc(r.plate)}">
       ${icon('bus', 'i i-sm')}<span class="num">${esc(r.plate)}</span>
       <span class="chip-n">${r.count}\u00d7</span>
     </button>`).join('')}</div>`;
}

function commuteSection(commutes) {
  // The header action only appears once there is a list to add to. While the section is empty
  // the card below already carries an Add commute button, and showing both put two identical
  // calls to action a centimetre apart.
  const header = `<h2 class="sec-title">${esc(t('yourCommutes'))}
    ${commutes.length
    ? `<button class="act" data-act="add-commute">${icon('plus', 'i i-sm')}${esc(t('addCommute'))}</button>`
    : ''}</h2>`;

  if (!commutes.length) {
    // The English name stays the lookup key — it is what api.stations() is asked for — while the
    // Gujarati one is only ever the label. Without the second half these four chips were the one
    // place on a Gujarati home screen still reading "Morbi -> Rajkot" in Latin script.
    const popular = [
      { from: 'Morbi', to: 'Rajkot', fromGu: 'મોરબી', toGu: 'રાજકોટ' },
      { from: 'Ahmedabad', to: 'Surat', fromGu: 'અમદાવાદ', toGu: 'સુરત' },
      { from: 'Rajkot', to: 'Ahmedabad', fromGu: 'રાજકોટ', toGu: 'અમદાવાદ' },
      { from: 'Morbi', to: 'Halvad', fromGu: 'મોરબી', toGu: 'હળવદ' },
    ];
    return header + miniEmpty('route', t('noCommutesT'), t('noCommutesB'),
      'add-commute', t('addCommute'), 'plus')
      + `<h2 class="sec-title" style="margin-top: var(--space-3);">${esc(t('popularCorridors'))}</h2>
         <div class="chips">${popular.map((c) => `
           <button class="chip strong" data-act="quick-route" data-from="${esc(c.from)}" data-to="${esc(c.to)}">
             ${icon('route', 'i i-sm')}${esc(localName(c.from, c.fromGu))} ${icon('arrowRight', 'i i-xs')} ${esc(localName(c.to, c.toGu))}
           </button>`).join('')}
         </div>`;
  }

  return header + commutes.map((commute) => {
    const leg = resolve(commute);
    const data = departures.get(leg.key);
    const next = data ? nextThree(data.rows) : null;
    return `<div class="card commute">
      <div class="commute-head">
        <button class="grow commute-title" data-act="open-commute" data-id="${esc(commute.id)}">
          <span class="legs">${esc(localName(leg.fromName, leg.fromGu))}
            ${icon('arrowRight', 'i i-sm')}${esc(localName(leg.toName, leg.toGu))}</span>
          <span class="when">${esc(t('nextDepartures'))}${
  leg.reversed ? ` · ${esc(t('swapped'))}` : ''}</span>
        </button>
        <button class="iconbtn" data-act="flip" data-id="${esc(commute.id)}"
          title="${esc(t('otherDirection'))}" aria-label="${esc(t('otherDirection'))}">${icon('swap')}</button>
        <button class="iconbtn" data-act="drop-commute" data-id="${esc(commute.id)}"
          title="${esc(t('remove'))}" aria-label="${esc(t('remove'))}">${icon('trash')}</button>
      </div>
      ${!data ? `<div class="pad-3">${skeletons(2)}</div>`
        : !next?.length ? `<div class="kv"><span class="k">${esc(t('noBuses'))}</span><span class="v"></span></div>`
          : next.map(depRow).join('')}
    </div>`;
  }).join('');
}

/**
 * The next three you could actually catch, soonest first.
 *
 * "Running" alone is not a reason to rank a service highly — a bus that left your stop
 * an hour ago is running and useless. Anything more than ten minutes gone is dropped.
 */
function nextThree(rows) {
  return rows
    .map((row) => ({ row, when: untilDeparture(row.ArrivalTime) }))
    .filter((entry) => entry.when && entry.when.minutes >= -10)
    .sort((a, b) => a.when.minutes - b.when.minutes)
    .slice(0, 3)
    .map((entry) => entry.row);
}

function depRow(row) {
  const running = /run|progress|depart/i.test(clean(row.BusRunningStatus));
  const service = clean(row.ServiceType) || clean(row.BusServiceType);
  const when = untilDeparture(row.ArrivalTime);
  const trip = JSON.stringify({
    tripId: clean(row.TripId), status: running ? 1 : 0,
    start: clean(row.ArrivalTimeAtBoarding), route: clean(row.RouteName),
  });

  return `<button class="kv kv-btn" data-act="track" data-plate="${esc(clean(row.BusNo))}"
      data-trip='${esc(trip)}'>
    <span class="k dep">
      ${running ? '<span class="live-dot" aria-hidden="true"></span>' : '<span class="live-dot off" aria-hidden="true"></span>'}
      <span class="dep-bus">
        <span class="num plate-sm">${esc(clean(row.BusNo) || '—')}</span>
        ${service ? `<span class="dep-service"> · ${esc(service)}</span>` : ''}
        <span class="sr-only">${esc(running ? t('running') : t('scheduled'))}</span></span>
    </span>
    <span class="v dep-when">
      <span class="num">${esc(clean(row.ArrivalTime) || '—')}</span>
      ${when ? `<span class="small num ${esc(when.state)}">${esc(when.label)}</span>` : ''}
    </span>
  </button>`;
}

function busSection(buses) {
  const header = `<h2 class="sec-title">${esc(t('savedBuses'))}</h2>`;
  if (!buses.length) {
    return header + miniEmpty('star', t('noSavedT'), t('noSavedB'));
  }
  return header + buses.map((bus) => {
    const status = statuses.get(bus.plate);
    const row = status?.row;
    const lat = parseFloat(row?.Latitude), lng = parseFloat(row?.Longitude);
    const live = isFinite(lat) && isFinite(lng) && !(lat === 0 && lng === 0);
    const detail = row
      ? [clean(row.NextLocation) && `${t('nextStop')}: ${clean(row.NextLocation)}`, clean(row.RouteName)]
        .filter(Boolean)[0]
      : '';
    return `<button class="tile" data-act="track" data-plate="${esc(bus.plate)}">
      <span class="glyph${live ? ' live' : ''}">${icon('bus', 'i i-sm')}</span>
      <span class="body">
        <span class="t1 num">${esc(bus.plate)}</span>
        <span class="t2">${esc(detail || [clean(bus.depot), clean(bus.division)].filter(Boolean).join(' · '))}</span>
      </span>
      <span class="end">
        ${!status ? `<span class="small">${esc(t('checking'))}</span>`
          : `<span class="badge ${live ? 'live' : 'warn'}">${live ? '<span class="dot"></span>' : ''}${
            esc(live ? t('live') : t('noFix'))}</span>`}
        ${icon('right', 'i i-sm')}
      </span>
    </button>`;
  }).join('');
}

function recentSection(recent, buses) {
  const frequent = new Set(store.recents.frequentPlates().map((r) => r.plate));
  const list = recent
    .filter((r) => !buses.some((b) => b.plate === r.plate) && !frequent.has(r.plate))
    .slice(0, 6);
  if (!list.length) return '';

  // Removable one at a time rather than hidden as a block. The list fills itself in without
  // being asked, so the useful control is "not that one" — hiding the lot also loses the
  // entries the rider did want.
  return `<h2 class="sec-title">${esc(t('recent'))}</h2>
    <div class="chips">${list.map((r) =>
    `<span class="chip removable">
       <button class="chip-main" data-act="track" data-plate="${esc(r.plate)}">${
  icon('clock', 'i i-sm')}<span class="num">${esc(r.plate)}</span></button>
       <button class="chip-x" data-act="forget-recent" data-plate="${esc(r.plate)}"
         aria-label="${esc(t('removeRecent'))} ${esc(r.plate)}">${icon('x', 'i i-sm')}</button>
     </span>`).join('')}</div>`;
}

/* ------------------------------------------------------------------ events */
function onClick(e) {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const { act, id, plate } = btn.dataset;

  if (act === 'forget-recent' && plate) {
    store.recents.removePlate(plate);
    return render();
  }

  if (act === 'track' && plate) {
    let trip = null;
    try { trip = btn.dataset.trip ? JSON.parse(btn.dataset.trip) : null; } catch { /* ignore */ }
    if (store.buses.has(plate)) {
      clarity.event(clarity.SmartEvents.TRACK_FROM_HOME_SAVED);
    } else if (trip) {
      clarity.event(clarity.SmartEvents.TRACK_FROM_HOME_COMMUTE);
    } else {
      clarity.event(clarity.SmartEvents.TRACK_FROM_HOME_RECENT);
    }
    return emit('track', plate, trip ? { trip } : null);
  }
  if (act === 'quick-route') {
    const from = btn.dataset.from;
    const to = btn.dataset.to;
    stats.track('act:search-route', `${from} to ${to}`);
    clarity.event(clarity.SmartEvents.ROUTES_SEARCH_SUBMIT);
    return emit('set-stations', { fromName: from, toName: to }, true);
  }
  if (act === 'add-commute') {
    emit('nav', 'routes');
    // Land in the field, not just on the screen. This is the primary call to action for the
    // app's best feature, and it used to hand over two empty inputs with nothing focused —
    // an extra tap before you could begin typing the thing you came to type.
    setTimeout(() => {
      const from = document.querySelector('#from');
      if (from && !from.value) from.focus();
    }, 260);
    return;
  }
  if (act === 'open-commute') {
    const commute = store.commutes.list().find((c) => c.id === id);
    if (commute) {
      clarity.event(clarity.SmartEvents.ROUTES_SEARCH_SUBMIT);
      emit('set-stations', resolve(commute), true);
    }
    return;
  }
  if (act === 'flip') {
    // Overrides the clock's guess for this session without rewriting what was saved.
    const commute = store.commutes.list().find((c) => c.id === id);
    if (!commute) return;
    directionOverrides.set(id, activeDirection(commute) === 'reverse' ? 'forward' : 'reverse');
    render();
    refresh(false);
    return;
  }
  if (act === 'drop-commute') {
    const commute = store.commutes.list().find((c) => c.id === id);
    if (commute && commute.fromId && commute.toId) {
      stats.track('act:commute-remove', `${commute.fromId}>${commute.toId}`);
    }
    store.commutes.remove(id);
    directionOverrides.delete(id);
    clarity.event(clarity.SmartEvents.ROUTES_COMMUTE_REMOVE);
    toast(t('remove'), 'trash');
    render();
  }
}

let isTrackingFromHome = false;
async function trackFromHome(value) {
  if (isTrackingFromHome) return;
  const wanted = (value || '').trim();
  if (!wanted) return;

  isTrackingFromHome = true;
  const btn = $('#home-track-go');
  if (btn) {
    btn.disabled = true;
    btn.classList.add('loading');
  }

  try {
    const parsed = parseUniversalQuery(wanted);
    $('#home-plate').value = '';

    if (parsed?.type === 'pnr') {
      stats.track('act:pnr', parsed.pnr);
      clarity.event(clarity.SmartEvents.PNR_SEARCH_SUBMIT);
      setHomeMode('pnr');
      return await lookupPnrFromHome(parsed.pnr);
    }

    if (parsed?.type === 'route') {
      if (parsed.from.trim().toLowerCase() === parsed.to.trim().toLowerCase()) {
        toast(t('sameStationAlert'), 'alert');
        return;
      }
      stats.recordFirstSearch(wanted, 'route');
      stats.recordFirstAction('route-from-home');
      stats.track('act:search-route', `${parsed.from} to ${parsed.to}`);
      clarity.event(clarity.SmartEvents.ROUTES_SEARCH_SUBMIT);
      toast(t('routeRecognized'), 'route');
      return emit('set-stations', { fromName: parsed.from, toName: parsed.to }, true);
    }

    if (parsed?.type === 'station') {
      stats.recordFirstSearch(wanted, 'station');
      stats.recordFirstAction('station-from-home');
      stats.track('act:search-route', parsed.station);
      clarity.event(clarity.SmartEvents.ROUTES_SEARCH_SUBMIT);
      setHomeMode('route');
      const fromInput = $('#home-route-from');
      const toInput = $('#home-route-to');
      if (fromInput) {
        fromInput.value = parsed.station;
        resolveStationField(fromInput);
      }
      toInput?.focus();
      toast(t('toPlaceholder'), 'pin');
      return;
    }

    let plateToTrack = normalisePlate(parsed?.plate || wanted);
    stats.recordFirstSearch(plateToTrack, 'plate');
    stats.recordFirstAction('track-from-home');
    stats.track('act:track-from-home', plateToTrack);
    clarity.event(clarity.SmartEvents.TRACK_BUS_SUBMIT);
    emit('track', plateToTrack, null);
  } finally {
    setTimeout(() => {
      isTrackingFromHome = false;
      if (btn) {
        btn.disabled = false;
        btn.classList.remove('loading');
      }
    }, 500);
  }
}

const HOME_MODE_ROW_ID = { plate: 'home-plate-row', route: 'home-route-row', pnr: 'home-pnr-row' };

/**
 * Switches between the Plate/Route/PNR rows with a short fade+settle instead of the instant
 * `hidden` jerk a plain attribute toggle gives — `[hidden]` is `display:none !important`
 * (styles.css), which cannot itself be transitioned, so the old row is faded out first and only
 * actually hidden once that finishes, while the new row starts from its own "entering" offset
 * and is un-hidden immediately so the transition has something to animate from.
 */
/**
 * Splits "Rajkot to Morbi" into { from: 'Rajkot', to: 'Morbi' } for the auto-switch into the
 * Route tab — deliberately looser than parseUniversalQuery's own route match, which requires
 * *both* sides to already be non-empty. Here the rider is still mid-sentence ("Rajkot to"), so
 * a missing right side is normal, not a non-match.
 */
function splitRouteText(val) {
  const m = val.match(/^(.*?)\s+(?:to|->|=>|–|—|થી|thi)\s*(.*)$/i) || val.match(/^(.*?)\s+-\s*(.*)$/);
  return m ? { from: m[1].trim(), to: m[2].trim() } : null;
}

function setHomeMode(mode) {
  if (!HOME_MODE_ROW_ID[mode]) mode = 'plate';
  const prevMode = homeMode;
  homeMode = mode;
  $('#home-mode-plate')?.classList.toggle('on', mode === 'plate');
  $('#home-mode-route')?.classList.toggle('on', mode === 'route');
  $('#home-mode-pnr')?.classList.toggle('on', mode === 'pnr');

  if (mode === 'plate') {
    const input = $('#home-plate');
    if (input && !input.value) input.placeholder = t('universalSearchHintCompact') || 'Plate, PNR, or route';
  }

  // The old row disappears immediately rather than fading out — with the three rows stacked in
  // normal document flow, having two visible at once while one fades briefly doubles the
  // layout's height, which is the "heavy" jump a crossfade caused here. Only the row coming in
  // animates, so exactly one row ever occupies space at a time.
  const prevRow = prevMode !== mode ? $('#' + HOME_MODE_ROW_ID[prevMode]) : null;
  const nextRow = $('#' + HOME_MODE_ROW_ID[mode]);
  if (prevRow && prevRow !== nextRow) prevRow.hidden = true;
  if (nextRow) {
    nextRow.classList.add('mode-entering');
    nextRow.hidden = false;
    void nextRow.offsetWidth; // force layout so the entering transform is the animation's start, not a no-op
    requestAnimationFrame(() => nextRow.classList.remove('mode-entering'));
  }
  const focusEl = mode === 'pnr' ? $('#home-pnr') : mode === 'route' ? $('#home-route-from') : $('#home-plate');
  focusEl?.focus();
}

/** Shared by every station-picking field (the universal box's station suggestions, and the two
    Route fields) so the StationName/StationId/StationNameGuj/CityName mapping is only written
    once — a mismatch here is exactly what left the Home dropdown showing blank rows before. */
function stationAutocomplete(input, pop, onPick) {
  return autocomplete(input, pop, {
    fetcher: (q) => api.stations(q),
    render: (s) => `<span class="glyph">${icon('pin', 'i i-sm')}</span>
      <span class="grow"><span class="t1 marquee-if-long"><span>${esc(localName(s.StationName, s.StationNameGuj))}</span></span>
      ${s.CityName ? `<span class="t2">${esc(s.CityName)}</span>` : ''}</span>`,
    onPick: (s) => onPick(s, input),
  });
}

/** Applies a station pick's name + id to an input the same way routes.js's own fields do, so
    the two screens agree on what a "resolved" field looks like. */
function applyStationPick(input, s) {
  input.value = localName(s.StationName, s.StationNameGuj);
  input.dataset.val = s.StationId;
  input.dataset.en = s.StationName;
  input.dataset.gu = s.StationNameGuj || '';
}

/**
 * A typed name the rider never picked from the dropdown still needs to resolve to a real
 * station before a search can run — mirrors the plate box's existing "auto-matched bus" fallback
 * at submit time (trackFromHome), just for stations instead of plates. Returns the resolved
 * {StationId, StationName, StationNameGuj} or null if nothing matched.
 */
async function resolveStationField(input) {
  if (!input) return null;
  if (input.dataset.val && input.dataset.en) {
    return { StationId: input.dataset.val, StationName: input.dataset.en, StationNameGuj: input.dataset.gu || '' };
  }
  const typed = input.value.trim();
  if (!typed) return null;
  try {
    const matches = await api.stations(typed);
    if (matches?.length) {
      applyStationPick(input, matches[0]);
      return matches[0];
    }
  } catch { /* fall through */ }
  return null;
}

function initRouteFields() {
  const fromInput = $('#home-route-from');
  const toInput = $('#home-route-to');
  if (!fromInput || !toInput) return;

  stationAutocomplete(fromInput, $('#home-route-from-ac'), (s) => {
    applyStationPick(fromInput, s);
    toInput.focus(); // "From" resolved — move straight to "To" rather than waiting to be asked
  });
  stationAutocomplete(toInput, $('#home-route-to-ac'), (s) => {
    applyStationPick(toInput, s);
    goRoute(); // both ends are now known — search immediately instead of requiring the button
  });

  $('#home-route-swap')?.addEventListener('click', () => {
    const a = { val: fromInput.dataset.val, en: fromInput.dataset.en, gu: fromInput.dataset.gu, text: fromInput.value };
    const b = { val: toInput.dataset.val, en: toInput.dataset.en, gu: toInput.dataset.gu, text: toInput.value };
    fromInput.value = b.text; fromInput.dataset.val = b.val || ''; fromInput.dataset.en = b.en || ''; fromInput.dataset.gu = b.gu || '';
    toInput.value = a.text; toInput.dataset.val = a.val || ''; toInput.dataset.en = a.en || ''; toInput.dataset.gu = a.gu || '';
  });

  $('#home-route-go')?.addEventListener('click', () => goRoute());
  toInput.addEventListener('keydown', (e) => {
    // Same reasoning as the plate field's Enter handler: gate on an actual highlighted
    // suggestion (aria-activedescendant), not merely an open dropdown.
    if (e.key === 'Enter' && !toInput.hasAttribute('aria-activedescendant')) goRoute();
  });
}

async function goRoute() {
  const fromInput = $('#home-route-from');
  const toInput = $('#home-route-to');
  const [from, to] = await Promise.all([resolveStationField(fromInput), resolveStationField(toInput)]);
  if (!from || !to) {
    toast(t('alertSelectStation'), 'alert');
    return;
  }
  if (from.StationId && to.StationId && String(from.StationId) === String(to.StationId)) {
    toast(t('sameStationAlert'), 'alert');
    return;
  }
  stats.recordFirstSearch(`${from.StationName} to ${to.StationName}`, 'route');
  stats.recordFirstAction('route-from-home');
  stats.track('act:search-route', `${from.StationName} to ${to.StationName}`);
  emit('set-stations', {
    fromId: from.StationId, fromName: from.StationName, fromGu: from.StationNameGuj,
    toId: to.StationId, toName: to.StationName, toGu: to.StationNameGuj,
  }, true);
}

/**
 * A lighter PNR lookup than the Track screen's: no ticket card here, just resolve the plate
 * and hand off to the same tracking flow a plate search uses. Someone who wants ticket details
 * (route, departure, boarding point) still has that on the Track screen's own PNR lookup.
 */
async function lookupPnrFromHome(rawPnr) {
  let pnr = normalisePnr(rawPnr);
  if (!pnr) return;
  if ($('#home-pnr')) $('#home-pnr').value = pnr;
  if (!/^[A-Z0-9]{7,14}$/i.test(pnr)) {
    toast(t('invalidPnr'), 'alert');
    return;
  }
  const btn = $('#home-pnr-go');
  if (btn) { btn.disabled = true; btn.textContent = t('loading'); }
  try {
    const res = await api.pnr(pnr);
    const item = Array.isArray(res) ? res[0] : res;
    const veh = clean(item?.VehicleNo);
    if (!veh || veh === '0') {
      clarity.event(clarity.SmartEvents.PNR_SEARCH_NOT_FOUND);
      toast(t(item ? 'pnrNoVehicle' : 'pnrNotFound'), 'alert');
      return;
    }
    stats.recordFirstSearch(veh, 'plate');
    stats.recordFirstAction('track-from-home');
    stats.track('act:track-from-home', veh);
    clarity.event(clarity.SmartEvents.PNR_SEARCH_SUCCESS);
    $('#home-pnr').value = '';
    emit('track', veh, null);
  } catch (e) {
    clarity.event(clarity.SmartEvents.PNR_SEARCH_NOT_FOUND);
    toast(e.message || t('errGeneric'), 'alert');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = t('lookup'); }
  }
}

export function invalidate() { departures.clear(); statuses.clear(); }
