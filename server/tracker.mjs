/**
 * Continuous vehicle tracking.
 *
 * A single client watching one bus has to wait for two polls before it can say anything about
 * speed. The server does not: it keeps polling the buses people are interested in and holds a
 * short history for each, so the first request already comes back with speed, movement and a
 * trail.
 *
 * ⚠️ Load discipline. The upstream is a third party whose API we are reusing without an
 * agreement, so this deliberately does NOT track the whole 8.5k fleet. It tracks only what
 * someone is actually looking at, and it is capped: at the defaults the tracker never exceeds
 * roughly `TRACKER_MAX_PLATES / (TRACKER_INTERVAL_MS / 1000)` requests per second — about three.
 * Raising those limits raises the chance of the credentials being rotated or the IP blocked.
 * Set TRACKER_ENABLED=0 to turn the whole thing off and fall back to on-demand fetching.
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { gsrtc, ymd, PRIORITY } from './upstream.mjs';
import { speedFrom, movementFrom, freshness, calculateBearing, haversineKm, isBackwardGlitch } from '../web/js/insight.js';
import * as push from './push.mjs';
import * as db from './db.mjs';

const env = process.env;
// Anchored to the project, not cwd — same reasoning as .env in upstream.mjs.
const PROJECT_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

export const config = {
  enabled: env.TRACKER_ENABLED !== '0',
  maxPlates: Number(env.TRACKER_MAX_PLATES || 50),
  intervalMs: Number(env.TRACKER_INTERVAL_MS || 35000),      // a plate someone is watching now (35s)
  idleIntervalMs: Number(env.TRACKER_IDLE_INTERVAL_MS || 60000), // a plate only on a route map (60s)
  concurrency: Number(env.TRACKER_CONCURRENCY || 2),
  dropAfterMs: Number(env.TRACKER_DROP_AFTER_MS || 3 * 60 * 1000), // drop inactive plates after 3 minutes
  historySize: Number(env.TRACKER_HISTORY || 40),
  tickMs: 1000,
  // Restarts are routine — a deploy, a crash, a reboot. Without this every restart throws
  // away the history that makes speed available immediately, and the first person back on
  // the app waits for it to be rebuilt from scratch.
  stateFile: env.TRACKER_STATE_FILE || path.join(PROJECT_ROOT, '.data', 'tracker.json'),
  saveEveryMs: Number(env.TRACKER_SAVE_MS || 30000),
};

const entries = new Map();   // plate -> entry
let inFlight = 0;
let loop = null;
let saveTimer = null;
let dirty = false;
let backoffUntil = 0;
let consecutiveErrors = 0;
const counters = { polls: 0, errors: 0, started: Date.now() };

function makeEntry(plate) {
  return {
    plate,
    fixes: [],          // { lat, lng, at }
    row: null,          // the last full status row from upstream
    lastPolled: 0,
    lastInterest: 0,
    focused: false,     // someone has this bus open, rather than just on a map
    failures: 0,
    tripId: '',
    start: '',
    route: '',
  };
}

/**
 * Register interest in one or more plates. Everything the tracker does is driven by this —
 * nothing is polled that nobody asked for.
 *
 * `focused` marks the bus a client currently has open, which earns the shorter interval.
 */
export function watch(plates, { focused = false, tripId = '', start: startTime = '', route = '' } = {}) {
  if (!config.enabled) return;
  const now = Date.now();
  for (const raw of [].concat(plates)) {
    const rawPlate = typeof raw === 'object' && raw !== null ? raw.plate : raw;
    const itemTripId = (typeof raw === 'object' && raw !== null ? raw.tripId : tripId) || '';
    const itemStart = (typeof raw === 'object' && raw !== null ? raw.start : startTime) || '';
    const itemRoute = (typeof raw === 'object' && raw !== null ? raw.route : route) || '';

    const plate = String(rawPlate || '').trim().toUpperCase();
    if (!plate) continue;
    let entry = entries.get(plate);
    if (!entry) {
      if (entries.size >= config.maxPlates && !evictOne()) continue;
      entry = makeEntry(plate);
      entries.set(plate, entry);
    }
    entry.lastInterest = now;
    if (focused) entry.focused = true;
    if (itemTripId) entry.tripId = itemTripId;
    if (itemStart) entry.start = itemStart;
    if (itemRoute) entry.route = itemRoute;
  }
  start();
}

/** Drops the plate nobody has asked about for longest. Returns false if all are still wanted. */
function evictOne() {
  let oldest = null;
  for (const entry of entries.values()) {
    if (!oldest || entry.lastInterest < oldest.lastInterest) oldest = entry;
  }
  if (!oldest || Date.now() - oldest.lastInterest < 30000) return false;
  entries.delete(oldest.plate);
  return true;
}

