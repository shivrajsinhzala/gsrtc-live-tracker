/* Track screen: one bus, live on the map.
 *
 * The raw feed gives a dot. What a commuter standing at a stop wants is the answer to
 * "how long until it gets to me, and is it late" — so when we know the trip, this screen
 * polls the route alongside the position and derives that (see insight.js). It also paces
 * its own polling: faster when the bus is closing on your stop, slower when it is parked.
 */

import { api, ApiError } from './api.js';
import { icon, iconFilled, pathD } from './icons.js';
import { createMorph } from '../vendor/morphicons/dom.js';
import { t, localName, OCCUPANCY_KEYS, getLang } from './i18n.js';
import * as store from './store.js';
import * as alerts from './alerts.js';
import * as push from './push.js';
import * as permissions from './permissions.js';
import * as stats from './stats.js';
import * as install from './install.js';
import * as insight from './insight.js';
import * as chime from './chime.js';
import * as clarity from './clarity.js';
import * as conductorFinder from './conductor-finder.js';
import { emit } from './events.js';
import {
  $, esc, clean, distance, num, since, haversineKm, locate,
  toast, autocomplete, emptyState, errorState, skeletons, openSheet, closeSheet, parseUniversalQuery,
  normalisePlate, normalisePnr, formatPlateInput, detectQueryMode, formatDateTime, formatStatus, parseDateMs,
} from './ui.js';
import { createMap, destroyMap, busIcon, stopIcon, meIcon, glideTo, tooltip, fit, brandColour, mutedColour, showBusStands, markStandsNearBus, setRouteStops, calculateBearing } from './map.js';

const TRAIL_MAX = 60;
const TRIP_REFRESH_MS = 30000;

let map, marker, meMarker, trailLine;
let roadTrail = null;         // road-matched coordinates [[lat, lng], ...] from OSRM
let matchingInFlight = false;
let lastMatchedFixCount = 0;
let roadEtaResult = null;     // { minutes, distanceKm, stopIndex, stopId, fetchedAt }
let roadEtaInFlight = false;
let lastRoadEtaTargetKey = '';
let plate = '';
let trip = null;              // { tripId, status, start, route } when we came from a timetable
const knownPlateTrips = new Map();

function getRememberedTrip(plt) {
  if (!plt) return null;
  if (knownPlateTrips.has(plt)) return knownPlateTrips.get(plt);
  try {
    const raw = sessionStorage.getItem(`st.trip.${plt}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.tripId) {
        knownPlateTrips.set(plt, parsed);
        return parsed;
      }
    }
  } catch {}
  return null;
}

function rememberTrip(plt, tr) {
  if (!plt || !tr) return;
  knownPlateTrips.set(plt, tr);
  try {
    sessionStorage.setItem(`st.trip.${plt}`, JSON.stringify(tr));
  } catch {}
}
let timer = null;
let fixes = [];               // {lat,lng,at} — drives movement, speed and the trail
let myPos = null;
let controller = null;
let wakeLock = null;
let lastHeading = null;
let lastTrack = null;
// Dead-reckoning: between real fixes, nudge the marker forward so one fix every 35-60s reads as
// a moving bus. `projAnchor` is the last real fix the projection walks out from — it is reset on
// every genuine fix and NEVER pushed into `fixes`, so movement, speed and the trail stay sourced
// from real GPS only.
let projTimer = null;
let projAnchor = null;        // { lat, lng, at, heading, speedKmh }

/*
 * English place name -> Gujarati, accumulated from every station and stop list the app has
 * already loaded.
 *
 * The live vehicle feed sends place names in Latin script only: `NextLocation`, `LastBusStation`
 * and `RouteName` arrive as "Junagadh", "Jetpur", "Bhiloda to Kodinar". Rendering those raw
 * meant a Gujarati reader saw the route capsule say ભિલોડા → કોડીનાર and the row 40px below it
 * say "Bhiloda to Kodinar" — the same two places, one of them in the script they read more
 * slowly, in the same card. Next stop is the single word worth reading in a half-second glance
 * at a stand, so it is the worst one to leave in the wrong script.
 *
 * The trip's own stop list already carries both names, so the answer is nearly always in hand
 * by the time these rows render. Unknown names fall through to the Latin string unchanged.
 */
const guByEnglish = new Map();

function rememberNames(list) {
  if (!Array.isArray(list)) return;
  for (const s of list) {
    const en = (s?.name || s?.StationName || '').trim();
    const gu = (s?.nameGu || s?.StationNameGuj || '').trim();
    if (en && gu) guByEnglish.set(en.toLowerCase(), gu);
  }
}

/** Localise a bare upstream place name. Falls back to what the feed sent. */
function localStation(name) {
  const en = (name || '').trim();
  if (!en) return en;
  return localName(en, guByEnglish.get(en.toLowerCase()) || '');
}

/**
 * Route names arrive as "A to B". Translating the halves separately keeps the pattern working
 * without needing the whole string in the gazetteer, and leaves anything unrecognised alone.
 */
function localRouteName(raw) {
  const s = (raw || '').trim();
  if (!s) return s;
  const m = s.match(/^(.+?)\s+(?:to|થી)\s+(.+)$/i);
  if (!m) return localStation(s);
  const a = localStation(m[1]);
  const b = localStation(m[2]);
  if (a === m[1].trim() && b === m[2].trim()) return s;
  return getLang() === 'gu' ? `${a} થી ${b}` : `${a} to ${b}`;
}

// Derived-route state, only populated when we know which trip this is.
let stops = [];
let targetIndex = -1;         // the stop the rider is waiting at
let tripFetchedAt = 0;
let roadIndex = null;        // the real road, once the router has supplied it
let isDetouring = false;      // true if bus drifted off the expected corridor
let detourRoadIndex = null;   // adapted alternate route geometry when detouring
let detourUpcomingStop = null; // upcoming station detected on the alternate path
let detourResolving = false;  // prevents concurrent detour resolution requests
let detourResolvedAt = 0;     // cooldown timestamp for detour route generation
let routeLayer = null;       // the line and its stops, held together so they clear as one
let routeDrawnFor = null;    // 'plate:nextStopIndex' — redraw only when the bracket changes
let lastRow = null;
let crowd = null;            // { total, occupancy, status, replacement } — what riders say
let undoUntil = 0;           // epoch ms until which the last report can be taken back
let occupancyOpen = false;   // the slider is revealed only on a deliberate tap
let undoTimer = null;
let repStops = {};           // stop name -> observed on-time reputation, for the current route
let etaModel = null;         // learned segment-ETA slice for the current route, or null
let etaModelRoute = null;    // the route etaModel was fetched for, to fetch once per route
let lastAlertedIconState = null;   // the alert button's previous `alerted` value, for the morph
// The live poll rebuilds the status card every ~20s. These two let render() tell a genuine
// change from a repaint of identical markup, and a refresh of the same bus from a switch to a
// different one — see the comment on the innerHTML write in render().
let lastRenderHtml = '';
let renderedPlate = '';
let lastChipsHtml = '';
let conductorData = null;   // { conductorMobile, depot, division, serviceClass, startPlace, endPlace, tripCode }
let conductorFetchedFor = ''; // 'plate:origin:destination' already asked for, so it asks once per trip
let conductorOpen = false;   // conductor contact details revealed on-demand
let watchingSince = 0;       // when this plate started being watched, for the alert nudge
let lastPollAt = 0;          // watchdog: how long since a poll was last attempted, not just succeeded
let screenActive = false;    // on the Track screen right now — distinct from `timer`, which a broken schedule() chain can leave null while still "active"
const nudgeDismissed = new Set();   // plates the rider has waved the alert nudge away for
let nudgeCounted = false;    // the suggestion is counted once, not once per 20s poll
let isProgrammaticMove = false; // suppresses userMoved flags during programmatic flyTo / panTo

const INACTIVITY_TIMEOUT_MS = 20 * 60 * 1000; // 20 minutes without user interaction
let lastUserActivity = Date.now();
let isPausedForInactivity = false;
let consecutive404 = 0;
let lastCrowdFetchedAt = 0;
const CROWD_REFRESH_MS = 60 * 1000; // 1 minute between crowd report polls
const MANUAL_REFRESH_COOLDOWN_MS = 6000; // 6 seconds cooldown between manual polls to prevent spam
let lastManualRefreshAt = 0;
let isManualRefreshing = false;

function recordUserActivity() {
  lastUserActivity = Date.now();
  if (isPausedForInactivity) {
    resumeTracking();
  }
}

export function resumeTracking() {
  isPausedForInactivity = false;
  lastUserActivity = Date.now();
  $('#inactivity-pause-banner')?.remove();
  if (plate && screenActive && !document.hidden) {
    poll();
  }
}

function renderInactivityPauseBanner() {
  if ($('#inactivity-pause-banner')) return;
  const statusEl = $('#track-status');
  if (!statusEl) return;
  const banner = document.createElement('div');
  banner.id = 'inactivity-pause-banner';
  banner.className = 'note';
  banner.style.cssText = 'margin: var(--space-2) var(--space-3); display: flex; align-items: center; justify-content: space-between; gap: var(--space-2);';
  banner.innerHTML = `
    <div style="display: flex; align-items: center; gap: var(--space-2); min-width: 0;">
      ${icon('clock', 'i i-sm')}
      <span style="font-size: calc(12.5px * var(--step)); color: var(--ink-2);">${esc(t('trackingPausedInactivity'))}</span>
    </div>
    <button class="btn sm quiet" data-act="resume-tracking" style="flex: none; padding: 0 var(--space-2); min-height: 32px; font-size: calc(12.5px * var(--step));">
      ${esc(t('resume'))}
    </button>
  `;
  statusEl.prepend(banner);
}

/* ------------------------------------------------------------------ setup */
export function init() {
  map = createMap('map', { zoom: 7 });
  showBusStands(map);
  // Once the rider pans the map themselves, stop auto-following until they tap recentre.
  map.on('dragstart', () => {
    if (!isProgrammaticMove) {
      map._stUserMoved = true;
      updateRecenterFab(true);
    }
  });


  const acHandle = autocomplete($('#plate'), $('#plate-ac'), {
    fetcher: async (q) => {
      const mode = detectQueryMode(q);
      if (mode === 'plate' || mode === 'pnr') {
        return api.plates(q);
      }
      // Text mode: station suggestions — format them so onPick knows it's a station
      const stations = await api.stations(q);
      rememberNames(stations);
      return stations.map((s) => ({
        _station: true,
        name: s.StationName,
        nameGu: s.StationNameGuj,
        id: s.StationId,
        city: s.CityName,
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
        // User picked a station from autocomplete — treat it as a route search
        return emit('set-stations', { fromId: r.id, fromName: r.name, fromGu: r.nameGu }, false);
      }
      return start(r.plate);
    },
  });

  $('#plate').addEventListener('input', (e) => {
    const val = e.target.value;
    const mode = detectQueryMode(val);

    // In text/route/station mode: allow free typing with spaces
    if (mode === 'text' || mode === 'station' || mode === 'route') return;

    // In PNR mode: uppercase and normalise leading G
    if (mode === 'pnr') {
      e.target.value = normalisePnr(val);
      return;
    }

    // In plate mode: apply live formatter but never block backspace
    if (e.inputType === 'deleteContentBackward') return;
    const formatted = formatPlateInput(val);
    if (formatted && formatted !== val && !val.endsWith('-')) {
      e.target.value = formatted;
    }
  });

  $('#track-go').addEventListener('click', () => start($('#plate').value));
  $('#plate').addEventListener('keydown', (e) => {
    // Gate on an actual highlighted suggestion (aria-activedescendant), not merely an open
    // dropdown — aria-expanded flips true the instant results appear, before anything is
    // selected, which used to swallow Enter on the near-universal "just typed, hit Enter" path.
    if (e.key === 'Enter' && !$('#plate').hasAttribute('aria-activedescendant')) start($('#plate').value);
  });

  $('#track-mode')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mode]');
    if (!btn) return;
    // Route carries no field of its own on this screen — it hands off to the screen that
    // already owns that search, rather than toggling plate/PNR row visibility here.
    if (btn.dataset.mode === 'route') { emit('nav', 'routes'); return; }
    setTrackMode(btn.dataset.mode);
  });

  // The occupancy slider. `input` only repaints; `change` fires on release and is what reports,
  // so dragging across the scale does not file four claims on the way to the fifth.
  $('#track-status')?.addEventListener('input', (e) => {
    const range = e.target.closest('[data-occ-range]');
    if (range) paintOccupancy(Number(range.value));
  });
  $('#track-status')?.addEventListener('change', (e) => {
    const range = e.target.closest('[data-occ-range]');
    if (range) sendReport('headcount', { headcount: Number(range.value) });
  });

  $('#pnr')?.addEventListener('input', (e) => {
    const val = e.target.value;
    const norm = normalisePnr(val);
    if (norm !== val && norm.startsWith('G') && norm.length >= 8) {
      e.target.value = norm;
    }
  });
  $('#pnr')?.addEventListener('blur', (e) => {
    const norm = normalisePnr(e.target.value);
    if (norm) e.target.value = norm;
  });
  $('#pnr-go')?.addEventListener('click', () => lookupPnr($('#pnr').value));
  $('#pnr')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') lookupPnr($('#pnr').value);
  });
  $('#pnr-card')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act="view-ticket"]');
    if (btn) openTicketSheet(btn.dataset.pnr);
  });

  renderFabs();
  // The tracking header sits outside #track-status, so it needs its own listener rather than
  // riding the delegated one on the status card.
  $('#track-change-btn')?.addEventListener('click', changeBus);

  $('#map-maps-btn')?.addEventListener('click', onStatusClick);
  $('#map-fabs')?.addEventListener('click', onStatusClick);
  $('#track-status')?.addEventListener('click', onStatusClick);
  $('#track-chips').addEventListener('click', (e) => {
    // Dismiss is checked first: it sits inside the chip, so a plain [data-plate] lookup would
    // match the surrounding button and start tracking the bus being removed.
    const forget = e.target.closest('[data-forget-recent]');
    if (forget) {
      store.recents.removePlate(forget.dataset.forgetRecent);
      return renderChips();
    }
    const chip = e.target.closest('[data-plate]');
    if (chip) start(chip.dataset.plate);
  });

  // Automatic: stop burning requests on a tab nobody is looking at, pick straight back up
  // when they return, and recover by itself when the connection comes back.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { stopPolling(); releaseWakeLock(); }
    else if (plate && screenActive) { poll(); requestWakeLock(); }
  });
  window.addEventListener('online', () => {
    if (plate && !document.hidden && screenActive) {
      $('#track-status')?.querySelector('.offline-snapshot-pill')?.remove();
      poll();
    }
  });
  window.addEventListener('offline', () => {
    if (plate && !document.hidden && lastRow && fixes.length > 0) {
      renderOfflineOrError({ kind: 'network' });
    }
  });

  ['pointerdown', 'keydown', 'touchstart', 'scroll', 'click'].forEach((ev) => {
    window.addEventListener(ev, () => {
      recordUserActivity();
      if (plate && screenActive && store.settings.get().keepAwake === true) {
        if (!wakeLock) requestWakeLock();
        else resetWakeLockTimer();
      }
    }, { passive: true });
  });

  // Watchdog: a mobile browser can silently drop a setTimeout chain (screen lock, memory
  // pressure, a stalled promise) with no error to catch — the polling loop just goes quiet.
  // If it's been far longer than any legitimate poll interval, force one rather than leave
  // the rider staring at a bus that stopped moving.
  setInterval(() => {
    if (!plate || document.hidden || !screenActive || isPausedForInactivity) return;
    if (Date.now() - lastUserActivity > INACTIVITY_TIMEOUT_MS) {
      isPausedForInactivity = true;
      stopPolling();
      renderInactivityPauseBanner();
      return;
    }
    if (consecutive404 >= 3) return;
    if (Date.now() - lastPollAt > 45000) poll();
  }, 15000);

  renderChips();
  renderIdle();
}

function setTrackMode(mode) {
  const isPnr = mode === 'pnr';
  $('#plate-row')?.toggleAttribute('hidden', isPnr);
  $('#pnr-row')?.toggleAttribute('hidden', !isPnr);
  $('#track-mode-plate')?.classList.toggle('on', !isPnr);
  $('#track-mode-pnr')?.classList.toggle('on', isPnr);
  if (!isPnr) $('#pnr-card').style.display = 'none';
  (isPnr ? $('#pnr') : $('#plate'))?.focus();
}

export async function lookupPnr(rawPnr) {
  setTrackMode('pnr');
  let pnr = normalisePnr(rawPnr);
  if (!pnr) return;
  if ($('#pnr')) $('#pnr').value = pnr;
  if (!/^[A-Z0-9]{7,14}$/i.test(pnr)) {
    toast(t('invalidPnr'), 'alert');
    return;
  }
  const btn = $('#pnr-go');
  const card = $('#pnr-card');
  if (btn) { btn.disabled = true; btn.textContent = t('loading'); }
  try {
    const res = await api.pnr(pnr);
    const item = Array.isArray(res) ? res[0] : res;
    if (!item || !item.VehicleNo) {
      if (card) {
        card.style.display = 'block';
        card.innerHTML = `<div class="note warn">${icon('alert', 'i i-sm')}<div>${esc(t('pnrNotFound'))}</div></div>`;
      }
      toast(t('pnrNotFound'), 'alert');
      return;
    }

    const veh = clean(item.VehicleNo);
    const route = clean(item.RounteName);
    const dep = clean(item.DepartureDateTime);
    const status = clean(item.Status);
    const nextLoc = clean(item.NextLocation);

    if (card) {
      card.style.display = 'block';
      card.innerHTML = `
        <div class="row" style="justify-content:space-between;align-items:center;">
          <div>
            <span class="badge ${/run/i.test(status) ? 'badge-live' : ''}">${esc(status || 'Booked')}</span>
            <strong style="margin-left:8px;font-size:calc(15px*var(--step));">PNR: ${esc(pnr)}</strong>
          </div>
          <button class="btn sm ghost" data-act="view-ticket" data-pnr="${esc(pnr)}">${icon('ticket', 'i i-sm')}${esc(t('ticketDetails'))}</button>
        </div>
        ${route ? `<div class="kv"><span class="k">${esc(t('route'))}</span><span class="v">${esc(route)}</span></div>` : ''}
        ${dep ? `<div class="kv"><span class="k">${esc(t('departs'))}</span><span class="v">${esc(dep)}</span></div>` : ''}
        ${veh && veh !== '0' ? `<div class="kv"><span class="k">${esc(t('plateLabel'))}</span><span class="v" style="font-weight:700;color:var(--brand);">${esc(veh)}</span></div>` : ''}
        ${nextLoc ? `<div class="kv"><span class="k">${esc(t('nextStop'))}</span><span class="v">${esc(nextLoc)}</span></div>` : ''}
      `;
    }

    if (veh && veh !== '0') {
      start(veh);
    } else {
      toast(t('pnrNoVehicle'), 'info');
    }
  } catch (e) {
    if (card) {
      card.style.display = 'block';
      card.innerHTML = `<div class="note warn">${icon('alert', 'i i-sm')}<div>${esc(e.message || t('errGeneric'))}</div></div>`;
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = t('lookup'); }
  }
}

/** The operator sends seat numbers as a comma-joined list with a stray leading comma
 * when there is only one (e.g. ",16"): strip the leading/trailing punctuation, keep the seats. */
function cleanSeatNo(value) {
  return String(value || '').replace(/^[,\s]+|[,\s]+$/g, '');
}

/**
 * A ticket's boarding point, resolved to a station in the gazetteer.
 *
 * A ticket names a *pickup point* ("RAJKOT MADHAPAR BUSSTAND", "MORBI NEW"); the timetable is
 * keyed on *stations* ("Rajkot", "Morbi"). Neither of those pickup names matches anything in
 * the station list, so the full string is tried first and trailing words are dropped until
 * something does — "RAJKOT MADHAPAR BUSSTAND" → "RAJKOT MADHAPAR" → "RAJKOT".
 *
 * This is a best guess and is deliberately treated as one. "SURAT KAMREJ" resolves to Surat,
 * the city, not Kamrej — so nothing here ever writes a commute by itself. It fills in the
 * Routes search and stops, leaving the rider looking at exactly which two stations were chosen
 * with the existing Save-commute button one tap away once they agree.
 */
async function resolveStation(name) {
  const words = clean(name).split(/\s+/).filter(Boolean);
  for (let i = words.length; i > 0; i -= 1) {
    try {
      const rows = await api.stations(words.slice(0, i).join(' '));
      if (rows?.length) return rows[0];
    } catch { /* try a shorter query */ }
  }
  return null;
}

/** Fills the Routes search with a ticket's two ends, for the rider to confirm. */
async function routeFromTicket(fromPlace, toPlace, btn) {
  if (btn) { btn.disabled = true; btn.textContent = t('loading'); }
  try {
    const [from, to] = await Promise.all([resolveStation(fromPlace), resolveStation(toPlace)]);
    if (!from || !to) { toast(t('ticketRouteUnknown'), 'alert'); return; }
    closeSheet();
    emit('set-stations', {
      fromId: String(from.StationId), fromName: clean(from.StationName), fromGu: clean(from.StationNameGuj),
      toId: String(to.StationId), toName: clean(to.StationName), toGu: clean(to.StationNameGuj),
    }, true);
  } catch {
    toast(t('errGeneric'), 'alert');
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon('route', 'i i-sm')}${esc(t('ticketFindBuses'))}`; }
  }
}

async function openTicketSheet(rawPnrNo) {
  const pnrNo = normalisePnr(rawPnrNo);
  const body = document.createElement('div');
  body.className = 'pad-3 flow';
  body.innerHTML = `
    <div class="field">
      <span class="lead">${icon('phone', 'i i-sm')}</span>
      <input id="tkt-mobile" class="input" type="tel" inputmode="numeric" placeholder="${esc(t('mobileNumber'))} (10 digits)" maxlength="10" />
    </div>
    <button class="btn block" id="tkt-fetch">${icon('ticket', 'i i-sm')}${esc(t('ticketDetails'))}</button>
    <div id="tkt-result" class="flow" style="margin-top:var(--space-2);"></div>
  `;

  const doFetch = async () => {
    const mobile = ($('#tkt-mobile', body)?.value || '').trim();
    if (!/^\d{10}$/.test(mobile)) {
      toast(t('mobileNumber'), 'alert');
      return;
    }
    const resEl = $('#tkt-result', body);
    const fetchBtn = $('#tkt-fetch', body);
    if (fetchBtn) fetchBtn.disabled = true;
    if (resEl) resEl.innerHTML = `<div class="center" style="padding:var(--space-3);">${icon('refresh', 'i spin')}</div>`;
    try {
      const rows = await api.ticket({ pnr: pnrNo, mobile });
      const row = Array.isArray(rows) ? rows[0] : rows;
      if (!row || (!row.SeatNo && !row.FromPlace)) {
        if (resEl) resEl.innerHTML = `<div class="note warn">${icon('alert', 'i i-sm')}<div>${esc(t('pnrNotFound'))}</div></div>`;
        return;
      }
      if (resEl) {
        const rows = [
          ['signpost', t('pickup'), row.PickupPointName
            ? `${esc(row.PickupPointName)}${row.PickupPointTime ? ` &middot; ${esc(row.PickupPointTime)}` : ''}` : ''],
          ['flag', t('dropoff'), row.DropoffPoint ? esc(row.DropoffPoint) : ''],
          // DateTime already carries the full date (and, unlike DateofJourney, the time of
          // booking) — showing both stitched "26-08-2026 26-08-2026 14:52:01" the date twice.
          ['calendar', t('date'), (row.DateTime || row.DateofJourney) ? esc(row.DateTime || row.DateofJourney) : ''],
        ].filter(([, , v]) => v);

        resEl.innerHTML = `
          <div class="ticket">
            <div class="ticket-top">
              <div class="ticket-route">
                <div class="ticket-leg"><span class="leg-k">${esc(t('from'))}</span><span class="leg-v">${esc(row.FromPlace || '')}</span></div>
                <div class="ticket-leg"><span class="leg-k">${esc(t('to'))}</span><span class="leg-v">${esc(row.ToPlace || '')}</span></div>
              </div>
              ${row.ClassofService ? `<span class="badge brand">${esc(row.ClassofService)}</span>` : ''}
            </div>
            <div class="ticket-stats">
              <div class="t-stat"><span class="v">${esc(cleanSeatNo(row.SeatNo)) || '&mdash;'}</span><span class="k">${esc(t('seatNo'))}</span></div>
              <div class="t-stat"><span class="v">₹${esc(row.TotalFare || '0')}</span><span class="k">${esc(t('fare'))}</span></div>
            </div>
            ${rows.length ? `
              <div class="ticket-tear"></div>
              <div class="ticket-rows">
                ${rows.map(([g, k, v]) => `
                  <div class="ticket-row">
                    <span class="row-glyph">${icon(g, 'i i-sm')}</span>
                    <span class="row-body">
                      <span class="row-k">${esc(k)}</span>
                      <span class="row-v">${v}</span>
                    </span>
                  </div>`).join('')}
              </div>` : ''}
          </div>
          ${row.FromPlace && row.ToPlace ? `
            <button class="btn ghost block" data-act="ticket-route"
              data-from="${esc(row.FromPlace)}" data-to="${esc(row.ToPlace)}"
              style="margin-top:var(--space-2);">
              ${icon('route', 'i i-sm')}${esc(t('ticketFindBuses'))}</button>` : ''}
        `;

        try {
          const points = await api.pickupPoints({ pnr: pnrNo, trip: row.TripCode || '0' });
          if (points && points.length > 0) {
            const stopsHtml = points.map((p, idx) => `
              <div class="row" style="align-items:center;gap:10px;padding:6px 0;border-bottom:1px solid var(--line-2);">
                <span class="badge sm" style="background:var(--surface-2);color:var(--ink-2);">${idx + 1}</span>
                <span style="flex:1;font-weight:600;font-size:calc(13.5px*var(--step));">${esc(p.PickPointName || '')}</span>
                <span style="color:var(--ink-3);font-size:calc(12px*var(--step));">${esc(p.PickupPointTime || '')}</span>
              </div>
            `).join('');
            resEl.innerHTML += `
              <div class="card pad flow" style="margin-top:var(--space-2);">
                <h2 class="sec-title" style="margin: 0 0 var(--space-1) 0;">${esc(t('pickupPoints'))}</h2>
                ${stopsHtml}
              </div>
            `;
          }
        } catch { /* optional enhancement */ }
      }
    } catch (err) {
      if (resEl) resEl.innerHTML = `<div class="note warn">${icon('alert', 'i i-sm')}<div>${esc(err.message || t('errGeneric'))}</div></div>`;
    } finally {
      if (fetchBtn) fetchBtn.disabled = false;
    }
  };

  $('#tkt-fetch', body)?.addEventListener('click', doFetch);
  $('#tkt-mobile', body)?.addEventListener('keydown', (e) => { if (e.key === 'Enter') doFetch(); });
  // Delegated: the ticket card is re-rendered by doFetch(), so a direct listener would be lost.
  body.addEventListener('click', (e) => {
    const go = e.target.closest('[data-act="ticket-route"]');
    if (go) routeFromTicket(go.dataset.from, go.dataset.to, go);
  });

  openSheet({
    title: t('ticketDetails'),
    subtitle: `PNR: ${pnrNo}`,
    body,
  });
}

