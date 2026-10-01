/* The whole-route view: every stop on the trip, which ones the bus has already passed,
   and where it is right now. Tap a stop to be alerted when the bus gets close to it.
   The operator only publishes this while a trip is actually running. */

import { api } from './api.js';
import { icon } from './icons.js';
import { t, localName } from './i18n.js';
import { $, esc, clean, distance, toast, openSheet, emptyState, errorState, skeletons } from './ui.js';
import { createMap, destroyMap, isLive, busIcon, stopIcon, tooltip, fit, brandColour, mutedColour, showBusStands, setRouteStops} from './map.js';
import * as clarity from './clarity.js';

let sheetMap = null;
let fitTimer = null;      // the deferred fit() after a draw; cancelled when the sheet closes
let refreshTimer = null;
let ctx = null;
let reputation = {};   // stop name -> observed typical arrival
let roadLine = null;   // real road geometry, when the router could supply it

function formatRouteSubtitle(route) {
  if (!route) return '';
  return route.replace(/([^\s])\(/g, '$1 (');
}

function formatStopTime(str) {
  if (!str) return '';
  const cleanStr = str.trim();
  const match12 = cleanStr.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)$/i);
  if (match12) {
    return `${match12[1]}:${match12[2]} ${match12[3].toUpperCase()}`;
  }
  const match24 = cleanStr.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (match24) {
    let h = parseInt(match24[1], 10);
    const m = match24[2];
    const suffix = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return `${h}:${m} ${suffix}`;
  }
  return cleanStr.replace(/:(\d{2}):\d{2}(\s*[AP]M)?/i, ':$1$2');
}

export async function open({ plate, trip, myStopIndex = -1 }, onSetAlert) {
  clarity.event(clarity.SmartEvents.TRIP_VIEW_OPEN);
  ctx = { plate, trip, onSetAlert, myStopIndex };
  const routeName = formatRouteSubtitle(trip?.route);
  const body = openSheet({
    title: t('tripRoute'),
    subtitle: [plate, routeName].filter(Boolean).join(' · '),
    body: `<div class="pad-3 flow">${skeletons(3)}</div>`,
    onClose: teardown,
    tall: true,
  });
  body.addEventListener('click', onClick);
  await load();
}

function teardown() {
  reputation = {};
  roadLine = null;
  clearTimeout(refreshTimer);
  refreshTimer = null;
  clearTimeout(fitTimer);
  fitTimer = null;
  destroyMap(sheetMap);
  sheetMap = null;
  ctx = null;
}

async function load() {
  if (!ctx) return;
  const { trip } = ctx;
  const body = $('#sheet-body');
  if (!trip?.tripId && !ctx?.plate && !trip?.route) {
    body.innerHTML = `<div class="pad-3">${emptyState({
      glyph: 'route', title: t('tripNotLive'), body: t('tripNotLiveB') })}</div>`;
    return;
  }
  try {
    // Fetch what we have learned about this route alongside the live trip; it is cheap, local,
    // and simply absent on a route nobody has tracked yet.
    if (trip?.route && !Object.keys(reputation).length) {
      api.routeReputation(trip.route, trip.start)
        .then((r) => { reputation = r?.stops || {}; })
        .catch(() => { reputation = {}; });
    }
    const stops = await api.trip({
      tripId: trip?.tripId || '',
      status: trip?.status ?? 1,
      start: trip?.start || '',
      plate: ctx.plate,
      route: trip?.route || ''
    });
    if (!ctx) return;
    if (!stops.length) {
      body.innerHTML = `<div class="pad-3">${emptyState({
        glyph: 'route', title: t('tripNotLive'), body: t('tripNotLiveB') })}</div>`;
      return;
    }
    render(stops);
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(load, 30000);

    // Road geometry arrives after the first paint: the map is useful immediately with straight
    // lines, and simply gets more accurate a moment later.
    if (!roadLine) {
      api.geometry({
        tripId: trip?.tripId || '',
        status: trip?.status ?? 1,
        start: trip?.start || '',
        plate: ctx.plate,
        route: trip?.route || ''
      })
        .then((line) => {
          if (!ctx || !line) return;
          roadLine = line;
          render(stops);
        })
        .catch(() => { /* straight lines remain perfectly usable */ });
    }
  } catch (e) {
    if (!ctx) return;
    body.innerHTML = `<div class="pad-3">${
      e.status === 502 || e.kind === 'upstream'
        ? emptyState({ glyph: 'route', title: t('tripNotLive'), body: t('tripNotLiveB') })
        : errorState(e, 'reload')}</div>`;
  }
}

