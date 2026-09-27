/* Nearby screen: Stations and Live Bus Radar around user coordinates,
   plus live depot departure boards. */

import { api } from './api.js';
import { icon } from './icons.js';
import { t, localName } from './i18n.js';
import { emit } from './events.js';
import { location } from './store.js';
import {
  $, esc, clean, distance, locate, toast, emptyState, errorState, skeletons, autocomplete, openSheet, closeSheet,
} from './ui.js';
import { createMap, destroyMap, isLive, meIcon, stopIcon, fit, preloadArea, glideTo } from './map.js';
import * as stats from './stats.js';
import * as clarity from './clarity.js';

let map = null;
let stations = [];
let nearbyBuses = [];
let me = null;
let currentMode = 'stations'; // 'stations' | 'buses'
let busMarkers = new Map();
let selectedPlate = null;
let radarFilter = 'all';     // 'all' | 'moving' | 'stopped'
let radarSearch = '';
let radarFitTimer = null;   // cancels a stale fit() from a previous drawRadarMap() call
let showFitTimer = null;    // the same, for the invalidateSize() deferred on every show
let radarTimer = null;

export function init() {
  $('#nearby-mode')?.addEventListener('click', onModeClick);
  $('#nearby-body').addEventListener('click', onClick);
  $('#nearby-body').addEventListener('input', onBodyInput);
  $('#nearby-body').addEventListener('pointerdown', onPointerWarm, { passive: true });
  $('#nearby-body').addEventListener('pointerover', onPointerWarm, { passive: true });
  $('#nearby-body').addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.tile[role="button"], .radar-card[role="button"]')) {
      e.preventDefault();
      e.target.click();
    }
  });
  $('#locate')?.addEventListener('click', () => {
    stats.track('act:locate');
    clarity.event(clarity.SmartEvents.NEARBY_LOCATE_CLICK);
    run();
  });
  wireSearch();
  renderIdle();
}

export function onShow() {
  clearTimeout(showFitTimer);
  showFitTimer = setTimeout(() => { if (isLive(map)) map.invalidateSize(); }, 60);
  if (!stations.length && !nearbyBuses.length && navigator.permissions) {
    navigator.permissions.query({ name: 'geolocation' })
      .then((p) => { if (p.state === 'granted') run(); })
      .catch(() => {});
  }
  startRadarAutoRefresh();
}

export function onHide() {
  stopRadarAutoRefresh();
  // Both of these land on a map this screen may be about to replace or remove. They were
  // only ever cancelled at the top of the two draw functions, so leaving the screen inside
  // their delay let them fire into a torn-down map.
  clearTimeout(radarFitTimer);
  clearTimeout(showFitTimer);
}

function startRadarAutoRefresh() {
  stopRadarAutoRefresh();
  radarTimer = setInterval(() => {
    if (currentMode === 'buses' && me && document.visibilityState === 'visible') {
      runRadar(true);
    }
  }, 25000);
}

function stopRadarAutoRefresh() {
  if (radarTimer) {
    clearInterval(radarTimer);
    radarTimer = null;
  }
}

function onModeClick(e) {
  const btn = e.target.closest('button[data-mode]');
  if (!btn || btn.classList.contains('on')) return;
  const mode = btn.dataset.mode;
  setMode(mode);
}

function setMode(mode) {
  currentMode = mode;
  $('#nearby-mode-stations')?.classList.toggle('on', mode === 'stations');
  $('#nearby-mode-buses')?.classList.toggle('on', mode === 'buses');

  // One search field, not two. Hiding this one in buses mode and growing a second input
  // inside the radar meant the screen had two search boxes that looked alike, did different
  // things, and appeared and vanished depending on how many buses were around. This one stays
  // put and re-labels itself.
  const searchField = $('#nearby-search-field');
  if (searchField) searchField.hidden = false;
  const searchInput = $('#nearby-q');
  if (searchInput) {
    searchInput.placeholder = mode === 'buses' ? t('filterSearchPlate') : t('nearbySearchPh');
    searchInput.setAttribute('aria-label', mode === 'buses' ? t('filterSearchPlate') : t('nearbySearchPh'));
    if (mode === 'buses') {
      searchInput.value = radarSearch;
    } else if (radarSearch) {
      radarSearch = '';
      searchInput.value = '';
    }
  }

  const locateBtn = $('#locate');
  if (locateBtn) locateBtn.hidden = !!me;

  if (me) {
    if (mode === 'buses') runRadar();
    else if (stations.length) renderStations();
    else run();
  } else {
    renderIdle();
  }
}