export function onShow() {
  screenActive = true;
  recordUserActivity();
  setTimeout(() => map?.invalidateSize(), 60);
  renderChips();
  if (!plate) {
    renderIdle();
  } else {
    if (!timer && !document.hidden && !isPausedForInactivity) poll();
    requestWakeLock();
  }
  ensureMyLocation();
}

export function onHide() { screenActive = false; stopPolling(); releaseWakeLock(); }

/** Entry point used by every other screen. */
/**
 * Whether a bus is being watched right now.
 *
 * Used by the update path: a new build should not reload the page out from under someone
 * following their bus across the map. It waits until they have left the screen.
 */
export function isActive() {
  return Boolean(plate && timer);
}

let trackSessionSeq = 0;

/**
 * Collapses the search controls once a bus is actually being tracked.
 *
 * Home owns the universal search now, so keeping a second full-width search box on this screen
 * under a live map is the same field twice — on a 390px phone it pushed the map and the status
 * card below the fold. While tracking, the mode switcher and both input rows give way to a one
 * line header naming the bus, with a single way back to the picker.
 */
function updateTrackSearchVisibility(active) {
  const header = $('#track-active-header');
  const plateEl = $('#track-active-plate');
  const hide = Boolean(active);

  const seg = $('#track-mode');
  if (seg) seg.hidden = hide;
  const chips = $('#track-chips');
  if (chips) chips.hidden = hide;
  if (hide) {
    $('#plate-row')?.toggleAttribute('hidden', true);
    $('#pnr-row')?.toggleAttribute('hidden', true);
  } else {
    // Restore whichever row the mode switcher was last on. Read it off the switcher rather
    // than calling setTrackMode, which focuses the field — restoring the search after a poll
    // ends should not pull the keyboard up on a phone.
    const isPnr = Boolean($('#track-mode-pnr')?.classList.contains('on'));
    $('#plate-row')?.toggleAttribute('hidden', isPnr);
    $('#pnr-row')?.toggleAttribute('hidden', !isPnr);
  }

  if (header) header.hidden = !hide;
  if (plateEl) plateEl.textContent = hide ? (plate || '') : '';
  const label = $('#track-active-header .tah-label');
  if (label) label.textContent = t('tracking');
  const changeBtn = $('#track-change-btn');
  if (changeBtn) changeBtn.textContent = t('changeBus');
}

/** Back to the picker from the tracking header: stop following, restore the search, focus it. */
function changeBus() {
  stopPolling();
  updateTrackSearchVisibility(false);
  setTrackMode('plate');
  const input = $('#plate');
  if (input) {
    input.value = '';
    input.focus();
  }
}

function resetBusTracking() {
  stopPolling();
  fixes = [];
  projAnchor = null;
  renderFabs();   // a new bus has no position yet, so nothing to recentre on
  trailLine?.remove(); trailLine = null;
  roadTrail = null;
  matchingInFlight = false;
  lastMatchedFixCount = 0;
  roadEtaResult = null;
  roadEtaInFlight = false;
  lastRoadEtaTargetKey = '';
  stops = []; targetIndex = -1; tripFetchedAt = 0; lastRow = null; crowd = null;
  corridorResolvingFor = '';
  lastHeading = null;
  lastTrack = null;
  repStops = {};
  conductorData = null; conductorFetchedFor = ''; conductorOpen = false;
  watchingSince = 0;
  nudgeCounted = false;
  occupancyOpen = false;
  clearUndo();
  roadIndex = null;
  isDetouring = false;
  detourRoadIndex = null;
  detourUpcomingStop = null;
  detourResolving = false;
  detourResolvedAt = 0;
  trip = null;
  marker?.remove(); marker = null;
  if (routeLayer && map) map.removeLayer(routeLayer);
  routeLayer = null; routeDrawnFor = null;
  if (map) map._stUserMoved = false;
  lastAlertedIconState = null;
}

let isStartingTrack = false;
let lastStartTime = 0;
let lastStartPlate = '';

export async function start(nextPlate, context = null) {
  const raw = String(nextPlate || '').trim();
  if (!raw) {
    // Give the user clear feedback rather than silently doing nothing.
    const inputEl = $('#plate');
    if (inputEl) {
      inputEl.classList.add('input-shake');
      setTimeout(() => inputEl.classList.remove('input-shake'), 400);
    }
    toast(t('plateEmpty'), 'alert');
    return;
  }

  const now = Date.now();
  if (isStartingTrack && now - lastStartTime < 600 && raw === lastStartPlate) {
    return;
  }
  isStartingTrack = true;
  lastStartTime = now;
  lastStartPlate = raw;

  const trackBtn = $('#track-go');
  if (trackBtn) {
    trackBtn.disabled = true;
    trackBtn.classList.add('loading');
  }

  try {
    const parsed = parseUniversalQuery(raw);
    if (parsed?.type === 'pnr') {
      stats.track('act:pnr', parsed.pnr);
      clarity.event(clarity.SmartEvents.PNR_SEARCH_SUBMIT);
      setTrackMode('pnr');
      return await lookupPnr(parsed.pnr);
    }
    if (parsed?.type === 'route') {
      stats.track('act:search-route', `${parsed.from} to ${parsed.to}`);
      toast(t('routeRecognized'), 'route');
      return emit('set-stations', { fromName: parsed.from, toName: parsed.to }, true);
    }
    if (parsed?.type === 'station') {
      stats.track('act:search-route', parsed.station);
      return emit('set-stations', { fromName: parsed.station }, false);
    }

    let next = normalisePlate(parsed?.plate || nextPlate);
    if (!next) return;

    const mySeq = ++trackSessionSeq;
    const prevPlate = plate;
    if (next !== prevPlate) {
      resetBusTracking();
    }
    plate = next;
    $('#plate').value = next;
    $('#plate').dataset.val = next;

    // Show immediate loading indicator so user gets instant visual feedback
    const statusEl = $('#track-status');
    if (statusEl) statusEl.innerHTML = `<div class="pad-3">${skeletons(3)}</div>`;

    try {
      const matches = await api.plates(raw);
      if (mySeq !== trackSessionSeq) return;
      if (matches?.length && matches[0].plate !== next) {
        const corrected = matches[0].plate;
        if (corrected !== plate) {
          resetBusTracking();
          next = corrected;
          plate = next;
          $('#plate').value = next;
          $('#plate').dataset.val = next;
          toast(t('autoMatchedPlate', { plate: next }), 'info');
        }
      }
    } catch { /* proceed */ }

    if (mySeq !== trackSessionSeq) return;
    if (context?.trip) {
      trip = context.trip;
      rememberTrip(next, context.trip);
      if (raw && raw !== next) rememberTrip(raw, context.trip);
    } else {
      const remembered = getRememberedTrip(next) || (raw ? getRememberedTrip(raw) : null);
      if (remembered) trip = remembered;
    }
    $('#plate').value = next;
    $('#plate').dataset.val = next;
    // Note: pushPlate is intentionally NOT called here. We only save to Recent once a real
    // API result confirms the plate exists (in handleRow). Saving here would persist
    // invalid/mistyped plates like GJ-00-XX-9999 before we know whether they are real.
    stats.recordFirstSearch(next, 'plate');
    stats.recordFirstAction('track-plate');
    stats.track('act:track', next);
    clarity.event(clarity.SmartEvents.TRACK_BUS_SUBMIT);
    clarity.tag('active_plate', next);
    renderChips();
    updateTrackSearchVisibility(true);
    emit('nav', 'track');
    requestWakeLock();
    ensureMyLocation();
    lastUserActivity = Date.now();
    isPausedForInactivity = false;
    consecutive404 = 0;
    lastCrowdFetchedAt = 0;
    $('#inactivity-pause-banner')?.remove();
    if (!watchingSince) watchingSince = Date.now();
    poll();
    fetchConductorInfo(next);
    maybeNudgeSave(next);
  } finally {
    setTimeout(() => {
      isStartingTrack = false;
      if (trackBtn) {
        trackBtn.disabled = false;
        trackBtn.classList.remove('loading');
      }
    }, 500);
  }
}

const SAVE_NUDGE_KEY = 'st.track.saveNudge';
const SAVE_NUDGE_AT = 3; // asked after the 3rd manual track — enough to be a pattern, not a fluke

/** A rider who keeps re-typing the same plate has the exact problem "save this bus" solves. */
function maybeNudgeSave(forPlate) {
  if (store.buses.has(forPlate)) return;
  let map = {};
  try { map = JSON.parse(localStorage.getItem(SAVE_NUDGE_KEY) || '{}'); } catch { /* ignore */ }
  const entry = map[forPlate] || { n: 0, asked: false };
  entry.n += 1;
  if (entry.n === SAVE_NUDGE_AT && !entry.asked) {
    entry.asked = true;
    toast(t('saveNudge'), 'star');
  }
  map[forPlate] = entry;
  try { localStorage.setItem(SAVE_NUDGE_KEY, JSON.stringify(map)); } catch { /* private mode */ }
}

const normalise = (v) => (v || '').toString().trim().toUpperCase().replace(/\s+/g, '');

/* ------------------------------------------------------------------ screen wake lock */
let wakeLockTimeout = null;

function resetWakeLockTimer() {
  if (wakeLockTimeout) {
    clearTimeout(wakeLockTimeout);
    wakeLockTimeout = null;
  }
  // Auto-release after 5 minutes of no user interaction so forgotten screens don't drain the battery
  wakeLockTimeout = setTimeout(() => {
    releaseWakeLock();
  }, 5 * 60 * 1000);
}

/** Holding the phone at a stop watching the bus approach should not need thumb taps. */
async function requestWakeLock() {
  const s = store.settings.get();
  // Only acquire if enabled in settings and battery saver is not active
  if (s.keepAwake !== true || document.body.classList.contains('battery-saver')) {
    releaseWakeLock();
    return;
  }
  if (wakeLock || !('wakeLock' in navigator) || document.hidden || !screenActive) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
    resetWakeLockTimer();
  } catch { wakeLock = null; }
}

function releaseWakeLock() {
  if (wakeLockTimeout) {
    clearTimeout(wakeLockTimeout);
    wakeLockTimeout = null;
  }
  try { wakeLock?.release(); } catch { /* already gone */ }
  wakeLock = null;
}

/* ------------------------------------------------------------------ polling */
function stopPolling() {
  clearTimeout(timer);
  timer = null;
  controller?.abort();
  controller = null;
  stopProjection();
}

/** Automatic pacing: the interval follows what the bus is doing, not a fixed clock. */
function schedule(forceSeconds = null) {
  clearTimeout(timer);
  if (document.hidden || !screenActive || isPausedForInactivity) return;
  if (forceSeconds) {
    timer = setTimeout(poll, forceSeconds * 1000);
    return;
  }
  const s = store.settings.get();
  const isBatterySaver = document.body.classList.contains('battery-saver') || s.batterySaver;
  const base = Math.max(10, isBatterySaver ? Math.max(30, s.refresh) : s.refresh);
  const eta = currentEta();
  const seconds = insight.pollInterval(base, {
    movement: insight.movementFrom(fixes).state,
    etaMinutes: eta?.minutes ?? null,
    freshness: insight.freshness(fixes[fixes.length - 1]?.at),
  });
  timer = setTimeout(poll, seconds * 1000);
}

async function poll() {
  if (!plate || !screenActive) return;
  if (Date.now() - lastUserActivity > INACTIVITY_TIMEOUT_MS) {
    isPausedForInactivity = true;
    stopPolling();
    renderInactivityPauseBanner();
    return;
  }
  lastPollAt = Date.now();
  const mine = plate;
  controller?.abort();
  controller = new AbortController();
  try {
    if (Date.now() - lastCrowdFetchedAt > CROWD_REFRESH_MS) {
      lastCrowdFetchedAt = Date.now();
      refreshCrowd(mine);
    }
    const { vehicle, track, meta } = await api.vehicle(mine, {
      focus: true,
      tripId: trip?.tripId,
      start: trip?.start,
      signal: controller.signal,
    });
    if (mine !== plate || !screenActive) return;
    consecutive404 = 0;
    lastTrack = track || null;
    if (track?.fixes?.length) adoptServerFixes(track.fixes, track.trail);
    handleRow(vehicle, track, meta);
    if (Date.now() - tripFetchedAt > TRIP_REFRESH_MS && (trip?.tripId || vehicle?.RouteName || hasLiveRouteInfo(vehicle))) {
      refreshTrip(mine);
    }
  } catch (e) {
    if (e?.kind === 'abort' || e?.name === 'AbortError' || (e instanceof ApiError && e.kind === 'abort') || controller?.signal?.aborted) return;
    if (mine !== plate || !screenActive) return;
    stats.track(
      e instanceof ApiError && e.kind === 'timeout' ? 'err:timeout' : 'err:track-failed',
      `${mine}:${failureTag(e)}`,
    );
    clarity.event(clarity.SmartEvents.TRACK_BUS_ERROR);
    renderOfflineOrError(e);
    if (e instanceof ApiError && (e.status === 404 || e.kind === 'http-404' || e.status === 400)) {
      consecutive404++;
    }
  } finally {
    // schedule() reasons about route geometry to pick the next interval — if that ever throws
    // on a malformed fix, the timer must still get set, or this was the last poll of the trip.
    if (mine === plate && screenActive && !document.hidden && !isPausedForInactivity) {
      if (consecutive404 >= 3) {
        stopPolling();
      } else {
        const backoffSec = consecutive404 > 0 ? 45 : null;
        try { schedule(backoffSec); } catch { timer = setTimeout(poll, 20000); }
        ensureMyLocation();
      }
    }
  }
}

/** What other riders are saying. Never let this failing affect the position display. */
async function refreshCrowd(forPlate) {
  try {
    const data = await api.reports(forPlate, clean(lastRow?.RouteName));
    if (forPlate !== plate) return;
    const changed = JSON.stringify(data) !== JSON.stringify(crowd);
    crowd = data;
    if (changed) render(lastRow, fixes[fixes.length - 1] || null);
  } catch { /* reports are a bonus, not a requirement */ }
}

/** The stop list is what turns a dot into an ETA, so it is refreshed alongside the position. */
async function refreshTrip(forPlate) {
  tripFetchedAt = Date.now();
  try {
    const tId = trip?.tripId || '';
    const rName = trip?.route || clean(lastRow?.RouteName) || '';
    const tStart = trip?.start || clean(lastRow?.DepartureDateTime) || '';
    const rows = await api.trip({ tripId: tId, status: trip?.status ?? 1, start: tStart, plate: forPlate, route: rName });
    if (forPlate !== plate || !rows.length) return;
    stops = insight.normaliseStops(rows);
    render(lastRow, fixes[fixes.length - 1] || null);
    drawRoute();
    loadRoad(forPlate);
    fetchConductorInfo(forPlate);
    // What this route has actually done at each stop, on this same scheduled service — cheap,
    // local, and simply absent on a route nobody has tracked enough times yet. One fetch per
    // trip is enough; the same object is looked up per stop as the target changes.
    // Learned stop-to-stop travel times for this route, so the ETA can prefer what buses have
    // actually done over a straight-line estimate. One fetch per route; absent slice -> geometry.
    if (rName && etaModelRoute !== rName) {
      etaModelRoute = rName;
      api.etaSegments(rName)
        .then((slice) => {
          if (forPlate !== plate || etaModelRoute !== rName) return;
          etaModel = slice && slice.segments && Object.keys(slice.segments).length ? slice : null;
          if (etaModel) render(lastRow, fixes[fixes.length - 1] || null);
        })
        .catch(() => { etaModel = null; });
    }
    if (rName && !Object.keys(repStops).length) {
      api.routeReputation(rName, tStart)
        .then((r) => {
          if (forPlate !== plate) return;
          repStops = r?.stops || {};
          if (Object.keys(repStops).length) render(lastRow, fixes[fixes.length - 1] || null);
        })
        .catch(() => {});
    }
  } catch {
    // Preserve existing stops if we already have them
    if (!stops.length) stops = [];
  }
}

/**
 * The server has been watching this bus continuously, so its history is longer and older
 * than anything this page could have gathered. Take it as the baseline and keep only our
 * own fixes that are newer, rather than waiting two polls to know the speed.
 */
function adoptServerFixes(serverFixes, trail = null) {
  const newest = serverFixes[serverFixes.length - 1]?.at ?? 0;
  const ours = fixes.filter((f) => f.at > newest);
  fixes = [...serverFixes, ...ours].slice(-TRAIL_MAX);
  if (Array.isArray(trail) && trail.length > 1) {
    roadTrail = trail;
    lastMatchedFixCount = fixes.length;
  }
  renderFabs();
}

/**
 * Fetches the route's road line once, and keeps it.
 *
 * With it, "how far off the route is this bus" is measured against the actual road instead of
 * the chord between two sparse stops — where a bus on a perfectly ordinary detour can read as
 * fifty kilometres off course. That is why the straight-line tolerance had to be eight
 * kilometres, and why it can now be one and a half.
 */
/**
 * Conductor contact details for a bus, from our live statewide crew index or on-demand corridor search.
 * Fetched once per plate/trip context.
 */
async function fetchConductorInfo(forPlate) {
  if (!forPlate) return;
  const origin = stops[0]?.name || '';
  const dest = stops[stops.length - 1]?.name || '';
  const key = `${forPlate}:${origin}:${dest}`;
  if (key === conductorFetchedFor && conductorData) return;
  conductorFetchedFor = key;
  try {
    const data = await api.conductor({ plate: forPlate, from: origin, to: dest });
    if (forPlate !== plate) return;
    if (data?.conductorMobile && data.conductorMobile !== conductorData?.conductorMobile) {
      conductorData = data;
      render(lastRow, fixes[fixes.length - 1] || null);
    }
  } catch { /* no conductor is not a failure worth showing */ }
}

async function loadRoad(forPlate) {
  if (roadIndex) return;
  const tId = trip?.tripId || '';
  const rName = trip?.route || clean(lastRow?.RouteName) || '';
  const tStart = trip?.start || clean(lastRow?.DepartureDateTime) || '';
  if (!tId && !rName && !forPlate) return;
  try {
    const line = await api.geometry({ tripId: tId, status: trip?.status ?? 1, start: tStart, plate: forPlate, route: rName });
    if (forPlate !== plate || !line) return;
    roadIndex = insight.buildRoadIndex(line);
    render(lastRow, fixes[fixes.length - 1] || null);
    drawRoute();   // swap the chord for the road now that we have it
  } catch { /* straight lines still work, just less precisely */ }
}

/**
 * Whether the operator's own feed is reporting anything about this bus's trip at all — the
 * same fields render() checks to decide whether to show `positionOnly`. A trip fetched earlier
 * (from a timetable departure, say) can still be sitting in `stops`/`trip` after the live feed
 * has gone quiet on it — e.g. the service has not actually started yet, or has ended — and
 * drawing that stale route while telling the rider "no route info" in the same breath was the
 * map showing a straight line to a stop that had nothing to do with what was on screen.
 */
function hasLiveRouteInfo(row) {
  if (!row) return false;
  return Boolean(clean(row.Status) || clean(row.RouteName) || clean(row.NextLocation)
    || clean(row.ETA) || clean(row.LastBusStation) || clean(row.DepartureDateTime));
}

function handleRow(row, trackData = lastTrack, meta = null) {
  if (!row) return render(null, null);

  clarity.event(clarity.SmartEvents.TRACK_BUS_LOADED);

  const pill = $('#track-status')?.querySelector('.offline-snapshot-pill');
  if (pill) pill.remove();

  if (trackData) lastTrack = trackData;

  if (trip && !hasLiveRouteInfo(row)) {
    trip = null; stops = []; roadIndex = null; targetIndex = -1; repStops = {};
    etaModel = null; etaModelRoute = null;
    corridorResolvingFor = '';
    conductorData = null; conductorFetchedFor = '';
    detourRoadIndex = null;
    detourUpcomingStop = null;
    detourResolving = false;
    detourResolvedAt = 0;
    if (routeLayer && map) map.removeLayer(routeLayer);
    routeLayer = null; routeDrawnFor = null;
  }

  const lat = parseFloat(row.Latitude), lng = parseFloat(row.Longitude);
  const hasFix = isFinite(lat) && isFinite(lng) && !(lat === 0 && lng === 0);
  let pos = null;
  if (hasFix) {
    pos = { lat, lng };
    // Guard against backward glitches: out-of-order stale packets from upstream read replicas
    const activeRoadIndex = (isDetouring && detourRoadIndex) ? detourRoadIndex : (isDetouring ? null : roadIndex);
    if (fixes.length >= 2 && insight.isBackwardGlitch(fixes, pos, { stops, nextLocationName: clean(row?.NextLocation), roadIndex: activeRoadIndex })) {
      // Discard backward fix; retain the latest verified forward position and trail
      pos = fixes[fixes.length - 1];
    } else {
      const prev = fixes[fixes.length - 1];
      // When was this position actually confirmed? The server says so (`meta.asOf`). Stamping every
      // arrival "now" made a 5-minute-old cached position, a depot-derived guess or a station's
      // coordinates read as a live fix ("Live, updated 12s ago") while the operator was down and the
      // official app showed the bus somewhere else. No `meta` means an older server: as before.
      const fixAt = meta ? (meta.asOf || 0) : Date.now();
      if (fixAt && (!prev || (haversineKm(prev, pos) > 0.002 && fixAt >= prev.at))) {
        fixes.push({ ...pos, at: fixAt });
        renderFabs();
      }
      if (fixes.length > TRAIL_MAX) fixes.shift();
      if (fixAt) store.lastSeen.put(plate, { lat, lng, row, at: fixAt });
      // An arrival alert built on an old position would fire, or stay silent, at the wrong moment.
      if (!(meta && meta.stale)) {
        alerts.check(plate, pos, typeof row.Speed === 'number' ? row.Speed : (parseFloat(row.Speed) || 0));
      }
    }
    // The map is the one part of this screen that can fail on its own — it depends on layout
    // and on a third-party library, neither of which the arriving data has any say over.
    // Letting it throw here sent a *drawing* error into poll()'s catch, which cannot tell it
    // from a dead network and so replaced the entire panel — ETA, delay, speed, stops, the lot
    // — with "something went wrong", for data that had arrived perfectly. The bus's own details
    // are worth more than its dot, so they render either way.
    // Still reported, just no longer fatal: catching it here takes it out of the global
    // handler's reach, and a fault we have stopped showing anyone is exactly the kind that
    // goes unnoticed for weeks.
    try {
      drawBus(pos, row, trackData);
    } catch (e) {
      stats.reportError(e, 'track:drawBus');
    }
    // Re-anchor dead reckoning on this real fix. drawBus has just resolved `lastHeading`; pair it
    // with the best speed we have and let the projection walk the dot forward until the next poll.
    const projSpeed = (typeof trackData?.speedKmh === 'number' ? trackData.speedKmh : null)
      ?? insight.speedFrom(fixes).kmh
      ?? (typeof row?.Speed === 'number' ? row.Speed : (parseFloat(row?.Speed) || null));
    const projMoving = trackData?.movement === 'moving'
      || insight.movementFrom(fixes).state === 'moving'
      || (Number.isFinite(projSpeed) && projSpeed >= 5);
    if (projMoving && Number.isFinite(lastHeading) && Number.isFinite(projSpeed) && projSpeed >= 5) {
      projAnchor = {
        lat: pos.lat,
        lng: pos.lng,
        at: fixes[fixes.length - 1]?.at || Date.now(),
        heading: lastHeading,
        speedKmh: projSpeed,
      };
      startProjection();
    } else {
      projAnchor = null;
      stopProjection();
    }
  }

  // When tracked directly by plate (without a trip selected from timetable search),
  // automatically resolve route corridor stations from RouteName/NextLocation/LastBusStation
  // so the dotted route path, origin, and destination appear on the map.
  if (!stops.length && hasLiveRouteInfo(row)) {
    refreshTrip(plate);
    resolveCorridorStops(row, plate);
  }

  // Only save to Recent once we have a confirmed real row — not before the API responds.
  // This prevents invalid plates from appearing in the home screen Recent section.
  if (plate) store.recents.pushPlate(plate);

  render(row, pos);
}

