/* Nearby screen: Stations and Live Bus Radar around user coordinates,
   plus live depot departure boards. */

import { api } from './api.js';
import { icon } from './icons.js';
import { t, localName } from './i18n.js';
import { emit } from './events.js';
import { location } from './store.js';
import {
  $, esc, clean, distance, locate, toast, emptyState, errorState, skeletons, autocomplete, openSheet,
} from './ui.js';
import { createMap, destroyMap, meIcon, stopIcon, fit } from './map.js';
import * as stats from './stats.js';

let map = null;
let stations = [];
let nearbyBuses = [];
let me = null;
let currentMode = 'stations'; // 'stations' | 'buses'

export function init() {
  $('#nearby-mode')?.addEventListener('click', onModeClick);
  $('#nearby-body').addEventListener('click', onClick);
  $('#nearby-body').addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.tile[role="button"]')) {
      e.preventDefault();
      e.target.click();
    }
  });
  $('#locate').addEventListener('click', () => { stats.track('act:locate'); run(); });
  wireSearch();
  renderIdle();
}

export function onShow() {
  setTimeout(() => map?.invalidateSize(), 60);
  if (!stations.length && !nearbyBuses.length && navigator.permissions) {
    navigator.permissions.query({ name: 'geolocation' })
      .then((p) => { if (p.state === 'granted') run(); })
      .catch(() => {});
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

  const searchField = $('#nearby-search-field');
  if (searchField) searchField.hidden = mode === 'buses';

  if (me) {
    if (mode === 'buses') runRadar();
    else if (stations.length) renderStations();
    else run();
  } else {
    renderIdle();
  }
}

function renderIdle() {
  if (currentMode === 'buses') {
    $('#nearby-title').textContent = t('nearbyBusesMode');
    $('#nearby-body').innerHTML = emptyState({
      glyph: 'compass', title: t('nearbyBusesMode'), body: t('nearbyIdleB'),
    });
  } else {
    $('#nearby-title').textContent = t('nearbyT');
    $('#nearby-body').innerHTML = emptyState({
      glyph: 'compass', title: t('nearbyT'), body: t('nearbyIdleB'),
    });
  }
}

async function run() {
  const body = $('#nearby-body');
  body.innerHTML = `<div class="note">${icon('crosshair', 'i i-sm')}<div>${esc(t('locating'))}</div></div>
    ${skeletons(4)}`;
  try {
    me = await locate();
    location.set(me);
  } catch (e) {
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
    stats.reportLocation({
      lat: me.lat,
      lng: me.lng,
      accuracy: me.accuracy || 0,
      city: stations[0]?.StationName || '',
    });
    stats.recordFirstAction('nearby-locate');
    renderStations();
  } catch (e) {
    body.innerHTML = errorState(e, 'locate');
  }
}

async function runRadar() {
  if (!me) return run();
  const body = $('#nearby-body');
  $('#nearby-title').textContent = t('nearbyBusesMode');
  body.innerHTML = `<div class="note">${icon('radar', 'i i-sm')}<div>${esc(t('radarScanning'))}</div></div>
    ${skeletons(4)}`;

  try {
    nearbyBuses = await api.nearbyBuses(me.lat.toFixed(5), me.lng.toFixed(5), 20);
    renderRadar();
  } catch (e) {
    body.innerHTML = errorState(e, 'locate');
  }
}

function locationProblem(e) {
  if (e?.message === 'denied' || e?.code === 1) {
    return emptyState({ glyph: 'alert', title: t('locDenied'), body: t('locDeniedB') });
  }
  if (e?.code === 3) {
    return emptyState({ glyph: 'clock', title: t('locSlow'), body: t('locSlowB') });
  }
  return emptyState({ glyph: 'compass', title: t('locOff'), body: t('locOffB') });
}

function wireSearch() {
  const input = $('#nearby-q');
  const pop = $('#nearby-ac');
  if (!input || !pop || input._stWired) return;
  input._stWired = true;
  autocomplete(input, pop, {
    fetcher: (q) => api.stations(q),
    render: (r) => esc(localName(clean(r.StationName), clean(r.StationNameGuj))),
    onPick: (r) => showStation(r),
  });
}

async function showStation(row) {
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
    <div id="nearby-map" class="map map-inline"></div>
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
    }).join('')}`;
  drawStationMap();
}

function drawStationMap() {
  destroyMap(map);
  map = createMap('nearby-map', { zoom: 12, centre: [me.lat, me.lng] });
  const centre = L.marker([me.lat, me.lng], {
    icon: me.label ? stopIcon(false, { at: true }) : meIcon(), zIndexOffset: 500,
  }).addTo(map);
  if (me.label) centre.bindTooltip(esc(me.label), { permanent: true, direction: 'top', className: 'map-tip' });
  const pts = [[me.lat, me.lng]];
  stations.slice(0, 15).forEach((s) => {
    const lat = parseFloat(s.Center_Lat), lng = parseFloat(s.Center_Lon);
    if (!isFinite(lat) || !isFinite(lng)) return;
    pts.push([lat, lng]);
    L.marker([lat, lng], { icon: stopIcon(false) })
      .bindTooltip(esc(localName(clean(s.StationName), clean(s.StationNameGuj))), { direction: 'top' })
      .addTo(map);
  });
  setTimeout(() => { map?.invalidateSize(); fit(map, pts, 34); }, 80);
}

function renderRadar() {
  if (!nearbyBuses.length) {
    $('#nearby-title').textContent = t('nearbyBusesMode');
    $('#nearby-body').innerHTML = `
      <div id="nearby-map" class="map map-inline"></div>
      ${emptyState({ glyph: 'compass', title: t('radarNoBuses'), body: t('radarNoBusesB') })}`;
    drawRadarMap();
    return;
  }

  $('#nearby-title').textContent = t('radarBusesCount', { n: nearbyBuses.length, r: 20 });
  $('#nearby-body').innerHTML = `
    <div id="nearby-map" class="map map-inline"></div>
    <div class="radar-bus-list flow">
      ${nearbyBuses.map((b, i) => {
        const route = localName(b.routeName, b.routeNameGuj) || b.routeName || t('running');
        return `<div class="card pad flow radar-bus-card" data-plate="${esc(b.plate)}">
          <div class="row row-tight">
            <div class="chip on"><b>${esc(b.plate)}</b></div>
            <span class="spacer"></span>
            <span class="chip ghost">${esc(distance(b.distanceKm))}</span>
            ${b.speedKmh > 0 ? `<span class="chip ghost">${esc(b.speedKmh)} km/h</span>` : ''}
          </div>
          <div class="t1">${esc(route)}</div>
          ${b.nextStation ? `<div class="t2">${esc(t('nextStopLabel'))}: <b>${esc(b.nextStation)}</b> ${b.eta ? `· ETA ${esc(b.eta)}` : ''}</div>` : ''}
          <div class="row">
            <button class="btn block" data-act="track-plate" data-plate="${esc(b.plate)}">
              ${icon('navigation', 'i i-sm')}${esc(t('trackLiveBtn'))}
            </button>
          </div>
        </div>`;
      }).join('')}
    </div>`;
  drawRadarMap();
}

function radarMarkerIcon(b) {
  const speedText = b.speedKmh > 0 ? `<span class="radar-pin-speed">${Math.round(b.speedKmh)}</span>` : '';
  return L.divIcon({
    className: '',
    html: `<div class="radar-bus-pin" data-plate="${esc(b.plate)}">
      <span class="radar-pin-glyph">${icon('bus', 'i i-xs')}</span>
      ${speedText}
    </div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -16],
  });
}