/** What the tracker knows about a plate right now, or null if it is not tracking it. */
export function get(plate) {
  const entry = entries.get(String(plate || '').trim().toUpperCase());
  if (!entry || !entry.fixes.length) return null;
  return snapshot(entry);
}

function headingFrom(fixes) {
  if (!fixes || fixes.length < 2) return null;
  const curr = fixes[fixes.length - 1];
  for (let i = fixes.length - 2; i >= 0; i--) {
    const prev = fixes[i];
    if (haversineKm(prev, curr) >= 0.035) {
      return calculateBearing(prev, curr);
    }
  }
  return null;
}

function snapshot(entry) {
  const move = movementFrom(entry.fixes);
  const speed = speedFrom(entry.fixes);
  const last = entry.fixes[entry.fixes.length - 1];
  return {
    plate: entry.plate,
    row: entry.row,
    lat: last.lat,
    lng: last.lng,
    updatedAt: last.at,
    // The client seeds its own history from these, so speed is on screen immediately
    // instead of twenty seconds after the page opens.
    fixes: entry.fixes.map((f) => ({ lat: f.lat, lng: f.lng, at: f.at })),
    speedKmh: speed.kmh,
    speedConfidence: speed.confidence,
    movement: move.state,
    stillForMs: move.stillForMs ?? null,
    freshness: freshness(last.at),
    samples: entry.fixes.length,
    heading: headingFrom(entry.fixes),
  };
}

/** Snapshots for a set of plates, skipping any the tracker has nothing for yet. */
export function getMany(plates) {
  const out = new Map();
  for (const raw of plates) {
    const snap = get(raw);
    if (snap) out.set(snap.plate, snap);
  }
  return out;
}

export function stats() {
  return {
    enabled: config.enabled,
    persisted: config.enabled && fs.existsSync(config.stateFile),
    watching: entries.size,
    maxPlates: config.maxPlates,
    withFixes: [...entries.values()].filter((e) => e.fixes.length).length,
    polls: counters.polls,
    errors: counters.errors,
    pollsPerSecond: Number((counters.polls / Math.max(1, (Date.now() - counters.started) / 1000)).toFixed(2)),
    backingOff: Date.now() < backoffUntil,
  };
}

/** Active watched fleet list with latest fix & location for the admin dashboard. */
export function watchingList(limit = 50) {
  return [...entries.values()].slice(0, limit).map((e) => {
    const lastFix = e.fixes[e.fixes.length - 1];
    return {
      plate: e.plate,
      fixes: e.fixes.length,
      lastPolled: e.lastPolled,
      failures: e.failures,
      nextLocation: e.row?.NextLocation || '',
      speed: typeof e.row?.Speed === 'number' ? e.row.Speed : (Number(e.row?.Speed) || 0),
      lat: lastFix ? lastFix.lat : null,
      lng: lastFix ? lastFix.lng : null,
      lastFixAt: lastFix ? lastFix.at : 0,
    };
  });
}

/* ------------------------------------------------------------------ persistence */
/**
 * A fix older than this is not worth restoring: the bus has moved on, and a stale point
 * would poison the speed estimate the moment it is paired with a fresh one.
 */
const MAX_RESTORE_AGE_MS = 10 * 60 * 1000;

/** Reads any state left by the previous process. Safe to call when the file does not exist. */
export function restore() {
  if (!config.enabled) return 0;
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(config.stateFile, 'utf8'));
  } catch {
    return 0;   // no state, unreadable, or corrupt — starting cold is always valid
  }
  if (!Array.isArray(parsed?.entries)) return 0;

  const cutoff = Date.now() - MAX_RESTORE_AGE_MS;
  let restored = 0;
  for (const saved of parsed.entries) {
    const fixes = (saved.fixes || []).filter((f) => f && f.at > cutoff);
    if (!saved.plate || !fixes.length) continue;
    entries.set(saved.plate, {
      ...makeEntry(saved.plate),
      fixes,
      row: saved.row || null,
      // Everything restored is stale by definition; let the loop re-poll it promptly, and
      // treat it as unfocused until a client says otherwise.
      lastInterest: Date.now(),
      lastPolled: 0,
    });
    restored += 1;
  }
  if (restored) start();
  return restored;
}