let corridorResolvingFor = '';
/**
 * Resolves corridor stations (origin, passed station, next stop, destination) when tracking
 * a bus directly by plate. Once geocoded, populates `stops` and draws the dotted planned route
 * corridor on the map.
 */
async function resolveCorridorStops(row, forPlate) {
  if (!row || stops.length > 0 || corridorResolvingFor === forPlate) return;
  corridorResolvingFor = forPlate;

  const routeStr = clean(row.RouteName);
  const nextLoc = clean(row.NextLocation);
  const lastStn = clean(row.LastBusStation);

  const places = [];
  if (routeStr && routeStr !== 'N/A') {
    // E.g. "Vapi to Bhuj (Volvo)" -> ["Vapi", "Bhuj"]
    const cleanRoute = routeStr.replace(/\(.*?\)/g, '').trim();
    let parts = cleanRoute.split(/\bto\b|\bvia\b|[-–—/]/i).map((s) => s.trim()).filter((s) => s.length >= 2);
    if (parts.length >= 2) {
      // Check for return trip direction: if the last stop in route matches LastBusStation
      // or first stop matches NextLocation, the bus is likely running in the reverse direction.
      if (lastStn && lastStn !== 'N/A' && parts[parts.length - 1].toLowerCase() === lastStn.toLowerCase()) {
        parts.reverse();
      } else if (nextLoc && nextLoc !== 'N/A' && parts[0].toLowerCase() === nextLoc.toLowerCase()) {
        parts.reverse();
      }

      places.push(parts[0]);
      if (lastStn && lastStn !== 'N/A' && !places.some((p) => p.toLowerCase() === lastStn.toLowerCase())) {
        places.push(lastStn);
      }
      if (nextLoc && nextLoc !== 'N/A' && !places.some((p) => p.toLowerCase() === nextLoc.toLowerCase())) {
        places.push(nextLoc);
      }
      const dest = parts[parts.length - 1];
      if (!places.some((p) => p.toLowerCase() === dest.toLowerCase())) {
        places.push(dest);
      }
    }
  }

  if (places.length < 2) {
    if (lastStn && lastStn !== 'N/A') places.push(lastStn);
    if (nextLoc && nextLoc !== 'N/A' && !places.some((p) => p.toLowerCase() === nextLoc.toLowerCase())) {
      places.push(nextLoc);
    }
  }

  if (places.length < 2) return;

  const resolved = [];
  for (const name of places) {
    try {
      const res = await api.stations(name);
      if (res && res.length) {
        const match = res[0];
        const lat = parseFloat(match.Latitude ?? match.Center_Lat ?? match.lat);
        const lng = parseFloat(match.Longitude ?? match.Center_Lon ?? match.lng);
        if (isFinite(lat) && isFinite(lng) && !resolved.some((s) => s.id === match.StationId)) {
          resolved.push({
            id: match.StationId,
            name: match.StationName,
            nameGu: match.StationNameGuj,
            lat,
            lng,
            index: resolved.length,
          });
        }
      }
    } catch {}
  }

  if (forPlate !== plate || resolved.length < 2) return;

  // Compute cumulative km for the corridor stops
  let cumKm = 0;
  for (let i = 0; i < resolved.length; i++) {
    resolved[i].index = i;
    if (i === 0) {
      resolved[i].km = 0;
    } else {
      cumKm += haversineKm(resolved[i - 1], resolved[i]);
      resolved[i].km = Number(cumKm.toFixed(1));
    }
  }

  stops = resolved;
  drawRoute();
  render(lastRow, fixes[fixes.length - 1] || null);

  // Snap the corridor stops to real Gujarat highways using the router
  if (!roadIndex) {
    try {
      const pts = resolved.map((s) => [s.lat, s.lng]);
      const matched = await api.matchTrail(pts);
      if (matched && matched.length > 1 && forPlate === plate) {
        roadIndex = insight.buildRoadIndex(matched);
        const placed = insight.placeStopsOnRoad(roadIndex, resolved);
        if (placed) {
          placed.forEach((p, i) => {
            if (resolved[i]) resolved[i].km = Number(p.roadKm.toFixed(1));
          });
        }
        drawRoute();
        render(lastRow, fixes[fixes.length - 1] || null);
      }
    } catch { /* straight chord between stops stays as fallback */ }
  }
}

/**
 * Dynamically resolves the alternate route geometry when a bus is detected to be detouring
 * off its planned highway corridor.
 * Combines:
 * 1. The original road corridor up to the divergence vertex.
 * 2. The map-matched GPS fixes traversed along the alternate route.
 * 3. The forward highway route from current position to the destination terminus and any forward stops.
 */
async function resolveDetourRoute(currentPos) {
  if (detourResolving || !currentPos) return;
  detourResolving = true;
  detourResolvedAt = Date.now();
  const forPlate = plate;

  try {
    // 1. Identify the point of divergence along roadIndex (if roadIndex exists)
    let prefixPoints = [];
    if (roadIndex?.points?.length > 1) {
      let divVertex = 0;
      for (let i = fixes.length - 1; i >= 0; i--) {
        const snap = insight.snapToRoad(roadIndex, fixes[i]);
        if (snap && snap.offRouteKm < 0.35) {
          divVertex = snap.vertex;
          break;
        }
      }
      if (divVertex <= 0 && fixes.length > 0) {
        const oldestSnap = insight.snapToRoad(roadIndex, fixes[0]);
        if (oldestSnap) divVertex = oldestSnap.vertex;
      }
      prefixPoints = roadIndex.points.slice(0, Math.max(1, divVertex + 1));
    }

    // 2. Traversed alternate route fixes since divergence
    const detourFixes = [];
    for (const f of fixes) {
      if (roadIndex?.points?.length > 1) {
        const snap = insight.snapToRoad(roadIndex, f);
        if (!snap || snap.offRouteKm >= 0.25) {
          detourFixes.push([f.lat, f.lng]);
        }
      } else {
        detourFixes.push([f.lat, f.lng]);
      }
    }
    if (!detourFixes.some((p) => haversineKm({ lat: p[0], lng: p[1] }, currentPos) < 0.05)) {
      detourFixes.push([currentPos.lat, currentPos.lng]);
    }

    // 3. Look ahead along the alternate corridor for upcoming bus stands / stations
    let detourStation = null;
    const refHeading = lastHeading ?? (detourFixes.length >= 2
      ? calculateBearing(
          { lat: detourFixes[detourFixes.length - 2][0], lng: detourFixes[detourFixes.length - 2][1] },
          currentPos,
        )
      : null);

    try {
      // Bounding box ~8km around current position
      const pad = 0.07;
      const nearbyStands = await api.stops({
        south: currentPos.lat - pad,
        west: currentPos.lng - pad,
        north: currentPos.lat + pad,
        east: currentPos.lng + pad,
      });

      if (Array.isArray(nearbyStands) && nearbyStands.length > 0) {
        const candidates = [];
        for (const stand of nearbyStands) {
          const sLat = parseFloat(stand.lat ?? stand.Latitude);
          const sLng = parseFloat(stand.lng ?? stand.Longitude);
          if (!isFinite(sLat) || !isFinite(sLng)) continue;

          const dist = haversineKm(currentPos, { lat: sLat, lng: sLng });
          // Must be between 200m and 8km ahead of the bus
          if (dist < 0.2 || dist > 8.0) continue;

          // Check if stand is in the forward direction of travel
          const brngToStand = calculateBearing(currentPos, { lat: sLat, lng: sLng });
          if (refHeading != null && brngToStand != null) {
            let diff = Math.abs(brngToStand - refHeading) % 360;
            if (diff > 180) diff = 360 - diff;
            // Within 55 degrees of the bus travel heading (ahead on this road corridor)
            if (diff <= 55) {
              candidates.push({
                id: stand.id ?? stand.StationId,
                name: stand.name ?? stand.StationName,
                nameGu: stand.nameGu ?? stand.StationNameGuj,
                lat: sLat,
                lng: sLng,
                dist,
                diff,
              });
            }
          }
        }

        if (candidates.length > 0) {
          candidates.sort((a, b) => a.dist - b.dist);
          detourStation = candidates[0];
          detourUpcomingStop = detourStation;
        }
      }
    } catch {
      /* stations lookup is opportunistic */
    }

    // 4. Destination and downstream forward stops
    const termStop = stops.length > 1 ? stops[stops.length - 1] : null;
    const waypoints = [[currentPos.lat, currentPos.lng]];

    // If an alternate station was detected ahead on this road, route through it first!
    if (detourStation) {
      waypoints.push([detourStation.lat, detourStation.lng]);
    }

    if (termStop?.lat != null && termStop?.lng != null) {
      const dCurrentToTerm = haversineKm(currentPos, termStop);
      // Collect valid forward stops between current position and terminus
      if (stops.length > 2) {
        const forwardStops = [];
        let prevDistToTerm = dCurrentToTerm;
        for (let i = 1; i < stops.length - 1; i++) {
          const s = stops[i];
          if (s.lat == null || s.lng == null) continue;
          const dStopToTerm = haversineKm(s, termStop);
          if (dStopToTerm < prevDistToTerm - 1) {
            const brngToStop = calculateBearing(currentPos, s);
            const refH = refHeading;
            if (refH != null && brngToStop != null) {
              let diff = Math.abs(brngToStop - refH) % 360;
              if (diff > 180) diff = 360 - diff;
              if (diff <= 95) {
                forwardStops.push([s.lat, s.lng]);
                prevDistToTerm = dStopToTerm;
              }
            } else {
              forwardStops.push([s.lat, s.lng]);
              prevDistToTerm = dStopToTerm;
            }
          }
        }
        waypoints.push(...forwardStops);
      }
      waypoints.push([termStop.lat, termStop.lng]);
    }

    // 4. Request road-matched forward path
    let forwardLine = null;
    if (waypoints.length >= 2) {
      try {
        forwardLine = await api.matchTrail(waypoints);
      } catch {}
    }

    if (forPlate !== plate || !isDetouring) return;

    // 5. Match the traversed detour trail if multiple fixes exist
    let matchedDetour = null;
    if (detourFixes.length >= 2) {
      try {
        matchedDetour = await api.matchTrail(detourFixes);
      } catch {}
    }

    if (forPlate !== plate || !isDetouring) return;

    // 6. Assemble complete adapted route: prefix + detour trail + forward line
    const combined = [...prefixPoints];

    const middle = (matchedDetour && matchedDetour.length > 1) ? matchedDetour : detourFixes;
    for (const pt of middle) {
      const lastPt = combined[combined.length - 1];
      if (!lastPt || haversineKm({ lat: lastPt[0], lng: lastPt[1] }, { lat: pt[0], lng: pt[1] }) > 0.01) {
        combined.push(pt);
      }
    }

    if (forwardLine && forwardLine.length > 1) {
      for (const pt of forwardLine) {
        const lastPt = combined[combined.length - 1];
        if (!lastPt || haversineKm({ lat: lastPt[0], lng: lastPt[1] }, { lat: pt[0], lng: pt[1] }) > 0.01) {
          combined.push(pt);
        }
      }
    } else if (termStop?.lat != null && termStop?.lng != null) {
      combined.push([termStop.lat, termStop.lng]);
    }

    if (combined.length > 1) {
      detourRoadIndex = insight.buildRoadIndex(combined);
      drawRoute();
      render(lastRow, fixes[fixes.length - 1] || null);
    }
  } catch {
    // Non-fatal
  } finally {
    detourResolving = false;
  }
}

/* ------------------------------------------------------------------ derived */
/**
 * Everything route-derived comes from one fix so the three numbers on screen agree with
 * each other. The operator's own "next stop" anchors it; our geometry only refines it.
 */
function routeFix() {
  if (!stops.length) return null;
  const activeIndex = (isDetouring && detourRoadIndex) ? detourRoadIndex : (isDetouring ? null : roadIndex);
  const located = insight.locateOnRoute(
    stops, fixes[fixes.length - 1] || null, clean(lastRow?.NextLocation), activeIndex,
  );
  if (located.km == null || located.confidence === 'low') return null;
  return located;
}

function currentDelay(located = routeFix()) {
  if (!located) return null;
  return insight.delayMinutes(stops, located.km, located.confidence);
}

/**
 * ETA in the shape etaToStop returns, but with the full stop-to-stop legs taken from the learned
 * model (insight.routeEtaMinutes) and only the partial current leg estimated from speed. Returns
 * null — leaving the geometric estimate in charge — when there is no model, no measured speed, the
 * target is the immediate next stop (no full segments to learn from), or the model covers too
 * little of the path to be worth trusting. This refines the distance/speed branch of etaToStop,
 * which is the case the offline backtest showed learned times beat by ~3x on covered segments.
 */
function learnedEta(index, located, speedKmh, geo) {
  if (!etaModel || !trip?.route) return null;
  if (!speedKmh || speedKmh < 8) return null;
  const nextIdx = located.nextIndex >= 0
    ? located.nextIndex : insight.nextStopIndex(stops, located.km);
  if (nextIdx < 0 || index <= nextIdx) return null;
  const legKm = stops[nextIdx]?.km != null ? stops[nextIdx].km - located.km : null;
  if (!(legKm >= 0)) return null;

  const perSegment = (from, to, i) => {
    const dKm = stops[i + 1]?.km != null && stops[i]?.km != null ? stops[i + 1].km - stops[i].km : null;
    return dKm >= 0 ? (dKm / speedKmh) * 60 : null;
  };
  const learned = insight.routeEtaMinutes(etaModel, trip.route, stops, nextIdx, index, perSegment);
  if (!learned || learned.coverage < 0.4) return null;

  return {
    minutes: Math.round((legKm / speedKmh) * 60 + learned.minutes),
    remainingKm: geo?.remainingKm ?? (stops[index].km - located.km),
    passed: false,
    basis: 'learned',
    confidence: learned.confidence,
  };
}

/**
 * Asynchronously triggers real OSRM road distance and driving duration calculation
 * between the bus's latest GPS fix and the target stop.
 */
function triggerRoadEta(lastFix, targetStop, index) {
  if (!lastFix || !targetStop || roadEtaInFlight) return;
  const fLat = parseFloat(lastFix.lat ?? lastFix.Latitude);
  const fLng = parseFloat(lastFix.lng ?? lastFix.Longitude);
  const tLat = parseFloat(targetStop.lat ?? targetStop.Latitude);
  const tLng = parseFloat(targetStop.lng ?? targetStop.Longitude);
  if (!Number.isFinite(fLat) || !Number.isFinite(fLng) || !Number.isFinite(tLat) || !Number.isFinite(tLng)) return;

  const targetKey = `${fLat.toFixed(3)},${fLng.toFixed(3)}->${tLat.toFixed(3)},${tLng.toFixed(3)}`;
  if (lastRoadEtaTargetKey === targetKey && roadEtaResult && (Date.now() - (roadEtaResult.fetchedAt || 0) < 60000)) {
    return;
  }

  roadEtaInFlight = true;
  lastRoadEtaTargetKey = targetKey;
  const forPlate = plate;

  api.roadEta({ lat: fLat, lng: fLng }, { lat: tLat, lng: tLng })
    .then((res) => {
      if (forPlate !== plate) return;
      if (res && Number.isFinite(res.durationMinutes)) {
        roadEtaResult = {
          minutes: res.durationMinutes,
          distanceKm: res.distanceKm,
          stopIndex: index,
          stopId: targetStop.id,
          fetchedAt: Date.now(),
        };
        // Re-render hero card with refined road ETA
        if (lastRow) {
          render(lastRow, lastFix);
        }
      }
    })
    .catch(() => {})
    .finally(() => {
      roadEtaInFlight = false;
    });
}

/** ETA to the rider's chosen stop, or to the next stop on the line if they have not picked one. */
function currentEta() {
  const lastFix = fixes[fixes.length - 1] || null;
  const speedKmh = insight.speedFrom(fixes).kmh;
  const located = routeFix();

  let index = targetIndex >= 0 ? targetIndex : -1;
  if (index < 0 && located) {
    index = located.nextIndex >= 0 ? located.nextIndex : insight.nextStopIndex(stops, located.km);
  }
  // If located is null or nextIndex wasn't found, try matching NextLocation name in stops
  if (index < 0 && stops.length > 0) {
    const nextLocName = clean(lastRow?.NextLocation)?.toLowerCase();
    if (nextLocName && nextLocName !== 'n/a') {
      index = stops.findIndex((s) => (s.name || '').toLowerCase() === nextLocName || (s.nameGu || '').toLowerCase() === nextLocName);
    }
  }

  if (index < 0 || !stops[index]) {
    // If no stop match in stops list, check detour upcoming stop
    if (isDetouring && detourUpcomingStop && lastFix) {
      const phys = insight.physicalEta(lastFix, detourUpcomingStop, speedKmh);
      if (phys) {
        return {
          minutes: phys.minutes,
          remainingKm: phys.roadKm,
          passed: false,
          basis: 'detour_physics',
          confidence: 'fair',
          stop: detourUpcomingStop,
          chosen: false,
        };
      }
    }
    return null;
  }

  const targetStop = stops[index];

  // Trigger real road ETA asynchronously if coordinates are known
  if (lastFix && targetStop.lat != null && targetStop.lng != null) {
    triggerRoadEta(lastFix, targetStop, index);
  }

  // 1. If OSRM real road routing has resolved for this target stop, prefer it over straight lines / raw schedules
  if (roadEtaResult && roadEtaResult.stopIndex === index && Number.isFinite(roadEtaResult.minutes)) {
    const elapsedMinutes = Math.floor((Date.now() - (roadEtaResult.fetchedAt || Date.now())) / 60000);
    const roadMinutes = Math.max(1, roadEtaResult.minutes - elapsedMinutes);
    return {
      minutes: roadMinutes,
      remainingKm: roadEtaResult.distanceKm ?? (targetStop.km != null && located?.km != null ? Math.round(targetStop.km - located.km) : null),
      passed: false,
      basis: 'road_osrm',
      confidence: 'good',
      stop: targetStop,
      chosen: targetIndex >= 0,
    };
  }

  // 2. Schedule-based or distance-based ETA with physics speed clamp
  let geo = null;
  if (located && located.km != null) {
    geo = insight.etaToStop(stops, index, {
      busKm: located.km,
      delay: currentDelay(located),
      speedKmh,
    });
  }

  // Prefer schedule if confident; otherwise learned history over raw speed.
  let eta = (geo && geo.basis === 'schedule') ? geo : (located ? (learnedEta(index, located, speedKmh, geo) || geo) : geo);

  // 3. Physical road coordinate fallback if timetable calculation was null or missing
  if (!eta && lastFix && targetStop.lat != null && targetStop.lng != null) {
    const phys = insight.physicalEta(lastFix, targetStop, speedKmh);
    if (phys) {
      eta = {
        minutes: phys.minutes,
        remainingKm: phys.roadKm,
        passed: false,
        basis: phys.basis,
        confidence: phys.confidence,
      };
    }
  }

  return eta ? { ...eta, stop: targetStop, chosen: targetIndex >= 0 } : null;
}

/**
 * What this route has actually done at the rider's stop, on this same scheduled service — or
 * nothing, below the sample threshold the server already enforces. A number the data cannot
 * support is worse than no number at all.
 */
function onTimeNote(eta) {
  const stopName = eta?.stop?.name?.trim();
  if (!stopName) return '';
  const rep = repStops[stopName];
  if (!rep || !rep.samples || !Number.isFinite(eta.stop.scheduled)) return '';
  const delayMin = Math.round(rep.typicalArrivalMin - eta.stop.scheduled);
  const text = delayMin > 3 ? t('usuallyLate', { n: delayMin }) : t('usuallyOnTime');
  return `<div class="pad-3 pad-tight">${note('info', '', text)}</div>`;
}

/** Station names carry a parenthesised city that adds nothing inside a narrow metric cell. */
const shorten = (name, max = 26) => {
  const trimmed = name.replace(/\s*\([^)]*\)\s*$/, '').trim() || name;
  return trimmed.length > max ? `${trimmed.slice(0, max - 1).trimEnd()}…` : trimmed;
};

const formatMinutes = (m) => (m <= 0 ? t('arrivingNow')
  : m < 60 ? t('minutesShort', { n: m })
    : t('hoursShort', { h: Math.floor(m / 60), m: m % 60 }));

/* ------------------------------------------------------------------ map */

/**
 * The route on the map, and the two place names that answer "where is it".
 *
 * Raster tiles carry almost no village names at tracking zoom in rural Gujarat, so the bus can
 * sit on an empty beige field with nothing around it to read. No basemap fixes that — the
 * labels are not in the tiles to begin with. But the stops of the bus's own route are exactly
 * the names a rider wants, and the app already has them with coordinates.
 *
 * Only the stop behind and the stop ahead get a standing label. Labelling all thirty would bury
 * the map in text, and almost none of it would be near the bus.
 */
const AT_STOP_KM = 0.25;   // close enough that the bus is at the stand, not passing it

/** The stop the bus is currently standing at, or null. */
function stopAtNow() {
  const pos = fixes[fixes.length - 1];
  if (!pos || !stops.length) return null;
  let best = null;
  for (const s of stops) {
    if (s.lat == null || s.lng == null) continue;
    const km = haversineKm(pos, { lat: s.lat, lng: s.lng });
    if (km <= AT_STOP_KM && (!best || km < best.km)) best = { stop: s, km };
  }
  return best?.stop || null;
}

function drawRoute() {
  if (routeLayer) { map.removeLayer(routeLayer); routeLayer = null; }
  if (!map) return;
  if (!stops.length) {
    // No route means nothing to defer to — the stand layer is the only thing naming places.
    setRouteStops(map, []);
    return;
  }

  const group = L.layerGroup();
  const placed = stops.filter((s) => s.lat != null && s.lng != null);

  const loc = routeFix();
  const nextIdx = loc ? (loc.nextIndex >= 0 ? loc.nextIndex : insight.nextStopIndex(stops, loc.km)) : -1;
  // Past the last stop, the bus is arriving: the stop behind it is the final one.
  const prevIdx = nextIdx > 0 ? nextIdx - 1 : (nextIdx === -1 && loc ? stops.length - 1 : -1);

  // Prefer the active road (adapted alternate route if detouring, otherwise scheduled corridor)
  const activeRoadIndex = (isDetouring && detourRoadIndex) ? detourRoadIndex : roadIndex;
  const line = activeRoadIndex?.points?.length > 1
    ? activeRoadIndex.points
    : placed.map((s) => [s.lat, s.lng]);
  if (line.length > 1) {
    // Subtle translucent glow under the route corridor
    L.polyline(line, {
      color: brandColour(), weight: 10, opacity: 0.18, lineCap: 'round', lineJoin: 'round', className: 'route-glow',
    }).addTo(group);

    // True round dot-dot pattern (lineCap 'round' + 1px dash + spacing creates perfect circular dots)
    L.polyline(line, {
      color: brandColour(), weight: 5.5, opacity: 0.85, lineCap: 'round', lineJoin: 'round', dashArray: '1 13', className: 'route-line',
    }).addTo(group);
  }

  // Origin and terminus endpoint markers — the two most important stops on any route.
  // A dot moving across open country does not tell a rider where the bus is *going*; two
  // labelled circles at each end do that in one glance.
  if (placed.length >= 2) {
    const origin = placed[0];
    const terminus = placed[placed.length - 1];
    const originName = localName(clean(origin.name), clean(origin.nameGu));
    const termName = localName(clean(terminus.name), clean(terminus.nameGu));
    const endpointStyle = {
      radius: 6, color: brandColour(), fillColor: brandColour(),
      fillOpacity: 1, weight: 2.5, className: 'route-endpoint',
    };
    if (originName) {
      L.circleMarker([origin.lat, origin.lng], endpointStyle)
        .bindTooltip(esc(shorten(originName, 18)), {
          permanent: true, direction: 'left', className: 'map-tip endpoint-tip',
          offset: [-8, 0],
        })
        .addTo(group);
    }
    if (termName && (terminus.lat !== origin.lat || terminus.lng !== origin.lng)) {
      L.circleMarker([terminus.lat, terminus.lng], endpointStyle)
        .bindTooltip(esc(shorten(termName, 18)), {
          permanent: true, direction: 'right', className: 'map-tip endpoint-tip',
          offset: [8, 0],
        })
        .addTo(group);
    }
  }

  // Hand the stand layer the stops this route already draws, so it does not draw them a second
  // time. It fetches independently and may already hold some of them.
  setRouteStops(map, placed.map((s) => L.latLng(s.lat, s.lng)));

  const speedObj = insight.speedFrom(fixes);
  const isMoving = speedObj.kmh != null ? speedObj.kmh > 4 : (parseFloat(lastRow?.Speed) || 0) > 4;
  const here = isMoving ? null : stopAtNow();
  placed.forEach((s) => {
    const done = nextIdx >= 0 && s.index < nextIdx;
    const at = here && here.index === s.index;
    const marker = L.marker([s.lat, s.lng], { icon: stopIcon(done, { at }) });
    const name = localName(clean(s.name), clean(s.nameGu));
    if (!name) return;

    if (s.index === prevIdx || s.index === nextIdx) {
      const ahead = s.index === nextIdx;
      marker.bindTooltip(esc(shorten(name, 18)), {
        permanent: true,
        direction: ahead ? 'right' : 'left',
        className: 'map-tip stop-tip',
        offset: [ahead ? 9 : -9, 0],
      });
    } else {
      // The rest stay quiet until tapped, so the map keeps its shape.
      marker.bindTooltip(esc(name), { direction: 'top', className: 'map-tip' });
    }
    marker.addTo(group);
  });

  // If detouring with an identified alternate station, draw its pin on the map
  if (isDetouring && detourUpcomingStop?.lat != null && detourUpcomingStop?.lng != null) {
    const sName = localName(clean(detourUpcomingStop.name), clean(detourUpcomingStop.nameGu));
    const altMarker = L.marker([detourUpcomingStop.lat, detourUpcomingStop.lng], {
      icon: stopIcon(false, { at: false }),
    });
    if (sName) {
      altMarker.bindTooltip(esc(shorten(sName, 18)), {
        permanent: true,
        direction: 'top',
        className: 'map-tip stop-tip alt-stop-tip',
        offset: [0, -9],
      });
    }
    altMarker.addTo(group);
  }

  group.addTo(map);
  routeLayer = group;
  routeDrawnFor = `${plate}:${nextIdx}:${isDetouring ? (detourRoadIndex ? 'detour-ready' : 'detour') : 'normal'}`;
}

