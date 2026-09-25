/**
 * Road geometry for a route.
 *
 * Until now the map drew straight lines between stops, which is why `insight.locateOnRoute`
 * needs an eight-kilometre tolerance before it will trust a position: a real road between two
 * stops wanders a long way from the line joining them. Snapping to the actual road fixes both
 * the picture and the arithmetic underneath it.
 *
 * Why fetch rather than compute: routing needs the road network, and India's OSM extract does
 * not fit on a 1 GB instance. So we ask a public OSRM once per route and keep the answer
 * **forever** — a bus route's shape changes on the order of years, and the coordinates that
 * key it come from the operator's own stop list.
 *
 * That makes this a cache problem rather than a traffic problem. Concretely: a few hundred
 * requests in the lifetime of the app, one per distinct route, never repeated. The politeness
 * measures below exist to keep it that way — a bug that turned this into a per-request call
 * would be abusing somebody's donated infrastructure.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

export const config = {
  enabled: process.env.ROUTE_GEOMETRY !== '0',
  // FOSSGIS and project-osrm public servers with automatic failover
  host: process.env.OSRM_HOST || 'https://router.project-osrm.org',
  fallbackHosts: [
    'https://router.project-osrm.org',
    'https://routing.openstreetmap.de/routed-car',
  ],
  userAgent: process.env.GEOMETRY_UA
    || 'ST-Tracker/1.7 (+https://tracker.shivrajsinh.in; community bus tracker)',
  cacheDir: process.env.GEOMETRY_CACHE || path.join(PROJECT_ROOT, '.data', 'geometry'),
  timeoutMs: 4000,
  maxStops: 65,             // OSRM handles up to 65 waypoints without URL overflow; preserves all depot stops
  minGapMs: 1500,           // never more than one request every 1.5s, app-wide
};

function getHosts() {
  const list = [config.host, ...(config.fallbackHosts || [])];
  return [...new Set(list.filter(Boolean))];
}

const memory = new Map();
let lastRequestAt = 0;
let inFlight = null;        // one outbound request at a time, ever
const counters = { hits: 0, fetched: 0, failed: 0, skipped: 0 };

/** Route identity is its stop coordinates: same stops, same road, same answer. */
function cacheKey(points) {
  const canonical = points.map(([lat, lng]) => `${lat.toFixed(4)},${lng.toFixed(4)}`).join(';');
  return crypto.createHash('sha1').update(canonical).digest('hex');
}

/** Standard Google Encoded Polyline algorithm (lossless to ~0.5m, 85% storage reduction). */
export function encodePolyline(points) {
  let prevLat = 0, prevLng = 0, result = '';
  for (const [lat, lng] of points) {
    const iLat = Math.round(lat * 1e5);
    const iLng = Math.round(lng * 1e5);
    const dLat = iLat - prevLat;
    const dLng = iLng - prevLng;
    prevLat = iLat;
    prevLng = iLng;
    result += encodeNumber(dLat) + encodeNumber(dLng);
  }
  return result;
}

function encodeNumber(num) {
  let sgn = num < 0 ? ~(num << 1) : (num << 1);
  let encoded = '';
  while (sgn >= 0x20) {
    encoded += String.fromCharCode((0x20 | (sgn & 0x1f)) + 63);
    sgn >>= 5;
  }
  encoded += String.fromCharCode(sgn + 63);
  return encoded;
}