/** Atomic write: a half-written state file would be thrown away on the next boot. */
async function persist() {
  if (!config.enabled || !dirty) return;
  dirty = false;
  const payload = {
    savedAt: Date.now(),
    entries: [...entries.values()]
      .filter((e) => e.fixes.length)
      .map((e) => ({ plate: e.plate, fixes: e.fixes, row: e.row })),
  };
  const tmp = `${config.stateFile}.tmp`;
  try {
    await fsp.mkdir(path.dirname(config.stateFile), { recursive: true });
    await fsp.writeFile(tmp, JSON.stringify(payload));
    await fsp.rename(tmp, config.stateFile);
  } catch {
    // Losing the snapshot costs a warm start, never correctness. Never take the app down.
    dirty = true;
  }
}

function scheduleSave() {
  if (saveTimer || !config.enabled) return;
  saveTimer = setInterval(persist, config.saveEveryMs);
  saveTimer.unref?.();
}

/* ------------------------------------------------------------------ the loop */
function start() {
  if (loop || !config.enabled) return;
  loop = setInterval(tick, config.tickMs);
  loop.unref?.();
  scheduleSave();
}

function stop() {
  clearInterval(loop);
  loop = null;
  // The save timer belongs to the loop. Left running it persisted an empty watch list every
  // thirty seconds for as long as the process lived, having nothing to save.
  clearInterval(saveTimer);
  saveTimer = null;
}

function intervalFor(entry) {
  let base = entry.focused ? config.intervalMs : config.idleIntervalMs;
  // A bus the operator shows parked does not need a fresh Play Integrity mint every cycle. Live
  // GPS costs one mint per lookup and Google throttles that to ~5/min, so stretching stopped
  // buses frees that scarce budget for the ones actually moving — where a rider can tell.
  if (movementFrom(entry.fixes).state === 'stopped') base *= 2;
  // A bus that keeps failing gets progressively less attention rather than none.
  const scaled = base * Math.min(8, 2 ** entry.failures);
  // Add subtle jitter (±10%, up to ±3s) so requests don't hit upstream with a robotic pulse
  const jitter = Math.floor((Math.random() * 0.2 - 0.1) * scaled);
  return Math.max(15000, scaled + jitter);
}

let lastAlertSync = 0;

function tick() {
  const now = Date.now();

  // A bus somebody is waiting for must keep being polled even with every app closed —
  // that is the entire point of a push alert. Refresh that list periodically.
  if (now - lastAlertSync > 20000) {
    lastAlertSync = now;
    const plates = push.platesToWatch();
    if (plates.length) watch(plates);
    const alertSet = new Set(plates);
    for (const [plate, entry] of entries) entry.alert = alertSet.has(plate);
    for (const plate of plates) {
      const entry = entries.get(plate);
      if (entry) entry.lastInterest = now;   // keep it out of the eviction sweep
    }
  }

  // Forget anything nobody has asked about recently.
  for (const [plate, entry] of entries) {
    if (now - entry.lastInterest > config.dropAfterMs) entries.delete(plate);
    else if (now - entry.lastInterest > config.intervalMs * 2) entry.focused = false;
  }
  if (!entries.size) return stop();
  if (now < backoffUntil) return;

  // Who gets the next poll: a rider waiting for an alert, or a bus someone has open.
  // Idle buses on a route map are not polled continuously to conserve upstream quota.
  const rank = (e) => (e.alert ? 0 : (e.focused ? 1 : 2));
  const due = [...entries.values()]
    .filter((entry) => (entry.alert || entry.focused) && now - entry.lastPolled >= intervalFor(entry))
    .sort((a, b) => rank(a) - rank(b) || a.lastPolled - b.lastPolled)
    .slice(0, Math.max(0, config.concurrency - inFlight));

  for (const entry of due) poll(entry);
}

/**
 * Normalises GPS coordinates, repairing raw NMEA DDMM.MMMM and DDDMM.MMMM
 * format emitted by buggy on-board GPS trackers.
 */
export function normalizeGpsCoordinate(lat, lng) {
  let cleanLat = Number(lat);
  let cleanLng = Number(lng);
  if (!Number.isFinite(cleanLat) || !Number.isFinite(cleanLng)) return null;
  if (cleanLat === 0 || cleanLng === 0) return null;

  // Raw NMEA latitude DDMM.MMMM (e.g. 2238.0378 -> 22 deg + 38.0378' = 22.63396 deg)
  if (cleanLat > 90 && cleanLat < 9000) {
    const deg = Math.floor(cleanLat / 100);
    const min = cleanLat - deg * 100;
    cleanLat = deg + min / 60;
  } else if (cleanLat < -90 && cleanLat > -9000) {
    const absLat = Math.abs(cleanLat);
    const deg = Math.floor(absLat / 100);
    const min = absLat - deg * 100;
    cleanLat = -(deg + min / 60);
  }

  // Raw NMEA longitude DDDMM.MMMM (e.g. 7211.71 -> 72 deg + 11.71' = 72.19517 deg)
  if (cleanLng > 180 && cleanLng < 18000) {
    const deg = Math.floor(cleanLng / 100);
    const min = cleanLng - deg * 100;
    cleanLng = deg + min / 60;
  } else if (cleanLng < -180 && cleanLng > -18000) {
    const absLng = Math.abs(cleanLng);
    const deg = Math.floor(absLng / 100);
    const min = absLng - deg * 100;
    cleanLng = -(deg + min / 60);
  }

  // Final sanity clamp: valid latitude is -90..90, longitude is -180..180
  if (cleanLat < -90 || cleanLat > 90 || cleanLng < -180 || cleanLng > 180) {
    return null;
  }

  return { lat: cleanLat, lng: cleanLng };
}

