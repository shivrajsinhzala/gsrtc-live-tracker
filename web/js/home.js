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
  $, esc, clean, untilDeparture, ymd, toast, emptyState, skeletons,
} from './ui.js';

const FRESH_MS = 60000;
const AUTO_REFRESH_MS = 60000;
const RETURN_TRIP_FROM_HOUR = 14;
const MAX_LIVE_LOOKUPS = 6;

const departures = new Map();          // directionKey -> { at, rows, error }
const statuses = new Map();            // plate -> { at, row }
const directionOverrides = new Map();  // commuteId -> 'forward' | 'reverse'
let loading = false;
let autoTimer = null;
let visible = false;

export function init() {
  $('#home-body').addEventListener('click', onClick);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && visible) refresh(false);
  });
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
/** Which way the rider is most likely travelling right now. */
function activeDirection(commute) {
  if (directionOverrides.has(commute.id)) return directionOverrides.get(commute.id);
  return new Date().getHours() >= RETURN_TRIP_FROM_HOUR ? 'reverse' : 'forward';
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
    if (jobs.length) render();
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
  } catch (e) {
    departures.set(leg.key, { at: Date.now(), rows: [], error: e });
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
  $('#home-body').innerHTML = [
    commuteSection(store.commutes.list()),
    busSection(store.buses.list()),
    recentSection(store.recents.plates(), store.buses.list()),
  ].filter(Boolean).join('');
}

function commuteSection(commutes) {
  const header = `<div class="sec-title">${esc(t('yourCommutes'))}
    <button class="act" data-act="add-commute">${icon('plus', 'i i-sm')}${esc(t('addCommute'))}</button></div>`;

  if (!commutes.length) {
    return header + `<div class="card">${emptyState({
      glyph: 'route', title: t('noCommutesT'), body: t('noCommutesB'),
      action: { act: 'add-commute', label: t('addCommute'), icon: 'plus' },
    })}</div>`;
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
          <span class="when">${esc(leg.reversed ? t('returnTrip') : t('morningTrip'))} · ${esc(t('nextDepartures'))}</span>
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
  const header = `<div class="sec-title">${esc(t('savedBuses'))}</div>`;
  if (!buses.length) {
    return header + `<div class="card">${emptyState({
      glyph: 'star', title: t('noSavedT'), body: t('noSavedB'),
    })}</div>`;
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
  const list = recent.filter((r) => !buses.some((b) => b.plate === r.plate)).slice(0, 6);
  if (!list.length) return '';
  return `<div class="sec-title">${esc(t('recent'))}</div>
    <div class="chips">${list.map((r) =>
      `<button class="chip" data-act="track" data-plate="${esc(r.plate)}">${
        icon('clock', 'i i-sm')}<span class="num">${esc(r.plate)}</span></button>`).join('')}</div>`;
}

/* ------------------------------------------------------------------ events */
function onClick(e) {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const { act, id, plate } = btn.dataset;

  if (act === 'track' && plate) {
    let trip = null;
    try { trip = btn.dataset.trip ? JSON.parse(btn.dataset.trip) : null; } catch { /* ignore */ }
    return emit('track', plate, trip ? { trip } : null);
  }
  if (act === 'add-commute') return emit('nav', 'routes');
  if (act === 'open-commute') {
    const commute = store.commutes.list().find((c) => c.id === id);
    if (commute) emit('set-stations', resolve(commute), true);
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
    store.commutes.remove(id);
    directionOverrides.delete(id);
    toast(t('remove'), 'trash');
    render();
  }
}

export function invalidate() { departures.clear(); statuses.clear(); }
