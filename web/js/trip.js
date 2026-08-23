/* The whole-route view: every stop on the trip, which ones the bus has already passed,
   and where it is right now. Tap a stop to be alerted when the bus gets close to it.
   The operator only publishes this while a trip is actually running. */

import { api } from './api.js';
import { icon } from './icons.js';
import { t, localName } from './i18n.js';
import { $, esc, clean, distance, toast, openSheet, emptyState, errorState, skeletons } from './ui.js';
import { createMap, destroyMap, busIcon, stopIcon, tooltip, fit, brandColour, mutedColour } from './map.js';

let sheetMap = null;
let refreshTimer = null;
let ctx = null;

export async function open({ plate, trip, myStopIndex = -1 }, onSetAlert) {
  ctx = { plate, trip, onSetAlert, myStopIndex };
  const body = openSheet({
    title: t('tripRoute'),
    subtitle: [plate, trip?.route].filter(Boolean).join(' · '),
    body: `<div class="pad-3 flow">${skeletons(3)}</div>`,
    onClose: teardown,
  });
  body.addEventListener('click', onClick);
  await load();
}

function teardown() {
  clearTimeout(refreshTimer);
  refreshTimer = null;
  destroyMap(sheetMap);
  sheetMap = null;
  ctx = null;
}

async function load() {
  if (!ctx) return;
  const { trip } = ctx;
  const body = $('#sheet-body');
  if (!trip?.tripId) {
    body.innerHTML = `<div class="pad-3">${emptyState({
      glyph: 'route', title: t('tripNotLive'), body: t('tripNotLiveB') })}</div>`;
    return;
  }
  try {
    const stops = await api.trip({ tripId: trip.tripId, status: trip.status ?? 1, start: trip.start });
    if (!ctx) return;
    if (!stops.length) {
      body.innerHTML = `<div class="pad-3">${emptyState({
        glyph: 'route', title: t('tripNotLive'), body: t('tripNotLiveB') })}</div>`;
      return;
    }
    render(stops);
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(load, 30000);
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

  const metrics = [
    { k: t('kmTravelled'), v: isFinite(travelled) ? distance(travelled) : '—' },
    { k: t('stopsLabel'), v: t('stopsCovered', { a: Math.max(0, coveredIndex + 1), b: stops.length }) },
    { k: t('currentArea'), v: clean(head.CurrentLocationName) || '—' },
  ];

  $('#sheet-body').innerHTML = `
    <div id="trip-map" class="map map-flush"></div>
    <div class="metrics">${metrics.map((m) =>
      `<div class="metric"><div class="m-v" style="font-size:1em">${esc(m.v)}</div>
       <div class="m-k">${esc(m.k)}</div></div>`).join('')}</div>
    <div class="sec-title trip-title">${esc(t('alertPickStop'))}</div>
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
  return `<div class="stop${done ? ' done' : ''}${here ? ' here' : ''}${mine ? ' mine' : ''}"
      data-lat="${esc(s.LocationLat)}" data-lng="${esc(s.LocationLong)}"
      data-index="${i}" data-name="${esc(name)}" role="button" tabindex="0"
      aria-label="${esc(`${name} — ${t('setYourStop')}`)}">
    <div class="rail"><div class="node"></div></div>
    <div class="info">
      <div class="nm">${esc(name)}
        ${mine ? `<span class="mine-tag">${icon('bell', 'i i-sm')}${esc(t('yourStop'))}</span>` : ''}
        ${isFinite(km) && km > 0 ? `<span class="gu num">${esc(distance(km))}</span>` : ''}</div>
      <div class="tm num">${esc((time || '').trim())}</div>
    </div>
  </div>`;
}

function drawMap(stops, bus, coveredIndex) {
  destroyMap(sheetMap);
  sheetMap = createMap('trip-map', { zoom: 8 });
  const pts = [];
  stops.forEach((s, i) => {
    const lat = parseFloat(s.LocationLat), lng = parseFloat(s.LocationLong);
    if (!isFinite(lat) || !isFinite(lng) || (lat === 0 && lng === 0)) return;
    pts.push([lat, lng]);
    L.marker([lat, lng], { icon: stopIcon(i <= coveredIndex) })
      .bindTooltip(esc(localName(clean(s.LocationName), clean(s.LocationNameGuj))), { direction: 'top' })
      .addTo(sheetMap);
  });
  if (pts.length > 1) {
    L.polyline(pts.slice(0, Math.max(1, coveredIndex + 1)),
      { color: mutedColour(), weight: 4, opacity: .6 }).addTo(sheetMap);
    L.polyline(pts.slice(Math.max(0, coveredIndex)),
      { color: brandColour(), weight: 4, opacity: .9 }).addTo(sheetMap);
  }
  if (bus) {
    tooltip(L.marker([bus.lat, bus.lng], { icon: busIcon(), zIndexOffset: 600 }).addTo(sheetMap), ctx.plate);
    pts.push([bus.lat, bus.lng]);
  }
  setTimeout(() => { sheetMap?.invalidateSize(); fit(sheetMap, pts, 30); }, 80);
}

function onClick(e) {
  if (e.target.closest('[data-act="reload"]')) return load();
  const stop = e.target.closest('.stop');
  if (!stop || !ctx) return;
  const lat = parseFloat(stop.dataset.lat), lng = parseFloat(stop.dataset.lng);
  if (!isFinite(lat) || !isFinite(lng)) return;
  const index = Number(stop.dataset.index);
  ctx.myStopIndex = index;
  ctx.onSetAlert?.({ lat, lng, label: stop.dataset.name, radiusKm: 1, index });
  toast(t('alertSetFor', { stop: stop.dataset.name }), 'bell');
  // Repaint so the chosen stop is marked without waiting for the next refresh.
  $('#sheet-body').querySelectorAll('.stop').forEach((el, i) => el.classList.toggle('mine', i === index));
}