async function poll(entry) {
  const previousPoll = entry.lastPolled;
  entry.lastPolled = Date.now();
  inFlight += 1;
  try {
    const rows = await gsrtc.vehicleStatus(entry.plate, ymd(), {
      tripId: entry.tripId,
      start: entry.start,
      priority: entry.alert ? PRIORITY.alert : (entry.focused ? PRIORITY.alert : PRIORITY.background),
    });
    counters.polls += 1;
    consecutiveErrors = 0;
    entry.failures = 0;

    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row) return;
    entry.row = row;
    if (row.TripId && !entry.tripId) entry.tripId = String(row.TripId);

    const norm = normalizeGpsCoordinate(row.Latitude, row.Longitude);
    if (!norm) return;
    const { lat, lng } = norm;

    const previous = entry.fixes[entry.fixes.length - 1];
    // Identical coordinates still count as evidence the bus has not moved, but there is no
    // point storing the same point over and over — refresh the timestamp instead.
    if (previous && previous.lat === lat && previous.lng === lng) {
      previous.at = Date.now();
      return;
    }
    // Guard against backward glitches: out-of-order stale packets from upstream read replicas
    if (entry.fixes.length >= 2 && isBackwardGlitch(entry.fixes, { lat, lng }, { nextLocationName: row.NextLocation || '' })) {
      return;
    }

    entry.fixes.push({ lat, lng, at: Date.now() });
    if (entry.fixes.length > config.historySize) entry.fixes.shift();
    dirty = true;

    const speed = typeof row.Speed === 'number' ? row.Speed : (parseFloat(row.Speed) || 0);
    db.busPositions.record({
      plate: entry.plate,
      lat,
      lng,
      speed,
      heading: parseFloat(row.Heading) || 0,
      nextStop: row.NextLocation || '',
      at: Date.now(),
    });

    // Arrival alerts ride on the polling we are already doing, so a subscriber costs the
    // operator nothing extra. Never let a push failure interrupt tracking.
    //
    // `speed` matters here, not just for the log: push.evaluate()'s "do not fire while the bus
    // is genuinely parked at the hub" guard reads context.speed, and this was the only caller —
    // omitting it meant the guard always saw undefined, coerced to 0, so it read as "stationary"
    // for a full hour after every single alert regardless of whether the bus was moving. A
    // rider setting an approaching alert on a bus that was already rolling would get silence.
    push.evaluate(entry.plate, { lat, lng }, { nextStop: row.NextLocation || '', speed })
      .catch(() => {});
  } catch (e) {
    // "This bus is not running" is the operator answering, not the operator struggling. Counting it
    // toward the global back-off meant five idle plates in a row paused polling of every bus —
    // including the ones that were moving — for up to five minutes.
    if (e?.status === 404) {
      entry.failures += 1;
      return;
    }
    // Held back to protect the upstream allowance: nothing was asked, so nothing failed. The plate
    // keeps its place in the queue and is tried again on a later tick.
    if (e?.detail === 'budget') {
      entry.lastPolled = previousPoll;
      return;
    }
    counters.errors += 1;
    entry.failures += 1;
    consecutiveErrors += 1;
    // The upstream is someone else's service. If it starts refusing us, ease off entirely
    // rather than hammering it while it is unhappy.
    if (consecutiveErrors >= 5) {
      backoffUntil = Date.now() + Math.min(5 * 60000, 10000 * 2 ** Math.min(5, consecutiveErrors - 5));
    }
  } finally {
    inFlight -= 1;
  }
}

/** Flushes state and stops the loops. Called on SIGINT/SIGTERM so a deploy keeps its history. */
export async function shutdown() {
  stop();
  clearInterval(saveTimer);
  saveTimer = null;
  await persist();
  entries.clear();
}