/** Redraws only when the bus has actually moved between stops — not on every poll. */
function maybeDrawRoute() {
  if (!map || !stops.length) return;
  const loc = routeFix();
  const nextIdx = loc ? (loc.nextIndex >= 0 ? loc.nextIndex : insight.nextStopIndex(stops, loc.km)) : -1;
  const key = `${plate}:${nextIdx}:${isDetouring ? (detourRoadIndex ? 'detour-ready' : 'detour') : 'normal'}`;
  if (key !== routeDrawnFor) drawRoute();
}

/**
 * What the bus's own map label says.
 *
 * The plate alone tells a rider nothing about *where* the dot is, and the tiles rarely name the
 * village it is passing. The operator's own NextLocation does, and it is present on every
 * tracked bus — including a plate typed straight into the box, which never loads a stop list
 * and so gets no stop pins. This is the one label that is always available.
 */
function busLabel(row, isMoving = false) {
  // Only claim the bus is "at" a stop if it is genuinely stopped/stationary near the stand.
  // When moving, riders want to know where the bus is heading (NextLocation).
  if (!isMoving) {
    const here = stopAtNow();
    if (here) {
      const name = localName(clean(here.name), clean(here.nameGu));
      if (name) return `${plate} · ${t('atStop', { stop: shorten(name, 14) })}`;
    }
  }
  const next = clean(row?.NextLocation);
  return next ? `${plate} → ${shorten(next, 16)}` : plate;
}

function stopProjection() {
  if (projTimer) { clearInterval(projTimer); projTimer = null; }
}

/** Kilometres the projection may reach before the stop ahead, so the dot can never overshoot it. */
function projMaxKm() {
  const ahead = (targetIndex >= 0 ? stops[targetIndex] : null)
    || (stops.length > 1 ? stops[stops.length - 1] : null);
  if (ahead?.lat != null && ahead?.lng != null && projAnchor) {
    const km = haversineKm(projAnchor, { lat: ahead.lat, lng: ahead.lng });
    if (Number.isFinite(km) && km > 0) return km;
  }
  return 3; // no stop reference: a conservative straight-line cap so projection can't run wild
}

/**
 * Walk the marker forward from the last real fix by dead reckoning, once a second, until the next
 * real fix resets the anchor or the fix gets too old to trust. Only the marker moves — nothing
 * here touches `fixes`, so the honest movement/speed/trail are untouched. A stopped bus, a missing
 * heading, or reduced-motion all mean we leave the dot where the operator last put it.
 */
function startProjection() {
  stopProjection();
  if (!marker || !projAnchor) return;
  if (!Number.isFinite(projAnchor.heading) || !(projAnchor.speedKmh >= 5)) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  projTimer = setInterval(() => {
    if (!marker || document.hidden || !screenActive || isPausedForInactivity) return;
    const elapsed = Date.now() - projAnchor.at;
    // A reach-forward this old is a guess, not a position: stop and wait for a real fix.
    if (elapsed > 90000) { stopProjection(); return; }
    const next = insight.projectAlong(projAnchor, projAnchor.heading, projAnchor.speedKmh, elapsed, projMaxKm());
    if (next && (next.lat !== projAnchor.lat || next.lng !== projAnchor.lng)) {
      glideTo(marker, L.latLng(next.lat, next.lng), 1000);
    }
  }, 1000);
}

// `row` is passed in rather than read from `lastRow`: handleRow draws before it calls render,
// and render is what assigns lastRow — so reading it here would always label the bus with the
// previous poll's next stop, and leave the very first draw with no name at all.
function drawBus(pos, row, trackData = lastTrack) {
  const calcSpeedObj = insight.speedFrom(fixes);
  const calcSpeed = calcSpeedObj?.kmh;
  const serverSpeed = typeof trackData?.speedKmh === 'number' ? trackData.speedKmh : null;
  const rowSpeed = typeof row?.Speed === 'number' ? row.Speed : (parseFloat(row?.Speed) || null);
  const speedKmh = serverSpeed ?? calcSpeed ?? rowSpeed ?? 0;

  const serverMovement = trackData?.movement;
  const calcMovement = insight.movementFrom(fixes)?.state;
  const isMoving = speedKmh >= 5 || serverMovement === 'moving' || calcMovement === 'moving';

  let heading = null;
  if (isMoving) {
    // 1. Establish the forward reference heading:
    // A. Forward along the road corridor if snapped to the active route
    const activeIndex = (isDetouring && detourRoadIndex) ? detourRoadIndex : (isDetouring ? null : roadIndex);
    let forwardRefHeading = null;
    let snappedOnRoad = null;
    if (activeIndex?.points?.length > 1) {
      snappedOnRoad = insight.snapToRoad(activeIndex, pos);
      if (snappedOnRoad && snappedOnRoad.offRouteKm < 0.5) {
        const v = Math.min(Math.max(1, snappedOnRoad.vertex), activeIndex.points.length - 1);
        const p1 = { lat: activeIndex.points[v - 1][0], lng: activeIndex.points[v - 1][1] };
        const p2 = { lat: activeIndex.points[v][0], lng: activeIndex.points[v][1] };
        forwardRefHeading = calculateBearing(p1, p2);
      }
    }

    // B. Towards destination stop or next stop if corridor reference not available AND not detouring
    if (!isDetouring && forwardRefHeading == null && stops.length >= 2) {
      const term = stops[stops.length - 1];
      if (term?.lat != null && term?.lng != null && (term.lat !== pos.lat || term.lng !== pos.lng)) {
        forwardRefHeading = calculateBearing(pos, term);
      }
    }

    // Candidate 1: Client's live trail over a stable distance (>= 30m)
    // Chronologically: previous position -> current position
    let trailHeading = null;
    if (fixes.length >= 2) {
      for (let i = fixes.length - 2; i >= 0; i--) {
        const prev = fixes[i];
        if (haversineKm(prev, pos) >= 0.03) {
          trailHeading = calculateBearing(prev, pos);
          break;
        }
      }
    }

    // Candidate 2: Server-calculated heading
    const srvHeading = (isFinite(trackData?.heading) && Number(trackData.heading) >= 0)
      ? Number(trackData.heading) : null;

    // Candidate 3: Operator row heading
    const rowHeading = (isFinite(row?.Heading) && Number(row.Heading) > 0)
      ? Number(row.Heading) : null;

    // Helper: Minimal angular difference between two angles (0..180)
    const angleDelta = (a, b) => {
      let diff = Math.abs(a - b) % 360;
      return diff > 180 ? 360 - diff : diff;
    };

    const candidates = [trailHeading, srvHeading, rowHeading].filter((h) => h != null && isFinite(h));

    for (const cand of candidates) {
      // Reject any candidate pointing in reverse (> 95 deg from forward highway or destination)
      if (forwardRefHeading != null && angleDelta(cand, forwardRefHeading) > 95) {
        continue;
      }
      // Reject sudden 180 flip reversals from established lastHeading
      if (lastHeading != null && angleDelta(cand, lastHeading) > 100) {
        if (forwardRefHeading == null || angleDelta(cand, forwardRefHeading) > 60) {
          // If cand is backed by strong verified trail displacement, don't let a stale lastHeading block it
          const trailDist = fixes.length >= 2 ? haversineKm(fixes[Math.max(0, fixes.length - 3)], pos) : 0;
          if (cand === trailHeading && trailDist >= 0.05) {
            // Verified continuous movement overrides stale lastHeading
          } else {
            continue;
          }
        }
      }
      heading = cand;
      break;
    }

    // Fallback if no candidate survived anti-reversal checks:
    if (heading == null) {
      if (trailHeading != null) {
        heading = trailHeading;
      } else if (forwardRefHeading != null) {
        heading = forwardRefHeading;
      } else if (lastHeading != null) {
        heading = lastHeading;
      } else if (stops.length && !isDetouring) {
        const nextLocationName = clean(row?.NextLocation).toLowerCase();
        const nextStop = stops.find((s) => clean(s.name).toLowerCase() === nextLocationName)
          || (targetIndex >= 0 ? stops[targetIndex] : null)
          || (stops.length > 1 ? stops[1] : null);
        if (nextStop && (nextStop.lat !== pos.lat || nextStop.lng !== pos.lng)) {
          heading = calculateBearing(pos, nextStop);
        }
      }
    }

    if (heading != null) {
      lastHeading = heading;
    }
  }

  // Only moving buses have the arrow icon!
  // Stopped/stationary buses get the calm circular pin.
  const iconOpts = { heading, moving: isMoving };

  if (!marker) {
    marker = L.marker([pos.lat, pos.lng], { icon: busIcon('', iconOpts), zIndexOffset: 500 }).addTo(map);
    tooltip(marker, busLabel(row, isMoving));
    isProgrammaticMove = true;
    map._stUserMoved = false;
    updateRecenterFab(false);
    const targetZoom = Math.max(map.getZoom(), 15);
    if (map.getZoom() !== targetZoom) {
      map.getContainer()?.classList.add('map-zooming');
    }
    // Cinematic drone flight (Google Earth style) zooming out, soaring across, and swooping down to the bus
    map.flyTo([pos.lat, pos.lng], targetZoom, {
      duration: 1.6,
      easeLinearity: 0.25,
    });
    map.once('moveend', () => {
      map.getContainer()?.classList.remove('map-zooming');
      map._stUserMoved = false;
      updateRecenterFab(false);
      setTimeout(() => {
        isProgrammaticMove = false;
        map._stUserMoved = false;
      }, 150);
    });
  } else {
    marker.setIcon(busIcon('', iconOpts));
    marker.setTooltipContent(esc(busLabel(row, isMoving)));
    glideTo(marker, L.latLng(pos.lat, pos.lng));
  }
  if (fixes.length > 1) {
    const prev = fixes[fixes.length - 2];
    if (prev && haversineKm(prev, pos) > 30) {
      fixes = [{ ...pos, at: Date.now() }];
      roadTrail = null;
      lastMatchedFixCount = 0;
      trailLine?.remove();
      trailLine = null;
    } else {
      // Check detour state relative to corridor
      if (roadIndex?.points?.length > 1) {
        const snapCur = insight.snapToRoad(roadIndex, pos);
        if (snapCur) {
          if (snapCur.offRouteKm >= 0.40) {
            if (!isDetouring) {
              isDetouring = true;
              resolveDetourRoute(pos);
            } else if (!detourRoadIndex && !detourResolving && Date.now() - detourResolvedAt > 15000) {
              resolveDetourRoute(pos);
            }
          } else if (snapCur.offRouteKm < 0.25) {
            if (isDetouring) {
              isDetouring = false;
              detourRoadIndex = null;
              detourUpcomingStop = null;
              detourResolving = false;
              drawRoute();
              render(lastRow, fixes[fixes.length - 1] || null);
            }
          }
        }
      }

      // If the bus has passed the alternate stop along the detour corridor, advance past it
      if (isDetouring && detourUpcomingStop) {
        const d = haversineKm(pos, detourUpcomingStop);
        const b = calculateBearing(pos, detourUpcomingStop);
        if (d < 0.15 || (lastHeading != null && b != null && Math.abs((b - lastHeading + 540) % 360 - 180) > 100)) {
          detourUpcomingStop = null;
        }
      }

      if (Array.isArray(trackData?.trail) && trackData.trail.length > 1) {
        roadTrail = trackData.trail;
        lastMatchedFixCount = fixes.length;
      }

      // Request road matching if fixes have grown or roadTrail is not yet available
      if (fixes.length >= 2 && fixes.length !== lastMatchedFixCount && !matchingInFlight) {
        matchingInFlight = true;
        const currentCount = fixes.length;
        api.matchTrail(fixes.map((f) => [f.lat, f.lng]))
          .then((matched) => {
            if (matched && matched.length > 1) {
              roadTrail = matched;
              lastMatchedFixCount = currentCount;
              if (trailLine) trailLine.setLatLngs(roadTrail);
            }
          })
          .catch(() => {})
          .finally(() => { matchingInFlight = false; });
      }

      let line = (roadTrail && roadTrail.length > 1)
        ? roadTrail
        : fixes.map((f) => [f.lat, f.lng]);

      // If the bus has driven ahead of the last matched point before the next poll,
      // seamlessly connect the latest live position to the end of the trail
      if (roadTrail && roadTrail.length > 1) {
        const lastPt = roadTrail[roadTrail.length - 1];
        if (haversineKm({ lat: lastPt[0], lng: lastPt[1] }, pos) > 0.02) {
          line = [...roadTrail, [pos.lat, pos.lng]];
        }
      }

      if (trailLine) trailLine.setLatLngs(line);
      else trailLine = L.polyline(line, { color: brandColour(), weight: 5, opacity: .9, lineJoin: 'round', className: 'trail-line' }).addTo(map);
    }
  } else {
    trailLine?.remove();
    trailLine = null;
  }
  if (!map._stUserMoved && !isProgrammaticMove) {
    const cur = map.getCenter();
    // Only pan if camera drifted by at least 6m from the bus, preventing jarring micro-vibrations
    if (map.distance(cur, [pos.lat, pos.lng]) >= 6) {
      isProgrammaticMove = true;
      map.panTo([pos.lat, pos.lng], { animate: true, duration: .6 });
      map.once('moveend', () => {
        setTimeout(() => { isProgrammaticMove = false; }, 100);
      });
    }
  }
  // So the stand the bus is drawing level with names itself, which is the question a rider
  // standing at that stop is actually asking.
  markStandsNearBus(map, L.latLng(pos.lat, pos.lng));
  maybeDrawRoute();
  // maybeDrawRoute() rebuilds the route line's layer group from scratch whenever it redraws,
  // which puts it back above the trail — bring the trail forward every time, or the dashed
  // route cuts visible notches into the solid line wherever the two exactly coincide (most of
  // the trail's length, since the bus is driving the route it draws).
  trailLine?.bringToFront();
}

/**
 * The map's two buttons, drawn for the state the map is actually in.
 *
 * "Recentre on the bus" was rendered once at start-up and never again, so it sat there before a
 * plate had been entered, and while a bus was parked or its trip had finished — every one of
 * those a guaranteed no-op, because `recentre()` returns immediately without a fix. A control
 * that cannot do anything should not be on screen; a rider pressing it twice and getting
 * nothing has no way to tell a dead button from a broken app.
 *
 * "Show me" stays: it works whether or not a bus is being tracked.
 */
function renderFabs() {
  const el = $('#map-fabs');
  if (el) {
    const hasFix = fixes.length > 0;
    const isFollowing = Boolean(map && !map._stUserMoved);
    el.innerHTML = `
      ${hasFix ? `<button class="iconbtn bordered" data-act="refresh-track" title="${esc(t('refreshTrack'))}"
        aria-label="${esc(t('refreshTrack'))}">${icon('refresh')}</button>` : ''}
      ${hasFix ? `<button class="iconbtn bordered${isFollowing ? ' on' : ''}" data-act="recentre" title="${esc(t('recenter'))}"
        aria-label="${esc(t('recenter'))}">${icon('crosshair')}</button>` : ''}
      <button class="iconbtn bordered" data-act="me" title="${esc(t('fromYou'))}"
        aria-label="${esc(t('fromYou'))}">${icon('navigation')}</button>`;
  }

  const mapsBtn = $('#map-maps-btn');
  if (mapsBtn) {
    const hasFix = fixes.length > 0;
    mapsBtn.hidden = !hasFix;
    if (hasFix) {
      mapsBtn.innerHTML = `${icon('pin', 'i i-xs')} <span>${esc(t('openInMaps'))}</span>`;
    }
  }
}

function updateRecenterFab(userMoved) {
  const btn = $('#map-fabs [data-act="recentre"]');
  if (btn) btn.classList.toggle('on', !userMoved);
}

let isRecentring = false;
function recentre() {
  if (isRecentring) return;
  const last = fixes[fixes.length - 1];
  if (!last || !map) return;
  const targetZoom = Math.max(map.getZoom(), 15);
  const currentCenter = map.getCenter();
  const dist = map.distance(currentCenter, [last.lat, last.lng]);
  const zoomDiff = Math.abs(map.getZoom() - targetZoom);

  // If already centered on the bus and at target zoom, avoid jarring flyTo oscillation
  if (dist < 12 && zoomDiff < 0.2) {
    map._stUserMoved = false;
    updateRecenterFab(false);
    return;
  }

  isRecentring = true;
  isProgrammaticMove = true;
  map._stUserMoved = false;
  updateRecenterFab(false);

  if (map.getZoom() !== targetZoom) {
    map.getContainer()?.classList.add('map-zooming');
  }
  const duration = zoomDiff > 2 ? 1.2 : 0.6;
  map.flyTo([last.lat, last.lng], targetZoom, { duration, easeLinearity: 0.25 });
  map.once('moveend', () => {
    map.getContainer()?.classList.remove('map-zooming');
    map._stUserMoved = false;
    updateRecenterFab(false);
    setTimeout(() => {
      isRecentring = false;
      isProgrammaticMove = false;
      map._stUserMoved = false;
    }, 150);
  });
}

let isLocatingMe = false;
let rocketTimer = null;

function triggerRocketFlight(btn) {
  if (!btn || btn.classList.contains('flying')) return;
  btn.classList.add('flying');
  if (rocketTimer) clearTimeout(rocketTimer);
  rocketTimer = setTimeout(() => {
    btn.classList.remove('flying');
    rocketTimer = null;
  }, 1200);
}

async function showMe() {
  const btn = $('#map-fabs [data-act="me"]');
  triggerRocketFlight(btn);
  if (isLocatingMe) return;
  isLocatingMe = true;
  if (btn) btn.classList.add('loading');
  try {
    myPos = { ...await locate(), at: Date.now() };
    store.location.set(myPos);
    drawMe();
    const last = fixes[fixes.length - 1];
    if (last && map) {
      map._stUserMoved = true;
      updateRecenterFab(true);

      const bounds = L.latLngBounds([[last.lat, last.lng], [myPos.lat, myPos.lng]]);
      const padding = 54;
      const targetCenter = bounds.getCenter();
      const currentCenter = map.getCenter();
      const rawTargetZoom = map.getBoundsZoom(bounds, false, [padding, padding]);
      const targetZoom = Math.min(rawTargetZoom, 15);
      const dist = map.distance(currentCenter, targetCenter);
      const zoomDiff = Math.abs(map.getZoom() - targetZoom);

      // If already framed on both and zoom is virtually identical, skip flyTo to avoid jiggle/vibration
      if (dist < 15 && zoomDiff < 0.2) {
        return;
      }

      isProgrammaticMove = true;
      if (Math.abs(map.getZoom() - targetZoom) > 0.3) {
        map.getContainer()?.classList.add('map-zooming');
      }

      // Smooth cinematic zoom-out and pan flight framing both the user and the tracked bus
      map.flyToBounds(bounds, {
        padding: [padding, padding],
        maxZoom: 15,
        duration: 1.4,
        easeLinearity: 0.25,
      });

      map.once('moveend', () => {
        map.getContainer()?.classList.remove('map-zooming');
        setTimeout(() => {
          isProgrammaticMove = false;
        }, 150);
      });
    } else if (map) {
      map._stUserMoved = true;
      updateRecenterFab(true);
      const targetZoom = 16;
      const currentCenter = map.getCenter();
      const dist = map.distance(currentCenter, [myPos.lat, myPos.lng]);
      const zoomDiff = Math.abs(map.getZoom() - targetZoom);
      // If already centered on user location and zoom is virtually identical, skip flyTo to avoid jiggle/vibration
      if (dist < 12 && zoomDiff < 0.2) {
        return;
      }
      isProgrammaticMove = true;
      if (map.getZoom() !== targetZoom) {
        map.getContainer()?.classList.add('map-zooming');
      }
      // Cinematic drone zoom-in (Google Earth style) smoothly swooping down to street level
      map.flyTo([myPos.lat, myPos.lng], targetZoom, {
        duration: 1.6,
        easeLinearity: 0.25,
      });
      map.once('moveend', () => {
        map.getContainer()?.classList.remove('map-zooming');
        setTimeout(() => { isProgrammaticMove = false; }, 150);
      });
    }
    // Only refresh the bus card if there is a bus. Finding your own location says nothing
    // about a bus, and repainting from a null row is what produced the false error.
    if (plate) render(lastRow, fixes[fixes.length - 1] || null);
  } catch (e) {
    // Not all failures are a refusal. Telling someone their permission is denied when it is
    // granted and the phone's location is simply switched off sends them to the wrong setting.
    const denied = e?.message === 'denied' || e?.code === 1;
    toast(denied ? t('locDenied') : t('locOff'), 'alert');
  } finally {
    isLocatingMe = false;
    if (btn) {
      btn.classList.remove('loading');
      if (!rocketTimer) btn.classList.remove('flying');
    }
  }
}

function drawMe() {
  if (!myPos || !map) return;
  if (!meMarker) meMarker = L.marker([myPos.lat, myPos.lng], { icon: meIcon(), zIndexOffset: 400 }).addTo(map);
  else meMarker.setLatLng([myPos.lat, myPos.lng]);
}

const MY_LOCATION_MAX_AGE_MS = 2 * 60 * 1000;

/**
 * Fills in "from you" without waiting to be asked.
 *
 * `myPos` used to be set only by the locate button, so the headline distance sat on "measuring"
 * indefinitely even when location permission had already been granted — the app had everything
 * it needed and was simply waiting for a tap that says nothing it did not already know.
 *
 * Two rules hold it in place. It never prompts: it acts only when permission is already
 * granted, or when a stored fix proves it was granted before, which is the only signal Safari
 * gives (it cannot report the state without asking). And it never moves the map — recentring
 * belongs to the locate button, and doing it on every poll would fight the follow on the bus.
 */
async function ensureMyLocation() {
  const cached = store.location.get();
  // Show the last known distance straight away rather than "measuring" while a fix arrives.
  if (!myPos && cached) { myPos = cached; drawMe(); }

  if (myPos?.at && Date.now() - myPos.at < MY_LOCATION_MAX_AGE_MS) return;

  const state = await permissions.locationState();
  if (state !== 'granted' && !cached) return;

  try {
    const pos = await locate({ prime: false, highAccuracy: false });
    myPos = { ...pos, at: Date.now() };
    store.location.set(myPos);
    drawMe();
    render(lastRow, fixes[fixes.length - 1] || null);
  } catch {
    // Permission revoked, or no fix available. The cached distance stays; the button still works.
  }
}

/* ------------------------------------------------------------------ render */
export function renderIdle() {
  updateTrackSearchVisibility(false);
  $('#track-status').innerHTML = emptyState({
    glyph: 'bus', title: t('trackEmptyT'), body: t('trackEmptyB'),
    hint: t('universalSearchHint'),
  });
}

function renderChips() {
  const saved = store.buses.list().slice(0, 4);
  const recent = store.recents.plates().filter((r) => !saved.some((s) => s.plate === r.plate)).slice(0, 5);
  const items = [
    ...saved.map((b) => ({ plate: b.plate, saved: true })),
    ...recent.map((r) => ({ plate: r.plate, saved: false })),
  ];
  // Recents get a dismiss here too. Home has had one since the list started filling itself in
  // without being asked, and the same row on this screen offering no way out was simply an
  // oversight. A saved bus keeps no dismiss — that one was deliberate, and the star removes it.
  const chipsHtml = items.map((i) => (i.saved
    ? `<button class="chip${i.plate === plate ? ' on' : ''}" data-plate="${esc(i.plate)}">${
      iconFilled('star', 'i i-sm')}<span class="num">${esc(i.plate)}</span></button>`
    : `<span class="chip removable${i.plate === plate ? ' on' : ''}">
         <button class="chip-main" data-plate="${esc(i.plate)}">${
  icon('clock', 'i i-sm')}<span class="num">${esc(i.plate)}</span></button>
         <button class="chip-x" data-forget-recent="${esc(i.plate)}"
           aria-label="${esc(t('removeRecent'))} ${esc(i.plate)}">${icon('x', 'i i-sm')}</button>
       </span>`)).join('');
  // Same reasoning as the status card: this runs on every live poll, and rewriting an identical
  // row throws away the rider's scroll position in it mid-swipe for no change on screen.
  if (chipsHtml !== lastChipsHtml) {
    $('#track-chips').innerHTML = chipsHtml;
    lastChipsHtml = chipsHtml;
  }
}