/** Same contract as routes.relabel(): repaint dictionary-driven text after a language change. */
export function relabel() {
  if (currentMode === 'buses' && nearbyBuses.length) renderRadar();
  else if (currentMode !== 'buses' && stations.length) renderStations();
  else renderIdle();
}

function renderIdle() {
  const locateBtn = $('#locate');
  if (locateBtn) locateBtn.hidden = false;

  if (currentMode === 'buses') {
    $('#nearby-title').textContent = t('nearbyBusesMode');
    $('#nearby-body').innerHTML = emptyState({
      glyph: 'compass', title: t('nearbyRadarTitle'), body: t('nearbyIdleB'),
    });
  } else {
    $('#nearby-title').textContent = t('nearbyT');
    $('#nearby-body').innerHTML = emptyState({
      glyph: 'compass', title: t('nearbyExplore'), body: t('nearbyIdleB'),
    });
  }
}

async function run() {
  const body = $('#nearby-body');
  const locateBtn = $('#locate');
  if (locateBtn) locateBtn.hidden = true;

  body.innerHTML = `<div class="note">${icon('crosshair', 'i i-sm')}<div>${esc(t('locating'))}</div></div>
    ${skeletons(4)}`;
  try {
    me = await locate();
    location.set(me);
  } catch (e) {
    clarity.event(clarity.SmartEvents.NEARBY_LOCATE_DENIED);
    if (locateBtn) locateBtn.hidden = false;
    body.innerHTML = locationProblem(e);
    return;
  }

  if (currentMode === 'buses') {
    return runRadar();
  }

  try {
    stations = (await api.nearby(me.lat.toFixed(5), me.lng.toFixed(5)))
      .filter((s) => clean(s.StationName))
      .sort((a, b) => parseFloat(a.Distance) - parseFloat(b.Distance))
      .slice(0, 30);
    clarity.event(clarity.SmartEvents.NEARBY_LOCATE_SUCCESS);
    stats.reportLocation({
      lat: me.lat,
      lng: me.lng,
      accuracy: me.accuracy || 0,
      city: stations[0]?.StationName || '',
    });
    stats.recordFirstAction('nearby-locate');
    renderStations();
  } catch (e) {
    if (locateBtn) locateBtn.hidden = false;
    body.innerHTML = errorState(e, 'locate');
  }
}



function locationProblem(e) {
  if (e?.message === 'denied' || e?.code === 1) {
    return emptyState({
      glyph: 'alert',
      title: t('locDenied'),
      body: t('locDeniedB'),
      action: { act: 'fix-location', icon: 'shield', label: t('permHowToAllow') },
    });
  }
  if (e?.code === 3) {
    return emptyState({
      glyph: 'clock',
      title: t('locSlow'),
      body: t('locSlowB'),
      action: { act: 'retry', icon: 'refresh', label: t('retry') },
    });
  }
  return emptyState({
    glyph: 'compass',
    title: t('locOff'),
    body: t('locOffB'),
    action: { act: 'retry', icon: 'refresh', label: t('retry') },
  });
}

function wireSearch() {
  const input = $('#nearby-q');
  const pop = $('#nearby-ac');
  if (!input || !pop || input._stWired) return;
  input._stWired = true;
  autocomplete(input, pop, {
    // In buses mode this field filters the radar by plate, so there is nothing to suggest.
    fetcher: (q) => (currentMode === 'buses' ? [] : api.stations(q)),
    render: (r) => esc(localName(clean(r.StationName), clean(r.StationNameGuj))),
    onPick: (r) => showStation(r),
  });

  input.addEventListener('input', () => {
    if (currentMode !== 'buses') return;
    radarSearch = input.value;
    renderRadar(true);
  });
}

async function showStation(row) {
  clarity.event(clarity.SmartEvents.NEARBY_SEARCH_STATION);
  const id = String(row.StationId || '');
  const name = localName(clean(row.StationName), clean(row.StationNameGuj));
  const body = $('#nearby-body');
  body.innerHTML = `<div class="note">${icon('crosshair', 'i i-sm')}<div>${esc(t('locating'))}</div></div>`;

  let at = null;
  try {
    at = (await api.stopPositions([id]))?.[0] || null;
  } catch { /* ignored */ }

  if (!at) {
    $('#nearby-title').textContent = t('nearbyT');
    body.innerHTML = emptyState({
      glyph: 'compass',
      title: t('stationUnplaced', { name }),
      body: t('stationUnplacedB'),
    }) + `<button class="btn block" data-act="departures" data-id="${esc(id)}"
        data-name="${esc(clean(row.StationName))}" data-gu="${esc(clean(row.StationNameGuj))}">
        ${icon('route', 'i i-sm')}${esc(t('seeDepartures'))}</button>`;
    return;
  }

  me = { lat: at.lat, lng: at.lng, label: name };
  try {
    stations = (await api.nearby(at.lat.toFixed(5), at.lng.toFixed(5)))
      .filter((s) => clean(s.StationName))
      .sort((a, b) => parseFloat(a.Distance) - parseFloat(b.Distance))
      .slice(0, 30);
  } catch {
  stations = [];
  }
  renderStations({ around: name, centreId: id });
}