function render(stops) {
  const head = stops[0] || {};
  const lastCovered = clean(head.LastLocationCovered);
  const coveredIndex = lastCovered
    ? stops.findIndex((s) => clean(s.LocationName).toLowerCase() === lastCovered.toLowerCase())
    : -1;

  const bus = {
    lat: parseFloat(head.CurrentLat),
    lng: parseFloat(head.CurrentLong),
  };
  const hasBus = isFinite(bus.lat) && isFinite(bus.lng) && !(bus.lat === 0 && bus.lng === 0);
  const travelled = parseFloat(head.KMTravelled);

  const cleanArea = clean(head.CurrentLocationName)
    ? clean(head.CurrentLocationName).replace(/,([^\s])/g, ', ')
    : '—';

  const metrics = [
    { k: t('kmTravelled'), v: isFinite(travelled) ? distance(travelled) : '—', icon: 'route' },
    { k: t('stopsLabel'), v: t('stopsCovered', { a: Math.max(0, coveredIndex + 1), b: stops.length }), icon: 'signpost' },
    { k: t('currentArea'), v: cleanArea, icon: 'pin' },
  ];

  $('#sheet-body').innerHTML = `
    <div id="trip-map" class="map map-flush"></div>
    <div class="metrics trip-metrics">${metrics.map((m) =>
      `<div class="metric">
        <div class="m-k">${m.icon ? icon(m.icon, 'i i-xs') : ''}<span>${esc(m.k)}</span></div>
        <div class="m-v">${esc(m.v)}</div>
      </div>`).join('')}</div>
    <h2 class="sec-title trip-title">${esc(t('alertPickStop'))}</h2>
    <div class="note trip-note">${icon('bell', 'i i-sm')}<div>${esc(t('alertPickStopB'))}</div></div>
    <div class="timeline">${stops.map((s, i) => stopHtml(s, i, coveredIndex)).join('')}</div>
    <div class="trip-tail"></div>`;

  drawMap(stops, hasBus ? bus : null, coveredIndex);
}

function stopHtml(s, i, coveredIndex) {
  const done = i <= coveredIndex;
  const here = i === coveredIndex + 1;
  const mine = i === ctx?.myStopIndex;
  const time = clean(s.ETA) || clean(s.ArrivedTime);
  const km = parseFloat(s.Distance);
  const name = localName(clean(s.LocationName), clean(s.LocationNameGuj));
  const timeFormatted = formatStopTime(time);

  return `<div class="stop${done ? ' done' : ''}${here ? ' here' : ''}${mine ? ' mine' : ''}"
      data-lat="${esc(s.LocationLat)}" data-lng="${esc(s.LocationLong)}"
      data-index="${i}" data-name="${esc(name)}" role="button" tabindex="0"
      aria-label="${esc(`${name} — ${t('setYourStop')}`)}">
    <div class="rail"><div class="node"></div></div>
    <div class="info">
      <div class="nm-wrap">
        <div class="nm">
          <span>${esc(name)}</span>
          ${here ? `<span class="here-badge">${icon('navigation', 'i i-xs')}${esc(t('enRoute'))}</span>` : ''}
          ${mine ? `<span class="mine-tag">${icon('bell', 'i i-xs')}${esc(t('yourStop'))}</span>` : ''}
        </div>
        ${isFinite(km) && km > 0 ? `<div class="stop-meta"><span class="dist-badge">${icon('route', 'i i-xs')}<span>${esc(distance(km))}</span></span></div>` : ''}
      </div>
      <div class="tm-wrap">
        <div class="tm num">${esc(timeFormatted)}</div>
        ${typicalFor(clean(s.LocationName))}
      </div>
    </div>
  </div>`;
}

/** "usually 4:52 PM" — from arrivals we have actually observed, never from the timetable. */
function typicalFor(stopName) {
  const rep = reputation[stopName];
  if (!rep || rep.samples < 5) return '';
  const hour24 = Math.floor(rep.typicalArrivalMin / 60) % 24;
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const clock = `${hour12}:${String(rep.typicalArrivalMin % 60).padStart(2, '0')} ${suffix}`;
  return `<span class="tm-typical">${esc(t('typicallyAt', { time: clock }))}</span>`;
}