/** The glance numbers: Speed, Distance from you, and Delay/Schedule if known. */
function metrics(row) {
  const delay = currentDelay();
  const calcMove = insight.movementFrom(fixes);
  const calcSpeed = insight.speedFrom(fixes);
  const distToMe = myPos && fixes.length ? haversineKm(fixes[fixes.length - 1], myPos) : null;

  const serverSpeed = typeof lastTrack?.speedKmh === 'number' ? lastTrack.speedKmh : null;
  const rowSpeed = typeof row?.Speed === 'number' ? row.Speed : (parseFloat(row?.Speed) || null);
  const effectiveSpeed = calcSpeed?.kmh ?? serverSpeed ?? rowSpeed;

  const serverMovement = lastTrack?.movement;
  const stillForMs = calcMove?.stillForMs ?? lastTrack?.stillForMs ?? 0;
  const movementState = calcMove?.state !== 'unknown' ? calcMove.state
    : (serverMovement || (effectiveSpeed != null ? (effectiveSpeed >= 5 ? 'moving' : 'stopped') : 'unknown'));

  const out = [];

  if (movementState === 'stopped' && stillForMs > 120000) {
    out.push({
      icon: 'bus',
      k: t('movement'),
      v: t('stoppedFor', { n: Math.max(1, Math.round(stillForMs / 60000)) }),
      small: true, tone: 'warn',
    });
  } else if (movementState === 'stopped' || (effectiveSpeed != null && effectiveSpeed < 5)) {
    out.push({
      icon: 'bus',
      k: t('movement'),
      v: t('stopped'),
      small: true, tone: 'warn',
    });
  } else {
    out.push({
      icon: 'gauge',
      k: t('speed'),
      v: effectiveSpeed != null && effectiveSpeed >= 5
        ? `${num(effectiveSpeed)}<span class="unit"> ${esc(t('kmh'))}</span>`
        : t('measuring'),
      muted: effectiveSpeed == null,
      small: effectiveSpeed == null,
    });
  }

  out.push({
    icon: 'navigation',
    k: t('fromYou'),
    v: distToMe != null ? distance(distToMe) : t('measuring'),
    muted: distToMe == null,
    small: distToMe == null,
  });

  if (delay != null) {
    out.push({
      icon: 'clock',
      k: t('delayLabel'),
      v: Math.abs(delay) <= 3 ? t('onTime')
        : delay > 0 ? t('lateBy', { n: delay }) : t('earlyBy', { n: Math.abs(delay) }),
      tone: Math.abs(delay) <= 3 ? 'live' : delay > 10 ? 'warn' : '',
      small: true,
    });
  }

  return out;
}

function destinationPill(row) {
  if (!stops || stops.length === 0) return '';
  const chosen = targetIndex >= 0 ? stops[targetIndex] : null;
  if (!chosen) {
    return `
      <div class="destination-pill-wrap">
        <div class="destination-pill no-stop">
          <div class="dp-info">
            ${icon('pin', 'i i-sm')}
            <div class="dp-text">
              <span class="dp-label">${esc(t('yourStop'))}</span>
              <span class="dp-name">${esc(t('stopNotSet'))}</span>
            </div>
          </div>
          <button class="btn sm ghost" data-act="route">${icon('plus', 'i i-xs')}<span>${esc(t('setYourStop'))}</span></button>
        </div>
      </div>`;
  }
  const stopName = localName(clean(chosen.StationName), clean(chosen.StationNameGuj)) || chosen.StationName;
  const etaObj = currentEta();
  const etaText = etaObj?.time ? `${t('arrivesIn')} ${etaObj.time}` : '';
  return `
    <div class="destination-pill-wrap">
      <div class="destination-pill">
        <div class="dp-info">
          ${icon('pin', 'i i-sm')}
          <div class="dp-text">
            <span class="dp-label">${esc(t('yourStop'))}</span>
            <span class="dp-name">${esc(stopName)}</span>
            ${etaText ? `<span class="dp-sub">${esc(etaText)}</span>` : ''}
          </div>
        </div>
        <button class="btn sm ghost" data-act="route">${icon('swap', 'i i-xs')}<span>${esc(t('changeStop'))}</span></button>
      </div>
    </div>`;
}

function render(row, pos) {
  lastRow = row;
  const el = $('#track-status');

  // Live GPS is gone (attestation), so a bus tracked by dispatch has no dot to place. Collapse
  // the empty map and let the route + conductor card lead, rather than parking dead map space
  // above the only information we can actually show. The map layer stays initialised underneath
  // for the rare row that still carries a position; it is only hidden.
  const noLivePosition = !!(row && (row.gpsPaused || row.isDispatchFallback) && !pos);
  document.getElementById('s-track')?.classList.toggle('no-live', noLivePosition);

  if (!row) {
    // "No data for this bus" needs a bus. With no plate entered there is nothing being asked
    // about, and reporting a failed lookup for a search nobody made is how pressing the locate
    // button produced an alarming error about a bus that was never requested.
    el.innerHTML = plate
      ? head('idle') + emptyState({
        glyph: 'alert', title: t('noDataToday'), body: t('noDataTodayB'),
      }) + plateFormatHint()
      : emptyState({ glyph: 'bus', title: t('trackEmptyT'), body: t('trackEmptyB') });
    lastRenderHtml = '';
    renderChips();
    return;
  }

  // The app has just answered the question it exists for; that is the moment an install is
  // worth suggesting, rather than a bare timer that can fire before anything has worked.
  install.markEngaged();

  const fresh = insight.freshness(fixes[fixes.length - 1]?.at);
  const saved = store.buses.has(plate);
  const alerted = !!alerts.get(plate);
  const eta = currentEta();
  const hasRouteAction = Boolean(trip || stops.length > 0 || (row && hasLiveRouteInfo(row)));
  /* The destination pill already offers "Set your stop" whenever there are stops to pick
     from, so this button only borrows that label when the pill is absent. */
  const routeBtnLabel = (targetIndex < 0 && !(stops && stops.length))
    ? t('setYourStop')
    : t('routeShort');

  rememberNames(stops);
  const rawRoute = localRouteName(clean(row.RouteName));
  const statusFormatted = formatStatus(clean(row.Status));
  const nextLoc = localStation(clean(row.NextLocation));
  const lastStn = localStation(clean(row.LastBusStation));
  const depTime = formatDateTime(clean(row.DepartureDateTime));
  const upstreamEta = formatDateTime(clean(row.ETA));

  /*
   * Only what is not already on screen above.
   *
   * This table used to carry six rows and four of them repeated the cards directly above it:
   * `status-head` already prints Status beside the plate, `rc-hero` already prints Next stop,
   * and `journeyContext` already reads "Departed <last station> (<time>)" — so Status, Next
   * stop, Last station and Departed were all being said twice within about 250px, which is why
   * the alert button — the thing that makes the app useful once the phone is back in a pocket —
   * sat below two folds.
   *
   * Route and the operator's scheduled arrival are the two figures that appear nowhere else.
   * `lastStn` is still read above because the capsule composes it into that sentence.
   */
  const rows = [
    ...(rawRoute && rawRoute !== 'N/A' ? [[t('route'), rawRoute]] : []),
    ...(upstreamEta ? [[t('etaScheduled'), upstreamEta]] : []),
  ];

  if (row.ConductorMobile && (!conductorData || !conductorData.conductorMobile)) {
    conductorData = {
      conductorMobile: row.ConductorMobile,
      depot: row.DepotName || null,
      division: row.DivisionName || null,
      serviceClass: row.ServiceType || null,
      source: 'live_dispatch',
    };
  }

  const metricList = metrics(row);

  const html = head(fresh, row)
    + routeCapsule(row, eta)
    + destinationPill(row)
    + (row.gpsPaused || row.isDispatchFallback
      ? `<div class="pad-3">${note('info', t('gpsPausedTitle'), t('gpsPausedDesc'))}</div>`
      : (fresh === 'none' ? `<div class="pad-3">${note('alert', t('gpsStaleT'), t('gpsStaleB'))}</div>` : ''))
    + (metricList.length ? `<div class="metrics">${metricList.map((m) => `
        <div class="metric">
          <div class="m-k">${m.icon ? icon(m.icon, 'i i-xs') : ''}<span>${esc(m.k)}</span></div>
          <div class="m-v${m.small ? ' sm' : ''}${m.tone ? ` ${m.tone}` : ''}${m.muted ? ' muted' : ''}">${m.v}</div>
          ${m.sub ? `<div class="m-s">${esc(m.sub)}</div>` : ''}
        </div>`).join('')}</div>` : '')
    + (eta ? `<div class="pad-3 pad-tight">${note('info', '', t('etaHint'))}</div>` : '')
    + onTimeNote(eta)
    + alertNudge(alerted)
    /*
     * The alert button comes before the reference table, not after it.
     *
     * A rider's sequence is: where is it, when does it reach my stop, tell me when it is close.
     * The screen's sequence put a table between the second and third of those, so the one action
     * that makes the app useful once the phone is back in a pocket sat roughly 1,150px down on a
     * 375x812 screen — below two folds, reached by scrolling with the same thumb that is holding
     * the phone. Route and scheduled arrival are reference: they belong under the decision.
     */
    + `<div class="actions actions-modern">
        <button class="btn btn-primary-hero${alerted ? ' on' : ''}" data-act="alert">
          ${alertIconSvg(alerted)}
          <span>${esc(alerted ? t('alertHeroOn') : t('alertHero'))}</span>
        </button>
        <!--
          Three, not six. This row carried Route, Conductor, Maps, Save, WhatsApp and Share
          under the alert hero button, which at 390px wrapped into a block of near-identical
          pills where nothing read as the primary action. The two that riders actually reach
          for stay out here; the four sharing-and-lookup ones move behind "More", which is one
          tap away and lets each keep a full-width row with a legible label.
        -->
        <div class="actions-subrow three-primary${hasRouteAction ? ' has-route' : ''}">
          ${hasRouteAction
    ? `<button class="btn ghost icon-pill btn-route" data-act="route">${icon('route', 'i i-sm')}<span>${
      esc(routeBtnLabel)}</span></button>`
    : `<button class="btn ghost icon-pill btn-route is-muted" data-act="route" disabled>${
      icon('route', 'i i-sm')}<span>${esc(t('routeShort'))}</span></button>`}
          <button class="btn ghost icon-pill btn-save${saved ? ' is-saved' : ''}" data-act="save">${
  (saved ? iconFilled : icon)('star', 'i i-sm')}<span>${esc(saved ? t('savedBus') : t('saveBus'))}</span></button>
          <button class="btn ghost icon-pill btn-more" data-act="more-actions">${icon('more', 'i i-sm')}<span>${esc(t('moreActions'))}</span></button>
        </div>
       </div>`
    + (rows.length
      ? `<div class="kv-group">${rows.map(([k, v]) => `
          <div class="kv">
            <span class="k">${esc(k)}</span>
            <span class="v">${esc(v)}</span>
          </div>`).join('')}</div>`
      : (fresh === 'none' ? '' : `<div class="pad-3 pad-tight">${note('info', '', t('positionOnly'))}</div>`))
    + (conductorOpen ? `<div class="pad-tight conductor-card-wrap" style="padding-left:var(--space-3);padding-right:var(--space-3)">${conductorCard()}</div>` : '')
    + crowdBlock();

  // Two guards, because this runs on every live poll rather than only when a rider does
  // something.
  //
  // 1. Identical markup is not written at all. A parked bus, or any poll that moves nothing the
  //    card actually shows, used to still replace the whole subtree — throwing away and
  //    rebuilding every node behind an unchanged picture.
  // 2. When it *has* changed, the entrance animation is suppressed unless this is the first
  //    paint for this bus. `.status-head`, `.metrics`, `.actions` and `.crowd` each animate in
  //    on creation, and innerHTML makes new nodes every time — so the whole panel slid and
  //    faded back in three times a minute while the rider was trying to read the numbers on it.
  //    A different plate still animates: that genuinely is new content arriving.
  if (html !== lastRenderHtml) {
    el.classList.toggle('live-update', renderedPlate === plate);
    if (renderedPlate === plate && el.children.length > 0) {
      // Smart in-place update for the SAME bus:
      // Preserves action buttons and active touch targets so taps/clicks are never dropped mid-touch.
      const tpl = document.createElement('div');
      tpl.innerHTML = html;

      const oldHead = el.querySelector('.status-head');
      const newHead = tpl.querySelector('.status-head');
      if (oldHead && newHead) {
        if (oldHead.innerHTML !== newHead.innerHTML) oldHead.replaceWith(newHead);
      } else if (!oldHead && newHead) {
        el.prepend(newHead);
      }

      // Route capsule can change once stops load or progress updates.
      const oldCapsule = el.querySelector('.route-capsule');
      const newCapsule = tpl.querySelector('.route-capsule');
      if (oldCapsule && newCapsule) {
        if (oldCapsule.innerHTML !== newCapsule.innerHTML) oldCapsule.replaceWith(newCapsule);
      } else if (!oldCapsule && newCapsule) {
        const headEl = el.querySelector('.status-head');
        if (headEl) headEl.after(newCapsule);
        else el.prepend(newCapsule);
      } else if (oldCapsule && !newCapsule) {
        oldCapsule.remove();
      }

      // Reconcile destination pill
      const oldDest = el.querySelector('.destination-pill-wrap');
      const newDest = tpl.querySelector('.destination-pill-wrap');
      if (oldDest && newDest) {
        if (oldDest.innerHTML !== newDest.innerHTML) oldDest.replaceWith(newDest);
      } else if (!oldDest && newDest) {
        const anchor = el.querySelector('.route-capsule') || el.querySelector('.status-head');
        if (anchor) anchor.after(newDest);
        else el.prepend(newDest);
      } else if (oldDest && !newDest) {
        oldDest.remove();
      }

      const oldMetrics = el.querySelector('.metrics');
      const newMetrics = tpl.querySelector('.metrics');
      if (oldMetrics && newMetrics) {
        if (oldMetrics.innerHTML !== newMetrics.innerHTML) oldMetrics.replaceWith(newMetrics);
      } else if (!oldMetrics && newMetrics) {
        const capEl = el.querySelector('.destination-pill-wrap') || el.querySelector('.route-capsule') || el.querySelector('.status-head');
        if (capEl) capEl.after(newMetrics);
      } else if (oldMetrics && !newMetrics) {
        oldMetrics.remove();
      }

      const oldKv = el.querySelector('.kv-group');
      const newKv = tpl.querySelector('.kv-group');
      if (oldKv && newKv) {
        if (oldKv.innerHTML !== newKv.innerHTML) oldKv.replaceWith(newKv);
      } else if (!oldKv && newKv) {
        const anchor = el.querySelector('.metrics') || el.querySelector('.route-capsule') || el.querySelector('.status-head');
        if (anchor) anchor.after(newKv);
      } else if (oldKv && !newKv) {
        oldKv.remove();
      }

      const oldActions = el.querySelector('.actions');
      const newActions = tpl.querySelector('.actions');
      if (oldActions && newActions) {
        if (oldActions.outerHTML !== newActions.outerHTML) oldActions.replaceWith(newActions);
      }

      // Reconcile conductor card
      const oldConductor = el.querySelector('.conductor-card-wrap');
      const newConductor = tpl.querySelector('.conductor-card-wrap');
      if (oldConductor && newConductor) {
        if (oldConductor.innerHTML !== newConductor.innerHTML) oldConductor.replaceWith(newConductor);
      } else if (!oldConductor && newConductor) {
        const act = el.querySelector('.actions');
        if (act) act.after(newConductor);
        else el.prepend(newConductor);
      } else if (oldConductor && !newConductor) {
        oldConductor.remove();
      }

      const oldCrowd = el.querySelector('.crowd');
      const newCrowd = tpl.querySelector('.crowd');
      if (oldCrowd && newCrowd) {
        if (oldCrowd.innerHTML !== newCrowd.innerHTML) oldCrowd.replaceWith(newCrowd);
      } else if (!oldCrowd && newCrowd) {
        el.appendChild(newCrowd);
      } else if (oldCrowd && !newCrowd) {
        oldCrowd.remove();
      }

      // Reconcile alert nudge element
      const oldNudge = el.querySelector('.nudge');
      const newNudge = tpl.querySelector('.nudge');
      if (oldNudge && !newNudge) {
        oldNudge.closest('.pad-tight')?.remove() || oldNudge.remove();
      } else if (!oldNudge && newNudge) {
        const newWrap = newNudge.closest('.pad-tight') || newNudge;
        const actEl = el.querySelector('.actions');
        if (actEl) actEl.before(newWrap);
        else el.appendChild(newWrap);
      } else if (oldNudge && newNudge) {
        const oldWrap = oldNudge.closest('.pad-tight') || oldNudge;
        const newWrap = newNudge.closest('.pad-tight') || newNudge;
        if (oldWrap.innerHTML !== newWrap.innerHTML) oldWrap.replaceWith(newWrap);
      }

      // Check remaining notes
      const oldNotes = el.querySelectorAll('.note:not(.nudge)');
      const newNotes = tpl.querySelectorAll('.note:not(.nudge)');
      const notesMatch = oldNotes.length === newNotes.length && Array.from(oldNotes).every((n, i) => n.innerHTML === newNotes[i]?.innerHTML);
      if (!notesMatch) {
        el.innerHTML = html;
      }
    } else {
      el.innerHTML = html;
    }
    lastRenderHtml = html;
    renderedPlate = plate;
  }
  renderChips();
  animateAlertIcon(alerted);
  initCapsuleMarquees(el.querySelector('.route-capsule'));
}

/**
 * A single combined-path <svg> for the alert button, rather than icon()'s multi-<path> markup:
 * morphicons animates one <path>'s `d` attribute, so there has to be exactly one to grab.
 */
function alertIconSvg(alerted) {
  return `<svg class="i i-sm" data-alert-icon viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <path d="${esc(pathD(alerted ? 'check' : 'bell'))}"/></svg>`;
}

/**
 * The whole card above is rebuilt with innerHTML on every render — including on every ~20s poll
 * and immediately after clicking the button itself — so there is no persistent DOM node for a
 * real cross-render animation to run on; a fresh, already-morphicons instance would only ever
 * see its own single frame. Worked around by comparing against the *previous* render's state:
 * when it actually changed, the fresh element is seeded back at the old icon and immediately
 * told to morph to the new one, so the transition still plays even though the node is new.
 * Silent when nothing changed, so a routine poll never re-animates an icon that already settled.
 */
function animateAlertIcon(alerted) {
  const path = $('#track-status [data-alert-icon] path');
  if (!path) return;
  if (lastAlertedIconState !== null && lastAlertedIconState !== alerted) {
    const from = pathD(lastAlertedIconState ? 'check' : 'bell');
    // createMorph paints `from` immediately on construction, then morphTo animates it forward —
    // no need to set the attribute by hand first.
    createMorph(path, from, { reducedMotion: 'user' })
      .morphTo(pathD(alerted ? 'check' : 'bell'), 'snappy');
  }
  lastAlertedIconState = alerted;
}

function conductorCard() {
  if (!conductorData?.conductorMobile) return '';
  const phone = clean(conductorData.conductorMobile);
  if (!phone) return '';
  const depot = clean(conductorData.depot);
  const cls = clean(conductorData.serviceClass);
  const startPlace = clean(conductorData.startPlace);
  const endPlace = clean(conductorData.endPlace);
  let routeSnippet = '';
  if (startPlace && endPlace) {
    routeSnippet = `${startPlace} → ${endPlace}`;
  }
  const subParts = [depot ? `${depot} Depot` : '', cls, routeSnippet].filter(Boolean);
  const subText = subParts.length ? subParts.join(' · ') : t('directContact');

  return `
    <div class="conductor-row">
      <span class="row-glyph" aria-hidden="true">
        ${icon('phone', 'i i-sm')}
      </span>
      <div class="row-body">
        <div class="row-k">
          <span>${esc(t('busConductor'))}</span>
        </div>
        <div class="row-v">${esc(subText)}</div>
      </div>
      <div class="conductor-row-actions">
        <a href="tel:${esc(phone)}" class="btn sm conductor-call-btn" aria-label="${esc(t('callConductor'))}: ${esc(phone)}">
          ${icon('phone', 'i i-xs')}
          <span class="num">${esc(phone)}</span>
        </a>
        <button class="btn sm ghost icon-only conductor-copy-inline-btn" data-act="copy-conductor-phone" data-phone="${esc(phone)}" title="${esc(t('copyPhone'))}" aria-label="${esc(t('copyPhone'))}">
          ${icon('copy', 'i i-xs')}
        </button>
      </div>
    </div>
  `;
}

/**
 * Crowd reports. The operator's feed cannot tell you the bus is full, and it cannot tell you
 * the bus never turned up — a dead GPS looks exactly like a bus that is merely late. Riders
 * standing at the stop know both.
 */
const SEATS_FREE_MAX = 40;
const STANDING_MAX = 30;

/** Says the number back in words a rider would use, including the two edges of the scale. */
/** Mirrors the server's own bucketing so the optimistic UI agrees with what gets stored. */
function levelForCount(count) {
  if (count <= -10) return 1;
  if (count < 0) return 2;
  if (count === 0) return 3;
  if (count < 15) return 4;
  return 5;
}

function headcountLabel(count) {
  if (count == null) return t('occDragToSay');
  if (count < 0) return t('occSeatsFree', { n: -count });
  if (count === 0) return t('occJustFull');
  return t('occStandingN', { n: count });
}

// Kinds pair with the shared scale in i18n.js by position, so a level added in the middle
// cannot end up meaning one thing here and another in the departure list.
const OCCUPANCY_KINDS = ['empty', 'seats', 'standing', 'crowded', 'full'];
const OCCUPANCY_STEPS = OCCUPANCY_KINDS.map((kind, i) =>
  [kind, OCCUPANCY_KEYS[i], `${OCCUPANCY_KEYS[i]}Hint`]);

const STATUS_STEPS = [
  // First because it is the most common complaint: the GPS on these vehicles drifts, and a dot
  // in the wrong village is what a rider notices before anything else.
  ['wrong_location', 'reportWrongLocation', 'crosshair'],
  ['cancelled', 'reportCancelled', 'alert'],
  ['replaced', 'reportReplaced', 'swap'],
  ['departed', 'reportDeparted', 'arrowRight'],
];

// `restored` is not offered up front. It only makes sense as a reply to a claim that is on
// screen, and a standing "the original is running" button next to "a different bus came" would
// read as two ways to say the same thing.



const peopleSaying = (n) => (n === 1 ? t('reportedBy', { n }) : t('reportedByPlural', { n }));

/**
 * Repaints the gauge to a dragged value without re-rendering the card.
 *
 * Re-rendering mid-drag would replace the very input the finger is holding, and the browser
 * would drop the gesture — so this touches only the class list, the caption, and one variable.
 */
function paintOccupancy(count) {
  const occ = $('#occ');
  if (!occ) return;
  occ.classList.remove('unset');
  occ.classList.toggle('standing', count > 0);

  // The fill grows out from the centre in whichever direction is being reported, so the zero
  // mark stays where it is and the bar reads as "how far past full" rather than as a total.
  const fill = $('#occ-fill');
  if (fill) {
    const span = count < 0 ? SEATS_FREE_MAX : STANDING_MAX;
    const centre = (SEATS_FREE_MAX / (SEATS_FREE_MAX + STANDING_MAX)) * 100;
    const width = (Math.abs(count) / span) * (count < 0 ? centre : 100 - centre);
    fill.style.left = `${count < 0 ? centre - width : centre}%`;
    fill.style.width = `${width}%`;
  }

  const value = $('#occ-value');
  if (value) value.textContent = headcountLabel(count);
  occ.querySelector('[data-occ-range]')?.setAttribute('aria-valuetext', headcountLabel(count));
}