function renderStations({ around = '', centreId = '' } = {}) {
  if (!stations.length) {
    $('#nearby-body').innerHTML = emptyState({ glyph: 'compass', title: t('noBuses'), body: t('nearbyEmptyB') });
    return;
  }
  $('#nearby-title').textContent = around
    ? t('stationsNear', { name: around })
    : t('stationsFound', { n: stations.length });

  $('#nearby-body').innerHTML = `
    <div class="map-wrap">
      <div id="nearby-map" class="map map-inline"></div>
      <div class="map-fabs">
        <button class="iconbtn bordered" data-act="recenter" title="${esc(t('recenter'))}" aria-label="${esc(t('recenter'))}">
          ${icon('crosshair', 'i i-sm')}
        </button>
      </div>
    </div>
    <div class="stations-list flow">
      ${stations.map((s, i) => {
        const km = parseFloat(s.Distance);
        const name = localName(clean(s.StationName), clean(s.StationNameGuj));
        return `<div class="tile tile-station" data-act="depart" data-i="${i}" role="button" tabindex="0"
            aria-label="${esc(`${name} — ${t('departuresFrom')}`)}">
          <span class="glyph">${icon('signpost', 'i i-sm')}</span>
          <span class="body">
            <span class="t1">${esc(name)}</span>
            <span class="t2">${esc(centreId && String(s.StationId) === centreId
              ? t('thisStation')
              : (isFinite(km) ? `${distance(km)} ${t('awayFromYou')}` : ''))}</span>
          </span>
          <span class="end">
            <button class="iconbtn bordered" data-act="board" data-i="${i}"
              title="${esc(t('depotDepartures'))}" aria-label="${esc(`${t('depotDepartures')} — ${name}`)}"
              >${icon('route', 'i i-sm')}</button>
            <button class="iconbtn bordered" data-act="maps" data-i="${i}"
              title="${esc(t('openInMaps'))}" aria-label="${esc(`${t('openInMaps')} — ${name}`)}"
              >${icon('navigation', 'i i-sm')}</button>
            ${icon('right', 'i i-sm')}
          </span>
        </div>`;
      }).join('')}
    </div>`;
  drawStationMap();
}

function drawStationMap() {
  clearTimeout(radarFitTimer);
  // Same precondition as drawRadarMap: this map is centred on `me`, which is null until a
  // position is known and stays null when one is refused.
  if (!me) return;
  destroyMap(map);
  map = createMap('nearby-map', { zoom: 12, centre: [me.lat, me.lng] });
  const thisMap = map;
  const centre = L.marker([me.lat, me.lng], {
    icon: me.label ? stopIcon(false, { at: true }) : meIcon(), zIndexOffset: 500,
  }).addTo(map);
  // Extra offset on top of the icon's own tooltipAnchor: this marker sits on a searched
  // station's coordinate, which is often a city centre — exactly where the basemap draws its
  // own place-name label, so the two used to render right on top of each other.
  if (me.label) centre.bindTooltip(esc(me.label), { permanent: true, direction: 'top', className: 'map-tip', offset: [0, -8] });
  const pts = [[me.lat, me.lng]];
  stations.slice(0, 15).forEach((s) => {
    const lat = parseFloat(s.Center_Lat), lng = parseFloat(s.Center_Lon);
    if (!isFinite(lat) || !isFinite(lng)) return;
    pts.push([lat, lng]);
    L.marker([lat, lng], { icon: stopIcon(false) })
      .bindTooltip(esc(localName(clean(s.StationName), clean(s.StationNameGuj))), { direction: 'top' })
      .addTo(map);
  });
  radarFitTimer = setTimeout(() => {
    if (!isLive(thisMap)) return;
    thisMap.invalidateSize(); fit(thisMap, pts, 34);
  }, 80);
}