function drawMap(stops, bus, coveredIndex) {
  destroyMap(sheetMap);
  sheetMap = createMap('trip-map', { zoom: 8 });
  showBusStands(sheetMap);
  const pts = [];
  stops.forEach((s, i) => {
    const lat = parseFloat(s.LocationLat), lng = parseFloat(s.LocationLong);
    if (!isFinite(lat) || !isFinite(lng) || (lat === 0 && lng === 0)) return;
    pts.push([lat, lng]);
    L.marker([lat, lng], { icon: stopIcon(i <= coveredIndex) })
      .bindTooltip(esc(localName(clean(s.LocationName), clean(s.LocationNameGuj))), { direction: 'top' })
      .addTo(sheetMap);
  });
  // Same as the track map: this sheet already draws every stop on the route, so the generic
  // stand layer must not draw them again underneath.
  setRouteStops(sheetMap, pts.map((p) => L.latLng(p[0], p[1])));

  if (roadLine && roadLine.length > 1) {
    // The real road. Split it at the point nearest the last covered stop so the travelled
    // portion still reads as done.
    const splitAt = pts[coveredIndex] ? nearestIndex(roadLine, pts[coveredIndex]) : 0;
    if (splitAt > 0) {
      L.polyline(roadLine.slice(0, splitAt + 1),
        { color: mutedColour(), weight: 5, opacity: .55 }).addTo(sheetMap);
    }
    L.polyline(roadLine.slice(splitAt),
      { color: brandColour(), weight: 5, opacity: .9, lineJoin: 'round' }).addTo(sheetMap);
  } else if (pts.length > 1) {
    L.polyline(pts.slice(0, Math.max(1, coveredIndex + 1)),
      { color: mutedColour(), weight: 4, opacity: .6 }).addTo(sheetMap);
    L.polyline(pts.slice(Math.max(0, coveredIndex)),
      { color: brandColour(), weight: 4, opacity: .9 }).addTo(sheetMap);
  }
  if (bus) {
    tooltip(L.marker([bus.lat, bus.lng], { icon: busIcon(), zIndexOffset: 600 }).addTo(sheetMap), ctx.plate);
    pts.push([bus.lat, bus.lng]);
  }
  // Pinned to this call's own map and checked before use: teardown() nulls sheetMap, so a
  // sheet closed inside these 80ms used to land fit() on null.
  const thisMap = sheetMap;
  clearTimeout(fitTimer);
  fitTimer = setTimeout(() => {
    if (!isLive(thisMap)) return;
    thisMap.invalidateSize(); fit(thisMap, pts, 30);
  }, 80);
}

/** Index of the point on a line closest to a target — used to split travelled from remaining. */
function nearestIndex(line, [lat, lng]) {
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < line.length; i += 1) {
    const d = (line[i][0] - lat) ** 2 + (line[i][1] - lng) ** 2;
    if (d < bestDistance) { bestDistance = d; best = i; }
  }
  return best;
}

function onClick(e) {
  if (e.target.closest('[data-act="reload"]')) return load();
  const stop = e.target.closest('.stop');
  if (!stop || !ctx) return;
  if (stop.classList.contains('done')) {
    return toast(t('stopAlreadyPassed'), 'info');
  }
  const lat = parseFloat(stop.dataset.lat), lng = parseFloat(stop.dataset.lng);
  if (!isFinite(lat) || !isFinite(lng) || (lat === 0 && lng === 0)) return;
  const index = Number(stop.dataset.index);
  ctx.myStopIndex = index;
  clarity.event(clarity.SmartEvents.TRIP_STOP_CLICK);
  ctx.onSetAlert?.({ lat, lng, label: stop.dataset.name, radiusKm: 2, alertType: 'approaching', index });
  // Repaint so the chosen stop is marked without waiting for the next refresh.
  $('#sheet-body').querySelectorAll('.stop').forEach((el, i) => {
    const isMine = i === index;
    el.classList.toggle('mine', isMine);
    const existingTag = el.querySelector('.mine-tag');
    if (isMine && !existingTag) {
      const nmEl = el.querySelector('.nm');
      if (nmEl) {
        const tag = document.createElement('span');
        tag.className = 'mine-tag';
        tag.innerHTML = `${icon('bell', 'i i-xs')}${esc(t('yourStop'))}`;
        nmEl.appendChild(tag);
      }
    } else if (!isMine && existingTag) {
      existingTag.remove();
    }
  });
}