function drawRadarMap() {
  destroyMap(map);
  map = createMap('nearby-map', { zoom: 12, centre: [me.lat, me.lng] });
  L.marker([me.lat, me.lng], { icon: meIcon(), zIndexOffset: 500 })
    .bindTooltip(esc(t('alertMyCurrent')), { permanent: false, direction: 'top' })
    .addTo(map);

  const pts = [[me.lat, me.lng]];
  nearbyBuses.forEach((b) => {
    if (!isFinite(b.lat) || !isFinite(b.lng)) return;
    pts.push([b.lat, b.lng]);
    const route = localName(b.routeName, b.routeNameGuj) || b.routeName || '';
    const popupHtml = `
      <div class="radar-popup">
        <div class="chip on"><b>${esc(b.plate)}</b></div>
        <div class="t1">${esc(route)}</div>
        <div class="t2">${esc(distance(b.distanceKm))} · ${b.speedKmh > 0 ? `${esc(b.speedKmh)} km/h` : t('stopped')}</div>
        ${b.nextStation ? `<div class="t3">${esc(t('nextStopLabel'))}: ${esc(b.nextStation)}</div>` : ''}
        <button class="btn block sm" data-act="track-plate" data-plate="${esc(b.plate)}">
          ${esc(t('trackLiveBtn'))}
        </button>
      </div>`;

    const marker = L.marker([b.lat, b.lng], { icon: radarMarkerIcon(b), zIndexOffset: 100 })
      .bindPopup(popupHtml, { className: 'bus-popup', closeButton: false, maxWidth: 240 })
      .addTo(map);

    marker.bindTooltip(esc(b.plate), { direction: 'top', offset: [0, -10] });
  });

  setTimeout(() => { map?.invalidateSize(); fit(map, pts, 34); }, 80);
}