function formatRelativeEta(etaString) {
  if (!etaString) return '';
  const now = new Date();
  let target = null;

  const iso = new Date(etaString);
  if (!isNaN(iso.getTime())) {
    target = iso;
  } else {
    const match = etaString.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (match) {
      target = new Date(+match[3], +match[2] - 1, +match[1], +match[4], +match[5], +(match[6] || 0));
    }
  }

  if (!target || isNaN(target.getTime())) return '';

  const h = target.getHours();
  const m = target.getMinutes();

  let diffMin = Math.round((target.getTime() - now.getTime()) / 60000);
  const timeFormatted = `${(h % 12) || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;

  if (diffMin <= 0 && diffMin > -15) return `${timeFormatted} · ${t('arrivingNow')}`;
  if (diffMin > 0 && diffMin < 60) return `${timeFormatted} · in ${diffMin}m`;
  if (diffMin >= 60 && diffMin < 720) {
    const hrs = Math.floor(diffMin / 60);
    const mins = diffMin % 60;
    return `${timeFormatted} · in ${hrs}h ${mins ? `${mins}m` : ''}`;
  }
  return timeFormatted;
}

async function runRadar(silent = false) {
  if (!me) return run();
  const body = $('#nearby-body');
  const locateBtn = $('#locate');
  if (locateBtn) locateBtn.hidden = true;

  if (!silent) {
    $('#nearby-title').textContent = t('nearbyBusesMode');
    body.innerHTML = `<div class="note">${icon('radar', 'i i-sm')}<div>${esc(t('radarScanning'))}</div></div>
      ${skeletons(4)}`;
  }

  try {
    const data = await api.nearbyBuses(me.lat.toFixed(5), me.lng.toFixed(5), 20);
    nearbyBuses = Array.isArray(data) ? data : [];
    renderRadar(silent);
  } catch (e) {
    if (!silent) {
      if (locateBtn) locateBtn.hidden = false;
      body.innerHTML = errorState(e, 'locate');
    }
  }
}

function renderRadar(isRefresh = false) {
  if (!nearbyBuses.length) {
    $('#nearby-title').textContent = t('nearbyBusesMode');
    /*
     * A map needs a centre, and the centre is the rider. Both the search field and the filter
     * chips repaint the radar, and both are reachable before locate() has resolved — or after
     * it was refused, when `me` is never set at all. Emitting the map element here and calling
     * drawRadarMap() regardless is how typing a plate while the permission sheet was still open
     * threw on `me.lat` instead of simply saying there are no buses yet.
     */
    const located = !!me;
    $('#nearby-body').innerHTML = `
      ${located ? `<div class="map-wrap">
        <div id="nearby-map" class="map map-inline"></div>
      </div>` : ''}
      ${emptyState({
    glyph: 'compass',
    title: t('radarNoBuses'),
    body: located ? t('radarNoBusesB') : t('nearbyIdleB'),
  })}`;
    if (located) drawRadarMap();
    return;
  }

  const movingCount = nearbyBuses.filter((b) => b.isMoving || b.speedKmh > 0).length;
  const stoppedCount = nearbyBuses.length - movingCount;

  const filteredBuses = nearbyBuses.filter((b) => {
    const isMoving = b.isMoving || b.speedKmh > 0;
    if (radarFilter === 'moving' && !isMoving) return false;
    if (radarFilter === 'stopped' && isMoving) return false;
    if (radarSearch) {
      const q = radarSearch.toLowerCase().trim();
      const plate = (b.plate || '').toLowerCase();
      const route = (b.routeName || '').toLowerCase();
      const next = (b.nextStation || '').toLowerCase();
      if (!plate.includes(q) && !route.includes(q) && !next.includes(q)) return false;
    }
    return true;
  });

  const existingMapEl = $('#nearby-map');
  if (isRefresh && existingMapEl && isLive(map)) {
    // Live update: preserve map canvas, zoom, pan, and active typing focus
    $('#nearby-title').textContent = t('radarBusesCount', { n: nearbyBuses.length, r: 20 });

    const chips = document.querySelectorAll('.radar-filter-chips .chip');
    if (chips.length >= 3) {
      chips[0].textContent = `${t('filterAll')} (${nearbyBuses.length})`;
      chips[1].textContent = `${t('filterMoving')} (${movingCount})`;
      chips[2].textContent = `${t('filterStopped')} (${stoppedCount})`;
    }

    const listEl = document.querySelector('.radar-bus-list');
    if (listEl) {
      listEl.innerHTML = filteredBuses.length ? filteredBuses.map((b) => renderRadarCard(b)).join('') : `
        <div class="empty">${esc(t('radarNoBuses'))}</div>
      `;
    }

    drawRadarMap({ isRefresh: true });
    return;
  }

  $('#nearby-title').textContent = t('radarBusesCount', { n: nearbyBuses.length, r: 20 });
  $('#nearby-body').innerHTML = `
    <div class="map-wrap">
      <div id="nearby-map" class="map map-inline"></div>
      <div class="map-fabs">
        <button class="iconbtn bordered" data-act="recenter" title="${esc(t('recenter'))}" aria-label="${esc(t('recenter'))}">
          ${icon('crosshair', 'i i-sm')}
        </button>
        <button class="iconbtn bordered" data-act="refresh-radar" title="${esc(t('refresh'))}" aria-label="${esc(t('refresh'))}">
          ${icon('radar', 'i i-sm')}
        </button>
      </div>
    </div>

    <div class="radar-toolbar">
      <div class="chips no-bleed radar-filter-chips">
        <button class="chip sm ${radarFilter === 'all' ? 'on' : 'ghost'}" data-act="filter-radar" data-filter="all">
          ${esc(t('filterAll'))} (${nearbyBuses.length})
        </button>
        <button class="chip sm ${radarFilter === 'moving' ? 'on' : 'ghost'}" data-act="filter-radar" data-filter="moving">
          ${esc(t('filterMoving'))} (${movingCount})
        </button>
        <button class="chip sm ${radarFilter === 'stopped' ? 'on' : 'ghost'}" data-act="filter-radar" data-filter="stopped">
          ${esc(t('filterStopped'))} (${stoppedCount})
        </button>
      </div>
    </div>

    <div class="radar-bus-list">
      ${filteredBuses.length ? filteredBuses.map((b) => renderRadarCard(b)).join('') : `
        <div class="empty">${esc(t('radarNoBuses'))}</div>
      `}
    </div>`;

  drawRadarMap({ isRefresh: false });
}

function renderRadarCard(b) {
  const rawRoute = localName(b.routeName, b.routeNameGuj) || b.routeName;
  const hasRoute = !!rawRoute && rawRoute !== 'Running';
  const displayRoute = hasRoute ? rawRoute : 'Active Transit';
  const isMoving = b.isMoving || b.speedKmh > 0;
  const etaText = formatRelativeEta(b.eta);
  const isSelected = b.plate === selectedPlate;
  const speedText = b.speedKmh > 0
    ? `${Math.round(b.speedKmh)} km/h`
    : (isMoving ? 'Moving' : 'Stopped');

  return `<div class="card radar-card${isSelected ? ' active' : ''}" data-plate="${esc(b.plate)}">
    <div class="radar-card-top">
      <div class="radar-card-vehicle">
        <span class="glyph${isMoving ? ' live' : ''}">${icon('bus', 'i i-sm')}</span>
        <span class="radar-plate-num num">${esc(b.plate)}</span>
        <span class="badge ${isMoving ? 'live' : ''}">${esc(speedText)}</span>
      </div>
      <span class="radar-dist-tag">${esc(distance(b.distanceKm))}</span>
    </div>

    <div class="radar-route-title">${esc(displayRoute)}</div>

    ${b.nextStation ? `
      <div class="radar-next-pill">
        <span class="radar-next-icon">${icon('signpost', 'i i-xs')}</span>
        <span class="radar-next-label">${esc(t('nextStopLabel'))}:</span>
        <span class="radar-next-name"><b>${esc(b.nextStation)}</b>${etaText ? ` · <span class="radar-next-eta">${esc(etaText)}</span>` : ''}</span>
      </div>
    ` : ''}

    <div class="radar-card-actions">
      <button class="btn brand sm track-live-btn" data-act="track-plate" data-plate="${esc(b.plate)}">
        ${icon('navigation', 'i i-xs')} ${esc(t('trackLiveBtn'))}
      </button>
    </div>
  </div>`;
}

function radarMarkerIcon(b, isSelected = false) {
  const shortPlate = b.plate.replace(/^GJ-?18-?/i, '');
  return L.divIcon({
    className: '',
    html: `<div class="radar-pill-marker ${isSelected ? 'selected' : ''}" data-plate="${esc(b.plate)}">
      <span class="radar-pill-icon">${icon('bus', 'i i-xs')}</span>
      <span class="radar-pill-plate">${esc(shortPlate || b.plate)}</span>
    </div>`,
    iconSize: [68, 26],
    iconAnchor: [34, 13],
    popupAnchor: [0, -15],
  });
}

function radarPopupHtml(b) {
  const route = localName(b.routeName, b.routeNameGuj) || b.routeName || '';
  const etaText = formatRelativeEta(b.eta);
  const isMoving = b.isMoving || b.speedKmh > 0;
  const speedText = b.speedKmh > 0
    ? `${Math.round(b.speedKmh)} km/h`
    : (isMoving ? 'Moving' : 'Stopped');

  return `
    <div class="radar-popup">
      <div class="radar-popup-head">
        <div class="radar-popup-plate num">${esc(b.plate)}</div>
        <div class="radar-popup-dist">${esc(distance(b.distanceKm))}</div>
      </div>
      <div class="radar-popup-route">${esc(route || 'Active Transit')}</div>
      <div class="radar-popup-meta">
        <span class="badge ${isMoving ? 'live' : ''}">${esc(speedText)}</span>
        ${b.nextStation ? `<span class="radar-popup-next">· Next: <b>${esc(b.nextStation)}</b></span>` : ''}
      </div>
      ${etaText ? `<div class="radar-popup-eta">ETA: ${esc(etaText)}</div>` : ''}
      <div class="radar-popup-actions">
        <button class="btn brand sm" data-act="track-plate" data-plate="${esc(b.plate)}">
          ${icon('navigation', 'i i-xs')} ${esc(t('trackLiveBtn'))}
        </button>
        <button class="btn ghost sm" data-act="bus-maps" data-lat="${b.lat}" data-lng="${b.lng}" title="${esc(t('openInMaps'))}">
          ${icon('pin', 'i i-xs')} ${esc(t('openInMaps'))}
        </button>
      </div>
    </div>`;
}

function drawRadarMap({ isRefresh = false } = {}) {
  clearTimeout(radarFitTimer);
  // Every centre, marker and fit below is measured from the rider's own position. Callers reach
  // here from repaints that can run before locate() resolves, so this is a precondition rather
  // than a defensive flourish.
  if (!me) return;

  const pts = [[me.lat, me.lng]];
  const validBuses = nearbyBuses.filter((b) => isFinite(b.lat) && isFinite(b.lng));

  // Group overlapping coordinates so multiple buses parked together at a depot disperse in a ring
  const coordGroups = new Map();
  validBuses.forEach((b) => {
    const key = `${b.lat.toFixed(4)},${b.lng.toFixed(4)}`;
    if (!coordGroups.has(key)) coordGroups.set(key, []);
    coordGroups.get(key).push(b);
  });

  const busPositions = new Map();
  coordGroups.forEach((group) => {
    if (group.length === 1) {
      busPositions.set(group[0].plate, [group[0].lat, group[0].lng]);
    } else {
      const count = group.length;
      const radius = Math.min(0.0006, 0.00022 + count * 0.00003); // ~25-50 meters
      group.forEach((b, idx) => {
        const angle = (2 * Math.PI * idx) / count;
        const latOffset = radius * Math.sin(angle);
        const lngOffset = (radius / Math.max(0.2, Math.cos((b.lat * Math.PI) / 180))) * Math.cos(angle);
        busPositions.set(b.plate, [b.lat + latOffset, b.lng + lngOffset]);
      });
    }
  });

  // If map already exists and is valid, update markers in place without reloading tiles or interrupting camera
  if (isRefresh && map && isLive(map)) {
    const validPlates = new Set(validBuses.map((b) => b.plate));
    // Remove markers for buses that departed
    for (const [plate, marker] of busMarkers.entries()) {
      if (!validPlates.has(plate)) {
        marker.remove();
        busMarkers.delete(plate);
      }
    }

    // Update existing or add new markers
    validBuses.forEach((b) => {
      const pos = busPositions.get(b.plate) || [b.lat, b.lng];
      const popupHtml = radarPopupHtml(b);

      if (busMarkers.has(b.plate)) {
        const marker = busMarkers.get(b.plate);
        glideTo(marker, L.latLng(pos[0], pos[1]), 800);
        marker.setPopupContent(popupHtml);
        marker.setIcon(radarMarkerIcon(b, b.plate === selectedPlate));
      } else {
        const marker = L.marker(pos, { icon: radarMarkerIcon(b, b.plate === selectedPlate), zIndexOffset: 100 })
          .bindPopup(popupHtml, { className: 'bus-popup', closeButton: false, maxWidth: 280, minWidth: 230 })
          .addTo(map);
        marker.on('click', () => { selectBus(b.plate); });
        busMarkers.set(b.plate, marker);
      }
    });

    return;
  }

  // Full initial creation (or rebuild when map was not active)
  destroyMap(map);
  busMarkers.clear();
  map = createMap('nearby-map', { zoom: 12, centre: [me.lat, me.lng] });
  const thisMap = map;

  L.marker([me.lat, me.lng], { icon: meIcon(), zIndexOffset: 500 })
    .bindTooltip(esc(t('alertMyCurrent')), { permanent: false, direction: 'top' })
    .addTo(map);

  validBuses.forEach((b) => {
    const pos = busPositions.get(b.plate) || [b.lat, b.lng];
    pts.push(pos);
    const popupHtml = radarPopupHtml(b);

    const marker = L.marker(pos, { icon: radarMarkerIcon(b, b.plate === selectedPlate), zIndexOffset: 100 })
      .bindPopup(popupHtml, { className: 'bus-popup', closeButton: false, maxWidth: 280, minWidth: 230 })
      .addTo(map);

    marker.on('click', () => { selectBus(b.plate); });
    busMarkers.set(b.plate, marker);
  });

  radarFitTimer = setTimeout(() => {
    if (!isLive(thisMap)) return;
    thisMap.invalidateSize(); fit(thisMap, pts, 34);
  }, 80);
}

function selectBus(plate) {
  selectedPlate = plate;
  const marker = busMarkers.get(plate);
  if (marker && isLive(map)) {
    const ll = marker.getLatLng();
    preloadArea(ll.lat, ll.lng, map.getZoom(), 1);
    map.panTo(ll, { animate: true });
    marker.openPopup();
  }

  // Update marker selection classes
  document.querySelectorAll('.radar-pill-marker.selected').forEach((m) => m.classList.remove('selected'));
  const markerEl = document.querySelector(`.radar-pill-marker[data-plate="${plate}"]`);
  if (markerEl) markerEl.classList.add('selected');

  // Scroll to card and highlight with center alignment so it never cuts under the tabbar
  const card = document.querySelector(`.radar-card[data-plate="${plate}"]`);
  if (card) {
    document.querySelectorAll('.radar-card.active').forEach((c) => c.classList.remove('active'));
    card.classList.add('active');
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function onPointerWarm(e) {
  const card = e.target.closest('.radar-tile, .radar-card, .depot-bus-card');
  const plate = card?.dataset.plate;
  if (plate && busMarkers.has(plate)) {
    const m = busMarkers.get(plate);
    if (m) {
      const ll = m.getLatLng();
      preloadArea(ll.lat, ll.lng, map?.getZoom?.() ?? 14, 1);
    }
  }
}

function onBodyInput(e) {
  // The radar's own search input was removed in favour of the single field at the top of the
  // screen; this stays only so an old cached build's markup cannot break the handler.
  if (e.target.id === 'radar-search-input') {
    radarSearch = e.target.value;
    renderRadar(true);
  }
}

async function openDepotDepartures(station) {
  const name = localName(clean(station.StationName), clean(station.StationNameGuj));
  const bodyEl = openSheet({
    title: t('depotDeparturesTitle', { name }),
    body: `<div class="note">${icon('clock', 'i i-sm')}<div>${esc(t('depotDeparturesLoading'))}</div></div>${skeletons(3)}`,
  });

  const onSheetClick = (e) => {
    const trackBtn = e.target.closest('[data-act="track-plate"]');
    if (trackBtn) {
      const plate = trackBtn.dataset.plate;
      if (plate) {
        closeSheet();
        stats.track('act:track', plate);
        emit('track', plate);
      }
      return;
    }
    const card = e.target.closest('.depot-bus-card');
    if (card && !e.target.closest('button')) {
      const plate = card.dataset.plate;
      if (plate && plate !== '0' && plate !== 'N/A') {
        closeSheet();
        stats.track('act:track', plate);
        emit('track', plate);
      }
    }
  };

  bodyEl.addEventListener('click', onSheetClick);

  try {
    const departures = await api.depotDepartures(station.StationId);
    if (!departures.length) {
      bodyEl.innerHTML = emptyState({
        glyph: 'route',
        title: t('depotDeparturesTitle', { name }),
        body: t('depotDeparturesEmpty'),
      });
      return;
    }

    const isReference = departures.some((d) => d.isReferenceSchedule);
    bodyEl.innerHTML = `
      ${isReference ? `<div class="depot-ref-note">${icon('info', 'i i-sm')}<span>${esc(t('depotDeparturesReference'))}</span></div>` : ''}
      <div class="depot-departure-list">
        ${departures.map((d) => {
          const route = localName(clean(d.RouteName), clean(d.RouteNameGuj)) || clean(d.RouteName);
          const isLive = d.BusRunningStatus === 'Running';
          const time = d.ArrivalTime || d.ETATime || d.DepartTime || '';
          const hasPlate = d.BusNo && d.BusNo !== '0' && d.BusNo !== 'N/A';
          return `<div class="card depot-bus-card" data-plate="${esc(d.BusNo)}">
            <div class="depot-card-top">
              <div class="depot-card-vehicle">
                <span class="glyph${isLive ? ' live' : ''}">${icon('bus', 'i i-sm')}</span>
                <span class="depot-plate-num num">${esc(hasPlate ? d.BusNo : 'Scheduled')}</span>
                <span class="badge ${isLive ? 'live' : ''}">${esc(d.BusServiceType || 'Express')}</span>
              </div>
              <span class="depot-time-badge ${isLive ? 'chip-live' : ''}">${esc(time)}</span>
            </div>

            <div class="depot-route-title">${esc(route || 'Transit Service')}</div>

            ${hasPlate ? `
              <div class="depot-card-actions">
                <button class="btn brand sm track-live-btn" data-act="track-plate" data-plate="${esc(d.BusNo)}">
                  ${icon('navigation', 'i i-xs')} ${esc(t('trackLiveBtn'))}
                </button>
              </div>
            ` : ''}
          </div>`;
        }).join('')}
      </div>
    `;
  } catch (e) {
    bodyEl.innerHTML = errorState(e);
  }
}

function onClick(e) {
  const trackBtn = e.target.closest('[data-act="track-plate"]');
  if (trackBtn) {
    const plate = trackBtn.dataset.plate;
    if (plate) {
      stats.track('act:track', plate);
      clarity.event(clarity.SmartEvents.TRACK_FROM_NEARBY_STATION);
      emit('track', plate);
    }
    return;
  }

  const busTile = e.target.closest('.radar-tile') || e.target.closest('.radar-card');
  if (busTile) {
    const plate = busTile.dataset.plate;
    if (plate) {
      stats.track('act:track', plate);
      clarity.event(clarity.SmartEvents.TRACK_FROM_NEARBY_STATION);
      emit('track', plate);
    }
    return;
  }

  const btn = e.target.closest('[data-act]');
  const act = btn?.dataset.act;
  if (act === 'locate' || act === 'retry') return run();
  if (act === 'fix-location') {
    import('./permissions.js').then((p) => p.openPrimer({ want: ['location'], force: true }));
    return;
  }

  if (act === 'filter-radar') {
    radarFilter = btn.dataset.filter || 'all';
    return renderRadar();
  }

  if (act === 'clear-radar-search') {
    radarSearch = '';
    const input = $('#nearby-q');
    if (input) input.value = '';
    return renderRadar(true);
  }

  if (act === 'recenter') {
    if (me && isLive(map)) {
      const cur = map.getCenter();
      if (map.distance(cur, [me.lat, me.lng]) > 10 || Math.abs(map.getZoom() - 13) > 0.2) {
        map.setView([me.lat, me.lng], 13, { animate: true });
      }
    }
    return;
  }

  if (act === 'refresh-radar') {
    return runRadar();
  }

  if (act === 'board') {
    const s = stations[+btn.dataset.i];
    if (s) {
      clarity.event(clarity.SmartEvents.NEARBY_SELECT_STATION);
      openDepotDepartures(s);
    }
    return;
  }

  if (act === 'departures') {
    clarity.event(clarity.SmartEvents.NEARBY_SELECT_STATION);
    return emit('set-stations', {
      fromId: btn.dataset.id, fromName: btn.dataset.name, fromGu: btn.dataset.gu,
    }, false);
  }

  if (act === 'bus-maps') {
    const lat = parseFloat(btn.dataset.lat), lng = parseFloat(btn.dataset.lng);
    if (!isFinite(lat) || !isFinite(lng)) return toast(t('errGeneric'), 'alert');
    window.open(`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`, '_blank', 'noopener');
    return;
  }

  if (act === 'maps') {
    const s = stations[+btn.dataset.i];
    const lat = parseFloat(s.Center_Lat), lng = parseFloat(s.Center_Lon);
    if (!isFinite(lat) || !isFinite(lng)) return toast(t('errGeneric'), 'alert');
    window.open(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`, '_blank', 'noopener');
    return;
  }

  const holder = btn || e.target.closest('[data-i]');
  if (!holder) return;
  const s = stations[+holder.dataset.i];
  if (!s) return;
  clarity.event(clarity.SmartEvents.NEARBY_SELECT_STATION);
  emit('set-stations', {
    fromId: s.StationId,
    fromName: clean(s.StationName),
    fromGu: clean(s.StationNameGuj),
  }, false);
}