function crowdBlock() {
  const samples = crowd?.occupancy?.samples || 0;
  const reported = crowd?.occupancy?.headcount;
  const value = Number.isInteger(reported) ? reported : 0;

  const byKind = Object.fromEntries((crowd?.status || []).map((r) => [r.kind, r.n]));
  const replacement = crowd?.replacement;
  const hasActiveNotice = Boolean(replacement || byKind.wrong_location || byKind.cancelled || byKind.departed);

  // The replacement is the only report that sends a rider somewhere else, so it is built as a
  // handover rather than a sentence: the plate is the thing they need, on its own line, with a
  // real button under it.
  const notices = [
    replacement ? `<div class="note warn crowd-note">
        ${icon('swap', 'i i-sm')}
        <div class="cn-body">
          <span class="cn-lead">${esc(t('replacedByLead'))}${
  crowd?.disputed ? ` · ${esc(t('disputedNote'))}` : ''}</span>
          <span class="cn-plate num">${esc(replacement.plate)}</span>
          <button class="btn sm" data-track-plate="${esc(replacement.plate)}">${
  esc(t('replacedTrack'))}${icon('right', 'i i-sm')}</button>
          <button class="cn-clear" data-report="restored">${esc(t('replacedClear'))}</button>
        </div>
      </div>` : '',
    byKind.wrong_location ? `<div class="note warn crowd-note">${icon('crosshair', 'i i-sm')}
        <div class="cn-body">
          <span>${esc(t('wrongLocationSaid'))}</span>
          <span class="cn-count">${esc(peopleSaying(byKind.wrong_location))}</span>
          <button class="cn-clear" data-resolve-report="wrong_location">${icon('check', 'i i-xs')}${esc(t('locationAccurateClear'))}</button>
        </div></div>` : '',
    byKind.cancelled ? `<div class="note warn crowd-note">${icon('alert', 'i i-sm')}
        <div class="cn-body">
          <span>${esc(t('cancelledSaid'))}</span>
          <span class="cn-count">${esc(peopleSaying(byKind.cancelled))}</span>
          <button class="cn-clear" data-resolve-report="cancelled">${icon('check', 'i i-xs')}${esc(t('busRunningClear'))}</button>
        </div></div>` : '',
    byKind.departed ? `<div class="note crowd-note">${icon('arrowRight', 'i i-sm')}
        <div class="cn-body">
          <span>${esc(t('departedSaid'))}</span>
          <span class="cn-count">${esc(peopleSaying(byKind.departed))}</span>
          <button class="cn-clear" data-resolve-report="departed">${icon('check', 'i i-xs')}${esc(t('stillHereClear'))}</button>
        </div></div>` : '',
  ].join('');

  const secondsLeft = Math.ceil((undoUntil - Date.now()) / 1000);
  const undo = secondsLeft > 0
    ? `<button class="undo-report" id="undo-report" data-undo>${
      esc(t('undoWindow', { s: secondsLeft }))}</button>`
    : '';

  // Shown on the stand-in bus. Someone handed this plate arrives knowing only a number; without
  // this they see an ordinary bus on an unexpected route with no way to tell it is the right one.
  const standIn = crowd?.standingInFor
    ? `<div class="note crowd-note stand-in">${icon('swap', 'i i-sm')}
        <div class="cn-body">
          <span class="cn-lead">${esc(t('standingInForBody'))}</span>
          <span class="cn-plate num">${esc(t('standingInFor', { plate: crowd.standingInFor.original }))}</span>
          <button class="btn sm ghost" data-track-plate="${esc(crowd.standingInFor.original)}">${
  esc(t('seeOriginal'))}${icon('right', 'i i-sm')}</button>
        </div>
      </div>`
    : '';

  const scale = occupancyOpen ? openScale(value, reported, samples) : closedScale(value, reported, samples);

  return `<div class="crowd">
    ${standIn}
    <div class="crowd-head">${esc(t('occupancyQ'))}</div>
    ${scale}
    ${undo}
    ${notices}
    <div class="crowd-head sub">${esc(t('statusQ'))}</div>
    <div class="chips no-bleed">
      ${hasActiveNotice ? `<button class="chip" data-resolve-report="all" style="background:rgba(18, 183, 106, 0.12); color:#12b76a; font-weight:600; border-color:rgba(18, 183, 106, 0.3);">${icon('check', 'i i-sm')}${esc(t('clearNoticeChip'))}</button>` : ''}
      ${STATUS_STEPS.map(([kind, label, glyph]) =>
    `<button class="chip" data-report="${kind}">${icon(glyph, 'i i-sm')}${esc(t(label))}</button>`).join('')}
    </div>
  </div>`;
}

/**
 * The resting state: what riders have said, and a button to say something yourself.
 *
 * The slider used to sit here permanently and was being dragged by accident while scrolling
 * the card — 32 undos against 156 reports in one day, a fifth of them taken straight back. A
 * report should be a decision, not a side effect of scrolling past one.
 */
function closedScale(value, reported, samples) {
  const known = reported != null;
  // What this service is usually like at this hour, which is the more useful number when
  // nobody has reported *this* bus yet — and the one that lets someone pick a later service.
  const usually = crowd?.usually;
  const typical = usually
    ? `<span class="occ-usually">${icon('clock', 'i i-sm')}${esc(t('usuallyAt', {
      what: headcountLabel(usually.headcount), n: usually.samples,
    }))}</span>`
    : '';
  return `<div class="occ-closed">
    ${typical}
    <span class="occ-summary">
      ${known
    ? `<span class="occ-value${value > 0 ? ' standing' : ''}">${esc(headcountLabel(value))}</span>
         ${samples ? `<span class="occ-count">${esc(t('occFrom', { n: samples }))}</span>` : ''}`
    : `<span class="occ-ask">${esc(t('occTapToSay'))}</span>`}
    </span>
    <button class="btn ghost sm" data-occ-open>${icon('users', 'i i-sm')}${esc(t('occOpen'))}</button>
  </div>`;
}

/**
 * One signed slider: seats going spare to the left, people standing to the right, and "every
 * seat taken, nobody up yet" in the middle. One axis because it is one quantity — a bus does
 * not have spare seats and standing passengers at once — so it can be dragged across the whole
 * range without first deciding which of two questions is being answered.
 */
function openScale(value, reported, samples) {
  if (reported != null) requestAnimationFrame(() => paintOccupancy(value));
  return `
    <div class="occ${value > 0 ? ' standing' : ''}${reported == null ? ' unset' : ''}" id="occ">
      <div class="occ-read">
        <span class="occ-value" id="occ-value">${esc(headcountLabel(reported == null ? null : value))}</span>
        ${samples ? `<span class="occ-count">${esc(t('occFrom', { n: samples }))}</span>` : ''}
      </div>
      <div class="occ-bar">
        <div class="occ-track" aria-hidden="true">
          <span class="occ-half left"></span>
          <span class="occ-half right"></span>
          <span class="occ-fill" id="occ-fill"></span>
          <span class="occ-zero"></span>
        </div>
        <input class="occ-range" type="range"
          min="${-SEATS_FREE_MAX}" max="${STANDING_MAX}" step="1" value="${value}"
          aria-label="${esc(t('occupancyQ'))}" aria-valuetext="${esc(headcountLabel(value))}"
          data-occ-range>
      </div>
      <div class="occ-ends" aria-hidden="true">
        <span>${esc(t('occSeatsSide'))}</span>
        <span class="occ-mid">${esc(t('occJustFullShort'))}</span>
        <span>${esc(t('occStandingSide'))}</span>
      </div>
      <button class="occ-cancel" data-occ-close>${esc(t('occCancel'))}</button>
    </div>`;
}

/**
 * Asks which bus actually turned up.
 *
 * A replacement is the one report that is useless without a second piece of information — "a
 * different bus came" tells the next rider nothing they can act on, while a plate sends them
 * to the bus that is actually running.
 */
function askReplacement() {
  const body = document.createElement('div');
  body.className = 'flow sheet-pad';
  body.innerHTML = `
    <p>${esc(t('replacedBody'))}</p>
    <div class="field">
      <div class="row tight">
        <input id="repl-plate" class="input plate" type="text" autocomplete="off"
          inputmode="latin" placeholder="${esc(t('platePlaceholderEg'))}" aria-label="${esc(t('replacedTitle'))}">
      </div>
      <div id="repl-ac" class="ac" role="listbox" aria-expanded="false"></div>
    </div>
    <button class="btn block" data-repl-save>${icon('check', 'i i-sm')}${esc(t('replacedSave'))}</button>`;

  openSheet({ title: t('replacedTitle'), body, compact: true });
  const input = $('#repl-plate');
  autocomplete(input, $('#repl-ac'), {
    fetcher: (q) => api.plates(q),
    render: (r) => `<span class="num">${esc(r.plate)}</span>`,
    onPick: (r) => { input.value = r.plate; },
  });
  setTimeout(() => input.focus(), 120);

  body.addEventListener('click', (e) => {
    if (!e.target.closest('[data-repl-save]')) return;
    const replacement = normalise(input.value);
    if (!replacement) return;
    if (replacement === plate) return toast(t('errSamePlate'), 'alert');
    closeSheet();
    sendReport('replaced', { replacement });
  });
}

async function sendReport(kind, extra = {}) {
  if (kind === 'replaced' && !extra.replacement) return askReplacement();
  if (kind === 'departed' && conductorData?.conductorMobile) {
    conductorOpen = true;
  }
  const headcountGiven = extra.headcount !== undefined;
  // The slider reports a number; the server still wants a kind it recognises, and derives the
  // authoritative rung from the count itself so the two can never drift apart.
  if (kind === 'headcount') kind = OCCUPANCY_STEPS[levelForCount(extra.headcount) - 1][0];
  try {
    const result = await api.report({
      plate, kind, route: clean(lastRow?.RouteName), reporter: store.reporterId(), ...extra,
    });
    crowd = result;
    if (result.counted) offerUndo(result.undoMs);
    occupancyOpen = false;
    stats.track(headcountGiven ? 'act:report-occupancy' : 'act:report-status');
    clarity.event(headcountGiven ? clarity.SmartEvents.CROWD_REPORT_OCCUPANCY : clarity.SmartEvents.CROWD_REPORT_STATUS);
    toast(result.counted ? t('reportThanks') : t('reportAlready'), result.counted ? 'check' : 'info');
    render(lastRow, fixes[fixes.length - 1] || null);
  } catch {
    toast(t('errNetwork'), 'wifiOff');
  }
}

/**
 * Keeps the undo offer on screen while it is still real.
 *
 * The countdown is shown rather than left implicit: an Undo that vanishes on its own schedule
 * reads as a glitch, while one that visibly runs out reads as a rule. It ticks once a second
 * and touches only its own element, so it never re-renders the card underneath it.
 */
function offerUndo(windowMs = 30000) {
  clearUndo();
  undoUntil = Date.now() + windowMs;
  undoTimer = setInterval(() => {
    const left = Math.ceil((undoUntil - Date.now()) / 1000);
    const el = $('#undo-report');
    if (left > 0 && el) {
      el.textContent = t('undoWindow', { s: left });
      return;
    }
    clearUndo();
    render(lastRow, fixes[fixes.length - 1] || null);
  }, 1000);
}

function clearUndo() {
  clearInterval(undoTimer);
  undoTimer = null;
  undoUntil = 0;
}

async function undoReport() {
  clearUndo();
  stats.track('act:report-undo');
  clarity.event(clarity.SmartEvents.CROWD_REPORT_UNDO);
  try {
    const result = await api.reportUndo({ plate, reporter: store.reporterId() });
    crowd = result;
    toast(result.undone ? t('undoDone') : t('reportAlready'), 'info');
  } catch {
    toast(t('errNetwork'), 'wifiOff');
  }
  render(lastRow, fixes[fixes.length - 1] || null);
}

function head(state, row = null) {
  const last = fixes[fixes.length - 1];
  const badges = {
    live: ['live', `<span class="dot"></span>${esc(t('live'))}`],
    stale: ['warn', esc(t('noFix'))],
    dead: ['warn', esc(t('noFix'))],
    none: ['warn', esc(t('noFix'))],
    offline: ['warn', esc(t('offlineData'))],
    idle: ['', esc(t('checking'))],
  };
  const [cls, label] = badges[state] || badges.idle;

  const rawStatus = clean(row?.Status);
  const statusFormatted = rawStatus ? formatStatus(rawStatus) : '';
  const statusKey = rawStatus ? rawStatus.toLowerCase().replace(/[\s_-]+/g, '') : '';
  const isTrip = statusKey === 'ontrip' || statusKey === 'trip' || statusKey === 'running';
  const tripTone = isTrip ? 'live' : (statusKey === 'halted' || statusKey === 'breakdown' ? 'warn' : 'muted');

  return `<div class="status-head">
      <div class="status-head-top">
        <div class="plate-group">
          <span class="plate num">${esc(plate)}</span>
          ${statusFormatted ? `
            <span class="status-chip ${tripTone}">
              <span class="chip-dot"></span>
              <span class="chip-label">${esc(statusFormatted)}</span>
            </span>
          ` : ''}
        </div>
        <div class="head-meta">
          <span class="badge ${cls}">${label}</span>
          <button type="button" class="when-wrap" data-act="refresh-track" title="${esc(t('refreshTrack'))}" aria-label="${esc(t('refreshTrack'))}">
            <span class="when">${last ? `${esc(t('updated'))} ${esc(since(last.at))}` : esc(t('refreshTrack'))}</span>
            <span class="refresh-live-icon">${icon('refresh', 'i i-xs')}</span>
          </button>
        </div>
      </div>
    </div>`;
}

/**
 * Swiss Transit Line schematic capsule.
 * Renders origin/terminus, an accurate linear progress track with SVG bus marker,
 * next station with departure context, and the arrival ETA.
 */
function routeCapsule(row, eta) {
  const originStop = stops.length ? stops[0] : null;
  const termStop = stops.length > 1 ? stops[stops.length - 1] : null;
  let fromName = originStop ? localName(clean(originStop.name), clean(originStop.nameGu)) : '';
  let toName = termStop ? localName(clean(termStop.name), clean(termStop.nameGu)) : '';

  const rawRoute = clean(row?.RouteName);
  if ((!fromName || !toName) && rawRoute && rawRoute !== 'N/A') {
    const splitMatch = rawRoute.split(/\s*(?:TO|->|→|—|-)\s*/i);
    if (splitMatch.length >= 2) {
      if (!fromName) fromName = splitMatch[0].trim();
      if (!toName) toName = splitMatch[splitMatch.length - 1].trim();
    } else if (!fromName) {
      fromName = rawRoute;
    }
  }

  const depRaw = clean(row?.DepartureDateTime);
  const depTime = depRaw ? formatDateTime(depRaw) : '';
  const lastStation = clean(row?.LastBusStation);
  const nextLoc = clean(row?.NextLocation);

  // Fallbacks ensuring origin & destination NEVER leave empty space or collapse:
  if (!fromName) {
    fromName = (lastStation && lastStation !== 'N/A') ? lastStation : t('origin');
  }
  if (!toName) {
    toName = (nextLoc && nextLoc !== 'N/A' && nextLoc !== fromName) ? nextLoc : t('destination');
  }

  let nextName = '';
  let nextLabel = t('nextStop');
  let etaClock = '';
  let etaRel = '';
  let isArrivingNow = false;

  const lastFix = fixes[fixes.length - 1] || null;

  if (isDetouring && detourUpcomingStop && lastFix) {
    nextName = localName(clean(detourUpcomingStop.name), clean(detourUpcomingStop.nameGu));
    const distToUpcoming = haversineKm(lastFix, detourUpcomingStop);
    const speedObj = insight.speedFrom(fixes);
    const effectiveSpd = (speedObj.kmh && speedObj.kmh >= 10) ? speedObj.kmh : (parseFloat(row?.Speed) || 35);
    if (distToUpcoming <= 0.25) {
      isArrivingNow = true;
      etaClock = t('arrivingNow');
      etaRel = '';
    } else {
      const minutes = Math.max(1, Math.round((distToUpcoming / effectiveSpd) * 60));
      const arrDate = new Date(Date.now() + minutes * 60000);
      etaClock = arrDate.toLocaleTimeString(getLang() === 'gu' ? 'gu-IN' : 'en-IN', {
        hour: 'numeric',
        minute: '2-digit',
      }).replace(/\b(am|pm)\b/g, (m) => m.toUpperCase());
      etaRel = `${formatMinutes(minutes)} ~`;
    }
  } else if (eta?.stop) {
    nextName = localName(clean(eta.stop.name), clean(eta.stop.nameGu));
    if (eta.chosen) nextLabel = t('toYourStop');
  } else if (nextLoc && nextLoc !== 'N/A') {
    nextName = nextLoc;
  } else {
    nextName = t('enRoute');
  }

  if (!etaClock) {
    if (eta) {
      if (eta.minutes <= 0) {
        isArrivingNow = true;
        etaClock = t('arrivingNow');
      } else {
        const arrDate = new Date(Date.now() + eta.minutes * 60000);
        etaClock = arrDate.toLocaleTimeString(getLang() === 'gu' ? 'gu-IN' : 'en-IN', {
          hour: 'numeric',
          minute: '2-digit',
        }).replace(/\b(am|pm)\b/g, (m) => m.toUpperCase());
        etaRel = `${formatMinutes(eta.minutes)}${eta.confidence === 'fair' ? ' ~' : ''}`;
      }
    } else if (clean(row?.ETA) && clean(row.ETA) !== 'N/A') {
      const rawEta = clean(row.ETA);
      const etaMs = parseDateMs(rawEta);
      const diffMinutes = etaMs ? Math.round((etaMs - Date.now()) / 60000) : null;

      // Determine target destination position if known to check physical plausibility
      const targetPos = (targetIndex >= 0 ? stops[targetIndex] : null)
        || (stops.length > 0 ? stops[stops.length - 1] : null);
      const hasCoords = lastFix && targetPos && isFinite(targetPos.lat) && isFinite(targetPos.lng);
      const straightKm = hasCoords ? haversineKm(lastFix, targetPos) : null;
      const roadKm = straightKm != null ? straightKm * 1.25 : null;

      const isUnphysical = roadKm != null && roadKm > 3 && (
        diffMinutes == null || diffMinutes <= 0 || (roadKm / Math.max(1, diffMinutes)) * 60 > 100
      );

      if (isUnphysical) {
        // Upstream ETA is physically impossible or already expired; clamp to physical bus driving speed
        const phys = insight.physicalEta(lastFix, targetPos, insight.speedFrom(fixes).kmh);
        const minutes = phys?.minutes ?? Math.max(Math.ceil((roadKm / 80) * 60), Math.round((roadKm / 48) * 60));
        const arrDate = new Date(Date.now() + minutes * 60000);
        etaClock = arrDate.toLocaleTimeString(getLang() === 'gu' ? 'gu-IN' : 'en-IN', {
          hour: 'numeric',
          minute: '2-digit',
        }).replace(/\b(am|pm)\b/g, (m) => m.toUpperCase());
        etaRel = `${formatMinutes(minutes)} ~`;
      } else {
        etaClock = formatDateTime(rawEta);
        if (diffMinutes != null && diffMinutes > 0) {
          etaRel = `${formatMinutes(diffMinutes)}${diffMinutes > 60 ? ' ~' : ''}`;
        }
      }
    }
  }

  let progressPct = null;

  // 1. Alternate road snapped progress when detouring:
  if (isDetouring && detourRoadIndex?.totalKm > 0 && lastFix) {
    const snapped = insight.snapToRoad(detourRoadIndex, lastFix);
    if (snapped && Number.isFinite(snapped.km)) {
      progressPct = Math.round((snapped.km / detourRoadIndex.totalKm) * 100);
    }
  }

  // 2. Timetable schedule km:
  const located = routeFix();
  if (progressPct == null && stops.length > 1) {
    const totalKm = stops[stops.length - 1]?.km || 0;
    if (located?.km != null && totalKm > 0) {
      progressPct = Math.round((located.km / totalKm) * 100);
    } else if (located?.nextIndex >= 0) {
      progressPct = Math.round((located.nextIndex / (stops.length - 1)) * 100);
    }
  }

  // 3. Real road snapped progress from highway corridor:
  const activeRoadIndex = (isDetouring && detourRoadIndex) ? detourRoadIndex : roadIndex;
  if (progressPct == null && activeRoadIndex?.totalKm > 0 && lastFix) {
    const snapped = insight.snapToRoad(activeRoadIndex, lastFix);
    if (snapped && Number.isFinite(snapped.km)) {
      progressPct = Math.round((snapped.km / activeRoadIndex.totalKm) * 100);
    }
  }

  // 3. Geographic distance ratio between origin and terminus:
  if (progressPct == null && stops.length >= 2 && lastFix) {
    const firstStop = stops[0];
    const lastStop = stops[stops.length - 1];
    if (firstStop?.lat != null && firstStop?.lng != null && lastStop?.lat != null && lastStop?.lng != null) {
      const dFromOrigin = haversineKm(firstStop, lastFix);
      const dToTerminus = haversineKm(lastFix, lastStop);
      const span = dFromOrigin + dToTerminus;
      if (span > 0) {
        progressPct = Math.round((dFromOrigin / span) * 100);
      }
    }
  }

  // 4. Default if no fix or at origin, clamped cleanly between rail endpoints:
  if (progressPct == null || isNaN(progressPct)) {
    progressPct = 6;
  } else {
    progressPct = Math.min(94, Math.max(6, progressPct));
  }

  let journeyContext = '';
  if (isDetouring) {
    journeyContext = `${t('altRoute')}`;
  } else if (lastStation && lastStation !== 'N/A' && depTime) {
    journeyContext = `${t('departed')} ${lastStation} (${depTime})`;
  } else if (lastStation && lastStation !== 'N/A') {
    journeyContext = `${t('lastStation')}: ${lastStation}`;
  } else if (depTime) {
    journeyContext = `${t('departed')} ${depTime}`;
  } else {
    journeyContext = `${t('status')}: ${formatStatus(clean(row?.Status)) || t('running')}`;
  }

  return `<div class="route-capsule">
    <div class="rc-endpoints">
      <div class="rc-ep rc-from">
        ${icon('signpost', 'i i-xs rc-ep-glyph')}
        <div class="rc-marquee"><span class="rc-marquee-text">${esc(fromName)}</span></div>
        ${depTime && !lastStation ? `<span class="rc-ep-sub">(${t('departed')} ${esc(depTime)})</span>` : ''}
      </div>
      <span class="rc-arrow" aria-hidden="true">${icon('arrowRight', 'i i-xs')}</span>
      <div class="rc-ep rc-to">
        ${icon('flag', 'i i-xs rc-ep-glyph')}
        <div class="rc-marquee"><span class="rc-marquee-text">${esc(toName)}</span></div>
      </div>
    </div>

    <div class="rc-track-wrap" aria-hidden="true">
      <div class="rc-track-rail"></div>
      <div class="rc-track-fill" style="width: ${progressPct}%;"></div>
      <div class="rc-bus-marker" style="left: ${progressPct}%;">
        <div class="rc-bus-badge">
          ${icon('bus', 'i i-xs')}
        </div>
      </div>
    </div>

    <div class="rc-hero">
      <div class="rc-next-group">
        <div class="rc-label">${icon('pin', 'i i-xs')} <span>${esc(nextLabel)}</span></div>
        <div class="rc-next-val rc-marquee"><span class="rc-marquee-text">${esc(nextName)}</span></div>
        <div class="rc-context-sub">${icon('check', 'i i-xs')} <span>${esc(journeyContext)}</span></div>
      </div>
      <div class="rc-eta-group">
        <div class="rc-label rc-eta-label">${icon('clock', 'i i-xs')} <span>${esc(t('eta'))}</span></div>
        <div class="rc-eta-val font-mono num${isArrivingNow ? ' arriving' : ''}${!etaClock ? ' muted' : ''}">
          ${esc(etaClock || '—')}
        </div>
        <div class="rc-eta-rel font-mono num${!etaRel ? ' muted' : ''}">
          ${esc(etaRel || (etaClock ? '' : t('measuring')))}
        </div>
      </div>
    </div>
  </div>`;
}

/**
 * After the capsule DOM is in the page, measure text overflow for each `.rc-marquee`
 * node and activate ping-pong scrolling on those that overflow their container.
 * Safe to call repeatedly — idempotent (removes activation if text now fits).
 *
 * @param {Element|null} capsuleEl  The `.route-capsule` DOM element.
 */
function initCapsuleMarquees(capsuleEl) {
  if (!capsuleEl) return;
  capsuleEl.querySelectorAll('.rc-marquee').forEach((box) => {
    const text = box.querySelector('.rc-marquee-text');
    if (!text) return;
    const overflow = text.scrollWidth - box.clientWidth;
    if (overflow > 3) {
      const dist = Math.ceil(overflow + 8);
      const travelSec = Math.max(2, dist / 28);
      const totalSec = travelSec * 2 + 3.5;
      box.classList.add('is-overflowing');
      box.style.setProperty('--marquee-dist', `-${dist}px`);
      box.style.setProperty('--marquee-dur', `${totalSec.toFixed(1)}s`);
    } else {
      box.classList.remove('is-overflowing');
      box.style.removeProperty('--marquee-dist');
      box.style.removeProperty('--marquee-dur');
    }
  });
}

/**
 * Offer an alert to someone who has been watching for a while.
 *
 * Measured over seven days: `dwell:track-long` fired 197 times — a rider sat on this screen for
 * 45 seconds or more, which is someone anxiously watching a bus approach — while `act:alert-on`
 * fired 42. Four out of five people doing the exact thing the alert feature exists to end never
 * discover it, because it is one unlabelled button among three.
 *
 * Two minutes, not 45 seconds: the dwell bucket is set where it is to *measure* attention, and
 * interrupting at that point would land on people still reading the card. Shown only while
 * there is genuinely something to alert on, never once an alert is already set, and dismissable
 * per bus — the install banner's lesson, that a suggestion which cannot be waved away becomes a
 * reason to close the app.
 */
const NUDGE_AFTER_MS = 120000;

function alertNudge(alerted) {
  if (alerted || !watchingSince || nudgeDismissed.has(plate)) return '';
  if (Date.now() - watchingSince < NUDGE_AFTER_MS) return '';
  // Nothing to be alerted about: no position means no distance to a stop to measure against.
  if (!fixes.length) return '';

  if (!nudgeCounted) {
    nudgeCounted = true;
    stats.track('act:alert-nudge-shown');
    clarity.event(clarity.SmartEvents.ALERT_NUDGE_SHOWN);
  }
  // The whole note is the target rather than carrying its own button: the actions row directly
  // below already has a prominent "Alert me", and two identically-labelled buttons a centimetre
  // apart reads as a rendering fault. The dismiss keeps its own data-act, which `closest()`
  // finds first, so tapping the x never opens the sheet by accident.
  return `<div class="pad-3 pad-tight">
    <div class="note nudge" data-act="alert" role="button" tabindex="0">
      ${icon('bell', 'i i-sm')}
      <div>${esc(t('alertNudge'))}</div>
      <button class="iconbtn nudge-x" data-act="nudge-off"
        aria-label="${esc(t('close'))}">${icon('x', 'i i-sm')}</button>
    </div>
  </div>`;
}