async function openDepotDepartures(station) {
  const name = localName(clean(station.StationName), clean(station.StationNameGuj));
  const sheet = openSheet({
    title: t('depotDeparturesTitle', { name }),
    body: `<div class="note">${icon('clock', 'i i-sm')}<div>${esc(t('depotDeparturesLoading'))}</div></div>${skeletons(3)}`,
  });

  try {
    const departures = await api.depotDepartures(station.StationId);
    if (!departures.length) {
      sheet.setBody(emptyState({
        glyph: 'route',
        title: t('depotDeparturesTitle', { name }),
        body: t('depotDeparturesEmpty'),
      }));
      return;
    }

    sheet.setBody(`
      <div class="depot-departure-list flow">
        ${departures.map((d) => {
          const route = localName(clean(d.RouteName), clean(d.RouteNameGuj)) || clean(d.RouteName);
          const isLive = d.BusRunningStatus === 'Running';
          return `<div class="tile tile-depot-bus" data-plate="${esc(d.BusNo)}">
            <span class="glyph">${icon('bus', 'i i-sm')}</span>
            <span class="body">
              <span class="t1">${esc(route)}</span>
              <span class="t2">
                <b>${esc(d.BusNo || 'N/A')}</b> · ${esc(d.BusServiceType || 'Express')} · 
                <span class="${isLive ? 'chip-live' : ''}">${esc(d.ArrivalTime || d.ETATime || '')}</span>
              </span>
            </span>
            ${d.BusNo && d.BusNo !== '0' ? `
              <span class="end">
                <button class="btn ghost sm" data-act="track-plate" data-plate="${esc(d.BusNo)}">
                  ${esc(t('trackLiveBtn'))}
                </button>
              </span>` : ''}
          </div>`;
        }).join('')}
      </div>
    `);
  } catch (e) {
    sheet.setBody(errorState(e));
  }
}

function onClick(e) {
  const trackBtn = e.target.closest('[data-act="track-plate"]');
  if (trackBtn) {
    const plate = trackBtn.dataset.plate;
    if (plate) emit('open-plate', { plate });
    return;
  }

  const btn = e.target.closest('[data-act]');
  const act = btn?.dataset.act;
  if (act === 'locate' || act === 'retry') return run();

  if (act === 'board') {
    const s = stations[+btn.dataset.i];
    if (s) openDepotDepartures(s);
    return;
  }

  if (act === 'departures') {
    return emit('set-stations', {
      fromId: btn.dataset.id, fromName: btn.dataset.name, fromGu: btn.dataset.gu,
    }, false);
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
  emit('set-stations', {
    fromId: s.StationId,
    fromName: clean(s.StationName),
    fromGu: clean(s.StationNameGuj),
  }, false);
}
