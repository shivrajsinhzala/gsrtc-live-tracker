/**
 * ST Tracker v2 (beta) — a separate, minimal server for a from-scratch redesign.
 *
 * Deliberately its own process, its own port, its own PWA scope. It reuses v1's upstream
 * client read-only (stateless SOAP/AES wrappers, no shared mutable state) so the hard-won
 * auth logic isn't duplicated, but it owns none of v1's cache, tracker, database or rate
 * limiter — a bug here cannot touch v1's request path, upstream budget or live riders.
 * v1 stays exactly as it is; this is where the redesign and new ideas get tried safely.
 *
 * Run:  node v2/server/proxy.mjs        (defaults to :8788, v1 stays on :8787)
 */

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Reused as a plain function call, not a shared process — v1's own server never imports
// anything from v2, so this dependency only ever points one way.
import { gsrtc, ymd, UpstreamError } from '../../server/upstream.mjs';

// A tiny TTL cache so typing in an autocomplete field doesn't fire a fresh upstream call per
// keystroke. Deliberately not v1's cache module — that one is tuned for a rate-limited public
// deployment; this beta has no traffic to protect from yet, so a plain Map is enough.
const cache = new Map(); // key -> { at, data }
async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.data;
  const data = await fn();
  cache.set(key, { at: Date.now(), data });
  return data;
}

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.join(ROOT, '..');
const WEB_DIR = path.join(ROOT, 'web');

// Credentials live in the same .env as v1 (same upstream, same secrets) — loaded from the
// repo root regardless of cwd, same reasoning as v1's upstream.mjs.
try { process.loadEnvFile(path.join(REPO_ROOT, '.env')); } catch { /* no .env yet is fine locally */ }

const PORT = Number(process.env.V2_PORT || 8788);
const BIND = process.env.BIND || '0.0.0.0';
const STARTED = Date.now();

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.ico': 'image/x-icon',
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    // A visibly different, honest label: this is a prototype, not a promise the beta stays up.
    'X-App': 'st-tracker-v2-beta',
    ...headers,
  });
  res.end(body);
}

function json(res, status, data) {
  send(res, status, JSON.stringify(data), { 'Content-Type': 'application/json; charset=utf-8' });
}

const PLATE_RE = /^[A-Z]{2}[- ]?\d{1,2}[- ]?[A-Z]{0,3}[- ]?\d{1,4}$/i;

async function api(req, res, pathname, query) {
  if (pathname === '/api/health') {
    return json(res, 200, { status: 'ok', app: 'v2-beta', uptimeSeconds: Math.round((Date.now() - STARTED) / 1000) });
  }

  if (pathname === '/api/vehicle') {
    const plate = String(query.get('plate') || '').trim().toUpperCase();
    if (!PLATE_RE.test(plate)) return json(res, 400, { error: 'bad plate' });
    try {
      const rows = await gsrtc.vehicleStatus(plate, ymd());
      const row = Array.isArray(rows) ? rows[0] : null;
      if (!row) return json(res, 404, { error: 'not running' });
      return json(res, 200, {
        plate,
        lat: parseFloat(row.Latitude),
        lng: parseFloat(row.Longitude),
        nextStop: row.NextLocation || '',
        eta: row.ETA || '',
        status: row.Status || '',
        routeName: row.RouteName || '',
      });
    } catch (e) {
      const status = e instanceof UpstreamError && e.answered ? 404 : 502;
      return json(res, status, { error: status === 404 ? 'not running' : 'upstream unavailable' });
    }
  }

  if (pathname === '/api/stations') {
    const q = String(query.get('q') || '').trim();
    if (q.length < 2) return json(res, 200, []);
    try {
      const rows = await cached(`st:${q.toLowerCase()}`, 60000, () => gsrtc.stations(q));
      return json(res, 200, (Array.isArray(rows) ? rows : []).map((r) => ({
        id: r.StationId, name: r.StationName, nameGu: r.StationNameGuj || '', city: r.CityName || '',
      })));
    } catch {
      return json(res, 502, { error: 'upstream unavailable' });
    }
  }

  if (pathname === '/api/nearby') {
    const lat = parseFloat(query.get('lat')), lng = parseFloat(query.get('lng'));
    if (!isFinite(lat) || !isFinite(lng)) return json(res, 400, { error: 'bad coordinates' });
    try {
      const rows = await cached(`nb:${lat.toFixed(3)}:${lng.toFixed(3)}`, 60000,
        () => gsrtc.nearbyStations(lat, lng));
      return json(res, 200, (Array.isArray(rows) ? rows : []).map((r) => ({
        id: r.StationId, name: r.StationName, nameGu: r.StationNameGuj || '',
        lat: parseFloat(r.Center_Lat), lng: parseFloat(r.Center_Lon), distanceKm: parseFloat(r.Distance),
      })));
    } catch {
      return json(res, 502, { error: 'upstream unavailable' });
    }
  }

  if (pathname === '/api/timetable') {
    const from = String(query.get('from') || '').trim();
    const to = String(query.get('to') || '').trim();
    if (!/^\d+$/.test(from) || !/^\d+$/.test(to)) return json(res, 400, { error: 'bad station id' });
    try {
      const rows = await cached(`tt:${from}:${to}:${ymd()}`, 30000,
        () => gsrtc.timetable({ from, to, date: ymd(), pageSize: '80' }));
      return json(res, 200, (Array.isArray(rows) ? rows : []).map((r) => ({
        plate: r.BusNo || '', route: r.RouteName || '', departure: r.ArrivalTime || '',
        running: /run|progress|track/i.test(String(r.BusRunningStatus || '')),
        tripId: r.TripId || null, arrivalTimeAtBoarding: r.ArrivalTimeAtBoarding || '',
      })));
    } catch {
      return json(res, 502, { error: 'upstream unavailable' });
    }
  }

  return json(res, 404, { error: 'not found' });
}

async function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  // Resolve then re-check the prefix — the standard guard against a path that escapes WEB_DIR.
  const filePath = path.normalize(path.join(WEB_DIR, rel));
  if (!filePath.startsWith(WEB_DIR)) return send(res, 403, 'forbidden');

  try {
    const data = await fsp.readFile(filePath);
    const type = TYPES[path.extname(filePath)] || 'application/octet-stream';
    // Beta: no-cache everywhere. Correctness while iterating matters far more than shaving
    // a round trip, and this app has none of v1's traffic to protect from re-fetching.
    return send(res, 200, data, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  } catch {
    return send(res, 404, 'not found');
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) return await api(req, res, url.pathname, url.searchParams);
    return await serveStatic(req, res, url.pathname);
  } catch (e) {
    send(res, 500, JSON.stringify({ error: 'internal error' }), { 'Content-Type': 'application/json' });
  }
});

server.listen(PORT, BIND, () => {
  console.log(`st-tracker v2 (beta) on http://${BIND}:${PORT}`);
});
