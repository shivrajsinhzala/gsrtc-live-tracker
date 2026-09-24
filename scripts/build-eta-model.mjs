/**
 * Build the learned segment-ETA model from observed arrivals.
 *
 *   node scripts/build-eta-model.mjs [--db <path>] [--out <path>] [--min <samples>]
 *
 * WHY THIS SHAPE. The arrivals table has no usable per-stop schedule — `sched_min` is the trip's
 * departure clock stamped onto every stop (see recordArrivals in server/proxy.mjs), so it cannot
 * be a delay label. What it does have is real, ordered per-stop arrival clocks. Consecutive stops
 * within one (plate, route, service_day) trip therefore give a genuine observed travel time for
 * that segment, and those are remarkably tight (±~2 min within a well-sampled segment). This
 * script reduces them to a median per (route, from, to) and ships the table as data/eta-model.json,
 * which the server loads to sharpen live ETAs (web/js/insight.js: routeEtaMinutes) wherever a
 * segment has been seen, falling back to geometry everywhere else.
 *
 * Designed to run on the 1 GB VM against the live DB, cheaply, on a nightly cron. Read-only.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import { etaKey } from '../web/js/insight.js';

const PROJECT_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

function arg(flag, fallback) {
  const i = process.argv.indexOf(flag);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const DB_FILE = path.resolve(arg('--db', path.join(PROJECT_ROOT, '.data', 'st-tracker.db')));
const OUT_FILE = path.resolve(arg('--out', path.join(PROJECT_ROOT, 'data', 'eta-model.json')));
const MIN_SAMPLES = Number(arg('--min', '3'));         // a segment needs this many observations
const MIN_ROUTE_SAMPLES = 5;                            // route-level fallback needs this many
const MAX_SEGMENT_MIN = 240;                            // drop gaps/overnight wraps beyond 4h

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

function main() {
  if (!fs.existsSync(DB_FILE)) {
    console.error(`[build-eta-model] database not found: ${DB_FILE}`);
    process.exit(1);
  }

  const db = new DatabaseSync(DB_FILE, { readOnly: true });
  const rows = db.prepare(
    'SELECT plate, route, service_day, stop_name, arrived_min FROM arrivals',
  ).all();
  db.close();

  // Group observations into trips, then walk each trip in arrival order to form segments.
  const trips = new Map();
  for (const r of rows) {
    const k = `${r.plate}\u0000${r.route}\u0000${r.service_day}`;
    if (!trips.has(k)) trips.set(k, []);
    trips.get(k).push([r.arrived_min, r.stop_name, r.route]);
  }

  const segSamples = new Map();     // "route|from|to" -> [minutes,...]
  const routeSamples = new Map();   // "route"         -> [minutes,...]
  const allMinutes = [];
  let days = new Set();
  for (const r of rows) days.add(r.service_day);

  for (const stops of trips.values()) {
    stops.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < stops.length - 1; i += 1) {
      const [a1, s1, route] = stops[i];
      const [a2, s2] = stops[i + 1];
      const travel = a2 - a1;
      if (travel <= 0 || travel >= MAX_SEGMENT_MIN) continue;
      const rk = etaKey(route);
      if (etaKey(s1) === etaKey(s2)) continue;
      const key = `${rk}|${etaKey(s1)}|${etaKey(s2)}`;
      if (!segSamples.has(key)) segSamples.set(key, []);
      segSamples.get(key).push(travel);
      if (!routeSamples.has(rk)) routeSamples.set(rk, []);
      routeSamples.get(rk).push(travel);
      allMinutes.push(travel);
    }
  }

  const segments = {};
  let kept = 0;
  for (const [key, vals] of segSamples) {
    if (vals.length < MIN_SAMPLES) continue;
    segments[key] = [median(vals), vals.length];   // compact: [medianMinutes, sampleCount]
    kept += 1;
  }

  const routeMedian = {};
  for (const [rk, vals] of routeSamples) {
    if (vals.length >= MIN_ROUTE_SAMPLES) routeMedian[rk] = median(vals);
  }

  const model = {
    version: 1,
    builtAt: new Date().toISOString(),
    source: path.basename(DB_FILE),
    trainDays: days.size,
    minSamples: MIN_SAMPLES,
    globalMedian: allMinutes.length ? median(allMinutes) : 30,
    routeMedian,
    segments,
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(model));

  const sizeKb = (fs.statSync(OUT_FILE).size / 1024).toFixed(0);
  console.log(`[build-eta-model] ${rows.length} arrivals -> ${segSamples.size} raw segments`);
  console.log(`[build-eta-model] kept ${kept} segments (>= ${MIN_SAMPLES} samples), `
    + `${Object.keys(routeMedian).length} route fallbacks, global ${model.globalMedian} min`);
  console.log(`[build-eta-model] ${days.size} days of data -> ${OUT_FILE} (${sizeKb} KB)`);
}

main();