export function decodePolyline(str) {
  let index = 0, lat = 0, lng = 0;
  const coordinates = [];
  while (index < str.length) {
    let b, shift = 0, result = 0;
    do {
      b = str.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dLat = ((result & 1) ? ~(result >> 1) : (result >> 1));
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      b = str.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dLng = ((result & 1) ? ~(result >> 1) : (result >> 1));
    lng += dLng;

    coordinates.push([lat / 1e5, lng / 1e5]);
  }
  return coordinates;
}

function diskPath(key) {
  return path.join(config.cacheDir, `${key}.json`);
}

function readDisk(key) {
  try {
    const raw = JSON.parse(fs.readFileSync(diskPath(key), 'utf8'));
    if (raw.encoded) return decodePolyline(raw.encoded);
    if (Array.isArray(raw.line)) return raw.line;
    return null;
  } catch {
    return null;
  }
}

function writeDisk(key, line, distanceM = 0) {
  try {
    fs.mkdirSync(config.cacheDir, { recursive: true });
    fs.writeFileSync(diskPath(key), JSON.stringify({
      encoded: encodePolyline(line),
      at: Date.now(),
      distanceM,
    }));
  } catch { /* a cache that cannot be written is still a working app */ }
}

/**
 * The road line through a list of stop coordinates, as [[lat, lng], …].
 * Returns null when it is unavailable — callers must fall back to straight lines, never wait.
 */
export async function forStops(points) {
  if (!config.enabled) return null;
  const usable = (points || []).filter(
    ([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0),
  );
  if (usable.length < 2) return null;

  // Long routes get thinned rather than refused: the shape survives, the request stays sane.
  const step = Math.ceil(usable.length / config.maxStops);
  const sampled = step > 1 ? usable.filter((_, i) => i % step === 0 || i === usable.length - 1) : usable;

  const key = cacheKey(sampled);
  if (memory.has(key)) { counters.hits += 1; return memory.get(key); }

  const onDisk = readDisk(key);
  if (onDisk) {
    counters.hits += 1;
    memory.set(key, onDisk);
    return onDisk;
  }

  // Serialise every outbound call and space them out. Two riders opening the same new route
  // at once must produce one request, not two.
  if (inFlight) {
    try { await inFlight; } catch { /* the other caller reports its own failure */ }
    if (memory.has(key)) { counters.hits += 1; return memory.get(key); }
  }

  inFlight = fetchGeometry(sampled, key);
  try {
    return await inFlight;
  } finally {
    inFlight = null;
  }
}

async function fetchGeometry(points, key) {
  const wait = config.minGapMs - (Date.now() - lastRequestAt);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastRequestAt = Date.now();

  // OSRM wants lng,lat — the reverse of every other coordinate in this codebase.
  const coords = points.map(([lat, lng]) => `${lng.toFixed(5)},${lat.toFixed(5)}`).join(';');
  const hosts = getHosts();

  for (const host of hosts) {
    const url = `${host}/route/v1/driving/${coords}`
      + '?overview=full&geometries=geojson&steps=false&alternatives=false';

    try {
      const res = await fetch(url, {
        headers: { 'user-agent': config.userAgent, accept: 'application/json' },
        signal: AbortSignal.timeout(config.timeoutMs),
      });
      if (!res.ok) continue;
      const body = await res.json();
      const coordinates = body?.routes?.[0]?.geometry?.coordinates;
      if (!Array.isArray(coordinates) || coordinates.length < 2) continue;

      const line = coordinates.map(([lng, lat]) => [lat, lng]);
      memory.set(key, line);
      writeDisk(key, line, body.routes[0].distance);
      counters.fetched += 1;
      return line;
    } catch {
      continue;
    }
  }

  counters.failed += 1;
  return null;   // never let a routing outage break the map
}

export async function matchTrail(points) {
  if (!config.enabled) return null;
  const usable = (points || []).filter(
    ([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0),
  );
  if (usable.length < 2) return null;

  // Thin if fixes exceed maxStops to keep URL length and OSRM processing modest
  const maxPoints = config.maxStops;
  const step = Math.ceil(usable.length / maxPoints);
  const sampled = step > 1
    ? usable.filter((_, i) => i % step === 0 || i === usable.length - 1)
    : usable;

  const key = trailCacheKey(sampled);
  if (memory.has(key)) {
    counters.hits += 1;
    return memory.get(key);
  }

  const onDisk = readDisk(key);
  if (onDisk) {
    counters.hits += 1;
    memory.set(key, onDisk);
    return onDisk;
  }

  if (inFlight) {
    try { await inFlight; } catch { /* best-effort wait */ }
    if (memory.has(key)) {
      counters.hits += 1;
      return memory.get(key);
    }
  }

  inFlight = fetchTrailMatch(sampled, key);
  try {
    return await inFlight;
  } finally {
    inFlight = null;
  }
}

function trailCacheKey(points) {
  const canonical = points.map(([lat, lng]) => `${lat.toFixed(5)},${lng.toFixed(5)}`).join(';');
  return 'trail-' + crypto.createHash('sha1').update(canonical).digest('hex');
}

export function haversineM(p1, p2) {
  const R = 6371000;
  const dLat = (p2[0] - p1[0]) * Math.PI / 180;
  const dLng = (p2[1] - p1[1]) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(p1[0] * Math.PI / 180) * Math.cos(p2[0] * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Prunes artificial multi-kilometre U-turn detours caused by GPS noise on divided highways (e.g. NH 48).
 * When a GPS fix is slightly across the median or near an exit ramp, turn-by-turn routing engines
 * often force a 5-8 km detour down to the next flyover interchange and back.
 */
export function pruneMedianLoops(points, legs) {
  const cleanTrail = [];

  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    const pStart = points[i];
    const pEnd = points[i + 1] || points[i];
    const straight = haversineM(pStart, pEnd);
    // If OSRM routes a leg with excessive detour or loop caused by GPS noise snapping onto
    // parallel service alleys, opposite divided carriageways, or interchanges:
    // Prune the artificial detour and connect the fixes directly.
    const excess = leg.distance - straight;
    const ratio = straight > 0 ? leg.distance / straight : Infinity;
    const isAnomalous = (straight < 25 && leg.distance > 50)
      || (straight < 150 && leg.distance > 280)
      || (excess > 180 && ratio > 1.8)
      || (excess > 80 && ratio > 2.5);

    if (isAnomalous) {
      if (cleanTrail.length === 0) cleanTrail.push(pStart);
      cleanTrail.push(pEnd);
    } else {
      const stepCoords = (leg.steps || []).flatMap((s) =>
        (s.geometry?.coordinates || []).map(([lng, lat]) => [lat, lng])
      );
      if (stepCoords.length > 0) {
        if (cleanTrail.length === 0) cleanTrail.push(stepCoords[0]);
        for (let j = 1; j < stepCoords.length; j++) {
          cleanTrail.push(stepCoords[j]);
        }
      } else {
        if (cleanTrail.length === 0) cleanTrail.push(pStart);
        cleanTrail.push(pEnd);
      }
    }
  }

  return cleanTrail.length > 1 ? cleanTrail : null;
}

async function fetchTrailMatch(points, key) {
  const wait = config.minGapMs - (Date.now() - lastRequestAt);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastRequestAt = Date.now();

  const coords = points.map(([lat, lng]) => `${lng.toFixed(5)},${lat.toFixed(5)}`).join(';');
  const hosts = getHosts();

  for (const host of hosts) {
    const url = `${host}/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=true`;

    try {
      const res = await fetch(url, {
        headers: { 'user-agent': config.userAgent, accept: 'application/json' },
        signal: AbortSignal.timeout(config.timeoutMs),
      });
      if (!res.ok) continue;
      const body = await res.json();
      const legs = body?.routes?.[0]?.legs;
      let line = null;
      if (Array.isArray(legs) && legs.length > 0) {
        line = pruneMedianLoops(points, legs);
      }
      if (!Array.isArray(line) || line.length < 2) {
        const coordinates = body?.routes?.[0]?.geometry?.coordinates;
        if (Array.isArray(coordinates) && coordinates.length >= 2) {
          line = coordinates.map(([lng, lat]) => [lat, lng]);
        }
      }
      if (!Array.isArray(line) || line.length < 2) continue;

      memory.set(key, line);
      writeDisk(key, line, body.routes[0].distance);
      counters.fetched += 1;
      return line;
    } catch {
      continue;
    }
  }

  counters.failed += 1;
  return null;
}

const etaMemory = new Map();

/**
 * Calculates realistic road distance and driving duration between two points using OSRM.
 * Accounts for GSRTC bus speed limitations (max 75 km/h, city transitions).
 */
export async function routeEta(fromLat, fromLng, toLat, toLng) {
  if (!config.enabled) return null;
  const fLat = Number(fromLat), fLng = Number(fromLng), tLat = Number(toLat), tLng = Number(toLng);
  if (!Number.isFinite(fLat) || !Number.isFinite(fLng) || !Number.isFinite(tLat) || !Number.isFinite(tLng)) return null;

  // Key rounded to ~100m for high cache hit rate
  const key = `${fLat.toFixed(3)},${fLng.toFixed(3)}_${tLat.toFixed(3)},${tLng.toFixed(3)}`;
  if (etaMemory.has(key)) {
    counters.hits += 1;
    return etaMemory.get(key);
  }

  const hosts = getHosts();
  const coords = `${fLng.toFixed(5)},${fLat.toFixed(5)};${tLng.toFixed(5)},${tLat.toFixed(5)}`;

  for (const host of hosts) {
    const url = `${host}/route/v1/driving/${coords}?overview=false`;
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': config.userAgent, accept: 'application/json' },
        signal: AbortSignal.timeout(config.timeoutMs),
      });
      if (!res.ok) continue;
      const body = await res.json();
      const route = body?.routes?.[0];
      if (!route || typeof route.distance !== 'number' || typeof route.duration !== 'number') continue;

      const distanceKm = Number((route.distance / 1000).toFixed(1));
      // Car duration adjusted for bus physics (GSRTC buses have speed governors set to 75 km/h and take ~18% longer than passenger cars)
      const busMinutes = Math.max(
        Math.ceil((distanceKm / 75) * 60),
        Math.round((route.duration / 60) * 1.18),
      );

      const result = { distanceKm, durationMinutes: busMinutes, source: 'osrm' };
      etaMemory.set(key, result);
      if (etaMemory.size > 2000) {
        etaMemory.delete(etaMemory.keys().next().value);
      }
      counters.fetched += 1;
      return result;
    } catch {
      continue;
    }
  }

  counters.failed += 1;
  return null;
}

export function stats() {
  return { enabled: config.enabled, ...counters, cached: memory.size, etaCached: etaMemory.size };
}

