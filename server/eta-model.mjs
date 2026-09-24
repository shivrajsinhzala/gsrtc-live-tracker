/**
 * Learned segment-ETA model, server side.
 *
 * Loads the offline-built table (data/eta-model.json — see scripts/build-eta-model.mjs) once into
 * memory and hands the client a small per-route slice on demand, so the whole 100 KB+ table never
 * ships to a phone. The maths that turns a slice into an ETA lives in web/js/insight.js
 * (routeEtaMinutes), shared by client and tests; this module only stores and slices.
 *
 * Missing or malformed file is non-fatal: the app simply falls back to its geometric ETA, exactly
 * as it did before this model existed.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { etaKey } from '../web/js/insight.js';

const PROJECT_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MODEL_FILE = process.env.ETA_MODEL_FILE
  || path.join(PROJECT_ROOT, 'data', 'eta-model.json');

let model = null;
let loaded = false;

function load() {
  if (loaded) return model;
  loaded = true;
  try {
    const raw = JSON.parse(fs.readFileSync(MODEL_FILE, 'utf8'));
    if (raw && raw.segments && typeof raw.segments === 'object') {
      model = raw;
    }
  } catch {
    model = null; // absent/corrupt model -> geometric ETA only; never throws
  }
  return model;
}

/** Whether a usable model is loaded. */
export function ready() {
  return Boolean(load());
}

/** Summary for health/admin surfaces. */
export function stats() {
  const m = load();
  if (!m) return { ready: false };
  return {
    ready: true,
    builtAt: m.builtAt || null,
    trainDays: m.trainDays || null,
    segments: Object.keys(m.segments).length,
    routes: m.routeMedian ? Object.keys(m.routeMedian).length : 0,
  };
}

/**
 * The slice a client needs to compute learned ETAs for one route: every segment whose key belongs
 * to that route, plus the route-level and global medians as coarser fallbacks. Shaped so the
 * client can pass it straight to insight.routeEtaMinutes as its `model` argument. Returns null
 * when no model is loaded, or an empty-segment slice when the route was never observed.
 */
export function routeSlice(route) {
  const m = load();
  if (!m) return null;
  const rk = etaKey(route);
  if (!rk) return null;
  const prefix = `${rk}|`;
  const segments = {};
  for (const key of Object.keys(m.segments)) {
    if (key.startsWith(prefix)) segments[key] = m.segments[key];
  }
  return {
    route: rk,
    segments,
    routeMedian: m.routeMedian && m.routeMedian[rk] != null
      ? { [rk]: m.routeMedian[rk] } : {},
    globalMedian: m.globalMedian ?? null,
  };
}