function note(glyph, title, body) {
  return `<div class="note">${icon(glyph, 'i i-sm')}<div>${
    title ? `<strong>${esc(title)}</strong><br>` : ''}${esc(body)}</div></div>`;
}

/**
 * A short, bounded name for why a track attempt failed.
 *
 * Anything that is not an ApiError used to be recorded as the single word "unknown", which is
 * worth nothing at exactly the moment it matters. During the outage of 14-15 September that was
 * 1,841 of 3,080 failures in one day — a third of the evidence, saying only that something went
 * wrong. The shape of the incident had to be reconstructed afterwards from rider reports.
 *
 * Deliberately a classification rather than the error text. `message` is free text that can
 * carry a URL or whatever a browser extension threw, and this table is telemetry: the one place
 * in this app that stores a typed sentence is the feedback box, and it stays that way. `name` is
 * a standard, bounded set, so it identifies the fault without recording anything about anyone.
 */
function failureTag(e) {
  if (e instanceof ApiError) return `${e.kind}${e.status ? `-${e.status}` : ''}`;
  const name = typeof e?.name === 'string' ? e.name.replace(/[^A-Za-z]/g, '').slice(0, 24) : '';
  // A failed fetch is a TypeError in every engine, and it is the one non-ApiError worth telling
  // apart by hand: it means the request never completed, not that the answer was bad.
  if (name === 'TypeError' && /fetch|network|load failed/i.test(String(e?.message || ''))) return 'js-fetch-failed';
  return name ? `js-${name}` : 'unknown';
}

/**
 * Whether what was typed even looks like a Gujarat plate.
 *
 * err:track-failed fired 389 times against 2,439 tracks in seven days — better than one attempt
 * in six. The analytics table shows why: people type half a plate ("0363"), a PNR, and in one
 * case a GSTIN into this box. The operator answers all of those the same unhelpful way, so the
 * app said "no data for this bus today" to someone who had not entered a bus at all.
 *
 * Deliberately only used to *add* a hint, never to block a search: the fleet is the operator's
 * and an unusual but valid plate must still reach it.
 */
const LOOKS_LIKE_PLATE = /^GJ-?\d{1,2}-?[A-Z]{1,3}-?\d{1,4}$/;

function plateFormatHint() {
  if (!plate || LOOKS_LIKE_PLATE.test(plate)) return '';
  return `<div class="pad-3 pad-tight">${note('info', t('plateHintT'), t('plateHintB'))}</div>`;
}

function renderOfflineOrError(err) {
  // If we already have an active track record in memory, don't discard the dashboard on network glitches/timeouts!
  const isNetworkGlitch = !navigator.onLine || err?.kind === 'timeout' || err?.kind === 'network' || err?.name === 'TypeError' || err?.message === 'offline';
  if (isNetworkGlitch && lastRow && fixes.length > 0) {
    const lastFix = fixes[fixes.length - 1];
    const fixTime = lastFix?.at ? since(lastFix.at) : '';
    const statusEl = $('#track-status');
    if (statusEl) {
      const existingPill = statusEl.querySelector('.offline-snapshot-pill');
      if (!existingPill) {
        const pill = document.createElement('div');
        pill.className = 'offline-snapshot-pill';
        pill.innerHTML = `${icon('wifiOff', 'i i-sm')}<span>${esc(t('offlineSnapshot', { time: fixTime || t('recent') }))} · ${esc(t('reconnecting'))}</span>`;
        statusEl.prepend(pill);
        toast(t('offline'), 'wifiOff');
      }
    }
    return;
  }

  if (!navigator.onLine) {
    const cached = store.lastSeen.get(plate);
    if (cached?.row) {
      lastRow = cached.row;
      $('#track-status').innerHTML = head('offline')
        + `<div class="pad-3">${note('wifiOff', t('offline'), `${t('updated')} ${since(cached.at)}`)}</div>`
        + [[t('route'), clean(cached.row.RouteName)], [t('nextStop'), clean(cached.row.NextLocation)]]
          .filter(([, v]) => v)
          .map(([k, v]) => `<div class="kv"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`).join('');
      return;
    }
  }
  if (err instanceof ApiError && (err.status === 404 || err.kind === 'http-404' || err.status === 400)) {
    clarity.event(clarity.SmartEvents.TRACK_BUS_NOT_RUNNING);
    $('#track-status').innerHTML = `
      <div class="pad-3 flow">
        ${note('info', t('busParkedTitle', { plate }), t('busParkedDesc'))}
        <button class="btn ghost block" data-act="refresh-track">${icon('refresh', 'i i-sm')}${esc(t('refreshTrack'))}</button>
        <button class="btn ghost block" data-act="search-routes-depot">${icon('route', 'i i-sm')}${esc(t('searchRoutesInstead'))}</button>
      </div>` + plateFormatHint();
    return;
  }
  $('#track-status').innerHTML = errorState(err, 'retry') + plateFormatHint();
}

async function resolveReport(kind = 'all') {
  stats.track('act:report-resolve', kind);
  clarity.event(clarity.SmartEvents.CROWD_REPORT_CONFIRM);
  try {
    const result = await api.reportResolve({
      plate, kind, reporter: store.reporterId(),
    });
    crowd = result;
    toast(t('noticeClearedToast'), 'check');
    render(lastRow, fixes[fixes.length - 1] || null);
  } catch {
    toast(t('errNetwork'), 'wifiOff');
  }
}

/* ------------------------------------------------------------------ actions */
function onStatusClick(e) {
  if (e.target.closest('[data-undo]')) return undoReport();

  const resolveBtn = e.target.closest('[data-resolve-report]');
  if (resolveBtn) return resolveReport(resolveBtn.dataset.resolveReport);

  if (e.target.closest('[data-occ-open]')) {
    occupancyOpen = true;
    stats.track('act:report-open');
    clarity.event(clarity.SmartEvents.CROWD_REPORT_OPEN);
    return render(lastRow, fixes[fixes.length - 1] || null);
  }
  if (e.target.closest('[data-occ-close]')) {
    occupancyOpen = false;
    return render(lastRow, fixes[fixes.length - 1] || null);
  }

  const reportBtn = e.target.closest('[data-report]');
  if (reportBtn) return sendReport(reportBtn.dataset.report);

  // A reported replacement is only useful if the rider can follow it in one tap.
  const followBtn = e.target.closest('[data-track-plate]');
  if (followBtn) return start(followBtn.dataset.trackPlate);

  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  switch (btn.dataset.act) {
    case 'search-routes-depot':
      emit('nav', 'routes');
      break;
    case 'change-bus':
      changeBus();
      break;
    case 'more-actions':
      openMoreActionsSheet();
      break;
    case 'open-conductor':
    case 'toggle-conductor':
      clarity.event(clarity.SmartEvents.TRACK_CONDUCTOR_TOGGLE);
      conductorFinder.open(plate, conductorData);
      break;
    case 'copy-conductor-phone': {
      const p = btn.dataset.phone || conductorData?.conductorMobile;
      if (p) {
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(p).then(() => {
            toast(t('phoneCopied'), 'check');
          }).catch(() => {});
        } else {
          toast(p, 'phone');
        }
      }
      break;
    }
    case 'refresh-track': {
      const now = Date.now();
      const elapsed = now - lastManualRefreshAt;

      // 1. Guard against concurrent in-flight requests from rapid tapping
      if (isManualRefreshing) {
        toast(t('refreshing'), 'refresh');
        return;
      }

      // 2. Cooldown delay so impatient users cannot spam upstream APIs
      if (elapsed < MANUAL_REFRESH_COOLDOWN_MS) {
        const waitSec = Math.ceil((MANUAL_REFRESH_COOLDOWN_MS - elapsed) / 1000);
        toast(t('refreshCooldown', { s: waitSec }), 'clock');
        return;
      }

      isManualRefreshing = true;
      lastManualRefreshAt = now;
      clarity.event(clarity.SmartEvents.TRACK_BUS_SUBMIT);
      consecutive404 = 0;

      // 3. Tactile feedback: spin icon, disable buttons, and toast
      const refButtons = document.querySelectorAll('[data-act="refresh-track"]');
      refButtons.forEach((b) => {
        b.classList.add('loading');
        b.setAttribute('disabled', 'true');
        const iconEl = b.querySelector('.i');
        if (iconEl) iconEl.classList.add('spin');
      });

      toast(t('refreshing'), 'refresh');

      // Clear any pending automatic timer so this manual poll becomes the authoritative cycle
      stopPolling();

      poll().finally(() => {
        isManualRefreshing = false;
        refButtons.forEach((b) => {
          b.classList.remove('loading');
          const iconEl = b.querySelector('.i');
          if (iconEl) iconEl.classList.remove('spin');
        });

        // Keep buttons disabled until the remaining cooldown duration has elapsed
        const remainingCooldown = Math.max(0, MANUAL_REFRESH_COOLDOWN_MS - (Date.now() - lastManualRefreshAt));
        setTimeout(() => {
          refButtons.forEach((b) => b.removeAttribute('disabled'));
        }, remainingCooldown);
      });
      break;
    }
    case 'resume-tracking':
      resumeTracking();
      break;
    case 'retry':
      clarity.event(clarity.SmartEvents.TRACK_BUS_SUBMIT);
      poll();
      break;
    case 'recentre':
      clarity.event(clarity.SmartEvents.TRACK_BUS_RECENTER);
      recentre();
      break;
    case 'me':
      clarity.event(clarity.SmartEvents.TRACK_BUS_LOCATE_ME);
      showMe();
      break;
    case 'google-maps': {
      const last = fixes[fixes.length - 1] || (lastRow && lastRow.Latitude ? { lat: parseFloat(lastRow.Latitude), lng: parseFloat(lastRow.Longitude) } : null);
      if (!last || !isFinite(last.lat) || !isFinite(last.lng)) {
        toast(t('gpsStaleT'), 'alert');
        break;
      }
      stats.track('act:open-maps', plate);
      clarity.event(clarity.SmartEvents.TRACK_BUS_OPEN_GOOGLE_MAPS);
      const dest = stops[stops.length - 1] || null;
      if (dest && isFinite(dest.lat) && isFinite(dest.lng) && (dest.lat !== last.lat || dest.lng !== last.lng)) {
        window.open(`https://www.google.com/maps/dir/?api=1&origin=${last.lat},${last.lng}&destination=${dest.lat},${dest.lng}&travelmode=driving`, '_blank', 'noopener');
      } else {
        window.open(`https://www.google.com/maps/search/?api=1&query=${last.lat},${last.lng}`, '_blank', 'noopener');
      }
      break;
    }
    case 'save': {
      const added = store.buses.toggle({ plate });
      stats.track(added ? 'act:save' : 'act:unsave', plate);
      clarity.event(added ? clarity.SmartEvents.TRACK_BUS_SAVE : clarity.SmartEvents.TRACK_BUS_UNSAVE);
      toast(added ? t('savedBus') : t('remove'), added ? 'star' : 'trash');
      render(lastRow, fixes[fixes.length - 1] || null);
      break;
    }
    case 'whatsapp': shareWhatsApp(); break;
    case 'share': share(); break;
    case 'nudge-off':
      e.stopPropagation();
      e.preventDefault();
      nudgeDismissed.add(plate);
      btn.closest('.pad-tight')?.remove() || btn.closest('.nudge')?.remove();
      stats.track('act:alert-nudge-off');
      clarity.event(clarity.SmartEvents.ALERT_NUDGE_DISMISSED);
      render(lastRow, fixes[fixes.length - 1] || null);
      break;
    case 'alert':
      if (alerts.get(plate)) {
        clearAlert();
        clarity.event(clarity.SmartEvents.ALERT_STOP_CLEARED);
      } else {
        openAlertSheet();
        clarity.event(clarity.SmartEvents.ALERT_SHEET_OPEN);
      }
      break;
    case 'route':
      stats.track('act:route-view');
      clarity.event(clarity.SmartEvents.TRIP_VIEW_OPEN);
      // Always open the route/trip sheet — never the alert sheet. A dispatch-tracked bus has no
      // live tripId, so instead of silently opening alerts (which is what this used to do and read
      // as a broken button), pass the route corridor we do have from the current row so the sheet
      // shows "MORBI OLD → RAJKOT" with an honest "not live yet" state.
      emit('open-trip', {
        plate,
        trip: trip?.tripId
          ? trip
          : { ...(trip || {}), route: trip?.route || localRouteName(clean(lastRow?.RouteName)) },
      });
      break;
    default: break;
  }
}

/**
 * The message a shared link actually arrives as.
 *
 * This used to be the plate plus the app's own tagline — the same sentence whichever bus was
 * being shared, which told the person receiving it nothing about why. Whoever is being sent
 * this is usually waiting for *this* bus, so the line leads with what the sender can see and
 * they cannot: where it is heading and how long it has. Everything is confidence-gated exactly
 * as the on-screen card is — an ETA the data cannot support is left out rather than guessed at,
 * and with nothing known it falls back to the plain plate.
 */
/**
 * The four actions that came off the subrow.
 *
 * Each closes the sheet and runs immediately rather than handing back to the delegated status
 * handler — the sheet is not inside #track-status, so its clicks never reach that listener.
 */
function openMoreActionsSheet() {
  // Ordered by what this sheet is actually opened for. Sending the bus to someone is the
  // common case — and on this app's routes that means WhatsApp before anything else — so the
  // two sharing actions lead and the two lookups follow.
  const rows = [
    { act: 'whatsapp', glyph: 'whatsapp', label: t('shareWhatsApp') },
    { act: 'share', glyph: 'share', label: t('shareLive') },
    { act: 'maps', glyph: 'gmap', label: t('mapsShort') },
    { act: 'conductor', glyph: 'phone', label: t('conductor') },
  ];
  const body = document.createElement('div');
  body.className = 'flow more-actions-sheet';
  body.innerHTML = rows.map((r) => `
    <button class="btn ghost block more-action-row" data-more="${esc(r.act)}">
      ${icon(r.glyph, 'i i-sm')}<span>${esc(r.label)}</span>
    </button>`).join('');

  body.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-more]');
    if (!btn) return;
    const act = btn.dataset.more;
    closeSheet();
    if (act === 'conductor') {
      conductorOpen = true;
      clarity.event(clarity.SmartEvents.TRACK_CONDUCTOR_TOGGLE);
      render(lastRow, fixes[fixes.length - 1] || null);
      return;
    }
    if (act === 'whatsapp') return shareWhatsApp();
    if (act === 'share') return share();
    if (act === 'maps') {
      const last = fixes[fixes.length - 1]
        || (lastRow && lastRow.Latitude
          ? { lat: parseFloat(lastRow.Latitude), lng: parseFloat(lastRow.Longitude) }
          : null);
      if (!last || !isFinite(last.lat) || !isFinite(last.lng)) {
        toast(t('gpsStaleT'), 'alert');
        return;
      }
      stats.track('act:open-maps', plate);
      clarity.event(clarity.SmartEvents.TRACK_BUS_OPEN_GOOGLE_MAPS);
      const dest = stops[stops.length - 1] || null;
      if (dest && isFinite(dest.lat) && isFinite(dest.lng)
        && (dest.lat !== last.lat || dest.lng !== last.lng)) {
        window.open(`https://www.google.com/maps/dir/?api=1&origin=${last.lat},${last.lng}&destination=${dest.lat},${dest.lng}&travelmode=driving`, '_blank', 'noopener');
      } else {
        window.open(`https://www.google.com/maps/search/?api=1&query=${last.lat},${last.lng}`, '_blank', 'noopener');
      }
    }
  });

  openSheet({ title: t('moreActions'), body, compact: true });
}

function shareText() {
  const parts = [plate];
  const next = clean(lastRow?.NextLocation);
  if (next) parts.push(`→ ${shorten(next, 24)}`);

  // `etaToStop` is the confidence gate: it returns null rather than a figure the data cannot
  // support, so an ETA existing at all is what makes it safe to put in someone else's message.
  const eta = currentEta();
  if (eta && eta.minutes != null) {
    parts.push(`· ${t('inMinutes', { n: Math.max(0, Math.round(eta.minutes)) })}`);
  }
  return parts.length > 1 ? parts.join(' ') : `${plate} — ${t('tagline')}`;
}

async function share() {
  const url = `${location.origin}${location.pathname}?plate=${encodeURIComponent(plate)}`;
  const data = { title: `${t('appName')} · ${plate}`, text: `${shareText()}\n${t('shareTail')}`, url };
  try {
    if (navigator.share) await navigator.share(data);
    else { await navigator.clipboard.writeText(url); toast(t('copyLink'), 'copy'); }
    stats.track('act:share', plate);
    clarity.event(clarity.SmartEvents.TRACK_BUS_SHARE);
  } catch { /* user dismissed the share sheet */ }
}

function shareWhatsApp() {
  const url = `${location.origin}${location.pathname}?plate=${encodeURIComponent(plate)}`;
  const routeName = clean(lastRow?.RouteName || trip?.route);
  const next = clean(lastRow?.NextLocation);
  const spd = lastRow?.Speed ? parseFloat(lastRow.Speed) : 0;

  let msg = `*Gujarat ST Bus Live Tracking*\n\n`;
  msg += `*Bus No:* ${plate}\n`;
  if (routeName && routeName !== 'N/A') msg += `*Route:* ${routeName}\n`;
  if (next && next !== 'N/A') msg += `*Next Stop:* ${next}\n`;
  if (spd > 0) msg += `*Speed:* ${Math.round(spd)} km/h\n`;
  msg += `\n*Track live location here:*\n${url}`;

  stats.track('act:share-whatsapp', plate);
  clarity.event(clarity.SmartEvents.TRACK_BUS_SHARE_WHATSAPP);
  const waUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`;
  window.open(waUrl, '_blank');
}

function clearAlert() {
  alerts.clear(plate);
  targetIndex = -1;
  push.cancel(plate).catch(() => {});
  toast(t('alertCleared'), 'bellOff');
  render(lastRow, fixes[fixes.length - 1] || null);
}

/**
 * The map inside the alert sheet.
 *
 * Held in module scope rather than inside openAlertSheet so the sheet's teardown can destroy it:
 * a Leaflet map left attached to removed DOM keeps its resize and zoom handlers alive, which is
 * exactly the crash already fixed once in destroyMap().
 */
let alertMap = null;
let alertCentreMarker = null;
let alertCircle = null;
let alertHandle = null;

function destroyAlertMap() {
  if (alertMap) destroyMap(alertMap);
  alertMap = null;
  alertCentreMarker = null;
  alertCircle = null;
  alertHandle = null;
}

/**
 * The zone sizes the handle snaps to.
 *
 * Discrete on purpose. A free-dragging radius reads as a precision the underlying data does not
 * have — an alert fires off position fixes that arrive every twenty seconds, so the difference
 * between a 900 m and a 950 m zone is noise. These are also the sizes that mean something to
 * somebody waiting: the near side of a town, the town, the next few villages.
 */
const RADIUS_STEPS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 10];

const snapRadius = (km) => RADIUS_STEPS.reduce(
  (best, r) => (Math.abs(r - km) < Math.abs(best - km) ? r : best), RADIUS_STEPS[0]);

/** Degrees of longitude per km at this latitude — the earth narrows as you go north. */
const lngPerKm = (lat) => 1 / (111.32 * Math.max(0.15, Math.cos(lat * Math.PI / 180)));

/**
 * A point `km` from `centre` along the bearing of `towards`, so the handle stays under the
 * thumb's direction while snapping to a step. Equirectangular is ample at these distances and
 * avoids carrying spherical trig around for a drag handle.
 */
function pointAt(centre, km, towards) {
  // Default due east: the handle carries the size label, which reads better beside the circle
  // than above it.
  const dLat = (towards?.lat ?? centre.lat) - centre.lat;
  const dLng = (towards?.lng ?? centre.lng + 1) - centre.lng;
  const dy = dLat;
  const dx = dLng * Math.cos(centre.lat * Math.PI / 180);
  const len = Math.hypot(dx, dy) || 1;
  return {
    lat: centre.lat + (dy / len) * km / 111.32,
    lng: centre.lng + (dx / len) * km * lngPerKm(centre.lat),
  };
}

/**
 * Names a dropped pin by the nearest bus stand, when there is one close enough to be what the
 * rider meant. A bare coordinate is a poor thing to see in a notification an hour later, but
 * claiming a stand half a district away would be worse — so it stays "Pinned location" beyond
 * 700m rather than guessing.
 */
function labelForPin(latlng) {
  let best = null;
  for (const s of stops) {
    if (s.lat == null || s.lng == null) continue;
    const km = haversineKm({ lat: latlng.lat, lng: latlng.lng }, { lat: s.lat, lng: s.lng });
    if (!best || km < best.km) best = { km, name: localName(clean(s.name), clean(s.nameGu)) };
  }
  return best && best.km <= 0.7 && best.name
    ? t('alertPinnedNear', { name: shorten(best.name, 22) })
    : t('alertPinned');
}

/**
 * The centre of the zone, drawn as what it actually is.
 *
 * "My location" is a position the device reported, so it gets the same blue dot the rest of the
 * app uses for the rider. A stop or a dropped pin is a *place someone chose*, so it gets a real
 * pin whose tip — not its middle — sits on the coordinate, because that is the part of a pin a
 * person reads as "here".
 */
const centreIcon = (mode) => (mode === 'me'
  ? L.divIcon({
    className: 'alert-pin-icon',
    html: '<span class="ap-pulse"></span><span class="ap-dot"></span>',
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  })
  : L.divIcon({
    className: 'alert-drop-icon',
    html: `${icon('pin', 'i')}<span class="ad-shadow"></span>`,
    iconSize: [30, 30],
    iconAnchor: [15, 28],
  }));

/** The draggable size handle, which carries the zone's size as its own label. */
const handleIcon = (label) => L.divIcon({
  className: 'alert-handle-icon',
  html: `<span class="ah-grip"></span><span class="ah-val">${esc(label)}</span>`,
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

/** Where to open the pin map: the bus if we have it, else the rider, else Gujarat. */
function pinSeed() {
  const last = fixes[fixes.length - 1];
  if (last) return { lat: last.lat, lng: last.lng };
  if (myPos) return { lat: myPos.lat, lng: myPos.lng };
  return { lat: 22.6, lng: 71.6 };
}

async function openAlertSheet() {
  const perm = await alerts.requestPermission();
  const body = document.createElement('div');
  body.className = 'pad-3 flow alert-sheet';
  let selectedRadius = 0.5;
  let selectedType = 'approaching';
  let selectedTarget = null;
  let mode = 'stop';
  let arming = false;

  const curLat = parseFloat(lastRow?.Latitude ?? fixes[fixes.length - 1]?.lat);
  const curLng = parseFloat(lastRow?.Longitude ?? fixes[fixes.length - 1]?.lng);

  // Candidates for the picker only — never the shared `stops` used by drawRoute()/routeFix().
  // This used to push fallback candidates straight into `stops`, which permanently corrupted
  // the module's route state: `stops.length` went from 0 to non-zero, so drawRoute() stopped
  // treating this bus as routeless and drew a straight chord through whatever nearby stations
  // had been offered here — a route that does not exist, on a bus that had explicitly not
  // resolved one. `hasRealStops` records whether a genuine trip's stops were already known
  // *before* this sheet ran, so a selection here can only set `targetIndex` (which re-points
  // ETA math at a real stop) when there is a real, ordered stop list for that index to mean
  // anything in.
  const hasRealStops = stops.length > 0;
  const pickerStops = hasRealStops ? stops : [];

  // Try to load stops if they are not yet in memory
  if (!hasRealStops) {
    if (trip?.tripId || (lastRow?.TripId && clean(lastRow?.TripId) !== 'N/A')) {
      const tId = trip?.tripId || clean(lastRow?.TripId);
      const rName = trip?.route || clean(lastRow?.RouteName);
      try {
        const rows = await api.trip({ tripId: tId, status: trip?.status ?? 1, start: trip?.start, plate, route: rName });
        if (rows && rows.length) {
          stops = insight.normaliseStops(rows);
        }
      } catch { /* proceed with custom search */ }
    }
  }
  // A real trip may have resolved just above — re-check before falling further back.
  const effectiveStops = stops.length ? stops : pickerStops;

  // If stops is still empty, resolve places from RouteName, NextLocation, LastLocationCovered, LastBusStation
  if (!stops.length) {
    const routeStr = clean(lastRow?.RouteName);
    const nextLoc = clean(lastRow?.NextLocation);
    const lastCov = clean(lastRow?.LastLocationCovered);
    const lastStn = clean(lastRow?.LastBusStation);

    const placeQueries = new Set();
    if (routeStr && routeStr !== 'N/A') {
      routeStr.split(/\bto\b|\bvia\b|[-–—/]/i)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2)
        .forEach((p) => placeQueries.add(p));
    }
    if (nextLoc && nextLoc !== 'N/A') placeQueries.add(nextLoc);
    if (lastCov && lastCov !== 'N/A') placeQueries.add(lastCov);
    if (lastStn && lastStn !== 'N/A') placeQueries.add(lastStn);

    if (placeQueries.size > 0) {
      for (const q of placeQueries) {
        try {
          const res = await api.stations(q);
          if (res && res.length) {
            const match = res[0];
            const lat = parseFloat(match.Latitude ?? match.Center_Lat ?? match.lat);
            const lng = parseFloat(match.Longitude ?? match.Center_Lon ?? match.lng);
            if (isFinite(lat) && isFinite(lng) && !pickerStops.some((s) => s.id === match.StationId)) {
              pickerStops.push({
                id: match.StationId,
                name: match.StationName,
                nameGu: match.StationNameGuj,
                lat,
                lng,
              });
            }
          }
        } catch {}
      }
    }

    // When the bus has no live route context at all (RouteName/NextLocation/etc all "N/A" —
    // which the operator returns often, not just for parked buses), the only honest source
    // left is the bus's own GPS position: real stations actually near where it is right now.
    //
    // This used to fall back to a fixed list of seven named towns — Rajkot, Morbi, Tankara,
    // Wankaner, Halvad, Chotila — injected whenever the position fell inside one large
    // lat/lng box covering most of central Saurashtra. A bus running Rajkot-Wankaner, well
    // inside that box, would offer Halvad and Chotila as alert targets despite never going
    // near either — the box said nothing about the bus's actual route, only about a region
    // of the map. "Only show the locations that the bus actually goes" rules that out by
    // construction: `nearby()` can only ever return places that are genuinely close to the
    // bus's real, current position.
    if (isFinite(curLat) && isFinite(curLng)) {
      try {
        const nearby = await api.nearby(curLat, curLng);
        (nearby || []).slice(0, 6).forEach((st) => {
          const lat = parseFloat(st.Center_Lat ?? st.Latitude ?? st.lat);
          const lng = parseFloat(st.Center_Lon ?? st.Longitude ?? st.lng);
          if (isFinite(lat) && isFinite(lng) && !pickerStops.some((s) => s.id === st.StationId)) {
            pickerStops.push({ id: st.StationId, name: st.StationName, nameGu: st.StationNameGuj, lat, lng });
          }
        });
      } catch {}
    }
  }

  const getStopName = (s) => localName(clean(s.name || s.LocationName || s.StationName), clean(s.nameGu || s.LocationNameGuj || s.StationNameGuj));
  const getStopLat = (s) => parseFloat(s.lat ?? s.Latitude ?? s.Center_Lat ?? s.LocationLat);
  const getStopLng = (s) => parseFloat(s.lng ?? s.Longitude ?? s.Center_Lon ?? s.LocationLong);

  // If not a sequential timetable, sort stops nearest to furthest
  if (isFinite(curLat) && isFinite(curLng) && (!trip?.tripId || clean(lastRow?.TripId) === 'N/A')) {
    effectiveStops.sort((a, b) => {
      const da = haversineKm({ lat: curLat, lng: curLng }, { lat: getStopLat(a), lng: getStopLng(a) });
      const db = haversineKm({ lat: curLat, lng: curLng }, { lat: getStopLat(b), lng: getStopLng(b) });
      return da - db;
    });
  }

  // Determine the first upcoming stop index (for timetables only)
  let firstUpcomingIndex = 0;
  if (trip?.tripId || (lastRow?.TripId && clean(lastRow?.TripId) !== 'N/A')) {
    const nextLoc = (clean(lastRow?.NextLocation) || '').toLowerCase();
    const lastCov = (clean(lastRow?.LastLocationCovered) || '').toLowerCase();
    if (nextLoc) {
      const found = effectiveStops.findIndex((s) => (s.name || s.LocationName || s.StationName || '').toLowerCase() === nextLoc);
      if (found >= 0) firstUpcomingIndex = found;
    } else if (lastCov) {
      const found = effectiveStops.findIndex((s) => (s.name || s.LocationName || s.StationName || '').toLowerCase() === lastCov);
      if (found >= 0) firstUpcomingIndex = found + 1;
    } else {
      const loc = routeFix();
      if (loc) {
        const next = loc.nextIndex >= 0 ? loc.nextIndex : (loc.km != null ? insight.nextStopIndex(effectiveStops, loc.km) : -1);
        if (next >= 0) firstUpcomingIndex = next;
      }
    }
  }

  // Filter out invalid coordinates
  const upcomingStops = effectiveStops
    .map((s, originalIndex) => ({ ...s, originalIndex }))
    .filter((s) => {
      if (s.originalIndex < firstUpcomingIndex) return false;
      const name = getStopName(s);
      const lat = getStopLat(s);
      const lng = getStopLng(s);
      return Boolean(name && isFinite(lat) && isFinite(lng));
    });

  if (upcomingStops.length) {
    const foundTarget = upcomingStops.find((s) => s.originalIndex === targetIndex);
    const st = foundTarget || upcomingStops[0];
    selectedTarget = {
      lat: getStopLat(st),
      lng: getStopLng(st),
      label: getStopName(st),
      index: effectiveStops === stops ? st.originalIndex : -1,
    };
  }

  const stopOptionsHtml = upcomingStops
    .map((s) => {
      const name = getStopName(s);
      const lat = getStopLat(s);
      const lng = getStopLng(s);
      const dist = (isFinite(curLat) && isFinite(curLng))
        ? ` (${distance(haversineKm({ lat: curLat, lng: curLng }, { lat, lng }))})`
        : '';
      const isSel = s.originalIndex === (selectedTarget?.index ?? upcomingStops[0]?.originalIndex);
      return `<option value="${s.originalIndex}" ${isSel ? 'selected' : ''}>${esc(name)}${dist}</option>`;
    })
    .join('');

  // Two questions, then one map that answers the third. The distance used to be a third row of
  // six chips competing with everything else; it is now the size of the circle the rider can
  // see, which is the thing the number was always trying to describe.
  body.innerHTML = `
    ${perm === 'denied' ? `<div class="note warn">${
      icon('bellOff', 'i i-sm')}<div>${esc(t('alertNeedsPermission'))}</div></div>` : ''}

    <h2 class="sec-title">${esc(t('alertWhen'))}</h2>
    <div class="chips no-bleed" role="group" id="alert-type-group">
      <button class="chip on" data-type="approaching">${icon('bell', 'i i-sm')}${esc(t('alertWhenApproaching'))}</button>
      <button class="chip" data-type="departed">${icon('play', 'i i-sm')}${esc(t('alertWhenDeparted'))}</button>
    </div>

    <h2 class="sec-title">${esc(t('alertAround'))}</h2>
    <div class="chips no-bleed" role="group" id="alert-mode-group">
      <button class="chip on" data-mode="stop">${icon('signpost', 'i i-sm')}${esc(t('alertModeStop'))}</button>
      <button class="chip" data-mode="me">${icon('navigation', 'i i-sm')}${esc(t('alertModeMe'))}</button>
      <button class="chip" data-mode="pin">${icon('pin', 'i i-sm')}${esc(t('alertModePin'))}</button>
    </div>

    <div id="alert-row-stop" class="flow-tight">
      <!-- Search shares the picker's row rather than taking one of its own. The dropdown answers
           this for almost everybody, and every extra line here pushed the map — which is now the
           size control — down under the sticky button on a phone. -->
      ${stopOptionsHtml ? `<div class="picker-row" id="alert-picker-row">
        <select class="input" id="alert-stop-select">${stopOptionsHtml}</select>
        <button type="button" class="iconbtn bordered" id="alert-search-toggle"
          aria-label="${esc(t('alertSearchAny'))}">${icon('search', 'i i-sm')}</button>
      </div>` : ''}
      <div class="field" id="alert-search-field"${stopOptionsHtml ? ' hidden' : ''}>
        <span class="lead">${icon('search', 'i i-sm')}</span>
        <input type="text" id="alert-custom-station" class="input"
          placeholder="${esc(t('alertSearchAny'))}">
        <div id="alert-custom-ac" class="autocomplete" role="listbox" aria-expanded="false"></div>
      </div>
    </div>

    <div id="alert-row-me" class="target-row" hidden>
      <span class="tr-ico">${icon('navigation', 'i i-sm')}</span>
      <span class="grow"><span class="t1">${esc(t('alertMyCurrent'))}</span>
      <span class="t2" id="alert-me-sub"></span></span>
    </div>

    <div id="alert-row-pin" class="target-row" hidden>
      <span class="tr-ico">${icon('pin', 'i i-sm')}</span>
      <span class="grow"><span class="t1" id="alert-pin-name">${esc(t('alertPinned'))}</span>
      <span class="t2">${esc(t('alertPinMove'))}</span></span>
    </div>

    <div class="alert-map-wrap">
      <div id="alert-map" class="map"></div>
      <!-- Over the map rather than under it: the instruction costs no vertical space there, and
           on a phone every line above the map pushed the map itself under the sticky button. -->
      <p class="map-caption">${esc(t('alertDragResize'))}</p>
      <div class="radius-menu" id="alert-radius-menu" hidden role="listbox">
        ${RADIUS_STEPS.map((r) => `<button type="button" role="option" data-r="${r}">${esc(distance(r))}</button>`).join('')}
      </div>
    </div>

    <div class="sheet-sticky-cta">
      <div class="note" id="alert-explain">${icon('bell', 'i i-sm')}<div></div></div>
      <button class="btn block" id="alert-confirm-btn">
        ${icon('bell', 'i i-sm')} ${esc(t('notifyMe'))}
      </button>
    </div>`;

  const explainBox = body.querySelector('#alert-explain div');
  const radiusMenu = body.querySelector('#alert-radius-menu');

  /** The one sentence that says what will actually happen, in the words of the current choices. */
  function updateExplain() {
    if (!explainBox) return;
    explainBox.textContent = t(
      selectedType === 'departed' ? 'alertZoneLeave' : 'alertZoneEnter',
      { r: distance(selectedRadius) },
    );
  }

  function placeHandle(towards) {
    if (!alertHandle || !alertCircle) return;
    const c = alertCircle.getLatLng();
    const p = pointAt({ lat: c.lat, lng: c.lng }, selectedRadius, towards);
    alertHandle.setLatLng([p.lat, p.lng]);
    alertHandle.setIcon(handleIcon(distance(selectedRadius)));
  }

  /**
   * `moveHandle: false` is what makes the drag work at all.
   *
   * Leaflet owns the marker's position for as long as a drag is in progress. Calling setLatLng
   * on it mid-drag fights that — the handle snaps back under the pointer on every frame — and
   * setIcon is worse, because it replaces the very DOM element the drag is bound to and the
   * gesture simply dies. So while dragging, only the circle and the label's text change; the
   * handle is put back on the circumference once, at dragend.
   */
  function setRadius(km, { towards = null, fitView = false, moveHandle = true } = {}) {
    selectedRadius = snapRadius(km);
    alertCircle?.setRadius(selectedRadius * 1000);
    if (moveHandle) {
      placeHandle(towards);
    } else {
      const val = alertHandle?.getElement()?.querySelector('.ah-val');
      if (val) val.textContent = distance(selectedRadius);
    }
    updateExplain();
    if (fitView && alertMap && alertCircle) {
      alertMap.fitBounds(alertCircle.getBounds(), { padding: [28, 28] });
    }
  }

  /** Moves the zone to a new centre and tells the map about it. */
  function setCentre(target, { recentre = true } = {}) {
    if (!target || !isFinite(target.lat) || !isFinite(target.lng)) return;
    selectedTarget = target;
    const ll = [target.lat, target.lng];
    alertCentreMarker?.setLatLng(ll);
    alertCircle?.setLatLng(ll);
    placeHandle();
    if (recentre && alertMap && alertCircle) {
      alertMap.fitBounds(alertCircle.getBounds(), { padding: [28, 28] });
    }
  }

  function buildMap() {
    // Both coordinates, not just the latitude. The operator sends "0", "" and "N/A" for stops
    // it has no position for, and those become NaN one field at a time — a stop with a real lat
    // and an unusable lng passed this check, seeded the map at [lat, NaN], and every later
    // Leaflet call on it threw `Invalid LatLng object: (NaN, NaN)` from deep inside the library
    // with none of our own frames on the stack. 36 of those reached the crash log from real
    // riders before the cause was found.
    const seed = selectedTarget && isFinite(selectedTarget.lat) && isFinite(selectedTarget.lng)
      ? { lat: selectedTarget.lat, lng: selectedTarget.lng }
      : pinSeed();

    alertMap = createMap('alert-map', { zoom: 13, centre: [seed.lat, seed.lng] });
    showBusStands(alertMap);

    alertCircle = L.circle([seed.lat, seed.lng], {
      radius: selectedRadius * 1000,
      color: brandColour(), weight: 2, opacity: .9,
      fillColor: brandColour(), fillOpacity: .12,
    }).addTo(alertMap);

    alertCentreMarker = L.marker([seed.lat, seed.lng], {
      icon: centreIcon(mode), draggable: false, autoPan: false,
    }).addTo(alertMap);
    // Dragging the pin is the other half of placing it — tapping the map alone means a rider
    // who is nearly right has to tap again rather than nudge.
    alertCentreMarker.on('dragend', () => {
      const ll = alertCentreMarker.getLatLng();
      const label = labelForPin(ll);
      setCentre({ lat: ll.lat, lng: ll.lng, label, index: -1 }, { recentre: false });
      const nameEl = body.querySelector('#alert-pin-name');
      if (nameEl) nameEl.textContent = label;
    });

    // The bus itself, so the zone is judged against where the thing actually is.
    const last = fixes[fixes.length - 1];
    if (last) L.marker([last.lat, last.lng], { icon: busIcon(plate) }).addTo(alertMap);

    alertHandle = L.marker([seed.lat, seed.lng], {
      icon: handleIcon(distance(selectedRadius)),
      draggable: true,
      // Above the circle, and it must not pan the map out from under the drag.
      zIndexOffset: 800,
      autoPan: false,
    }).addTo(alertMap);

    let dragged = false;
    alertHandle.on('dragstart', () => { dragged = true; });
    alertHandle.on('drag', () => {
      const c = alertCircle.getLatLng();
      const h = alertHandle.getLatLng();
      setRadius(haversineKm({ lat: c.lat, lng: c.lng }, { lat: h.lat, lng: h.lng }),
        { moveHandle: false });
    });
    // Back onto the circumference, in the direction it was pulled.
    alertHandle.on('dragend', () => { placeHandle(alertHandle.getLatLng()); });
    // Tapping the size opens the exact list — dragging is for feel, the list is for certainty.
    alertHandle.on('click', () => {
      if (dragged) { dragged = false; return; }
      radiusMenu?.toggleAttribute('hidden');
    });

    // In pin mode the map itself is the control.
    alertMap.on('click', (ev) => {
      if (mode !== 'pin') return;
      const label = labelForPin(ev.latlng);
      setCentre({ lat: ev.latlng.lat, lng: ev.latlng.lng, label, index: -1 }, { recentre: false });
      const nameEl = body.querySelector('#alert-pin-name');
      if (nameEl) nameEl.textContent = label;
    });

    setRadius(selectedRadius);
    // A map created inside a sheet measures itself against a container that has not laid out
    // yet, so the zoom must be chosen *after* it re-measures — fitting first and invalidating
    // second leaves the circle sized for the wrong viewport and the handle off the edge.
    setTimeout(() => {
      alertMap?.invalidateSize();
      if (alertMap && alertCircle) {
        alertMap.fitBounds(alertCircle.getBounds(), { padding: [28, 28] });
      }
    }, 140);
  }

  function setMode(next) {
    mode = next;
    body.querySelectorAll('[data-mode]').forEach((c) => c.classList.toggle('on', c.dataset.mode === next));
    body.querySelector('#alert-row-stop').hidden = next !== 'stop';
    body.querySelector('#alert-row-me').hidden = next !== 'me';
    body.querySelector('#alert-row-pin').hidden = next !== 'pin';
    alertCentreMarker?.setIcon(centreIcon(next));
    alertCentreMarker?.dragging?.[next === 'pin' ? 'enable' : 'disable']();

    if (next === 'stop') {
      const sel = body.querySelector('#alert-stop-select');
      const st = sel ? effectiveStops[+sel.value] : null;
      if (st) {
        setCentre({
          lat: getStopLat(st), lng: getStopLng(st), label: getStopName(st),
          index: effectiveStops === stops ? +sel.value : -1,
        });
      }
    }
    if (next === 'me') {
      const sub = body.querySelector('#alert-me-sub');
      (async () => {
        try {
          myPos = await locate();
          setCentre({ lat: myPos.lat, lng: myPos.lng, label: t('fromYou'), index: -1 });
          if (sub) sub.textContent = '';
        } catch {
          if (sub) sub.textContent = t('locDenied');
          toast(t('locDenied'), 'alert');
        }
      })();
    }
    if (next === 'pin') {
      // Seed the pin where it already is, so switching to Pin does not throw the zone away.
      const nameEl = body.querySelector('#alert-pin-name');
      if (selectedTarget && nameEl) {
        nameEl.textContent = labelForPin({ lat: selectedTarget.lat, lng: selectedTarget.lng });
      }
    }
  }

  const stInput = body.querySelector('#alert-custom-station');
  const stAc = body.querySelector('#alert-custom-ac');
  if (stInput && stAc) {
    autocomplete(stInput, stAc, {
      fetcher: (q) => api.stations(q),
      render: (s) => `<span class="glyph">${icon('signpost', 'i i-sm')}</span>
        <span class="grow"><span class="t1">${esc(s.StationName)}</span>
        <span class="t2">${esc([clean(s.StationNameGuj), clean(s.CityName)].filter(Boolean).join(' · '))}</span></span>`,
      onPick: async (s) => {
        let lat = parseFloat(s.lat ?? s.Latitude ?? s.Center_Lat ?? s.LocationLat);
        let lng = parseFloat(s.lng ?? s.Longitude ?? s.Center_Lon ?? s.LocationLong);
        if (!isFinite(lat) || !isFinite(lng)) {
          if (s.StationId) {
            try {
              const posRows = await api.stopPositions([s.StationId]);
              if (posRows && posRows[0]?.lat) {
                lat = parseFloat(posRows[0].lat);
                lng = parseFloat(posRows[0].lng);
              }
            } catch {}
          }
        }
        stInput.value = localName(s.StationName, s.StationNameGuj);
        setCentre({
          lat,
          lng,
          label: localName(s.StationName, s.StationNameGuj),
          index: -1,
        });
        const sel = body.querySelector('#alert-stop-select');
        if (sel) sel.selectedIndex = -1;
      },
    });
  }

  const stopSelect = body.querySelector('#alert-stop-select');
  if (stopSelect && upcomingStops.length) {
    stopSelect.addEventListener('change', () => {
      const idx = +stopSelect.value;
      const st = effectiveStops[idx];
      if (st) {
        setCentre({
          lat: getStopLat(st),
          lng: getStopLng(st),
          label: getStopName(st),
          index: effectiveStops === stops ? idx : -1,
        });
        if (stInput) stInput.value = '';
      }
    });
  }

  body.addEventListener('click', async (e) => {
    const typeChip = e.target.closest('[data-type]');
    if (typeChip) {
      selectedType = typeChip.dataset.type;
      body.querySelectorAll('[data-type]').forEach((c) => c.classList.toggle('on', c === typeChip));
      updateExplain();
      return;
    }
    const modeChip = e.target.closest('[data-mode]');
    if (modeChip) {
      setMode(modeChip.dataset.mode);
      return;
    }
    if (e.target.closest('#alert-search-toggle')) {
      body.querySelector('#alert-search-field').hidden = false;
      // The picker row goes, so searching does not cost a line on top of the dropdown it is
      // replacing — the two are alternatives, not a stack.
      const row = body.querySelector('#alert-picker-row');
      if (row) row.hidden = true;
      body.querySelector('#alert-custom-station')?.focus();
      return;
    }
    const rChip = e.target.closest('[data-r]');
    if (rChip) {
      setRadius(+rChip.dataset.r, { fitView: true });
      radiusMenu?.setAttribute('hidden', '');
      return;
    }
    const confirmBtn = e.target.closest('#alert-confirm-btn');
    // Impatient double/triple taps (common while the station lookup above is still in flight)
    // used to each run this whole async branch independently — every tap armed its own push
    // subscription for the same plate/stop, so one confirm could spam a rider with several
    // duplicate arrival notifications. `arming` makes the branch re-entrant-safe per sheet.
    if (confirmBtn && !arming) {
      arming = true;
      confirmBtn.disabled = true;
      try {
        // A name left in the search box counts only while Stop is the chosen mode. It used to be
        // resolved unconditionally, so a station typed and then abandoned in favour of a dropped
        // pin quietly won — the rider armed an alert on somewhere they had visibly moved away from.
        const typedStation = mode === 'stop' ? (stInput?.value || '').trim() : '';
        if (typedStation && (!selectedTarget || selectedTarget.label !== typedStation)) {
          try {
            const res = await api.stations(typedStation);
            if (res && res.length) {
              const match = res[0];
              let lat = parseFloat(match.lat ?? match.Latitude ?? match.Center_Lat);
              let lng = parseFloat(match.lng ?? match.Longitude ?? match.Center_Lon);
              if (!isFinite(lat) || !isFinite(lng)) {
                const pos = await api.stopPositions([match.StationId]);
                if (pos && pos[0]?.lat) {
                  lat = parseFloat(pos[0].lat);
                  lng = parseFloat(pos[0].lng);
                }
              }
              if (isFinite(lat) && isFinite(lng)) {
                selectedTarget = {
                  lat,
                  lng,
                  label: localName(match.StationName, match.StationNameGuj),
                  index: -1,
                };
              }
            }
          } catch {}
        }

        if (!selectedTarget && mode === 'stop' && stopSelect && upcomingStops.length) {
          const idx = +stopSelect.value;
          const st = effectiveStops[idx] || upcomingStops[0];
          if (st) {
            selectedTarget = {
              lat: getStopLat(st),
              lng: getStopLng(st),
              label: getStopName(st),
              index: effectiveStops === stops ? (st.originalIndex ?? idx) : -1,
            };
          }
        }
        if (!selectedTarget || !isFinite(selectedTarget.lat) || !isFinite(selectedTarget.lng)) {
          toast(t('alertSelectStation'), 'alert');
          return;
        }
        if (selectedTarget.index >= 0) targetIndex = selectedTarget.index;
        await armAlert({
          lat: selectedTarget.lat,
          lng: selectedTarget.lng,
          label: selectedTarget.label,
          radiusKm: selectedRadius,
          alertType: selectedType,
          currentPos: (isFinite(curLat) && isFinite(curLng)) ? { lat: curLat, lng: curLng } : null,
        });
        closeSheet();
        render(lastRow, fixes[fixes.length - 1] || null);
      } finally {
        arming = false;
        confirmBtn.disabled = false;
      }
    }
  });

  openSheet({
    title: t('notifyMe'),
    subtitle: plate,
    body,
    // Without this the map outlives the DOM it is attached to, keeping its own resize and
    // zoom handlers alive against a detached container.
    onClose: () => { destroyAlertMap(); },
    tall: true,
  });

  // After openSheet, so the container has a size to measure against.
  updateExplain();
  buildMap();
  setMode('stop');
  // Leaflet scrolls its container into view as it initialises, which pushed the first question
  // ("When") off the top of the sheet before the rider had answered it.
  requestAnimationFrame(() => { $('#sheet-body').scrollTop = 0; });
}

/**
 * The trip sheet calls this when the rider picks the stop they are waiting at. That one tap
 * both registers the alert and re-points every ETA on this screen at their stop.
 */
export function setStopAlert({ lat, lng, label, radiusKm = 0.5, alertType = 'approaching', index = -1 }) {
  stats.track('act:set-stop');
  if (index >= 0) targetIndex = index;
  const curLat = parseFloat(lastRow?.Latitude ?? fixes[fixes.length - 1]?.lat);
  const curLng = parseFloat(lastRow?.Longitude ?? fixes[fixes.length - 1]?.lng);
  armAlert({
    lat,
    lng,
    label,
    radiusKm,
    alertType,
    currentPos: (isFinite(curLat) && isFinite(curLng)) ? { lat: curLat, lng: curLng } : null,
  });
}

/**
 * Sets an arrival alert, preferring one that survives the app being closed.
 *
 * A push subscription is the real thing: the server checks it against positions it is already
 * polling, so it fires with the phone in a pocket. The in-page watcher is kept as the fallback
 * for browsers without push, a denied permission, or iOS before the app is installed — and the
 * rider is told plainly which of the two they got, because the difference matters.
 */
async function armAlert({ lat, lng, label, radiusKm = 0.5, alertType = 'approaching', currentPos = null }) {
  // Arming is a tap, and a tap is the only thing that can start audio on a phone. The alert
  // itself fires much later with no gesture anywhere near it, so if the context is not opened
  // here it is 'suspended' at the moment it is needed and the chime never sounds.
  chime.unlock();
  let outcome = 'unsupported';
  const wasNear = Boolean(currentPos && isFinite(currentPos.lat) && isFinite(currentPos.lng)
    && haversineKm(currentPos, { lat, lng }) <= radiusKm);
  try {
    outcome = await push.subscribe({ plate, label, lat, lng, radiusKm, alertType, wasNear });
  } catch {
    outcome = 'unsupported';
  }
  // Always keep the local watcher too: it costs nothing and covers the window where the app
  // is open but the push service is slow.
  alerts.set({ plate, kind: 'stop', lat, lng, label, radiusKm, alertType, currentPos });
  stats.track('act:alert-on', alertType);
  clarity.event(clarity.SmartEvents.ALERT_STOP_SET);

  const setMsg = alertType === 'departed'
    ? t('alertDepartedSetFor', { stop: label })
    : t('alertSetFor', { stop: label });
  toast(outcome === 'push' ? setMsg : push.explain(outcome),
    outcome === 'push' ? 'bell' : 'info');
  render(lastRow, fixes[fixes.length - 1] || null);
}

export function currentPlate() { return plate; }
export function currentTrip() { return trip; }
export function targetStopIndex() { return targetIndex; }
