/**
 * ST Tracker server — serves the PWA and proxies the GSRTC tracking API.
 *
 * The upstream credentials stay here so the browser never holds them, and this is also where
 * the app gets the things a public deployment needs: caching, rate limiting, timeouts,
 * compression, security headers and a health check.
 *
 * Run:  node server/proxy.mjs
 * Env:  PORT, BIND, ALLOWED_ORIGINS, RATE_LIMIT_RPM, LOG_LEVEL, TRUST_PROXY
 *       (upstream credentials: see server/upstream.mjs)
 */

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import dns from 'node:dns';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

/*
 * The production host has no IPv6 route at all (no global IPv6 address on the interface), but
 * several external hosts we call — web.push.apple.com is the one that actually bit — advertise
 * both A and AAAA records. Node's dual-stack connector (Happy Eyeballs) races both families, and
 * against a host with no IPv6 route that race can surface as an outright AggregateError instead
 * of falling back to the IPv4 address that works fine (verified: `curl -4` succeeds instantly,
 * `curl -6` fails immediately with no route). Forcing IPv4 first and disabling the dual-stack
 * auto-select removes the dead branch entirely rather than hoping the race resolves correctly.
 */
dns.setDefaultResultOrder('ipv4first');
if (typeof net.setDefaultAutoSelectFamily === 'function') net.setDefaultAutoSelectFamily(false);

import { gsrtc, ymd, UpstreamError, config as upstreamConfig, call as upstreamCall, inAppStats, PRIORITY } from './upstream.mjs';
import {
  pnrDetails, vehicleByPnr, ticketHistory, tripVehicles, pnrPickupPoints,
  SoapError,
} from './gsrtc-soap.mjs';
import * as tracker from './tracker.mjs';
import * as push from './push.mjs';
import * as db from './db.mjs';
import * as geometry from './geometry.mjs';
import * as admin from './admin.mjs';
import * as uptime from './uptime.mjs';
import * as probe from './probe.mjs';
import * as watch from './watch.mjs';
import * as harvest from './harvest.mjs';
import * as geocode from './geocode.mjs';
import * as gazetteer from './gazetteer.mjs';
import * as conductors from './conductors.mjs';
import * as conductorGate from './conductor-gate.mjs';
import * as tokenProvider from './token-provider.mjs';
import { authBreaker } from './auth-breaker.mjs';
import { positionMeta, reconcilePositionMeta } from './position-meta.mjs';
import * as phoneProxy from './phone-proxy.mjs';
import * as etaModel from './eta-model.mjs';
import * as corridorPrewarmer from './corridor-prewarmer.mjs';
import * as loopLag from './loop-lag.mjs';
import { registerBuses, registerPlateTrip, resolveTripForPlate } from './plate-registry.mjs';
import { resolveStopsForTrip, resolveGeometryForTrip } from './trip-resolver.mjs';
import { adminLogin, adminPage } from './admin-page.mjs';

const gzip = promisify(zlib.gzip);
const brotli = (buf) => new Promise((resolve, reject) => {
  zlib.brotliCompress(buf, {
    params: {
      [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
    },
  }, (err, res) => (err ? reject(err) : resolve(res)));
});

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB_DIR = path.join(ROOT, 'web');
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

const PORT = Number(process.env.PORT || 8787);
const BIND = process.env.BIND || '0.0.0.0';
/**
 * Per-IP request ceiling. Set high on purpose: this exists to stop a runaway script, not to
 * ration real people. Indian mobile networks put large numbers of subscribers behind carrier
 * grade NAT, so one public IP can be a whole neighbourhood — a limit tuned for a single user
 * would lock out a rush-hour crowd sharing a Jio or Airtel exit. Cached responses cost this
 * server about 4ms and never reach the operator (see scripts/loadtest.mjs), so serving them
 * generously is cheap; the upstream is protected by the cache and the tracker's own budget,
 * not by this number.
 */
const RATE_LIMIT_RPM = Number(process.env.RATE_LIMIT_RPM || 600);
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const LOG_LEVEL = process.env.LOG_LEVEL || 'info';
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',').map((s) => s.trim()).filter(Boolean);
const STARTED = Date.now();

/* ------------------------------------------------------------------ logging */
const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };
function log(level, message, extra = {}) {
  if (LEVELS[level] > LEVELS[LOG_LEVEL]) return;
  const line = { t: new Date().toISOString(), level, msg: message, ...extra };
  (level === 'error' ? console.error : console.log)(JSON.stringify(line));
}

/* ------------------------------------------------------------------ cache */
const CACHE_MAX_ENTRIES = Number(process.env.CACHE_MAX_ENTRIES || 2000);

class TtlCache {
  constructor(max = CACHE_MAX_ENTRIES) { this.max = max; this.map = new Map(); }
  /** Returns { value, fresh } — a caller may still want an expired entry. */
  peek(key) {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    this.map.delete(key); this.map.set(key, hit);       // refresh LRU order
    return { value: hit.value, fresh: Date.now() <= hit.expires, expires: hit.expires };
  }
  get(key) {
    const hit = this.peek(key);
    if (!hit) return undefined;
    if (!hit.fresh) { this.map.delete(key); return undefined; }
    return hit.value;
  }
  set(key, value, ttlMs) {
    this.map.set(key, { value, expires: Date.now() + ttlMs });
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
  }
}
const cache = new TtlCache(CACHE_MAX_ENTRIES);
const pending = new Map();

/**
 * Runs `fn` at most once per key while in flight, and caches the result for `ttlMs`.
 *
 * `staleMs` opts into stale-while-revalidate: past the TTL but within the stale window the
 * cached copy is returned straight away and a refresh runs in the background. That is the
 * right trade for a timetable — a rider gets a ninety-second-old departure list instantly
 * instead of waiting three seconds for the operator to answer, and the list barely changes
 * within a day anyway. Never use it for live positions, where stale is the whole problem.
 */
async function cached(key, ttlMs, fn, { staleMs = 0 } = {}) {
  const entry = cache.peek(key);

  // `fetchedAt` is when the operator last actually answered for this key (expiry minus its TTL).
  // Callers that show a position need it: a cached copy is not "now", however quickly it was served.
  if (entry?.fresh) return { data: entry.value, hit: true, fetchedAt: entry.expires - ttlMs };

  if (entry && staleMs && Date.now() - entry.expires < staleMs) {
    if (!pending.has(key)) {
      const refresh = fn()
        .then((data) => { cache.set(key, data, ttlMs); return data; })
        .catch(() => entry.value)          // keep serving the old copy if the refresh fails
        .finally(() => pending.delete(key));
      pending.set(key, refresh);
    }
    return { data: entry.value, hit: true, stale: true, fetchedAt: entry.expires - ttlMs };
  }

  if (pending.has(key)) return { data: await pending.get(key), hit: true, fetchedAt: Date.now() };
  const promise = fn().then((data) => { cache.set(key, data, ttlMs); return data; })
    .finally(() => pending.delete(key));
  pending.set(key, promise);
  return { data: await promise, hit: false, fetchedAt: Date.now() };
}

/**
 * Resolves with `promise`, or rejects with a 504 once `ms` have passed. The work is not cancelled:
 * `cached()` keeps it in flight and banks the answer, so the rider's next poll finds it ready. This
 * only stops one slow upstream call from holding a rider's screen for the whole upstream budget.
 */
function withDeadline(promise, ms) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error('still waiting on the operator');
      err.status = 504;
      reject(err);
    }, ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}
const VEHICLE_DEADLINE_MS = Number(process.env.VEHICLE_DEADLINE_MS || 6000);

/* ------------------------------------------------------------------ rate limit */
const buckets = new Map();
setInterval(() => {
  const cutoff = Date.now() - 120000;
  for (const [ip, b] of buckets) if (b.at < cutoff) buckets.delete(ip);
}, 60000).unref();

function rateLimited(ip) {
  if (!RATE_LIMIT_RPM) return false;
  const now = Date.now();
  const b = buckets.get(ip) || { tokens: RATE_LIMIT_RPM, at: now };
  const refill = ((now - b.at) / 60000) * RATE_LIMIT_RPM;
  b.tokens = Math.min(RATE_LIMIT_RPM, b.tokens + refill);
  b.at = now;
  if (b.tokens < 1) { buckets.set(ip, b); return true; }
  b.tokens -= 1;
  buckets.set(ip, b);
  return false;
}

/**
 * The rider's own address, for rate limiting.
 *
 * `X-Real-IP` first, because that is the one nginx *sets* — a single value it overwrites on every
 * request, so a client cannot choose it. `X-Forwarded-For` is a list anyone may prepend to, and
 * taking its first entry is how a header under the caller's control becomes their rate-limit
 * identity; it stays as a fallback only for a deployment that sets it and nothing else.
 *
 * Behind Cloudflare this is only meaningful once nginx runs the realip module — see
 * `scripts/nginx-realip.sh`. Without it every rider arrives as the same proxy address and shares
 * one token bucket, which at enough traffic is an outage for everybody at once.
 */
const clientIp = (req) => {
  if (!TRUST_PROXY) return req.socket.remoteAddress || 'unknown';
  const real = String(req.headers['x-real-ip'] || '').trim();
  if (real) return real;
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket.remoteAddress || 'unknown';
};

/**
 * Who made a crowd report, for the per-hour limit and the 30-second undo.
 *
 * The app sends a random id it generated and keeps locally. That is the only thing here that
 * actually distinguishes one rider from another: the IP does not, because behind the proxy every
 * request arrives from the same address — which meant the first person to report a bus blocked
 * everyone else for an hour, and an undo could withdraw a stranger's report.
 *
 * It is forgeable, and that is acceptable: the per-hour rule is a guard against double-reporting,
 * not a security boundary, and the token bucket on the IP is what bounds abuse. The id is hashed
 * with the same salt as before, so nothing identifying is stored either way. Requests without one
 * (an older client still on the previous version) fall back to the IP.
 */
const reporterFor = (req, body) => db.reporterHash(
  idish(body?.reporter) ? `r:${idish(body.reporter)}` : clientIp(req),
);

/* ------------------------------------------------------------------ request body */
const MAX_BODY_BYTES = 8 * 1024;   // a push subscription is ~500 bytes; nothing here is big

/** Reads and parses a JSON body, refusing anything oversized rather than buffering it. */
function readJson(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const type = String(req.headers['content-type'] || '');
    if (!type.includes('application/json')) return reject(new BadRequest('expected application/json'));

    let size = 0;
    let rejected = false;
    const chunks = [];
    req.on('data', (chunk) => {
      if (rejected) return;
      size += chunk.length;
      if (size > limit) {
        rejected = true;
        req.pause();
        req.resume();
        reject(new PayloadTooLarge('body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (rejected) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(new BadRequest('invalid JSON'));
      }
    });
    req.on('error', () => {
      if (!rejected) reject(new BadRequest('read failed'));
    });
  });
}

/* ------------------------------------------------------------------ validation */
class BadRequest extends Error {
  constructor(message, status = 400, extra = null) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

class PayloadTooLarge extends BadRequest {
  constructor(message = 'body too large') { super(message, 413); }
}

/**
 * Guards the machine-to-machine endpoints (token push, phone proxy, owner alerts).
 *
 * These take the admin password in a header, so they need the same brute-force protection as the
 * dashboard login: repeated failures from one IP lock it out for a while, and a locked IP is
 * refused even with the right password so the lock cannot simply be ridden out. Failures answer
 * 401 (not 400) so they are visible as auth failures in the logs and dashboards.
 */
function requireAdmin(req) {
  const ip = clientIp(req);
  const blockedFor = admin.loginBlocked(ip);
  if (blockedFor) throw new BadRequest(`too many failed attempts, retry in ${blockedFor}s`, 429);
  const given = req.headers['x-admin-password']
    || req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!admin.checkBridgeSecret(given)) {
    admin.noteFailure(ip);
    log('warn', 'internal endpoint auth failed', { ip, path: String(req.url || '').split('?')[0] });
    throw new BadRequest('admin authentication required', 401);
  }
  admin.noteSuccess(ip);
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value || '');
  } catch {
    throw new BadRequest('malformed encoding');
  }
}

const PLATE_RE = /^[A-Z0-9][A-Z0-9-]{2,19}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function normalisePlateParam(v) {
  const clean = String(v || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const m = clean.match(/^(?:GJ)?(\d{1,2})([A-Z]{1,3})(\d{1,4})$/);
  if (m) {
    const rto = m[1].length === 1 ? '0' + m[1] : m[1];
    return `GJ-${rto}-${m[2]}-${m[3]}`;
  }
  return String(v || '').trim().toUpperCase().replace(/\s+/g, '');
}

function plateParam(value) {
  const decoded = safeDecode(value).trim();
  const plate = normalisePlateParam(decoded);
  if (!PLATE_RE.test(plate)) throw new BadRequest('invalid vehicle number');
  return plate;
}
function dateParam(value, fallback = ymd()) {
  if (!value) return fallback;
  if (!DATE_RE.test(value) || Number.isNaN(Date.parse(value))) throw new BadRequest('invalid date');
  return value;
}
function timeToMinutes(str) {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i.exec(String(str || '').trim());
  if (!m) return Number.MAX_SAFE_INTEGER;
  let h = +m[1];
  const meridiem = (m[3] || '').toUpperCase();
  if (meridiem) {
    h = (h % 12) + (meridiem === 'PM' ? 12 : 0);
  }
  return h * 60 + +m[2];
}
function busServiceKey(b) {
  const code = String(b.TripCode || '').trim();
  if (code) return `c:${code.toLowerCase()}`;
  const time = String(b.ArrivalTime || '').trim().toLowerCase();
  const route = String(b.RouteName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const stype = String(b.ServiceType || b.BusServiceType || '').trim().toLowerCase();
  return `s:${time}|${route}|${stype}`;
}
function intParam(value, { min, max, fallback }) {
  if (value == null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new BadRequest('invalid number');
  return n;
}
function idParam(value, name) {
  const v = String(value ?? '').trim();
  if (!/^\d{1,12}$/.test(v)) throw new BadRequest(`invalid ${name}`);
  return v;
}
function coordParam(value, name, limit) {
  if (value === null || value === undefined || String(value).trim() === '') {
    throw new BadRequest(`invalid ${name}`);
  }
  const n = Number(value);
  if (!Number.isFinite(n) || Math.abs(n) > limit) throw new BadRequest(`invalid ${name}`);
  return n;
}
/** A push endpoint is a URL the browser chose; accept only https and a sane length. */
function endpointParam(value) {
  const raw = String(value || '').trim();
  if (!raw || raw.length > 1024) throw new BadRequest('invalid endpoint');
  let url;
  try { url = new URL(raw); } catch { throw new BadRequest('invalid endpoint'); }
  if (url.protocol !== 'https:') throw new BadRequest('endpoint must be https');
  return raw;
}

/**
 * The owner's broadcast banner — the one operator-authored string every rider is shown.
 *
 * It was write-only until 2026-08-28: the dashboard saved it, said "Broadcast banner updated
 * successfully", and nothing ever read it back. Both halves of that were wrong — no client
 * fetched it, and the only route that served it sat behind the admin session, so the app could
 * not have read it even if it tried. It is now carried on /api/status, which the app already
 * polls for the health dot.
 */
const BANNER_MAX = 280;
const BANNER_TYPES = ['info', 'warn', 'alert', 'success', 'ok'];

function storedBanner() {
  const fallback = { enabled: false, message: '', type: 'info' };
  try {
    const raw = db.state.get('broadcast_banner');
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      enabled: Boolean(parsed.enabled),
      message: String(parsed.message || '').slice(0, BANNER_MAX),
      type: BANNER_TYPES.includes(parsed.type) ? parsed.type : 'info',
      updatedAt: Number(parsed.updatedAt) || 0,
    };
  } catch { return fallback; }
}

/** What rides along on /api/status: null unless there is really something to say. */
function readBanner() {
  const b = storedBanner();
  return b.enabled && b.message
    ? { message: b.message, type: b.type, updatedAt: b.updatedAt }
    : null;
}

/**
 * Soften a whole-system "down" to "limited" when the reservation-fed fallback is genuinely
 * carrying the app. Every probed tracking method is down because that API is now gated behind
 * app attestation, but schedules, routes and conductor lookups still answer — so a flat "down"
 * both overstates the outage and trains riders to ignore the dot. Only downgrade when the
 * harvester is on and has actually indexed a meaningful slice of the fleet. Mutates in place.
 */
function limitedOverall(snap) {
  const c = conductors.stats();
  // cachedConductors is the in-memory index, which empties on restart and takes a few minutes
  // to refill — long enough to flash a red "GSRTC is not responding" after every deploy even
  // though schedules and crew are answering. The persisted dispatch table survives the restart,
  // so read whichever is larger to keep the status honest the moment the process comes back.
  const dispatched = Math.max(c.cachedConductors || 0, db.liveDispatches.count());
  return uptime.limitedOverall(snap, { conductorsEnabled: c.enabled, dispatchedCount: dispatched });
}

function keyParam(value, name) {
  const raw = String(value || '').trim();
  if (!/^[A-Za-z0-9_\-]{8,256}$/.test(raw)) throw new BadRequest(`invalid ${name}`);
  return raw;
}

function textParam(value, name, max = 60) {
  const v = safeDecode(value ?? '').trim();
  if (!v || v.length > max) throw new BadRequest(`invalid ${name}`);
  return v;
}
function pnrParam(value) {
  let pnr = safeDecode(value || '').trim().toUpperCase().replace(/[\s\-]/g, '');
  if (/^\d{7,14}$/.test(pnr)) pnr = 'G' + pnr;
  else if (/^GJ\d{7,14}$/i.test(pnr)) pnr = 'G' + pnr.slice(2);
  if (!/^[A-Z0-9]{5,20}$/.test(pnr)) throw new BadRequest('invalid PNR number');
  return pnr;
}
function mobileParam(value) {
  const m = safeDecode(value || '').trim().replace(/\s+/g, '');
  if (!/^\d{10}$/.test(m)) throw new BadRequest('invalid mobile number');
  return m;
}

/* ------------------------------------------------------------------ fleet cache */
// The fleet/plate list barely changes day to day, and fetching it is a ~900KB upstream call, so
// cache it hard — a full day. Plate search reads this, and it must keep working even when the
// upstream is briefly unreachable.
const FLEET_TTL = 24 * 3600 * 1000;
const normPlate = (s) => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export function parsePlateComponents(raw) {
  if (!raw) return null;
  const clean = String(raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!clean) return null;

  const numMatch = clean.match(/(\d{1,4})$/);
  const num = numMatch ? numMatch[1] : '';
  const beforeNum = num ? clean.slice(0, -num.length) : clean;

  let rto = '';
  let series = '';

  const rtoMatch = beforeNum.match(/^(?:GJ)?(\d{1,2})(.*)$/);
  if (rtoMatch) {
    rto = rtoMatch[1].padStart(2, '0');
    series = rtoMatch[2];
  } else {
    series = beforeNum.replace(/^GJ/, '');
  }

  return { clean, rto, series, num };
}

export function scorePlateMatch(candidatePlate, rawQuery) {
  if (!candidatePlate || !rawQuery) return 0;
  const cClean = candidatePlate.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const qClean = rawQuery.toUpperCase().replace(/[^A-Z0-9]/g, '');

  if (cClean === qClean) return 1000;
  if (cClean.includes(qClean)) return 500;

  const q = parsePlateComponents(rawQuery);
  const c = parsePlateComponents(candidatePlate);
  if (!q || !c) return 0;

  let score = 0;

  // 1. Number match
  if (q.num && c.num) {
    if (c.num === q.num) {
      score += 400;
    } else if (c.num.endsWith(q.num)) {
      score += 150;
    } else {
      return 0;
    }
  }

  // 2. RTO match
  if (q.rto) {
    if (c.rto === q.rto) {
      score += 300;
    } else {
      return 0;
    }
  }

  // 3. Series match
  if (q.series) {
    if (c.series === q.series) {
      score += 200;
    } else if (c.series.startsWith(q.series)) {
      score += 150;
    } else if (c.series.includes(q.series)) {
      score += 80;
    } else {
      score -= 50;
    }
  } else if (!q.series && q.rto && q.num) {
    score += 100;
  }

  return Math.max(0, score);
}

async function fleet(date) {
  let rows = [];
  try {
    const { data } = await cached(`fleet:${date}`, FLEET_TTL, async () => {
      const r = await gsrtc.vehicleMaster(date);
      return Array.isArray(r) ? r : [];
    });
    if (Array.isArray(data) && data.length) rows = data;
  } catch {}

  if (!rows.length) {
    try {
      const all = db.liveDispatches.allPlates();
      if (all && all.length) {
        rows = all;
      }
    } catch {}
  }

  // Supplement with active_plate_trips so any buses known today are autocompletable
  try {
    const active = db.activePlateTrips.allPlates();
    if (active && active.length) {
      const existing = new Set(rows.map((r) => String(r.VehicleRegisteredNo || '').replace(/[^A-Z0-9]/gi, '')));
      for (const a of active) {
        const norm = String(a.VehicleRegisteredNo || '').replace(/[^A-Z0-9]/gi, '');
        if (norm && !existing.has(norm)) {
          existing.add(norm);
          rows.push(a);
        }
      }
    }
  } catch {}

  return rows;
}

/* ------------------------------------------------------------------ API routes */
const TTL = {
  vehicle: 20000,       // live position — the client refreshes every ~20s, and each upstream lookup is rationed
  trip: 30000,
  timetable: 30 * 60 * 1000, // 30 minutes — timetables don't change every minute
  stations: 24 * 3600 * 1000,
  nearby: 30 * 60 * 1000,
  serviceTypes: 24 * 3600 * 1000,
  pnr: 60000,
  ticket: 60000,
  conductor: 30 * 60 * 1000,
  depotDepartures: 5 * 60 * 1000,
};

// How long past the TTL a cached copy may still be served while it refreshes behind the
// scenes. Only for data whose staleness a rider would never notice.
const STALE = {
  // A bus position a minute old, served instantly, beats a fresh one after a thirty-second
  // wait — especially since the client polls again shortly and the map already animates
  // between fixes. Without this every caller queued behind a slow upstream call.
  vehicle: 60 * 1000,
  trip: 5 * 60 * 1000,
  timetable: 2 * 3600 * 1000,
  nearby: 2 * 3600 * 1000,
  stations: 48 * 3600 * 1000,
  serviceTypes: 48 * 3600 * 1000,
  depotDepartures: 15 * 60 * 1000,
};

/** endpoint -> last test push, so the test button cannot be used as a relay. */
const testCooldown = new Map();

/**
 * What both health endpoints report.
 *
 * `/health` and `/api/health` served two hand-kept copies of this object, and a copy drifts the
 * moment one of them is edited — adding the harvester counters reached only one of the two.
 */
const healthBody = () => ({
  status: 'ok',
  version: PKG.version,
  uptimeSeconds: Math.round((Date.now() - STARTED) / 1000),
  upstream: new URL(upstreamConfig.host).host,
  cacheEntries: cache.map.size,
  tracker: tracker.stats(),
  push: push.stats(),
  data: db.stats(),
  geometry: geometry.stats(),
  // Whether the observed timetable is still being built is an operational question, and it has
  // already stopped silently twice.
  harvest: harvest.stats(),
  geocode: geocode.stats(),
  conductors: conductors.stats(),
  phoneProxy: phoneProxy.getStatus(),
  // rejectedTokens > 0 for minutes while the phone keeps pushing = fingerprint block, not the bridge.
  tokenRejection: authBreaker.status(),
  prewarmer: corridorPrewarmer.getStatus(),
  // Time the single thread was held by synchronous work. Anything over a second here is a freeze
  // every rider felt, whatever else the endpoint reports.
  eventLoop: loopLag.stats(),
  // How the in-app position lookups have been answering; see upstream.mjs.
  inApp: inAppStats(),
});

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const DIVISION_CENTERS = [
  { name: 'Ahmedabad', lat: 23.02, lng: 72.57 },
  { name: 'Rajkot', lat: 22.30, lng: 70.80 },
  { name: 'Surat', lat: 21.17, lng: 72.83 },
  { name: 'Vadodara', lat: 22.30, lng: 73.19 },
  { name: 'Bhavnagar', lat: 21.76, lng: 72.15 },
  { name: 'Junagadh', lat: 21.52, lng: 70.46 },
  { name: 'Amreli', lat: 21.60, lng: 71.22 },
  { name: 'Jamnagar', lat: 22.47, lng: 70.06 },
  { name: 'Bhuj', lat: 23.25, lng: 69.67 },
  { name: 'Mehsana', lat: 23.60, lng: 72.40 },
  { name: 'Palanpur', lat: 24.17, lng: 72.43 },
  { name: 'Godhra', lat: 22.77, lng: 73.62 },
  { name: 'Nadiad', lat: 22.73, lng: 72.68 },
  { name: 'Bharuch', lat: 21.70, lng: 72.99 },
  { name: 'Valsad', lat: 20.61, lng: 72.93 },
  { name: 'Himmatnagar', lat: 23.60, lng: 73.00 },
];


const vehiclePollHistory = new Map(); // `${ip}:${plate}` -> { count, firstAt, lastAt }
setInterval(() => {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [key, record] of vehiclePollHistory) {
    if (record.lastAt < cutoff) vehiclePollHistory.delete(key);
  }
}, 5 * 60 * 1000).unref();

function detectImageExt(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

const routes = {
  'GET /health': async () => ({ body: healthBody(), ttl: 0 }),

  'GET /api/health': async () => ({ body: healthBody(), ttl: 0 }),

  /**
   * Live status for one plate, plus everything the tracker has already observed about it.
   * `track` is what lets a client show speed and movement on the very first render instead
   * of waiting out two of its own polls.
   */
  'GET /api/vehicle': async (segments, query, _body, req) => {
    let plate = plateParam(segments[0]);
    let tripId = query.get('tripId') || '';
    let start = query.get('start') || '';
    if (/^\d{3,4}$/.test(plate)) {
      const matched = db.activePlateTrips.get(plate, 36 * 3600 * 1000) ||
                      db.liveDispatches.get(plate) ||
                      db.activePlateTrips.getLatest(plate);
      if (matched?.busNo || matched?.plateFormatted || matched?.plate) {
        plate = normalisePlateParam(matched.busNo || matched.plateFormatted || matched.plate);
        if (!tripId && matched.tripId) {
          tripId = matched.tripId;
          start = matched.start || start;
        }
      }
    }
    const date = dateParam(query.get('date'));
    const focused = query.get('focus') === '1';
    const today = date === ymd();
    const ip = req ? clientIp(req) : '';

    if (!tripId) {
      const preResolved = resolveTripForPlate(plate, date);
      if (preResolved?.tripId) {
        tripId = preResolved.tripId;
        start = preResolved.start || start;
      }
    }

    let allowWatch = true;
    if (ip && plate && today) {
      const key = `${ip}:${plate}`;
      const now = Date.now();
      let record = vehiclePollHistory.get(key);
      if (!record || now - record.lastAt > 3 * 60 * 1000) {
        // More than 3 minutes gap: fresh tracking session
        record = { count: 1, firstAt: now, lastAt: now };
      } else {
        record.count++;
        record.lastAt = now;
      }
      vehiclePollHistory.set(key, record);

      // If this IP has polled the exact same plate continuously > 180 times (~60 mins) without a break:
      // Stop registering watch interest to allow server tracker to evict the plate from upstream polling.
      if (record.count > 180) {
        allowWatch = false;
      }

      // If this IP has polled > 360 times continuously (2 hours without pause — zombie territory):
      // Throttle upstream request and serve only from memory/cache or return 429
      if (record.count > 360) {
        const tracked = tracker.get(plate);
        if (tracked?.row) {
          return { body: { vehicle: tracked.row, track: await trackPayload(tracked), meta: reconcilePositionMeta(positionMeta(tracked.updatedAt, 'tracker', true), tracked.row) }, ttl: 30 };
        }
        throw new BadRequest('Tracking paused due to continuous polling. Please refresh.', 429);
      }
    }

    if (tripId) {
      registerPlateTrip(plate, { tripId, start });
    }

    // Only today's buses are worth tracking continuously; a past date never changes.
    if (today && allowWatch) tracker.watch(plate, { focused, tripId, start });

    const tracked = today ? tracker.get(plate) : null;
    if (tracked?.row && Date.now() - tracked.updatedAt < TTL.vehicle) {
      return {
        body: {
          vehicle: tracked.row,
          track: await trackPayload(tracked),
          meta: reconcilePositionMeta(positionMeta(tracked.updatedAt, 'tracker'), tracked.row),
        },
        ttl: 5,
      };
    }

    // What the client is told about how much to trust this position. It used to be silent: an old
    // cached copy, the tracker's last snapshot, a depot-derived guess and a dispatch record with no
    // GPS all came back looking exactly like a live fix, and the app stamped them "now".
    let meta = positionMeta(null, 'fallback');

    let row = null;
    try {
      const cacheKey = `veh:${plate}:${date}${tripId ? `:${tripId}` : ''}`;
      const { data, fetchedAt, stale } = await withDeadline(
        cached(cacheKey, TTL.vehicle,
          () => gsrtc.vehicleStatus(plate, date, { tripId, start }), { staleMs: STALE.vehicle }),
        VEHICLE_DEADLINE_MS);
      row = Array.isArray(data) ? data[0] || null : null;
      meta = positionMeta(fetchedAt, stale ? 'cache' : 'live', stale);
    } catch (err) {
      if (tracked?.row) {
        row = { ...tracked.row, isStale: true };
        meta = reconcilePositionMeta(positionMeta(tracked.updatedAt, 'tracker', true), row);
      } else {
        // Cold lookup fallback: check if we know this plate's home depot or past stations
        // Skipped when the lookup itself got no answer in time: a depot board is another full
        // upstream round trip (it measures ten seconds and more), and stacking it behind a slow
        // answer is how one bus took half a minute to respond.
        const depotCandidates = (err.status === 504 || err.status === 429) ? [] : db.activePlateTrips.findDepotsForPlate(plate);
        for (const depotName of depotCandidates.slice(0, 3)) {
          if (row) break;
          const stns = db.stations.search(depotName, 5);
          const depotStn = stns.find((s) => /depot|bus station|stand/i.test(s.name)) || stns[0];
          if (depotStn?.id) {
            try {
              const res = await cached(`depot:${depotStn.id}:${date}:1:50`, TTL.depotDepartures,
                () => gsrtc.depotBuses({ depotId: String(depotStn.id), date, pageSize: 50 }),
                { staleMs: STALE.depotDepartures });
              const buses = Array.isArray(res.data) ? res.data : [];
              if (buses.length) registerBuses(buses);
              // Retry resolving trip now that depot departures are banked
              const resolved = resolveTripForPlate(plate, date);
              if (resolved?.tripId) {
                const retryData = await cached(`veh:${plate}:${date}:${resolved.tripId}`, TTL.vehicle,
                  () => gsrtc.vehicleStatus(plate, date, { tripId: resolved.tripId, start: resolved.start }));
                row = Array.isArray(retryData.data) ? retryData.data[0] || null : null;
                if (row) meta = positionMeta(retryData.fetchedAt, 'live');
              }
            } catch {}
          }
        }

        if (!row) {
          const dispatch = conductors.lookupDispatch(plate);
          if (dispatch) {
            row = {
              VehicleNo: dispatch.plateFormatted || plate,
              Status: 'Running (Dispatch Tracked)',
              RouteName: `${dispatch.startPlace || 'Origin'} to ${dispatch.endPlace || 'Destination'}`,
              DepartureDateTime: dispatch.actualdate || '',
              LastBusStation: dispatch.startPlace || '',
              NextLocation: dispatch.endPlace || '',
              DepotName: dispatch.depot || '',
              DivisionName: dispatch.division || '',
              ServiceType: dispatch.serviceClass || '',
              hasConductor: Boolean(dispatch.conductorMobile),
              TripCode: dispatch.tripCode || '',
              isDispatchFallback: true,
              gpsPaused: true,
            };
          } else {
            const idle = db.activePlateTrips.findLastKnownStatus(plate);
            if (idle) {
              row = idle;
            } else if (err.status === 404 || /not running/i.test(err.message)) {
              row = null;
            } else {
              row = {
                VehicleNo: plate,
                Status: 'Scheduled',
                gpsPaused: true,
                isOutage: true,
              };
            }
          }
        }
      }
    }
    // The row is the ground truth on whether this is a real GPS fix, whatever path produced it
    // (gsrtc.vehicleStatus's own dispatch/depot fallbacks return successfully, not as an error, so
    // the fetch above can look "live" even when the row it handed back has no coordinates at all).
    meta = reconcilePositionMeta(meta, row);
    return { body: { vehicle: row, track: tracked ? await trackPayload(tracked) : null, meta }, ttl: 5 };
  },

  /**
   * Every bus running between two stations, positioned — the data behind the route map.
   * Registers each one with the tracker, so the second call is served from memory and the
   * map animates properly instead of jumping.
   */
  /** The VAPID public key, so the browser can subscribe. Public by design. */
  'GET /api/push/key': async () => ({
    body: { key: push.publicKey(), enabled: push.enabled },
    ttl: 3600,
  }),

  /** What people are saying about this bus, and how it usually runs. */
  /**
   * Whether the operator's system is answering, for the dot on the home screen.
   *
   * Public on purpose: when the backend is down the app looks broken, and riders blame the app
   * rather than the system it depends on. Being able to say "GSRTC is not responding" is the
   * difference between a bug report and an explanation. Short TTL — a status page that is a
   * minute stale is worse than none, because it is confidently wrong.
   */
  'GET /api/status': async () => {
    // Kick a fresh cycle, but answer from what is already known. Someone opening
    // this panel is the one moment the answer must be current — and also the worst moment to
    // make them wait on a backend that may be the very thing not responding.
    probe.refreshNow();
    const snap = uptime.snapshot();
    // GSRTC's live-tracking API sits behind app attestation since 2026-09-19, so every probed
    // method reads down while schedules and conductor details still flow through the reservation
    // harvester. When that fallback is genuinely alive, report "limited" rather than a flat
    // "down" that overstates it; see limitedOverall().
    limitedOverall(snap);
    // The owner's broadcast rides along here rather than on an endpoint of its own: the app
    // already polls this every 60s for the health dot, so a banner costs no extra request and
    // appears within a minute of being saved. It travels only when switched on and non-empty,
    // so the common case adds nothing to the payload.
    return { body: { ...snap, banner: readBanner() }, ttl: 15 };
  },

  'GET /api/reports': async (segments, query) => {
    const plate = plateParam(segments[0]);
    // `standingInFor` is the reverse link: this bus covering someone else's trip. It travels
    // with the same payload so the client never has to ask a second question to know it.
    // `usually` answers a different question from the live reports: not "how full is this bus
    // now" but "how full is this service at this hour, normally" — which is what someone
    // choosing between the 08:00 and the 08:40 actually needs.
    const route = String(query.get('route') || '').trim().slice(0, 120);
    return {
      body: {
        ...db.reports.recentFor(plate),
        standingInFor: db.reports.replacementFor(plate),
        usually: route ? db.crowdingFor(route, istHour()) : null,
      },
      ttl: 20,
    };
  },

  /**
   * The road line through a trip's stops, so the map can draw the route the bus actually
   * takes. Answers `{ line: null }` rather than failing when geometry is unavailable — the
   * client falls back to straight lines.
   */
  'GET /api/geometry': async (_segments, query) => {
    const rawTripId = String(query.get('tripId') || '').trim();
    const tripId = /^\d{1,12}$/.test(rawTripId) ? rawTripId : '';
    const tripCode = String(query.get('tripCode') || (!tripId && rawTripId ? rawTripId : '')).trim();
    const status = String(intParam(query.get('status'), { min: 0, max: 9, fallback: 1 }));
    const start = String(query.get('start') || '').slice(0, 40);
    const plate = query.get('plate') ? plateParam(query.get('plate')) : '';
    const route = String(query.get('route') || '').trim().slice(0, 120);

    const cacheKey = `geom:${tripCode || tripId || plate || route}:${status}:${start}`;
    let line = null;
    try {
      const res = await cached(cacheKey, 86400, async () => {
        const geom = await resolveGeometryForTrip({ tripId, tripCode, plate, route, start, status });
        if (geom?.line) return geom.line;

        if (tripId) {
          try {
            const legacyRes = await gsrtc.tripDetails({ tripId, status, start });
            const data = Array.isArray(legacyRes?.data) ? legacyRes.data : [];
            const points = data.map((r) => [parseFloat(r.LocationLat), parseFloat(r.LocationLong)]);
            return await geometry.forStops(points);
          } catch {}
        }
        return null;
      });
      line = res.data || null;
    } catch {
      line = null;
    }

    // Road shape does not change; let the browser keep it for a day.
    return { body: { line }, ttl: line ? 86400 : 60 };
  },

  'GET /api/geometry/eta': async (_segments, query) => {
    const fromLat = parseFloat(query.get('fromLat') || query.get('fLat'));
    const fromLng = parseFloat(query.get('fromLng') || query.get('fLng'));
    const toLat = parseFloat(query.get('toLat') || query.get('tLat'));
    const toLng = parseFloat(query.get('toLng') || query.get('tLng'));

    if (!Number.isFinite(fromLat) || !Number.isFinite(fromLng) || !Number.isFinite(toLat) || !Number.isFinite(toLng)) {
      throw new BadRequest('valid fromLat, fromLng, toLat, toLng required');
    }

    const eta = await geometry.routeEta(fromLat, fromLng, toLat, toLng);
    return { body: eta || { error: 'routing unavailable' }, ttl: eta ? 300 : 0 };
  },

  /** When this service typically reaches a stop, from what we have actually observed. */
  'GET /api/reputation': async (_segments, query) => {
    const route = textParam(query.get('route'), 'route', 120);
    // Without a stop, answer for the whole route in one call — a trip has twenty stops and
    // twenty round trips to render a timeline would be absurd.
    // Which service, as its scheduled departure. A route pools every bus on it, and the median
    // of services fifteen hours apart is a time none of them keeps.
    const schedMin = clockToMinutes(query.get('start') || '');
    if (!query.get('stop')) {
      return { body: { route, stops: db.arrivals.reputationForRoute(route, schedMin) }, ttl: 600 };
    }
    const stop = textParam(query.get('stop'), 'stop', 80);
    return { body: db.arrivals.reputation(route, stop, schedMin) || { samples: 0 }, ttl: 600 };
  },

  /**
   * What riders have said about a page full of buses.
   *
   * Crowd reports were only ever visible once you had already chosen a bus and opened it. The
   * choosing is where they matter: a rider scanning departures wants to know that the 08:10 is
   * packed and the 08:25 has seats *before* picking one.
   */
  /**
   * Bus stands inside the map's viewport.
   *
   * Answered entirely from our own gazetteer, which fills itself from trip responses the app is
   * already making — so drawing every stand on every map costs the operator nothing at all.
   */
  'GET /api/stops': async (_segments, query) => {
    // By id, for "where is this station" — the autocomplete knows names and ids but carries no
    // coordinates, and there is no upstream call that resolves one by id.
    const ids = String(query.get('ids') || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (ids.length) return { body: db.stations.positions(ids), ttl: 3600 };

    let south = parseFloat(query.get('south'));
    let north = parseFloat(query.get('north'));
    let west = parseFloat(query.get('west'));
    let east = parseFloat(query.get('east'));

    if (!Number.isFinite(south) || !Number.isFinite(north) || !Number.isFinite(west) || !Number.isFinite(east)) {
      throw new BadRequest('south, west, north and east are required');
    }

    south = Math.max(-90, Math.min(90, south));
    north = Math.max(-90, Math.min(90, north));
    if (north < south) {
      const temp = south; south = north; north = temp;
    }

    const wrapLng = (l) => (((l + 180) % 360 + 360) % 360) - 180;
    if (Math.abs(east - west) >= 360) {
      west = -180;
      east = 180;
    } else {
      west = wrapLng(west);
      east = wrapLng(east);
    }

    // An hour: a bus stand does not move, and the only thing that changes is us learning a new
    // one. The client re-asks whenever the map is panned anyway.
    return { body: db.stations.inBox({ south, west, north, east }), ttl: 3600 };
  },

  'GET /api/crowd': async (_segments, query) => {
    const plates = String(query.get('plates') || '')
      .split(',').map((p) => p.trim().toUpperCase()).filter(Boolean)
      .filter((p) => PLATE_RE.test(p))
      .slice(0, 120);
    if (!plates.length) return { body: {}, ttl: 30 };
    // Short TTL on purpose: this is the one endpoint whose whole value is being current, and it
    // is answered from our own database, so it costs the operator nothing.
    return { body: db.reports.summaryFor(plates), ttl: 30 };
  },

  'GET /api/live': async (_segments, query) => {
    const from = idParam(query.get('from'), 'from');
    const to = idParam(query.get('to'), 'to');
    const date = dateParam(query.get('date'));
    const limit = intParam(query.get('limit'), { min: 1, max: 40, fallback: 25 });

    let data;
    try {
      const res = await cached(`tt:${from}:${to}:${date}:0:1:80`, TTL.timetable,
        () => gsrtc.timetable({ from, to, date, type: '0', page: 1, pageSize: 80 }),
        { staleMs: STALE.timetable });
      data = res.data;
    } catch {
      const stored = db.timetableSearches.findLatest(from, to);
      data = stored?.rows || [];
    }
    if (!Array.isArray(data) || !data.length) {
      const stored = db.timetableSearches.findLatest(from, to);
      data = stored?.rows || [];
    }

    const services = (Array.isArray(data) ? data : [])
      .filter((row) => /run|progress|depart|track/i.test(String(row.BusRunningStatus || '')))
      .filter((row) => row.BusNo)
      .slice(0, limit);

    registerBuses(services);

    tracker.watch(services.map((row) => ({
      plate: row.BusNo,
      tripId: row.TripId,
      start: row.ArrivalTimeAtBoarding,
      route: row.RouteName,
    })));

    // Anything the tracker has not reached yet is fetched once, within a small budget, so a
    // cold map still shows buses rather than an empty rectangle.
    const missing = services.filter((row) => !tracker.get(row.BusNo)).slice(0, 3);
    const fetchBudgetMs = 8000;
    await Promise.race([
      Promise.allSettled(missing.map(async (row) => {
        const key = `veh:${String(row.BusNo).toUpperCase()}:${date}:${row.TripId || ''}`;
        await cached(key, TTL.vehicle, () => gsrtc.vehicleStatus(row.BusNo, date, {
          tripId: row.TripId,
          start: row.ArrivalTimeAtBoarding,
          priority: PRIORITY.background,
        }));
      })),
      new Promise((r) => setTimeout(r, fetchBudgetMs)),
    ]);

    const buses = services.map((row) => {
      const tracked = tracker.get(row.BusNo);
      const keyWithTrip = `veh:${String(row.BusNo).toUpperCase()}:${date}:${row.TripId || ''}`;
      const keyBare = `veh:${String(row.BusNo).toUpperCase()}:${date}`;
      const fallback = !tracked ? ((cache.get(keyWithTrip) || cache.get(keyBare)) || [])[0] : null;
      const rawLat = tracked?.lat ?? fallback?.Latitude;
      const rawLng = tracked?.lng ?? fallback?.Longitude;
      const norm = tracker.normalizeGpsCoordinate(rawLat, rawLng);
      if (!norm) return null;
      const { lat, lng } = norm;
      return {
        plate: row.BusNo,
        tripId: row.TripId,
        route: row.RouteName,
        routeGu: row.RouteNameGuj,
        serviceType: row.ServiceType || row.BusServiceType,
        arrivalTime: row.ArrivalTime,
        startTime: row.ArrivalTimeAtBoarding,
        nextStop: (tracked?.row || fallback)?.NextLocation || '',
        lat,
        lng,
        speedKmh: tracked?.speedKmh ?? null,
        movement: tracked?.movement ?? 'unknown',
        heading: tracked?.heading ?? null,
        updatedAt: tracked?.updatedAt ?? Date.now(),
      };
    }).filter(Boolean);

    return { body: { buses, running: services.length, tracker: tracker.stats() }, ttl: 5 };
  },

  /**
   * The published rating, or nothing.
   *
   * Answers null below the sample threshold rather than a default, because this figure is
   * marked up as schema.org AggregateRating — publishing a 5.0 off one rating is what earns a
   * manual action, not better placement.
   */
  'GET /api/ratings': async () => ({ body: db.feedback.summary() || { count: 0, average: null }, ttl: 300 }),

  /**
   * The sponsor banner to show on a screen, or the house "advertise here" fallback.
   *
   * A short TTL, not none: the banner does not need to be fresh to the second, and caching it
   * keeps a screen change from being an upstream-free request that still costs a DB pick. The
   * impression is not counted here — a served-but-unseen banner (prefetch, a screen the rider
   * skipped past) is not an impression. The client beacons one when it actually paints it.
   */
  'GET /api/sponsor': async (_segments, query) => {
    const screen = String(query.get('screen') || 'all').slice(0, 20);
    const s = db.sponsors.pick(screen);
    if (s) return { body: { id: s.id, name: s.name, image: `/si/${s.id}`, click: `/s/${s.id}` }, ttl: 30 };
    const contact = db.sponsors.contact();
    return { body: contact.url ? { house: true, url: contact.url, label: contact.label } : {}, ttl: 60 };
  },

  'GET /api/stations': async (segments, query) => {
    const raw = segments[0]
      ? safeDecode(segments[0]).trim()
      : (query?.get('q') ? query.get('q').trim() : '');
    if (!raw) return { body: [], ttl: 60 };
    const name = textParam(raw, 'station name');
    const q = name.toLowerCase();

    // 1. Search our local DB immediately — covers all 18,912 seeded stations, instant.
    const dbRows = db.stations.search(q, 50);

    // 2. Zero-Leak Protection: If local DB already returns matches, answer immediately
    // without hitting GSRTC upstream. Only query upstream as a fallback if local DB has 0 matches.
    let upstreamRows = [];
    if (dbRows.length === 0) {
      try {
        const { data } = await cached(`sta:${q}`, TTL.stations,
          () => gsrtc.stations(name), { staleMs: STALE.stations });
        upstreamRows = Array.isArray(data) ? data : [];
        // Learn anything new the upstream taught us
        learnStations(upstreamRows.map((r) =>
          [r.StationId, r.StationName, r.StationNameGuj, r.Center_Lat, r.Center_Lon]));
      } catch { /* upstream unavailable — DB results are still returned */ }
    }

    // 3. Deduplicate by StationId.
    // Pick canonical/shortest name for each StationId; keep DB coordinates if upstream lacks them.
    const byId = new Map();

    const parseCoord = (v) => {
      const n = parseFloat(v);
      return Number.isFinite(n) && n !== 0 ? n : null;
    };

    const mergeStation = (id, stName, nameGu, cityName, lat, lng, isAlias = false) => {
      if (!id || !stName) return;
      const key = String(id).trim();
      const cleanLat = parseCoord(lat);
      const cleanLng = parseCoord(lng);

      if (!byId.has(key)) {
        byId.set(key, {
          StationId: key,
          StationName: stName,
          StationNameGuj: nameGu || '',
          CityName: cityName || '',
          lat: cleanLat,
          lng: cleanLng,
          Latitude: cleanLat ? String(cleanLat) : null,
          Longitude: cleanLng ? String(cleanLng) : null,
          isAlias,
        });
        return;
      }

      const existing = byId.get(key);

      // Backfill missing coordinates
      if ((!existing.lat || !existing.lng) && cleanLat && cleanLng) {
        existing.lat = cleanLat;
        existing.lng = cleanLng;
        existing.Latitude = String(cleanLat);
        existing.Longitude = String(cleanLng);
      }

      // If existing is an alias and incoming is primary, or incoming name is shorter and matches query, prefer it
      const existingLower = existing.StationName.toLowerCase();
      const newLower = stName.toLowerCase();
      const existingPrefix = existingLower.startsWith(q);
      const newPrefix = newLower.startsWith(q);

      const shouldPreferNewName =
        (!isAlias && existing.isAlias) ||
        (newPrefix && !existingPrefix) ||
        (newPrefix === existingPrefix && stName.length < existing.StationName.length);

      if (shouldPreferNewName) {
        existing.StationName = stName;
        if (nameGu) existing.StationNameGuj = nameGu;
        if (cityName) existing.CityName = cityName;
        existing.isAlias = isAlias;
      }
    };

    // Merge upstream rows first
    for (const r of upstreamRows) {
      const id = r.StationId;
      const stName = String(r.StationName || '').trim();
      const lat = r.Center_Lat || r.Latitude;
      const lng = r.Center_Lon || r.Longitude;
      mergeStation(id, stName, r.StationNameGuj, r.CityName, lat, lng, false);
    }

    // Merge DB rows (which have canonical names and reliable coordinates)
    for (const r of dbRows) {
      const id = r.id;
      const stName = String(r.name || '').trim();
      mergeStation(id, stName, r.nameGu, r.cityName, r.lat, r.lng, Boolean(r.isAlias));
    }

    // Backfill any remaining null coords from db.stations.positions
    const missingCoordIds = [];
    for (const [id, s] of byId) {
      if (!s.lat || !s.lng) missingCoordIds.push(id);
    }
    if (missingCoordIds.length > 0) {
      try {
        const positions = db.stations.positions(missingCoordIds);
        for (const pos of positions) {
          const s = byId.get(String(pos.id));
          if (s && pos.lat && pos.lng) {
            s.lat = pos.lat;
            s.lng = pos.lng;
            s.Latitude = String(pos.lat);
            s.Longitude = String(pos.lng);
          }
        }
      } catch {}
    }

    const results = Array.from(byId.values()).slice(0, 25).map((s) => ({
      StationId: s.StationId,
      StationName: s.StationName,
      StationNameGuj: s.StationNameGuj,
      CityName: s.CityName,
      lat: s.lat,
      lng: s.lng,
      Latitude: s.Latitude,
      Longitude: s.Longitude,
    }));

    return { body: results, ttl: 3600 };
  },


  'GET /api/plates': async (_segments, query) => {
    const rawQ = query.get('q') || '';
    const q = normPlate(rawQ);
    if (q.length < 2) return { body: [], ttl: 60 };
    const rows = await fleet(ymd());
    const scored = [];
    for (const row of rows) {
      if (!row.VehicleRegisteredNo) continue;
      const score = scorePlateMatch(row.VehicleRegisteredNo, rawQ);
      if (score > 0) {
        scored.push({
          score,
          plate: row.VehicleRegisteredNo,
          depot: row.DepotName,
          division: row.DivisionName,
        });
      }
    }
    scored.sort((a, b) => b.score - a.score || a.plate.localeCompare(b.plate));
    return { body: scored.slice(0, 15).map(({ plate, depot, division }) => ({ plate, depot, division })), ttl: 300 };
  },

  'GET /api/fleet': async (_segments, query) => {
    const date = dateParam(query.get('date'));
    return { body: await fleet(date), ttl: 3600 };
  },

  'GET /api/servicetypes': async () => {
    const FALLBACK_SERVICE_TYPES = [
      { ServiceTypeID: '0', ServiceTypeName: 'All' },
      { ServiceTypeID: '1', ServiceTypeName: 'Gurjar Nagari' },
      { ServiceTypeID: '2', ServiceTypeName: 'Volvo 2x2' },
      { ServiceTypeID: '3', ServiceTypeName: 'Express' },
      { ServiceTypeID: '4', ServiceTypeName: 'Ordinary' },
      { ServiceTypeID: '5', ServiceTypeName: 'Deluxe' },
      { ServiceTypeID: '6', ServiceTypeName: 'Sleeper' },
      { ServiceTypeID: '7', ServiceTypeName: 'AC Sleeper' },
      { ServiceTypeID: '8', ServiceTypeName: 'Intercity' },
    ];
    let data;
    try {
      const res = await cached('svc', TTL.serviceTypes, () => gsrtc.serviceTypes(),
        { staleMs: STALE.serviceTypes });
      data = res.data;
    } catch {
      data = FALLBACK_SERVICE_TYPES;
    }
    if (!Array.isArray(data) || data.length === 0) data = FALLBACK_SERVICE_TYPES;
    return { body: data, ttl: 3600 };
  },

  'GET /api/nearby': async (_segments, query, _body, req) => {
    const lat = coordParam(query.get('lat'), 'lat', 90);
    const lng = coordParam(query.get('lng'), 'lng', 180);
    if (lat === 0 && lng === 0) throw new BadRequest('invalid lat');
    // Rounded to ~1.1km (2 decimal places), not ~111m (3): the result set for "what's nearby"
    // barely changes between two riders a street apart, but at 3 decimals nearly every request
    // landed a fresh cache key and hit a flaky upstream method with no stale fallback to lean
    // on — that upstream call was failing with 502 more than any other endpoint in the logs.
    // Coarse coordinates (~1.1km grid) protect rider privacy and maximize upstream cache hits
    const coarseLat = Number(lat.toFixed(2));
    const coarseLng = Number(lng.toFixed(2));
    const key = `near:${coarseLat}:${coarseLng}`;
    let data;
    try {
      const res = await cached(key, TTL.nearby, () => gsrtc.nearbyStations(coarseLat, coarseLng),
        { staleMs: STALE.nearby });
      data = res.data;
    } catch {
      data = db.stations.nearest(lat, lng, 10);
    }
    if (!Array.isArray(data) || data.length === 0) {
      data = db.stations.nearest(lat, lng, 10);
    }
    learnStations((data || []).map((r) =>
      [r.StationId, r.StationName, r.StationNameGuj, r.Center_Lat, r.Center_Lon]));

    if (req) {
      db.userLocations.record({
        lat,
        lng,
        accuracy: 0,
        source: 'nearby',
        city: data?.[0]?.StationName || '',
        ip: clientIp(req),
      });
    }

    return { body: data, ttl: 120 };
  },

  /**
   * Live Bus Radar: All moving buses within radiusKm of GPS coordinates.
   */
  'GET /api/nearby/buses': async (_segments, query) => {
    const lat = coordParam(query.get('lat'), 'lat', 90);
    const lng = coordParam(query.get('lng'), 'lng', 180);
    if (lat === 0 && lng === 0) throw new BadRequest('invalid lat');
    const radiusKm = Math.min(50, Math.max(1, Number(query.get('radius')) || 25));

    try {
      const candidatePlates = new Set();
      // Plates a depot board says are on the road right now; the only ones worth a live lookup.
      const runningPlates = new Set();

      // 1. Gather active running plates from nearby depots
      try {
        const depotKey = `near_depots:${lat.toFixed(2)}:${lng.toFixed(2)}`;
        const { data: stations } = await cached(depotKey, 300_000, () =>
          gsrtc.nearbyStations(Number(lat.toFixed(2)), Number(lng.toFixed(2))));

        if (Array.isArray(stations) && stations.length) {
          const topDepots = stations.slice(0, 4);
          await Promise.all(topDepots.map(async (s) => {
            try {
              const { data: depotBuses } = await cached(`depot_buses:${s.StationId}`, 90_000,
                () => gsrtc.depotBuses({ depotId: s.StationId }));
              if (Array.isArray(depotBuses)) {
                for (const b of depotBuses) {
                  const plate = b.BusNo;
                  if (plate && plate !== '0' && plate !== 'N/A') {
                    const norm = plate.toUpperCase().replace(/\s+/g, '').replace(/-{2,}/g, '-');
                    candidatePlates.add(norm);
                    if (/run|progress|depart|track/i.test(String(b.BusRunningStatus || ''))) runningPlates.add(norm);
                  }
                }
              }
            } catch {}
          }));
        }
      } catch {}

      // 2. Identify nearby divisions and supplement with vehicle master
      const nearbyDivisions = new Set(
        DIVISION_CENTERS
          .filter((d) => haversineKm(lat, lng, d.lat, d.lng) <= 120)
          .map((d) => d.name.toLowerCase()),
      );
      if (!nearbyDivisions.size) {
        let closest = DIVISION_CENTERS[0];
        let minD = Infinity;
        for (const d of DIVISION_CENTERS) {
          const dist = haversineKm(lat, lng, d.lat, d.lng);
          if (dist < minD) { minD = dist; closest = d; }
        }
        nearbyDivisions.add(closest.name.toLowerCase());
      }

      // Retrieve vehicle master or fallback fleet dispatches (cached 1hr)
      const master = await fleet(ymd());
      if (Array.isArray(master)) {
        for (const row of master) {
          const div = String(row?.DivisionName || '').toLowerCase().trim();
          const plate = row?.VehicleRegisteredNo;
          if (plate && (nearbyDivisions.has(div) || nearbyDivisions.size === 0)) {
            candidatePlates.add(plate.toUpperCase().replace(/\s+/g, '').replace(/-{2,}/g, '-'));
            if (candidatePlates.size >= 90) break;
          }
        }
      }

      // 3. Check statuses in parallel & calculate real speed
      let plates = Array.from(candidatePlates).slice(0, 75);
      const results = [];
      const now = Date.now();

      // Every live lookup spends a Google Play Integrity token and only a handful a minute are
      // allowed, so this screen first uses positions the server already holds (buses riders or alerts
      // are tracking) and spends at most a few lookups on depot-confirmed running buses. It used to
      // ask for all 75 candidates, which used the whole allowance for everyone on every request.
      let lookupsLeft = 3;
      // Positions already banked for this area (any bus a rider or alert has tracked in the last ten
      // minutes), keyed by plate. They carry their real age, and are never re-stamped as "now".
      const dLat = radiusKm / 111;
      const dLng = radiusKm / (111 * Math.max(0.2, Math.cos(lat * Math.PI / 180)));
      const banked = new Map(db.busPositions.latestNear({
        south: lat - dLat, north: lat + dLat, west: lng - dLng, east: lng + dLng,
      }).map((r) => [r.plate, r]));
      // Known positions go first so the 75-plate cap can never push them out.
      plates = [...banked.keys(), ...plates.filter((pl) => !banked.has(pl))].slice(0, 75);

      const liveItemFor = async (plate) => {
        const t = tracker.get(plate);
        if (t?.row && Number.isFinite(t.lat) && Date.now() - t.updatedAt < 10 * 60 * 1000) {
          return { ...t.row, Latitude: String(t.lat), Longitude: String(t.lng), _fixAt: t.updatedAt };
        }
        const b = banked.get(plate);
        if (b) {
          return {
            VehicleNo: plate, Latitude: String(b.lat), Longitude: String(b.lng),
            Speed: b.speed, NextLocation: b.next_stop, _fixAt: b.at,
          };
        }
        if (!runningPlates.has(plate) || lookupsLeft <= 0) return null;
        lookupsLeft -= 1;
        const { data } = await cached(`vehicle:${plate}`, 20_000,
          () => gsrtc.vehicleStatus(plate, ymd(), { priority: PRIORITY.background }));
        return Array.isArray(data) ? data[0] : data;
      };

      const fetchBus = async (plate) => {
        try {
          const item = await liveItemFor(plate);
          if (!item) return null;
          const norm = tracker.normalizeGpsCoordinate(item.Latitude, item.Longitude);
          if (!norm) return null;
          const { lat: bLat, lng: bLng } = norm;
          const dist = haversineKm(lat, lng, bLat, bLng);
          if (dist <= radiusKm) {
            const isOnTrip = item.Status === 'OnTrip' || item.Status === 'Running';
            const hasRoute = Boolean(item.RouteName && item.RouteName !== 'N/A');

            // Calculate real-time speed from GPS history delta
            let speedKmh = 0;
            const prevFix = db.busPositions.history(plate, 1)[0];
            if (prevFix && prevFix.at) {
              const dtHours = (now - prevFix.at) / 3600000;
              if (dtHours > (3 / 3600) && dtHours < 0.25) {
                const dKm = haversineKm(prevFix.lat, prevFix.lng, bLat, bLng);
                const calcSpeed = Math.round(dKm / dtHours);
                if (calcSpeed >= 4 && calcSpeed <= 120) {
                  speedKmh = calcSpeed;
                }
              }
            }

            if (speedKmh === 0 && Number.isFinite(Number(item.Speed)) && Number(item.Speed) > 0) {
              speedKmh = Math.round(Number(item.Speed));
            }

            // Record fix for continuous speed tracking — only a fix just fetched. One read back from
            // our own store is not a new observation, and stamping it "now" made old positions look live.
            if (!item._fixAt) {
              db.busPositions.record({
                plate,
                lat: bLat,
                lng: bLng,
                speed: speedKmh,
                heading: 0,
                nextStop: item.NextLocation || '',
                at: now,
              });
            }

            const isMoving = speedKmh > 0 || isOnTrip || hasRoute;

            return {
              plate,
              lat: bLat,
              lng: bLng,
              distanceKm: Number(dist.toFixed(2)),
              speedKmh,
              isMoving,
              routeName: upstreamText(item.RouteName),
              routeNameGuj: upstreamText(item.RouteNameGuj),
              lastStation: upstreamText(item.LastBusStation),
              nextStation: upstreamText(item.NextLocation),
              eta: upstreamText(item.ETA),
              status: upstreamText(item.Status) || (isOnTrip ? 'OnTrip' : 'Running'),
              updatedAt: item._fixAt ? new Date(item._fixAt).toISOString()
                : (upstreamText(item.CurrentDate) || upstreamText(item.ScheduleDate)),
            };
          }
        } catch {
          return null;
        }
        return null;
      };

      const CHUNK_SIZE = 16;
      for (let i = 0; i < plates.length; i += CHUNK_SIZE) {
        const chunk = plates.slice(i, i + CHUNK_SIZE);
        const batch = await Promise.all(chunk.map(fetchBus));
        for (const r of batch) {
          if (r) results.push(r);
        }
      }

      results.sort((a, b) => {
        if (a.isMoving !== b.isMoving) return a.isMoving ? -1 : 1;
        return a.distanceKm - b.distanceKm;
      });

      return { body: results, ttl: 15 };
    } catch (e) {
      // The upstream fleet/master call failed entirely (token expiry, network timeout, etc.).
      // Return an empty list so the Nearby screen shows its empty state rather than an error
      // banner, and log the failure for monitoring without surfacing it as a 502 to users.
      log('warn', 'nearby/buses upstream failure', { err: e?.message });
      return { body: [], ttl: 10 };
    }
  },


  /**
   * Live real-time departure and arrival board for a station/depot.
   */
  'GET /api/depot/departures': async (_segments, query) => {
    const depotId = idParam(query.get('depotId'), 'depotId');
    const page = intParam(query.get('page'), { min: 1, max: 100, fallback: 1 });
    const pageSize = intParam(query.get('pageSize'), { min: 1, max: 200, fallback: 50 });
    const date = dateParam(query.get('date'));
    const key = `depot_buses:${depotId}:${date}:${page}:${pageSize}`;

    let data = [];
    try {
      const res = await cached(key, TTL.depotDepartures,
        () => gsrtc.depotBuses({ depotId, date, page: String(page), pageSize: String(pageSize) }),
        { staleMs: STALE.depotDepartures });
      data = Array.isArray(res.data) ? res.data : [];
      if (data.length) registerBuses(data);
    } catch {
      data = [];
    }

    if (!data.length) {
      // Fallback to reference departures rebuilt from banked searches when live returns empty
      const { data: scheduled } = await cached(`depot_ref:${depotId}`, 3_600_000,
        async () => db.timetableSearches.departuresFrom(depotId), { staleMs: 6 * 3600 * 1000 });
      data = (Array.isArray(scheduled) ? scheduled : []).slice(0, pageSize).map((b) => ({
        ...b,
        BusNo: '',
        BusRunningStatus: 'Scheduled',
        isReferenceSchedule: true,
      }));
    }

    return { body: data, ttl: 20 };
  },

  'GET /api/token/needed': async () => {
    return { body: tokenProvider.isTokenNeeded() };
  },

  'GET /api/internal/token/needed': async () => {
    return { body: tokenProvider.isTokenNeeded() };
  },

  'GET /api/token/status': async () => {
    return { body: tokenProvider.getStatus() };
  },

  // Per-route slice of the learned segment-ETA model. The client fetches this once when it starts
  // tracking a route and feeds it to insight.routeEtaMinutes; the full table stays on the server.
  'GET /api/eta/segments': async (_segments, query) => {
    const route = String(query.get('route') || '').trim().slice(0, 120);
    if (!route) throw new BadRequest('route required');
    const slice = etaModel.routeSlice(route);
    if (!slice) return { body: { route: '', segments: {}, routeMedian: {}, globalMedian: null }, ttl: 300 };
    return { body: slice, ttl: 3600 };  // model changes at most nightly; cache generously
  },

  'GET /api/internal/token/status': async () => {
    return { body: tokenProvider.getStatus() };
  },

  'GET /api/timetable': async (_segments, query, _body, req) => {
    // Legacy/gazetteer ids (old shared links, saved commutes, indexed URLs) are translated to the
    // operator station they stand for; see db.stations.operatorIdFor.
    const from = db.stations.operatorIdFor(idParam(query.get('from'), 'from'));
    const to = db.stations.operatorIdFor(idParam(query.get('to'), 'to'));
    const dateQuery = query.get('date');
    const date = dateParam(dateQuery);
    const type = String(intParam(query.get('type'), { min: 0, max: 999, fallback: 0 }));
    const page = intParam(query.get('page'), { min: 1, max: 100, fallback: 1 });
    const pageSize = intParam(query.get('pageSize'), { min: 1, max: 300, fallback: 80 });
    const fromName = String(query.get('fromName') || '').slice(0, 80);
    const toName = String(query.get('toName') || '').slice(0, 80);
    const forceReference = query.get('reference') === '1';
    const combine = query.get('combine') !== '0';

    if (from && to && from === to) {
      return { body: [], ttl: 3600 };
    }

    let rows = [];
    let isReferenceSchedule = false;
    const isToday = date === ymd();

    // 1. Fetch official schedule for the requested date (unless forcing reference schedule)
    if (!forceReference) {
      const key = `tt:${from}:${to}:${date}:${type}:${page}:${pageSize}`;
      const { data } = await cached(key, TTL.timetable,
        () => gsrtc.timetable({ from, to, date, type, page, pageSize }),
        { staleMs: STALE.timetable }).catch(() => ({ data: [] }));
      rows = Array.isArray(data) ? [...data] : [];
    }

    // 2. If GSRTC returns operational rows for this date, use them directly (clean & unpolluted)
    if (rows.length > 0) {
      const tmrwDate = ymd(new Date(Date.now() + 86400000));
      const dayStatus = isToday ? 'today' : (date === tmrwDate ? 'tomorrow' : 'scheduled');
      rows = rows.map((r) => ({ ...r, dayStatus: r.dayStatus || dayStatus }));
      rows.sort((a, b) => timeToMinutes(a.ArrivalTime) - timeToMinutes(b.ArrivalTime));
      registerBuses(rows);

      const ip = req ? clientIp(req) : '';
      if (isToday) {
        db.timetableSearches.record({
          fromId: from,
          toId: to,
          date,
          totalBuses: rows.length,
          resultsJson: JSON.stringify(rows),
          ip,
        });
      }
    } else {
      // 3. 0 buses found for this date — fallback gracefully to tomorrow (if today) or standard daily schedule / history
      let fallbackRows = [];
      if (!isToday) {
        try {
          const todayKey = `tt:${from}:${to}:${ymd()}:${type}:${page}:${pageSize}`;
          const { data: todayData } = await cached(todayKey, TTL.timetable,
            () => gsrtc.timetable({ from, to, date: ymd(), type, page, pageSize }),
            { staleMs: STALE.timetable });
          if (Array.isArray(todayData) && todayData.length > 0) {
            fallbackRows = todayData;
          }
        } catch {}
      } else {
        // Late evening deadzone: today's departures have concluded. Recover by querying tomorrow's schedule.
        try {
          const tmrwDate = ymd(new Date(Date.now() + 86400000));
          const tmrwKey = `tt:${from}:${to}:${tmrwDate}:${type}:${page}:${pageSize}`;
          const { data: tmrwData } = await cached(tmrwKey, TTL.timetable,
            () => gsrtc.timetable({ from, to, date: tmrwDate, type, page, pageSize }),
            { staleMs: STALE.timetable });
          if (Array.isArray(tmrwData) && tmrwData.length > 0) {
            rows = tmrwData.map((r) => ({
              ...r,
              dayStatus: 'tomorrow',
              isTomorrowFallback: true,
            }));
            rows.sort((a, b) => timeToMinutes(a.ArrivalTime) - timeToMinutes(b.ArrivalTime));
          }
        } catch {}
      }

      if (rows.length === 0) {
        if (fallbackRows.length === 0) {
          const stored = db.timetableSearches.findLatest(from, to);
          if (stored?.rows?.length > 0) fallbackRows = stored.rows;
        }

        if (fallbackRows.length === 0) {
          fallbackRows = db.timetableSearches.findCorridorHistory(from, to, 10);
        }

        if (fallbackRows.length > 0) {
          if (type !== '0') {
            fallbackRows = fallbackRows.filter((r) =>
              String(r.ServiceTypeID) === type || String(r.BusServiceType) === type);
          }
          if (fallbackRows.length > 0) {
            rows = fallbackRows.map((r) => ({
              ...r,
              BusRunningStatus: 'Scheduled',
              isReferenceSchedule: true,
              dayStatus: 'daily',
            }));
            isReferenceSchedule = true;
            rows.sort((a, b) => timeToMinutes(a.ArrivalTime) - timeToMinutes(b.ArrivalTime));
          }
        }
      }
    }

    // Discover parent primary stations if searching sub-stations
    const stFrom = db.stations.byId(from);
    const stTo = db.stations.byId(to);
    const parentFrom = db.stations.parentOf(stFrom || fromName);
    const parentTo = db.stations.parentOf(stTo || toName);

    const totalBuses = rows.length;
    const ip = req ? clientIp(req) : '';
    if (totalBuses === 0) {
      db.missedSearches.record({
        kind: 'route',
        query: `${from}>${to}`,
        ip,
      });
    }

    return { body: rows, ttl: 30 };
  },

  'GET /api/station/parent': async (_segments, query) => {
    const id = query.get('id') ? idParam(query.get('id'), 'id') : '';
    const name = String(query.get('name') || '').slice(0, 80);
    const exclude = String(query.get('exclude') || '').split(',').map((s) => s.trim()).filter(Boolean);
    let st = id ? db.stations.byId(id) : null;
    if (!st && name) st = { id: '', name };
    const parent = st ? db.stations.parentOf(st) : null;
    const hub = id ? db.stations.nearestHub(id, exclude) : null;
    return { body: { parent: parent || null, hub: hub || null }, ttl: 3600 };
  },

  'GET /api/trip': async (_segments, query) => {
    const rawTripId = String(query.get('tripId') || '').trim();
    const tripId = /^\d{1,12}$/.test(rawTripId) ? rawTripId : '';
    const tripCode = String(query.get('tripCode') || (!tripId && rawTripId ? rawTripId : '')).trim();
    const status = String(intParam(query.get('status'), { min: 0, max: 9, fallback: 1 }));
    const start = String(query.get('start') || '').slice(0, 40);
    const plate = query.get('plate') ? plateParam(query.get('plate')) : '';
    const route = String(query.get('route') || '').trim().slice(0, 120);
    const key = `trip:${tripCode || tripId || plate || route}:${status}:${start}`;
    let data = [];
    try {
      const res = await cached(key, TTL.trip, async () => {
        const stops = await resolveStopsForTrip({ tripId, tripCode, plate, route, start, status });
        if (stops && stops.length) return stops;

        if (tripId) {
          try {
            const legacy = await gsrtc.tripDetails({ tripId, status, start });
            return Array.isArray(legacy.data) ? legacy.data : [];
          } catch {
            return [];
          }
        }
        return [];
      }, { staleMs: STALE.trip });
      data = Array.isArray(res.data) ? res.data : [];
    } catch {
      data = [];
    }
    // `plate` and `route` come from the client, so on their own they let anyone file a trip's
    // arrivals under any bus. Only bank them when the server itself has seen this exact trip id
    // for that plate come back from the operator (timetable or depot list).
    const known = plate ? db.activePlateTrips.getLatest(plate) : null;
    if (known && String(known.tripId) === String(tripId) && route && data.length) {
      recordArrivals(plate, route, data, clockToMinutes(start));
    }
    learnStations(data.map((r) =>
      [r.LocationId, r.LocationName, r.LocationNameGuj, r.LocationLat, r.LocationLong]));
    return { body: data, ttl: 10 };
  },

  /**
   * Conductor contact details for a tracked bus.
   *
   * Answered instantly from the in-memory live trip index (harvested from GetLiveTripCodesList
   * across Gujarat), with on-demand corridor lookup fallback if route stations are provided.
   * Best-effort on every axis — silence here is not an error and never breaks the tracker.
   */
  'GET /api/conductor': async (_segments, query) => {
    const plate = plateParam(query.get('plate'));
    const from = String(query.get('from') || '').trim().slice(0, 120);
    const to = String(query.get('to') || '').trim().slice(0, 120);
    const match = await conductors.getConductor({ plate, from, to });
    const available = Boolean(match?.conductorMobile);
    return {
      body: {
        available,
        maskedMobile: available ? conductorGate.maskPhone(match.conductorMobile) : null,
        depot: match?.depot || null,
        division: match?.division || null,
        serviceClass: match?.serviceClass || null,
        startPlace: match?.startPlace || null,
        endPlace: match?.endPlace || null,
        tripCode: match?.tripCode || null,
        source: match?.source || null,
      },
      ttl: 30,
    };
  },

  'GET /api/pnr': async (segments, _query, _body, req) => {
    const pnr = pnrParam(segments[0]);
    const { data } = await cached(`pnr:${pnr}`, TTL.pnr, async () => {
      const details = await pnrDetails(pnr);
      const item = Array.isArray(details) ? details[0] : details;
      // GetPnrDetails is keyed to a fixed counterCode ("MBSTC") and comes back vehicleNo "0" for
      // any ticket not booked at that specific counter — including online bookings — even while
      // the bus is actively running. GetVehicleNobyPnrNo has no such dependency, so fall back to
      // it whenever the primary call didn't resolve a real plate.
      if (item && (!item.VehicleNo || item.VehicleNo === '0')) {
        try {
          const [veh] = await vehicleByPnr(pnr);
          if (veh && veh !== '0') item.VehicleNo = veh;
        } catch { /* keep the GetPnrDetails result; this is a best-effort fallback */ }
      }
      return details;
    });
    const ip = req ? clientIp(req) : '';
    const item = Array.isArray(data) ? data[0] : data;
    if (item && item.PnrNo) {
      // Only what GetPnrDetails actually returns. The previous version read FromStationName,
      // SourceStationName, Passengers and SeatDetails — none of which exist on this response —
      // and defaulted Status to a fabricated 'Found', so every row landed empty but confident.
      // `upstreamText` strips the operator's literal "N/A" so an absent value stays absent.
      db.pnrLookups.record({
        pnr,
        status: upstreamText(item.Status),
        route: upstreamText(item.RounteName),
        vehicle: upstreamText(item.VehicleNo),
        journeyDate: upstreamText(item.JourneyDate) || upstreamText(item.DepartureDateTime),
        ip,
      });
    } else {
      db.missedSearches.record({ kind: 'pnr', query: pnr, ip });
    }
    return { body: data, ttl: 30 };
  },

  'GET /api/ticket': async (_segments, query, _body, req) => {
    const pnr = pnrParam(query.get('pnr'));
    const mobile = mobileParam(query.get('mobile'));
    const { data } = await cached(`tkt:${pnr}:${mobile}`, TTL.ticket, () => ticketHistory(pnr, mobile));
    const ip = req ? clientIp(req) : '';
    const row = Array.isArray(data) ? data[0] : data;
    if (row && (row.FromPlace || row.SeatNo)) {
      // The mobile number is what the rider typed to unlock the ticket; it is used for the
      // upstream call above and deliberately not stored (the privacy page says no phone number
      // is held anywhere).
      db.pnrLookups.record({
        pnr,
        status: 'Ticket Viewed',
        route: [row.FromPlace, row.ToPlace].filter(Boolean).join(' -> '),
        fromStation: row.FromPlace || '',
        toStation: row.ToPlace || '',
        journeyDate: row.DateTime || row.DateofJourney || '',
        passengers: `Seat: ${row.SeatNo || '—'}, Class: ${row.ClassofService || '—'}, Fare: ₹${row.TotalFare || '0'}`,
        ip,
      });
    }
    return { body: data, ttl: 60 };
  },

  'GET /api/tripcode': async (segments) => {
    const code = textParam(segments[0], 'tripCode', 30);
    if (!code || code === '0') return { body: [], ttl: 300 };
    const { data } = await cached(`tripcode:${code}`, TTL.trip, () => tripVehicles(code));
    return { body: data, ttl: 30 };
  },

  'GET /api/pickup-points': async (_segments, query) => {
    const rawPnr = (query.get('pnr') || '').trim();
    const pnrNo = rawPnr && rawPnr !== '0' ? pnrParam(rawPnr) : '0';
    const status = String(query.get('status') || '0').slice(0, 10);
    const tripCode = String(query.get('trip') || '0').slice(0, 30);
    const vehicleNo = query.get('vehicle') ? plateParam(query.get('vehicle')) : '0';
    if (pnrNo === '0' && tripCode === '0' && vehicleNo === '0') {
      return { body: [], ttl: 300 };
    }
    const key = `pickups:${pnrNo}:${status}:${tripCode}:${vehicleNo}`;
    // `pnrPickupPoints`, not `pickupPoints` — the latter is not imported and never was, so every
    // call to this endpoint threw a ReferenceError and answered 500. Silent because the one
    // caller (the ticket sheet) treats these as an optional enhancement and swallows the failure.
    const { data } = await cached(key, TTL.trip, () => pnrPickupPoints({
      pnrNo, status, tripCode, vehicleNo,
    }));
    if (Array.isArray(data) && data.length) {
      const stationId = query.get('stationId') || tripCode || 'default';
      db.pickupPoints.learn(stationId, data);
    }
    return { body: data, ttl: 60 };
  },
};

/* ------------------------------------------------------------------ POST routes */
/**
 * Writes. Everything here is anonymous: a push subscription is an opaque endpoint the browser
 * minted, and a crowd report stores only a salted hash of the reporter's address for rate
 * limiting. No accounts, no identifiers, nothing that says who anybody is.
 */
const postRoutes = {
  'POST /api/geometry/match': async (_segments, _query, body) => {
    const rawPoints = Array.isArray(body?.points) ? body.points : [];
    const points = rawPoints
      .map(([lat, lng]) => [Number(lat), Number(lng)])
      .filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng));
    const line = await geometry.matchTrail(points);
    return { body: { line }, ttl: line ? 3600 : 0 };
  },

  'POST /api/push/subscribe': async (_segments, _query, body) => {
    if (!push.enabled) throw new BadRequest('push is not configured on this server');
    const endpoint = endpointParam(body?.subscription?.endpoint);
    const p256dh = keyParam(body?.subscription?.keys?.p256dh, 'p256dh');
    const auth = keyParam(body?.subscription?.keys?.auth, 'auth');
    const subId = db.subscriptions.upsert({ endpoint, p256dh, auth });

    // A subscription on its own does nothing; it is only useful attached to an alert.
    if (body?.alert) {
      const plate = plateParam(body.alert.plate);
      const alertType = body.alert.alertType === 'departed' ? 'departed' : 'approaching';
      const lat = coordParam(body.alert.lat, 'lat', 90);
      const lng = coordParam(body.alert.lng, 'lng', 180);
      if (lat === 0 && lng === 0) throw new BadRequest('invalid lat');
      db.alerts.add({
        subId,
        plate,
        label: String(body.alert.label || '').slice(0, 80),
        lat,
        lng,
        radiusKm: Math.min(20, Math.max(0.2, Number(body.alert.radiusKm) || 1)),
        alertType,
        wasNear: body.alert.wasNear ? 1 : 0,
      });
      tracker.watch(plate);   // start following it now, not on the next sweep
    }
    return { body: { ok: true, pendingAlerts: db.alerts.pendingCount() } };
  },

  'POST /api/push/cancel': async (_segments, _query, body) => {
    const endpoint = endpointParam(body?.endpoint);
    const subId = db.subscriptions.upsert({
      endpoint,
      p256dh: keyParam(body?.keys?.p256dh, 'p256dh'),
      auth: keyParam(body?.keys?.auth, 'auth'),
    });
    if (body?.plate) db.alerts.removeFor(subId, plateParam(body.plate));
    else db.subscriptions.remove(endpoint);
    return { body: { ok: true } };
  },

  'POST /api/error': async (_segments, _query, body, req) => {
    const message = String(body?.message || '').slice(0, 500);
    const stack = String(body?.stack || '').slice(0, 2000);
    if (!message) return { body: { ok: true } };
    if (/(__firefox__|ethereum|ResizeObserver loop|adsbygoogle|iabjs:\/\/|postMessage.*Java|Java object is gone)/i.test(message)
        || /iabjs:\/\//i.test(stack)
        // A throw inside an extension's own script is the extension's bug. Filtered here as well
        // as in the client so that older cached builds, which are exactly the ones still sending
        // this, stop filling the table too.
        || /(?:chrome|moz|safari-web|ms-browser)-extension:\/\//i.test(stack)) {
      return { body: { ok: true } };
    }
    db.clientErrors.record({
      message,
      stack: String(body?.stack || '').slice(0, 2000),
      url: String(body?.url || '').slice(0, 250),
      line: Number(body?.line) || 0,
      col: Number(body?.col) || 0,
      userAgent: req?.headers ? req.headers['user-agent'] || '' : '',
      device: idish(body?.device),
      appVersion: body?.version,
    });
    return { body: { ok: true } };
  },

  /**
   * User flows and rich feature telemetry from the app.
   */
  'POST /api/stat': async (_segments, _query, body, req) => {
    const session = idish(body?.session);
    const device = idish(body?.device);
    if (!session || !device) throw new BadRequest('session and device are required');

    db.analytics.touch({
      session,
      device,
      platform: platformOf(req?.headers ? req.headers['user-agent'] : ''),
      standalone: body?.standalone === true,
      lang: String(body?.lang || '').slice(0, 5),
      entry: String(body?.entry || '').slice(0, 50),
      firstSearch: String(body?.firstSearch || '').slice(0, 100),
      firstAction: String(body?.firstAction || '').slice(0, 100),
      city: String(body?.city || '').slice(0, 100),
    });

    if (body?.lat && body?.lng) {
      db.userLocations.record({
        lat: Number(body.lat),
        lng: Number(body.lng),
        accuracy: Number(body.accuracy) || 0,
        source: 'client_session',
        city: String(body.city || '').slice(0, 100),
        device,
        ip: req ? clientIp(req) : '',
      });
    }

    if (Array.isArray(body?.savedBuses) || Array.isArray(body?.savedCommutes)) {
      db.savedItems.sync(device, body?.savedBuses, body?.savedCommutes);
    }

    const events = Array.isArray(body?.events) ? body.events.slice(0, 100) : [];
    let counted = 0;
    for (const raw of events) {
      const name = String(raw?.name ?? raw ?? '').slice(0, 60);
      if (!name) continue;
      // STAT_EVENTS was declared and then never consulted, so this endpoint accepted any string
      // as an event name and stored it. Verified against the live server: a POST of
      // "call me on 9999999999 now" was accepted and written to events.name. CLAUDE.md calls
      // this list "the safeguard ... neither a bug nor a hostile caller can turn /api/stat into
      // somewhere to store text about a person", and web/privacy.html promises free text is
      // never recorded. Both were true only by luck of nobody trying.
      if (!STAT_EVENTS.has(name)) continue;
      db.metrics.bump('event', name);
      const detail = safeDetail(name, raw?.detail);
      db.analytics.record(session, device, name, detail);
      if (name.startsWith('miss:')) {
        db.missedSearches.record({
          kind: name.replace('miss:', ''),
          query: detail || name,
          device,
          ip: req ? clientIp(req) : '',
        });
      }
      if (name === 'act:save' && detail) {
        db.savedItems.saveBus(device, detail);
      } else if (name === 'act:unsave' && detail) {
        db.savedItems.unsaveBus(device, detail);
      } else if (name === 'act:commute-add' && detail) {
        db.savedItems.saveCommute(device, detail);
      } else if (name === 'act:commute-remove' && detail) {
        db.savedItems.removeCommute(device, detail);
      }
      counted += 1;
    }
    return { body: { ok: true, counted } };
  },

  /**
   * Erases everything ever recorded for a device.
   */
  'POST /api/stat/forget': async (_segments, _query, body) => {
    const device = idish(body?.device);
    if (!device) throw new BadRequest('device is required');
    db.savedItems.forget(device);
    return { body: { ok: true, ...db.analytics.forget(device) } };
  },

  'POST /api/report/undo': async (_segments, _query, body, req) => {
    const plate = plateParam(body?.plate);
    const reporter = reporterFor(req, body);
    // Nothing to authenticate beyond the reporter hash: it is the same identity the per-hour
    // limit already uses, so a rider can only ever withdraw their own report.
    const undone = db.reports.undo(plate, reporter);
    return {
      body: {
        ok: true, undone,
        ...db.reports.recentFor(plate),
        standingInFor: db.reports.replacementFor(plate),
      },
    };
  },

  'POST /api/report/resolve': async (_segments, _query, body, req) => {
    const plate = plateParam(body?.plate);
    const kind = String(body?.kind || 'all').trim();
    const reporter = reporterFor(req, body);
    const resolved = db.reports.resolve(plate, kind, reporter, ymd());
    return {
      body: {
        ok: true, resolved,
        ...db.reports.recentFor(plate),
        standingInFor: db.reports.replacementFor(plate),
      },
    };
  },

  'POST /api/push/test': async (_segments, _query, body) => {
    if (!push.enabled) throw new BadRequest('push is not configured on this server');
    const endpoint = endpointParam(body?.subscription?.endpoint);
    const p256dh = keyParam(body?.subscription?.keys?.p256dh, 'p256dh');
    const auth = keyParam(body?.subscription?.keys?.auth, 'auth');

    // One test per endpoint per minute. The keys already stop anyone testing someone else's
    // device; this stops our VAPID identity being used as a free relay to hammer one.
    const now = Date.now();
    const last = testCooldown.get(endpoint) || 0;
    if (now - last < 60000) {
      return { body: { ok: false, reason: 'wait', retryInSec: Math.ceil((60000 - (now - last)) / 1000) } };
    }
    testCooldown.set(endpoint, now);
    if (testCooldown.size > 5000) testCooldown.clear();   // bounded; losing it only forgives waits

    const subId = db.subscriptions.upsert({ endpoint, p256dh, auth });
    const result = await push.sendTest({ endpoint, p256dh, auth, sub_id: subId });
    return { body: result };
  },

  /**
   * Rider feedback: a rating, a message, or both.
   *
   * The only endpoint in this app that accepts free text a person typed. Everything about it
   * is therefore narrower than the rest: a fixed set of kinds, a hard length cap, one
   * submission per reporter a minute, and no name or contact field at all — asking for one
   * would turn an anonymous box into a personal record. The text is stored raw and escaped
   * wherever it is displayed; it is never interpolated into anything that executes.
   */
  'POST /api/sponsor/impression': async (_segments, _query, body) => {
    const id = Number(body?.id);
    if (id) db.sponsors.recordImpression(id);
    return { body: { ok: true } };
  },

  'POST /api/feedback': async (_segments, _query, body, req) => {
    const kind = String(body?.kind || 'suggestion');
    if (!db.FEEDBACK_KINDS.includes(kind)) throw new BadRequest('unknown feedback kind');

    let rating = null;
    if (body?.rating !== undefined && body?.rating !== null && body?.rating !== '') {
      const n = Number(body.rating);
      if (!Number.isInteger(n) || n < 1 || n > 5) throw new BadRequest('rating must be 1-5');
      rating = n;
    }

    const message = String(body?.message || '').trim().slice(0, 1000);

    let screenshotFilename = '';
    if (typeof body?.screenshot === 'string' && body.screenshot.startsWith('data:image/')) {
      if (body.screenshot.length > 4 * 1024 * 1024) throw new BadRequest('screenshot too large');
      try {
        const matches = body.screenshot.match(/^data:image\/[a-zA-Z0-9+]+;base64,(.+)$/);
        if (matches && matches[1]) {
          const buf = Buffer.from(matches[1], 'base64');
          const ext = detectImageExt(buf);
          if (ext && buf.length > 0 && buf.length <= 3 * 1024 * 1024) {
            const dir = path.join(ROOT, '.data', 'feedback-screenshots');
            await fsp.mkdir(dir, { recursive: true });
            const fname = `fb_${Date.now()}_${crypto.randomBytes(8).toString('hex')}.${ext}`;
            await fsp.writeFile(path.join(dir, fname), buf);
            screenshotFilename = fname;
          }
        }
      } catch { /* screenshot persistence failure should not block feedback submission */ }
    }

    // One of rating, message, or screenshot has to be present.
    if (!rating && !message && !screenshotFilename) throw new BadRequest('say something, leave a rating, or attach a screenshot');

    const reporter = reporterFor(req, body);
    if (db.feedback.recently(reporter)) {
      // Not an error: the submission simply does not count twice.
      return { body: { ok: true, counted: false } };
    }

    db.feedback.add({
      kind,
      rating,
      message,
      // Validated inside db.feedback.add, alongside the same check crash reports use.
      appVersion: body?.appVersion,
      screen: String(body?.screen || '').slice(0, 24),
      device: String(body?.device || '').slice(0, 64),
      reporter,
      screenshot: screenshotFilename,
    });
    return { body: { ok: true, counted: true, ...(db.feedback.summary() || {}) } };
  },

  'POST /api/report': async (_segments, _query, body, req) => {
    const plate = plateParam(body?.plate);
    const kind = String(body?.kind || '');
    if (!db.REPORT_KINDS.includes(kind)) throw new BadRequest('unknown report kind');

    // An occupancy report may arrive as an exact headcount (the slider) or as a bare rung.
    // The count is authoritative when present: the rung is derived from it, so the two can
    // never disagree in storage.
    let level = db.OCCUPANCY[kind] ?? null;
    let headcount = null;
    if (body?.headcount !== undefined && body?.headcount !== null) {
      const n = Number(body.headcount);
      if (!Number.isInteger(n) || n < -db.SEATS_FREE_MAX || n > db.STANDING_MAX) {
        throw new BadRequest('headcount out of range');
      }
      headcount = n;
      level = db.levelForHeadcount(n);
    }

    // A replacement is only useful if it names the bus that actually turned up, and plateParam
    // rejects anything that is not a plate — so a mistyped one is refused rather than stored
    // and shown to the next rider as fact.
    let detail = '';
    if (kind === 'replaced') {
      detail = plateParam(body?.replacement);
      if (detail === plate) throw new BadRequest('a bus cannot replace itself');
    }

    const reporter = reporterFor(req, body);
    if (db.reports.recentlyReported(plate, reporter, { occupancy: level !== null })) {
      // Not an error — the report simply does not count twice.
      return {
        body: {
          ok: true, counted: false,
          ...db.reports.recentFor(plate),
          standingInFor: db.reports.replacementFor(plate),
        },
      };
    }
    db.reports.add({
      plate, kind, level, headcount, detail, route: String(body?.route || '').slice(0, 120),
      serviceDay: ymd(), reporter,
    });
    return {
      body: {
        ok: true, counted: true, undoMs: db.UNDO_MS,
        ...db.reports.recentFor(plate),
        standingInFor: db.reports.replacementFor(plate),
      },
    };
  },

  'POST /api/token': async (_segments, _query, body, req) => {
    requireAdmin(req);
    const token = body?.token;
    const encryptedToken = body?.encryptedToken || body?.ciphertext || body?.tokenCipher;
    if (!token && !encryptedToken) {
      throw new BadRequest('token or encryptedToken required');
    }
    const status = tokenProvider.setToken(encryptedToken || token, { isEncrypted: Boolean(!token && encryptedToken) });
    return { body: { ok: true, ...status } };
  },

  'POST /api/internal/token': async (_segments, _query, body, req) => {
    requireAdmin(req);
    const token = body?.token;
    const encryptedToken = body?.encryptedToken || body?.ciphertext || body?.tokenCipher;
    if (!token && !encryptedToken) {
      throw new BadRequest('token or encryptedToken required');
    }
    const status = tokenProvider.setToken(encryptedToken || token, { isEncrypted: Boolean(!token && encryptedToken) });
    return { body: { ok: true, ...status } };
  },

  // The token bridge phone reports a problem it can still see (repeated mint/push failures, low
  // battery) and asks the server to Web-Push it to the owner. Failures the phone cannot report —
  // it being off or offline — are caught by the dead-man's switch in server/watch.mjs instead, so
  // the two directions together cover every case.
  'POST /api/internal/alert': async (_segments, _query, body, req) => {
    requireAdmin(req);
    const title = String(body?.title || 'ST Tracker bridge alert').slice(0, 120);
    const text = String(body?.body || body?.message || '').slice(0, 300);
    const reached = await push.notifyOwner({ title, body: text, tag: 'st-bridge' });
    return { body: { ok: true, reached } };
  },

  // ---- Residential-egress proxy (phone pull tunnel) ---------------------------------------
  // The bridge phone long-polls this for upstream jobs it should run from its residential IP,
  // then posts each response back to /result. Both are admin-password guarded like the token
  // endpoints. See server/phone-proxy.mjs for why this exists.
  //
  // Wire format: jobs are handed back base64-wrapped (jobsB64) so a POSIX-sh phone script can
  // lift them with a single grep, with no JSON parsing. Each newline-separated record is
  // "<id> <cfgB64> <bodyB64>", where cfgB64 decodes to a curl -K config (url + POST + headers)
  // and bodyB64 to the raw request body. That keeps the phone from having to parse or quote
  // anything — it decodes to two files and runs curl.
  'POST /api/internal/proxy/poll': async (_segments, _query, body, req) => {
    requireAdmin(req);
    const max = Math.max(1, Math.min(20, Number(body?.max) || 8));
    const waitMs = Math.max(0, Math.min(28000, Number(body?.waitMs) || 25000));
    const jobs = await phoneProxy.poll({ max, waitMs });
    const lines = jobs.map((j) => {
      const cfg = [
        `url = "https://${j.host}${j.path}"`,
        'request = "POST"',
        ...Object.entries(j.headers || {}).map(([k, v]) => `header = "${k}: ${String(v).replace(/(["\\])/g, '\\$1')}"`),
      ].join('\n');
      const cfgB64 = Buffer.from(cfg, 'utf8').toString('base64');
      const bodyB64 = Buffer.from(String(j.body || ''), 'utf8').toString('base64');
      return `${j.id} ${cfgB64} ${bodyB64}`;
    });
    // Trailing newline so a POSIX `while read` on the phone does not drop the final (unterminated)
    // line — the phone also guards against this, but emitting a clean record stream is correct.
    const jobsB64 = Buffer.from(lines.length ? `${lines.join('\n')}\n` : '', 'utf8').toString('base64');
    const tokenStatus = tokenProvider.isTokenNeeded();
    return { body: { n: jobs.length, jobsB64, needsToken: tokenStatus.needed } };
  },

  'POST /api/internal/proxy/result': async (_segments, _query, body, req) => {
    requireAdmin(req);
    const id = String(body?.id || '');
    if (!id) throw new BadRequest('id required');
    let text = '';
    try { text = Buffer.from(String(body?.bodyB64 || ''), 'base64').toString('utf8'); } catch { text = ''; }
    const ok = phoneProxy.complete(id, body?.status, text);
    return { body: { ok } };
  },

  'POST /api/conductor/challenge': async (_segments, _query, body, req) => {
    const plate = plateParam(body?.plate);
    const from = String(body?.from || '').trim().slice(0, 120);
    const to = String(body?.to || '').trim().slice(0, 120);
    const match = await conductors.getConductor({ plate, from, to });
    if (!match?.conductorMobile) {
      return { body: { available: false } };
    }
    const issued = conductorGate.issueChallenge({ plate, ipKey: clientIp(req) });
    if (!issued.ok) {
      throw new BadRequest(issued.message, issued.status, {
        code: issued.code,
        retryAfterSec: issued.retryAfterSec || null,
      });
    }
    return {
      body: {
        available: true,
        maskedMobile: conductorGate.maskPhone(match.conductorMobile),
        challenge: issued.challenge,
        depot: match.depot || null,
        division: match.division || null,
        serviceClass: match.serviceClass || null,
        startPlace: match.startPlace || null,
        endPlace: match.endPlace || null,
        tripCode: match.tripCode || null,
      },
    };
  },

  'POST /api/conductor/reveal': async (_segments, _query, body, req) => {
    const plate = plateParam(body?.plate);
    const from = String(body?.from || '').trim().slice(0, 120);
    const to = String(body?.to || '').trim().slice(0, 120);
    const check = conductorGate.verifyReveal({
      token: body?.token,
      plate,
      ipKey: clientIp(req),
      answer: body?.answer,
      powNonce: body?.powNonce,
    });
    if (!check.ok) {
      throw new BadRequest(check.message, check.status, {
        code: check.code,
        retryAfterSec: check.retryAfterSec || null,
      });
    }
    const match = await conductors.getConductor({ plate, from, to });
    if (!match?.conductorMobile) {
      throw new BadRequest('Conductor number is no longer available for this bus.', 404, { code: 'not_found' });
    }
    try { db.metrics.bump('conductor', 'reveal'); } catch {}
    return {
      body: {
        conductorMobile: match.conductorMobile,
        depot: match.depot || null,
        division: match.division || null,
        serviceClass: match.serviceClass || null,
        startPlace: match.startPlace || null,
        endPlace: match.endPlace || null,
        tripCode: match.tripCode || null,
      },
    };
  },
};

/** "4:59PM" / " 4:59:14 PM" -> minutes past midnight, or null. */
/**
 * An upstream string, or ''. The operator uses the literal "N/A" (and "0", and "null") to mean
 * "no value", so storing those verbatim fills a column with text that reads like data.
 * Mirrors `clean()` in web/js/ui.js, which does the same job before anything reaches the DOM.
 */
function upstreamText(value) {
  const s = String(value ?? '').trim();
  return !s || s === 'N/A' || s === 'null' || s === '0' ? '' : s;
}

function clockToMinutes(value) {
  const m = /(\d{1,2}):(\d{2})(?::\d{2})?(?:\s*([AP]M))?/i.exec(String(value || '').trim());
  if (!m) return null;
  let hour = Number(m[1]);
  const meridiem = (m[3] || '').toUpperCase();
  if (meridiem) {
    hour = (hour % 12) + (meridiem === 'PM' ? 12 : 0);
  }
  return hour * 60 + Number(m[2]);
}

/**
 * Banks the arrival times a trip response already contains.
 *
 * A stop the bus has passed carries a real `ArrivedTime`; one it has not is blank. Over enough
 * days this builds the picture the operator does not publish — when a service *typically*
 * reaches a stop, as opposed to when the timetable claims it will. Costs nothing: this data
 * arrived because a rider opened the route view.
 */
function recordArrivals(plate, route, rows, schedMin = -1) {
  if (!Array.isArray(rows) || !rows.length) return;
  const day = ymd();
  for (const row of rows) {
    const arrivedMin = clockToMinutes(row.ArrivedTime);
    const stopName = String(row.LocationName || '').trim();
    if (arrivedMin === null || !stopName) continue;
    try {
      db.arrivals.record({ plate, route, stopName, serviceDay: day, arrivedMin, schedMin });
    } catch { /* history is a bonus; never fail the request for it */ }
  }
}

/** Trims a tracker snapshot down to what a client needs to seed its own history. */
async function trackPayload(snap) {
  let trail = null;
  if (Array.isArray(snap.fixes) && snap.fixes.length >= 2) {
    try {
      trail = await geometry.matchTrail(snap.fixes.map((f) => [f.lat, f.lng]));
    } catch {
      trail = null;
    }
  }
  return {
    fixes: snap.fixes,
    trail,
    speedKmh: snap.speedKmh,
    speedConfidence: snap.speedConfidence,
    movement: snap.movement,
    stillForMs: snap.stillForMs,
    heading: snap.heading ?? null,
    updatedAt: snap.updatedAt,
    samples: snap.samples,
  };
}

/* ------------------------------------------------------------------ static */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  // Without this a sitemap is served as application/octet-stream, which Search Console
  // refuses to read.
  '.xml': 'application/xml; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};
const COMPRESSIBLE = /^(text\/|application\/(json|manifest\+json|javascript)|image\/svg)/;
// Filenames are not content-hashed, so JS/CSS/HTML must revalidate on every load —
// otherwise a deploy can leave a browser running last hour's script against this hour's markup.
// The ETag makes that revalidation a cheap 304. Images and fonts are immutable enough to cache.
const REVALIDATE = /\.(html|js|mjs|css|webmanifest|json|map)$/;
const KNOWN_SPA_ROUTES = new Set(['', '/', '/home', '/track', '/routes', '/nearby', '/settings', '/services']);

/* Small in-memory cache for proxied sponsor banner images — a handful of tiny images, refetched
   from the source at most hourly. Cleared on restart, which is correct: it is only a cache. */
const SPONSOR_IMG_TTL_MS = 60 * 60 * 1000;
const sponsorImageCache = new Map();

/**
 * Paths a browser asks for on its own, wherever they happen to point.
 *
 * `/favicon.ico` is requested at the root regardless of the `<link rel="icon">` tags — on any
 * response that is not the app shell, and by anything that never parses the markup. It was
 * answering 404 several dozen times a day, which is noise in a log that should be quiet enough
 * for a real fault to stand out.
 */
const STATIC_ALIASES = new Map([
  ['/favicon.ico', '/icons/favicon.png'],
  ['/manifest.json', '/manifest.webmanifest'],
]);


/**
 * The published rating, cached briefly so the shell does not hit SQLite on every request.
 *
 * Returns null below the sample threshold, and that is the important part: this figure becomes
 * schema.org AggregateRating in the served HTML, and marking up a rating the app has not
 * actually earned is what search engines issue manual actions for. No ratings means no markup.
 */
let ratingCache = { at: 0, value: null };
function ratingSummary() {
  if (Date.now() - ratingCache.at < 60_000) return ratingCache.value;
  let value = null;
  try { value = db.feedback.summary(); } catch { value = null; }
  ratingCache = { at: Date.now(), value };
  return value;
}

/**
 * Adds aggregateRating to the shell's JSON-LD.
 *
 * Anchored on a line rather than parsing and re-serialising the block: the markup is authored
 * by hand in index.html and should stay that way, and a rewrite that reformats it would make
 * every future diff of that file unreadable. If the anchor ever stops matching, the result is
 * simply no rating in the markup, which is the safe direction to fail in.
 */
function withRating(html, { count, average }) {
  const anchor = '  "operatingSystem": "Any"';
  if (!html.includes(anchor)) return html;
  const block = `${anchor},\n  "aggregateRating": {\n`
    + `    "@type": "AggregateRating",\n`
    + `    "ratingValue": "${average}",\n`
    + `    "ratingCount": "${count}",\n`
    + `    "bestRating": "5",\n`
    + `    "worstRating": "1"\n  }`;
  return html.replace(anchor, block);
}

/**
 * The Founders Edition: the same app, re-skinned, on its own host.
 *
 * It is one build and one deploy — the edition is decided here, from the Host header, rather
 * than by a second bundle or a fork. Everything downstream (the API, the tracker, saved
 * commutes) is shared, so the two editions cannot drift apart in behaviour; the only
 * differences are a stylesheet layered over styles.css and the absence of the ad loader.
 *
 * `data-edition` on <html> is what founders.css keys off. It is stamped server-side rather
 * than detected in the client so the theme is present in the first paint — a re-skin that
 * arrives a frame late is a flash of the wrong design on every load.
 */
/*
 * More than one name is accepted by default, deliberately.
 *
 * `dev.tracker.shivrajsinh.in` is two labels deep, and Cloudflare's free Universal SSL only
 * covers the apex and a single-level wildcard (`*.shivrajsinh.in`) — every other subdomain on
 * this zone is one level for that reason. So that name needs Advanced Certificate Manager, or
 * a grey-clouded record with its own origin certificate. Listing the one-level equivalents
 * here as well means whichever is settled on works without another deploy.
 */
const FOUNDERS_HOSTS = new Set(
  (process.env.FOUNDERS_HOSTS
    || 'dev-tracker.shivrajsinh.in,dev.tracker.shivrajsinh.in,founders.shivrajsinh.in')
    .split(',').map((h) => h.trim().toLowerCase()).filter(Boolean),
);

const isFoundersHost = (req) => {
  const host = String(req?.headers?.host || '').toLowerCase().split(':')[0];
  return FOUNDERS_HOSTS.has(host);
};

/**
 * Stamps the edition onto the shell and swaps what that edition ships.
 *
 * The AdSense loader is removed rather than hidden: the Founders Edition is ad-free, and a page
 * that still fetches the ad script is not ad-free, it is an ad-free-looking page that has
 * already told Google someone is reading it.
 */
function asFoundersEdition(html, version) {
  let out = html.replace('<html lang', '<html data-edition="founders" lang');
  if (out === html) out = html.replace(/<html/i, '<html data-edition="founders"');
  out = out.replace(
    /<script[^>]*pagead2\.googlesyndication\.com[^>]*><\/script>\s*/gi,
    '',
  );
  out = out.replace(
    '</head>',
    `<link rel="stylesheet" href="founders.css?v=${version}" />\n</head>`,
  );
  // One line of chrome, in the portfolio's own voice, so the edition identifies itself. The
  // element is inert and styled entirely by founders.css; the standard shell never sees it.
  out = out.replace(
    '<body>',
    `<body>\n<div class="fe-stamp" role="note">SZ://DEV \u2014 FOUNDERS EDITION \u00b7 v${version}</div>`,
  );
  return out;
}

const staticCache = new Map();

/** Query parameters that turn the app shell into a deep link rather than the home page. */
const APP_LINK_PARAMS = ['from', 'to', 'plate', 'pnr', 'q', 'fromName', 'toName'];

async function serveStatic(req, res, pathname, { status = 200 } = {}) {
  // Internal source modules are bundled into /bundle.js; direct access is blocked.
  if (pathname.startsWith('/js/')) {
    return send(req, res, 404, { error: 'not found' });
  }
  const rel = pathname === '/' ? '/index.html' : (STATIC_ALIASES.get(pathname) || pathname);
  let decodedRel;
  try {
    decodedRel = decodeURIComponent(rel);
  } catch {
    return send(req, res, 400, { error: 'malformed path' });
  }
  const file = path.normalize(path.join(WEB_DIR, decodedRel));
  if (!file.startsWith(WEB_DIR + path.sep) && file !== path.join(WEB_DIR, 'index.html')) {
    return send(req, res, 403, { error: 'forbidden' });
  }

  let stat;
  try {
    stat = await fsp.stat(file);
    if (!stat.isFile()) throw new Error('not a file');
  } catch {
    // Known client SPA routes get the shell so bookmarking/deep-linking works
    if (KNOWN_SPA_ROUTES.has(pathname)) return serveStatic(req, res, '/index.html');
    // A person who mistyped a link, or followed a stale one, was being handed
    // `{"error":"not found"}` — a raw JSON object is not an answer to someone holding a phone.
    // Anything that asked for HTML gets a real page with a way back into the app; scripts and
    // API clients still get the JSON they can parse. The pathname guard matters: without it a
    // missing 404.html would recurse into itself for ever.
    if (rel !== '/404.html' && wantsHtml(req)) {
      return serveStatic(req, res, '/404.html', { status: 404 });
    }
    return send(req, res, 404, { error: 'not found' });
  }

  // The shell carries the published rating, so its ETag has to move when the rating does or a
  // 304 would keep serving yesterday's figure to the crawler that came for today's.
  const rating = rel === '/index.html' ? ratingSummary() : null;
  const ratingSig = rating ? `-r${rating.count}x${String(rating.average).replace('.', '')}` : '';
  // The two editions serve different bytes from the same file, so the edition has to be part
  // of the validator — otherwise a founders client revalidates and is handed a 304 for the
  // standard shell it never had.
  const founders = rel === '/index.html' && isFoundersHost(req);
  const editionSig = founders ? '-fe' : '';
  const etag = `W/"${stat.size.toString(16)}-${stat.mtimeMs.toString(16)}${ratingSig}${editionSig}"`;
  // Only a 200 may collapse to a 304. An error page revalidating into "not modified" would
  // answer a missing URL with a success status and an empty body.
  if (status === 200 && req.headers['if-none-match'] === etag) {
    res.writeHead(304, { etag });
    return res.end();
  }

  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const isSw = rel === '/sw.js';
  const isVendor = rel.startsWith('/vendor/');
  const isVersioned = !isSw && req.url && /[?&]v=/.test(req.url);
  const cacheControl = status !== 200
    ? 'no-store'
    : (isSw
      ? 'no-cache, no-store, must-revalidate'
      : (isVendor
        ? 'public, max-age=31536000, immutable'
        : (isVersioned
          ? 'public, max-age=86400, stale-while-revalidate=604800'
          : (REVALIDATE.test(file) || rel === '/' ? 'no-cache' : 'public, max-age=604800'))));

  // In-memory static cache for fast sub-millisecond responses without disk I/O or on-the-fly recompression
  const cacheKey = `${file}:${stat.mtimeMs}${editionSig}`;
  let entry = staticCache.get(cacheKey);

  if (!entry || rating) {
    let body = await fsp.readFile(file);
    if (rating) body = Buffer.from(withRating(body.toString('utf8'), rating), 'utf8');
    if (founders) body = Buffer.from(asFoundersEdition(body.toString('utf8'), PKG.version), 'utf8');

    const compressible = body.length > 1024 && COMPRESSIBLE.test(type);
    const [brBuf, gzBuf] = compressible
      ? await Promise.all([brotli(body).catch(() => null), gzip(body).catch(() => null)])
      : [null, null];

    const item = { body, brBuf, gzBuf, etag, type, cacheControl };
    if (!rating) {
      staticCache.set(cacheKey, item);
      if (staticCache.size > 200) {
        const oldest = staticCache.keys().next().value;
        if (oldest) staticCache.delete(oldest);
      }
    }
    entry = item;
  }

  const accept = String(req.headers['accept-encoding'] || '');
  if (entry.brBuf && /\bbr\b/.test(accept)) {
    return sendBuffer(req, res, status, entry.brBuf, {
      'content-type': entry.type,
      'content-encoding': 'br',
      etag: entry.etag,
      'cache-control': entry.cacheControl,
    });
  }
  if (entry.gzBuf && /\bgzip\b/.test(accept)) {
    return sendBuffer(req, res, status, entry.gzBuf, {
      'content-type': entry.type,
      'content-encoding': 'gzip',
      etag: entry.etag,
      'cache-control': entry.cacheControl,
    });
  }

  return sendBuffer(req, res, status, entry.body, {
    'content-type': entry.type,
    etag: entry.etag,
    'cache-control': entry.cacheControl,
  });
}

/**
 * Does this look like a browser asking for a page, rather than a script asking for data?
 *
 * Only used to choose the *shape* of an error, never to gate access — so the crude read of
 * `Accept` is enough, and anything unrecognised falls back to JSON.
 */
function wantsHtml(req) {
  return String(req.headers.accept || '').includes('text/html');
}

/* ------------------------------------------------------------------ responses */
/**
 * True unless we are plainly on a local dev host.
 *
 * Same reasoning as the admin cookie's `secure` flag: nginx here does not set
 * `x-forwarded-proto`, so deriving this from that header alone would answer "not secure" in
 * production. Failing closed means the worst case is a dev box being told to use https, which
 * is loud and local, rather than production quietly shipping without transport security.
 */
function likelyHttps(req) {
  const host = String(req.headers.host || '').split(':')[0];
  const local = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  return !local || (req.headers['x-forwarded-proto'] || '').includes('https');
}

function baseHeaders(req) {
  const headers = {
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'x-frame-options': 'DENY',
    'permissions-policy': 'geolocation=(self), camera=(), microphone=(), payment=(), usb=()',
    'content-security-policy': [
      "default-src 'self'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "form-action 'self'",
      "object-src 'none'",
      // GA4 and Google AdSense loaders and network scripts.
      //
      // No 'unsafe-inline' here on purpose. This app writes upstream strings into innerHTML in
      // a lot of places, and `esc()` is the first line of defence — this directive is the
      // second, and 'unsafe-inline' removes it entirely. Nothing in the app needs it: the only
      // inline <script> in index.html is the JSON-LD block, which is a data block browsers
      // never execute and CSP therefore never blocks. A nonce is not an option here because
      // the service worker caches index.html, so a per-response nonce would go stale in the
      // cached shell and block the app's own scripts on the next launch.
      "script-src 'self' https://www.googletagmanager.com https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.google.com https://*.doubleclick.net https://adservice.google.com https://www.googletagservices.com https://*.adtrafficquality.google https://www.clarity.ms https://*.clarity.ms https://static.cloudflareinsights.com",
      "frame-src 'self' https://googleads.g.doubleclick.net https://*.googlesyndication.com https://*.google.com https://*.doubleclick.net https://*.adtrafficquality.google",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      // Tile hosts, app assets, and Google AdSense creative images
      "img-src 'self' data: blob: https://*.basemaps.cartocdn.com https://server.arcgisonline.com https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.google.com https://*.doubleclick.net https://*.google-analytics.com https://*.adtrafficquality.google https://*.clarity.ms https://*.bing.com",
      // Wildcard rather than the ep2 host alone: AdSense's traffic-quality beacon rotates
      // across ep1/ep2, and pinning one of them meant the other was blocked on every single
      // page load — two console errors a visit, and Google's invalid-traffic signal never
      // arriving.
      "connect-src 'self' https://*.basemaps.cartocdn.com https://server.arcgisonline.com https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.google.com https://*.doubleclick.net https://*.adtrafficquality.google https://*.clarity.ms https://*.bing.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "manifest-src 'self'",
    ].join('; '),
  };
  // Without this a rider's very first request of the day — the one they make by typing the
  // host, before any redirect — travels in plaintext and is there to be intercepted. The
  // marketing site next door has carried this header all along; the app that handles the
  // location fixes and the push subscriptions did not.
  if (likelyHttps(req)) {
    headers['strict-transport-security'] = 'max-age=31536000; includeSubDomains';
  }
  const origin = req.headers.origin;
  if (origin && (ALLOWED_ORIGINS.includes('*') || ALLOWED_ORIGINS.includes(origin))) {
    headers['access-control-allow-origin'] = origin;
    headers.vary = 'Origin, Accept-Encoding';
  } else {
    headers.vary = 'Accept-Encoding';
  }
  return headers;
}

async function sendBuffer(req, res, status, buffer, headers) {
  const merged = { ...baseHeaders(req), ...headers };
  const type = merged['content-type'] || '';
  const accept = String(req.headers['accept-encoding'] || '');

  if (buffer.length > 1024 && COMPRESSIBLE.test(type) && !merged['content-encoding']) {
    try {
      if (/\bbr\b/.test(accept)) {
        buffer = await brotli(buffer); merged['content-encoding'] = 'br';
      } else if (/\bgzip\b/.test(accept)) {
        buffer = await gzip(buffer); merged['content-encoding'] = 'gzip';
      }
    } catch { /* fall through uncompressed */ }
  }

  merged['content-length'] = buffer.length;
  res.writeHead(status, merged);
  res.end(req.method === 'HEAD' ? undefined : buffer);
}

/**
 * Every event the app is allowed to count. Adding one is a deliberate edit here, which is the
 * point: the set of things measured stays small, readable, and obviously free of anything that
 * describes a person rather than a feature.
 */
/* ------------------------------------------------------------------ event detail
 *
 * `detail` is the one free-text-shaped column in `events`, and both CLAUDE.md and
 * web/privacy.html promise a rider that what they type never reaches it — that a bus number is
 * "checked to be a valid number plate before it is stored, so it cannot carry a message".
 *
 * That check did not exist. The client's raw input was sliced to 150 characters and stored, so
 * the live table holds `0712\`, `GJ--18---ZT---1865`, a PNR, and `24AAACG5587H1ZL` — a GSTIN
 * tax-ID shape — all typed into the plate box by people who then gave up. Every one of those is
 * exactly the "anything else you type" the policy says is never recorded.
 *
 * So detail is now allowlisted by shape, per event, here on the server: the same reasoning as
 * STAT_EVENTS below, and for the same reason it lives server-side — a client bug or a hostile
 * caller must not be able to turn this column into somewhere to keep text about a person.
 * A value that does not match its event's shape is dropped; the event itself still counts.
 */
const GJ_PLATE_RE = /^GJ-?\d{1,2}-?[A-Z]{1,3}-?\d{1,4}$/;
const ROUTE_PAIR_RE = /^\d{1,7}>\d{1,7}$/;
const ALERT_KIND_RE = /^(approaching|departed)$/;
/** A plate plus why the poll failed, e.g. `GJ-18-Z-9339:http-502`. */
const TRACK_FAIL_RE = /^GJ-?\d{1,2}-?[A-Z]{1,3}-?\d{1,4}:[a-z]+(-\d{3})?$/;
/** Two gazetteer station names, never typed text — Routes only emits names it picked itself. */
const STATION_PAIR_RE = /^[A-Za-z઀-૿][A-Za-z઀-૿ ().-]{0,60} to [A-Za-z઀-૿][A-Za-z઀-૿ ().-]{0,60}$/;

const PLATE_DETAIL_EVENTS = new Set([
  'act:track', 'act:track-from-home', 'first-search:plate', 'act:share', 'act:share-whatsapp', 'act:save', 'act:unsave',
]);

function safeDetail(name, raw) {
  const value = String(raw ?? '').trim().slice(0, 150);
  if (!value) return '';

  if (PLATE_DETAIL_EVENTS.has(name)) {
    // Collapse the repeated dashes and stray spacing a thumb produces, then require a real
    // Gujarat plate. `GJ--18---ZT---1865` is recovered; `0712\` and a GSTIN are not.
    const plate = value.toUpperCase().replace(/\s+/g, '').replace(/-{2,}/g, '-');
    return GJ_PLATE_RE.test(plate) ? plate : '';
  }
  if (name === 'err:track-failed' || name === 'err:timeout') {
    // Only the plate half is normalised. Whitespace must NOT be stripped from the whole value:
    // doing that collapsed "whatever they typed" into one `[a-z]+` token that matched, which is
    // precisely the free-text leak this function exists to close.
    const [rawPlate, ...rest] = value.split(':');
    const plate = rawPlate.trim().toUpperCase().replace(/\s+/g, '').replace(/-{2,}/g, '-');
    const candidate = `${plate}:${rest.join(':')}`;
    return TRACK_FAIL_RE.test(candidate) ? candidate : '';
  }
  if (name === 'act:search-route' || name === 'inactive:no-buses-found' || name === 'miss:no-buses' || name === 'act:commute-add' || name === 'act:commute-remove') {
    return ROUTE_PAIR_RE.test(value) ? value : '';
  }
  if (name === 'first-search:route') return STATION_PAIR_RE.test(value) ? value : '';
  if (name === 'act:alert-on') return ALERT_KIND_RE.test(value) ? value : '';

  // Everything else carries no detail at all. Deliberately a closed list: a new event that
  // wants one has to say so here, which is the moment to ask whether it should.
  return '';
}

const STAT_EVENTS = new Set([
  // which screens get used
  'screen:home', 'screen:track', 'screen:routes', 'screen:nearby', 'screen:settings',
  // what people actually do
  'act:alert-on', 'act:alert-off', 'act:alert-nudge-shown', 'act:alert-nudge-off', 'act:save', 'act:unsave', 'act:share', 'act:share-whatsapp', 'act:route-view', 'act:open-maps',
  'act:report-occupancy', 'act:report-status', 'act:report-undo', 'act:report-open', 'act:report-resolve',
  'act:pnr', 'act:helpline', 'act:locate', 'act:set-stop', 'act:commute-add', 'act:commute-remove',
  // onboarding, which is where people are lost or kept
  'onboard:tour-start', 'onboard:tour-done', 'onboard:tour-skip',
  'onboard:primer-shown', 'onboard:install-shown', 'onboard:install-accepted', 'act:install-from-header',
  'act:feedback-open', 'act:feedback-sent',
  'act:rate-nudge-shown', 'act:rate-nudge-later', 'act:rate-nudge-rated',
  // how it is being run and configured
  'app:standalone', 'app:browser', 'app:offline',
  'set:lang-en', 'set:lang-gu', 'set:theme-dark', 'set:theme-light', 'set:theme-system',
  'set:text-large', 'set:map-standard', 'set:map-detailed', 'set:map-roads', 'set:map-satellite',
  // where riders arrive from, which says whether shared links and the install are working
  'entry:direct', 'entry:deep-link-plate', 'entry:deep-link-route', 'entry:notification',
  // features whose usage decides whether they earn their maintenance
  'act:track', 'act:track-from-home', 'act:show-departed',
  'act:pnr-found', 'act:pnr-missing', 'act:map-fullscreen', 'act:routes-map',
  'act:filter-service', 'act:sort-change', 'act:try-tomorrow',
  // Emitted by the client since before this list existed, but never added to it — so enforcing
  // the list without them would have silently deleted five real signals, including the entire
  // first-search/first-action funnel. `first-action:*` and `first-search:*` are built from a
  // template in stats.js; every value either call site can produce is spelled out here, which
  // is the point of a closed list.
  'act:search-route', 'inactive:no-buses-found',
  'first-search:plate', 'first-search:route',
  'first-action:track-plate', 'first-action:track-from-home',
  'first-action:nearby-locate', 'first-action:search-route', 'act:swap-stations', 'act:recent-tap',
  'act:support-tap', 'act:test-notification',
  // things going wrong where only the client can see them
  'err:api', 'err:offline-view', 'err:no-data', 'err:location-denied', 'err:push-denied',
  'err:timeout', 'err:track-failed', 'err:routes-empty',

  // How the app performs on real phones and real networks. Measured on the device because a
  // server timing of 14ms says nothing about a rider on 3G in Morbi.
  'perf:boot-fast', 'perf:boot-ok', 'perf:boot-slow',
  'net:4g', 'net:3g', 'net:2g', 'net:slow',
  'screen:small', 'screen:large',

  // Where the app fails to answer a question someone asked, which is where features come from.
  'miss:station', 'miss:no-buses', 'miss:no-trip',

  // How long a screen actually held attention. Bucketed, never a timestamp trail.
  'dwell:track-long', 'dwell:routes-long', 'dwell:home-long',
]);

/* ------------------------------------------------------------------ metrics helpers */

const IST_HOUR = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23',
});
const istHour = () => IST_HOUR.format(new Date()).padStart(2, '0');

/** A client-generated id: opaque, bounded, and never interpreted. */
/** Never let learning a name break the request that supplied it. */
function learnStations(pairs) {
  try { db.stations.learn(pairs); } catch { /* the gazetteer is a convenience, not a dependency */ }
}

const idish = (v) => (/^[A-Za-z0-9_-]{8,64}$/.test(String(v || '')) ? String(v) : '');

/**
 * Which kind of device asked, in three buckets.
 *
 * Deliberately coarse. A full user-agent string is close to a fingerprint — enough entropy to
 * single someone out — while "android / ios / desktop" answers the only question worth asking
 * (where should effort go) and identifies nobody.
 */
function platformOf(ua = '') {
  const s = String(ua);
  if (/android/i.test(s)) return 'android';
  if (/iphone|ipad|ipod/i.test(s)) return 'ios';
  if (/mobile/i.test(s)) return 'other-mobile';
  return 'desktop';
}

/* ------------------------------------------------------------------ admin */

const sendHtml = (req, res, status, html, nonce) => sendBuffer(req, res, status, Buffer.from(html), {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  // The dashboard is the one page that must never be indexed or embedded anywhere.
  'x-robots-tag': 'noindex, nofollow',
  // The app's policy is `script-src 'self'`, which blocks inline scripts — and the dashboard is
  // a single self-contained page with its own. A per-response nonce lets exactly that one
  // script run, rather than allowing inline scripts across the whole origin, which would undo
  // the protection everywhere for the sake of one page nobody but the owner ever loads.
  'content-security-policy': [
    "default-src 'self'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "object-src 'none'",
    `script-src 'self' 'nonce-${nonce}'`,
    "script-src-attr 'unsafe-inline'",
    `style-src 'self' 'nonce-${nonce}'`,
    // A nonce covers <style> blocks but not inline style attributes, and the bars size
    // themselves with one. Scoped to attributes only, so a <style> block still needs the nonce.
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob: https://*.basemaps.cartocdn.com https://server.arcgisonline.com https://*.tile.openstreetmap.org https://unpkg.com",
    "connect-src 'self' https://*.basemaps.cartocdn.com",
  ].join('; '),
});

async function handleAdmin(req, res, url) {
  // Unset password means the surface does not exist. A deployment that forgets to configure it
  // is closed rather than open, and 404 rather than 403 so its absence is not advertised.
  if (!admin.enabled) return send(req, res, 404, { error: 'not found' });

  const ip = clientIp(req);
  const nonce = crypto.randomBytes(16).toString('base64');
  const authed = admin.validSession(admin.readCookie(req.headers.cookie));
  // Secure unless we are plainly on a local dev host. Deriving this from `x-forwarded-proto`
  // alone silently produced a cookie without `Secure` in production, because nginx here does
  // not set that header — and a session cookie that will ride along a plaintext request is
  // exactly the thing the flag exists to prevent. Failing *closed* means the worst case is a
  // dev box that cannot log in over http, which is loud and harmless.
  const host = String(req.headers.host || '').split(':')[0];
  const local = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  const secure = !local || (req.headers['x-forwarded-proto'] || '').includes('https');

  if (req.method === 'POST' && url.pathname === '/admin/login') {
    const blockedFor = admin.loginBlocked(ip);
    if (blockedFor) {
      return sendHtml(req, res, 429, adminLogin(nonce, `Too many attempts. Try again in ${blockedFor}s.`), nonce);
    }
    const body = await readJson(req).catch(() => null);
    if (!admin.checkPassword(body?.password)) {
      admin.noteFailure(ip);
      log('warn', 'admin login failed', { ip });
      return sendHtml(req, res, 401, adminLogin(nonce, 'That is not the password.'), nonce);
    }
    admin.noteSuccess(ip);
    log('info', 'admin login', { ip });
    return sendBuffer(req, res, 204, Buffer.alloc(0), {
      'set-cookie': admin.sessionCookie(admin.issueSession(), { secure }),
    });
  }

  if (req.method === 'POST' && url.pathname === '/admin/logout') {
    return sendBuffer(req, res, 204, Buffer.alloc(0), { 'set-cookie': admin.clearCookie() });
  }

  if (url.pathname === '/admin/stats') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    return send(req, res, 200, cachedAdminStats(resolveAdminRange(url)), { 'cache-control': 'no-store' });
  }

  if (url.pathname.startsWith('/admin/raw/') || url.pathname === '/admin/raw' || url.pathname === '/admin/table') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    const match = url.pathname.match(/^\/admin\/raw\/([A-Za-z0-9_]+)/);
    const name = match ? match[1] : (url.searchParams.get('name') || 'bus_positions');
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const limit = Math.min(5000, Math.max(1, Number(url.searchParams.get('limit')) || 50));
    const search = url.searchParams.get('search') || '';
    const sort = url.searchParams.get('sort') || '';
    const order = url.searchParams.get('order') || 'DESC';
    return send(req, res, 200, db.queryTable(name, { page, limit, search, sortBy: sort, sortOrder: order }), { 'cache-control': 'no-store' });
  }

  if (url.pathname === '/admin/database-info') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    return send(req, res, 200, db.databaseInfo(), { 'cache-control': 'no-store' });
  }

  if (url.pathname === '/admin/probe' && req.method === 'POST') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    const body = await readJson(req).catch(() => null);
    const started = Date.now();
    try {
      let service = body?.service || 'Service.asmx';
      let method = body?.method || 'Page_GetVehicleDetails';
      let params = body?.params || {};
      let resText;
      if (body?.target === 'plate') {
        const plate = String(body.plate || '').trim();
        service = 'TrackingService.asmx';
        method = 'GetVehicleCurrentStatus_V1';
        params = { VehicleNo: plate, ScheduleDate: db.today() };
        resText = await gsrtc.vehicleStatus(plate);
      } else if (body?.target === 'timetable') {
        service = 'TransistService.asmx';
        method = 'Page_GetSourceDestinationWiseBusList_V1';
        params = {
          from: String(body.from || '464'),
          to: String(body.to || '470'),
          date: body.date || db.today(),
        };
        resText = await gsrtc.timetable(params);
      } else {
        resText = await upstreamCall(service, method, params);
      }
      const ms = Date.now() - started;
      return send(req, res, 200, {
        ok: true,
        ms,
        service,
        method,
        params,
        response: resText,
      }, { 'cache-control': 'no-store' });
    } catch (err) {
      return send(req, res, 200, {
        ok: false,
        ms: Date.now() - started,
        error: err.message,
      }, { 'cache-control': 'no-store' });
    }
  }

  if (url.pathname === '/admin/banner') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    if (req.method === 'POST') {
      const body = await readJson(req).catch(() => null);
      db.state.set('broadcast_banner', JSON.stringify({
        enabled: Boolean(body?.enabled),
        // Capped, because this is the one string in the system that an operator types and every
        // rider is shown. A banner longer than this is not a banner.
        message: String(body?.message || '').trim().slice(0, BANNER_MAX),
        type: BANNER_TYPES.includes(body?.type) ? body.type : 'info',
        updatedAt: Date.now(),
      }));
      return send(req, res, 200, { ok: true }, { 'cache-control': 'no-store' });
    }
    return send(req, res, 200, storedBanner(), { 'cache-control': 'no-store' });
  }

  if (url.pathname === '/admin/explore/trigger' && req.method === 'POST') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    const result = await harvest.runNow(db);
    return send(req, res, 200, result, { 'cache-control': 'no-store' });
  }

  if (url.pathname === '/admin/geocode/trigger' && req.method === 'POST') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    const result = await geocode.runNow(db);
    return send(req, res, 200, result, { 'cache-control': 'no-store' });
  }

  if (url.pathname === '/admin/gazetteer/trigger' && req.method === 'POST') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    const result = gazetteer.runNow(db);
    return send(req, res, 200, result, { 'cache-control': 'no-store' });
  }

  if (url.pathname === '/admin/client-error-status' && req.method === 'POST') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    const body = await readJson(req).catch(() => null);
    let ok = false;
    if (body?.all && body?.status) {
      ok = db.clientErrors.markAllFixed() >= 0;
    } else if (body?.message && body?.status) {
      ok = db.clientErrors.updateStatusByMessage(body.message, body.status);
    } else {
      ok = db.clientErrors.updateStatus(body?.id, body?.status);
    }
    return send(req, res, ok ? 200 : 400, { ok }, { 'cache-control': 'no-store' });
  }

  if (url.pathname === '/admin/feedback-status' && req.method === 'POST') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    const body = await readJson(req).catch(() => null);
    if (!body?.id) return send(req, res, 400, { error: 'missing id' });
    db.feedback.setHandled(body.id, body.handled);
    return send(req, res, 200, { ok: true }, { 'cache-control': 'no-store' });
  }

  /*
   * Withhold one submission from the public average and the published figures, or restore it.
   * The row itself is never rewritten — see db.feedback.setHidden for why the panel offers no
   * way to change a rating or a message.
   */
  if (url.pathname === '/admin/feedback-hide' && req.method === 'POST') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    const body = await readJson(req).catch(() => null);
    if (!body?.id) return send(req, res, 400, { error: 'missing id' });
    db.feedback.setHidden(body.id, body.hidden);
    return send(req, res, 200, { ok: true }, { 'cache-control': 'no-store' });
  }

  /*
   * Register or drop this browser as somewhere operational alerts can go.
   *
   * Behind the same auth as the rest of the dashboard, and storing exactly what Web Push needs:
   * an endpoint and the two keys. That is the owner's own device by definition — whoever is
   * signed in here — so there is no identity to attach and none is kept.
   */
  if (url.pathname === '/admin/push/subscribe' && req.method === 'POST') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    const body = await readJson(req).catch(() => null);
    const { endpoint, p256dh, auth: authKey, label } = body || {};
    if (!endpoint || !p256dh || !authKey) return send(req, res, 400, { error: 'incomplete subscription' });
    db.ownerSubs.upsert({ endpoint, p256dh, auth: authKey, label: label || '' });
    return send(req, res, 200, { ok: true, ...watch.status() }, { 'cache-control': 'no-store' });
  }

  if (url.pathname === '/admin/push/unsubscribe' && req.method === 'POST') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    const body = await readJson(req).catch(() => null);
    if (!body?.endpoint) return send(req, res, 400, { error: 'missing endpoint' });
    db.ownerSubs.remove(body.endpoint);
    return send(req, res, 200, { ok: true, ...watch.status() }, { 'cache-control': 'no-store' });
  }

  /* Proves the whole chain — keys, encryption, the push service, the service worker — reaches
     the phone in the pocket. An alerting channel nobody has ever tested is not a channel. */
  if (url.pathname === '/admin/push/test' && req.method === 'POST') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    const reached = await push.sendOwnerTest();
    return send(req, res, 200, { ok: reached > 0, reached }, { 'cache-control': 'no-store' });
  }

  if (url.pathname === '/admin/push/status' && req.method === 'GET') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    const endpoint = url.searchParams.get('endpoint') || '';
    return send(req, res, 200, {
      ...watch.status(),
      thisDevice: endpoint ? db.ownerSubs.has(endpoint) : false,
    }, { 'cache-control': 'no-store' });
  }

  if (url.pathname === '/admin/sponsors' && req.method === 'GET') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    return send(req, res, 200, {
      sponsors: db.sponsors.list(),
      summary: db.sponsors.summary(),
      contact: db.sponsors.contact(),
    }, { 'cache-control': 'no-store' });
  }

  if (url.pathname === '/admin/sponsors' && req.method === 'POST') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    const b = await readJson(req).catch(() => null);
    if (!b || !b.name) return send(req, res, 400, { error: 'name required' });
    // The DB rejects a non-http(s) image or link by storing ''. Refuse here so the owner is told,
    // rather than silently saving a banner that can never serve because it has no usable image.
    if (b.id) {
      const ok = db.sponsors.update(b.id, b);
      return send(req, res, ok ? 200 : 404, { ok }, { 'cache-control': 'no-store' });
    }
    const id = db.sponsors.create(b);
    const saved = db.sponsors.get(id);
    const warn = (b.image && !saved.image) || (b.link && !saved.link)
      ? 'image and link must be full http(s) URLs — one was dropped' : '';
    return send(req, res, 200, { ok: true, id, warn }, { 'cache-control': 'no-store' });
  }

  if (url.pathname === '/admin/sponsors/toggle' && req.method === 'POST') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    const b = await readJson(req).catch(() => null);
    if (!b?.id) return send(req, res, 400, { error: 'missing id' });
    db.sponsors.setActive(b.id, b.active);
    return send(req, res, 200, { ok: true }, { 'cache-control': 'no-store' });
  }

  if (url.pathname === '/admin/sponsors/delete' && req.method === 'POST') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    const b = await readJson(req).catch(() => null);
    if (!b?.id) return send(req, res, 400, { error: 'missing id' });
    db.sponsors.remove(b.id);
    return send(req, res, 200, { ok: true }, { 'cache-control': 'no-store' });
  }

  if (url.pathname === '/admin/sponsor-contact' && req.method === 'POST') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    const b = await readJson(req).catch(() => null);
    db.sponsors.setContact(b?.url || '', b?.label || '');
    return send(req, res, 200, { ok: true, contact: db.sponsors.contact() }, { 'cache-control': 'no-store' });
  }

  if (url.pathname === '/admin/maintain' && req.method === 'POST') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    // The same windows the scheduled sweep uses, and for the same reason: 90 days is what the
    // privacy policy promises riders, not maintain()'s own shorter default. Calling it bare
    // here meant one press of "Run retention sweep now" quietly deleted thirty days more than
    // the panel above the button says it keeps.
    const result = await db.maintainAsync(RETENTION);
    return send(req, res, 200, result, { 'cache-control': 'no-store' });
  }

  // Narrow, bound-parameter CRUD for the one table riders actually depend on being correct —
  // deliberately not a generic writable-table endpoint (that stays read-only via queryTable/
  // executeSql). Fixing a wrong alias here used to mean hand-editing SEED_COLLOQUIAL_ALIASES in
  // source and redeploying; this lets it happen from the dashboard instead.
  /*
   * Paged access to the diagnostics tables behind the Search Intel page.
   *
   * Those tables used to be read only as a fixed slice bundled into /admin/stats, which is
   * refetched every 20s — so "how much history can the owner see" was really "how much history
   * fits in a payload we resend three times a minute", and the answer was 20 rows. That is not a
   * crash log. They page through this instead, and the slice in /admin/stats stays small because
   * it now only has to fill the first screen.
   *
   * `table` is a key into a fixed map, never a table name from the request, so there is no path
   * from the query string to a SQL identifier.
   */
  if (url.pathname === '/admin/telemetry') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    const SOURCES = {
      crashes: (opts) => db.clientErrors.page(opts),
      pnr: (opts) => db.pnrLookups.page(opts),
      timetable: (opts) => db.timetableSearches.page(opts),
      missed: (opts) => db.missedSearches.page(opts),
      dispatches: (opts) => db.liveDispatches.page(opts),
      saved_buses: (opts) => db.savedItems.pageBuses(opts),
      saved_commutes: (opts) => db.savedItems.pageCommutes(opts),
    };
    const source = SOURCES[url.searchParams.get('table') || ''];
    if (!source) return send(req, res, 400, { error: 'unknown table' }, { 'cache-control': 'no-store' });
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const limit = Math.min(5000, Math.max(1, Number(url.searchParams.get('limit')) || 25));
    const search = url.searchParams.get('search') || '';
    const status = url.searchParams.get('status') || '';
    return send(req, res, 200, source({ page, limit, search, status }), { 'cache-control': 'no-store' });
  }

  if (url.pathname === '/admin/aliases') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    if (req.method === 'GET') {
      const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
      const limit = Math.min(5000, Math.max(1, Number(url.searchParams.get('limit')) || 50));
      const search = url.searchParams.get('search') || '';
      return send(req, res, 200, db.stationAliases.list({ page, limit, search }), { 'cache-control': 'no-store' });
    }
    if (req.method === 'POST') {
      const body = await readJson(req).catch(() => null);
      try {
        const row = db.stationAliases.upsert(body || {});
        return send(req, res, 200, { ok: true, row }, { 'cache-control': 'no-store' });
      } catch (err) {
        return send(req, res, 400, { ok: false, error: err.message }, { 'cache-control': 'no-store' });
      }
    }
    if (req.method === 'DELETE') {
      const name = url.searchParams.get('name') || '';
      const changes = db.stationAliases.remove(name);
      return send(req, res, 200, { ok: true, changes }, { 'cache-control': 'no-store' });
    }
  }

  // Bound-parameter lookups for the admin drawer — replaced call sites that used to build
  // free-SQL query text by string-concatenating a session id or plate into it. That endpoint
  // (/admin/sql) and its SQL Studio view were removed in v1.63.5; these are the only way in.
  if (url.pathname === '/admin/session-detail') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    const id = url.searchParams.get('id') || '';
    const row = db.analytics.sessionDetail(id, 200);
    return send(req, res, row ? 200 : 404, row || { error: 'not found' }, { 'cache-control': 'no-store' });
  }

  if (url.pathname === '/admin/gps-trail') {
    if (!authed) return send(req, res, 401, { error: 'not signed in' });
    const plate = url.searchParams.get('plate') || '';
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit')) || 200));
    return send(req, res, 200, { plate, points: db.busPositions.historyFuzzy(plate, limit) }, { 'cache-control': 'no-store' });
  }

  if (url.pathname !== '/admin') return send(req, res, 404, { error: 'not found' });
  return sendHtml(req, res, 200, authed ? adminPage(nonce) : adminLogin(nonce), nonce);
}

/**
 * Everything the dashboard shows.
 *
 * Every figure is an aggregate keyed on a bus, a route or an endpoint — never on a person.
 * There is no identifier in the database to group by, which is what keeps the app's own
 * "no tracking" promise true by construction rather than by good intentions.
 */
/**
 * Turns "470>462" into "Rajkot to Morbi".
 *
 * Falls back to the bare id for anything not yet learned, rather than hiding the row: a route
 * nobody has autocompleted is still a route somebody searched, and dropping it would quietly
 * understate the numbers.
 */
function namedRoutes(rows) {
  const ids = rows.flatMap((r) => String(r.key).split('>'));
  const names = db.stations.names(ids);
  return rows.map((r) => {
    const [from, to] = String(r.key).split('>');
    return { ...r, key: `${names[from] || from} to ${names[to] || to}` };
  });
}

/**
 * The dashboard's own numbers, computed at most once a minute per range.
 *
 * adminStats() makes about fifty synchronous SQLite calls, and node:sqlite is synchronous on a
 * single-threaded server: while it runs, nothing else is served. On 2026-08-28 one range
 * (days=90) took long enough that the dashboard's auto-refresh retried before the first call
 * had returned, each retry queueing another full run behind the last. The result was 504s on
 * /, /api/status, /api/stat and every static asset — the whole site down for every rider,
 * because the owner had a browser tab open.
 *
 * A minute-stale figure on an internal dashboard costs nothing, and the cache is what stops a
 * retry storm turning one slow query into an outage. Keyed by range so switching the picker
 * still recomputes.
 */
const ADMIN_STATS_TTL_MS = 60000;
const adminStatsCache = new Map();

/**
 * Turns the dashboard's date-range picker into a concrete `{from, to, isAll}` — either the
 * original fixed day-count (`?days=N`, `0`/`all` meaning all-time) or an explicit `?from=&to=`
 * (IST day strings), which is what the Yesterday/This Week/Last Week presets and the custom
 * range picker send. Reuses `db.analytics.range()` for the day-count path so that behaviour is
 * unchanged; the explicit path just validates and orders the two dates.
 */
function resolveAdminRange(url) {
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  const dayRe = /^\d{4}-\d{2}-\d{2}$/;
  if (from && to && dayRe.test(from) && dayRe.test(to)) {
    return from <= to ? { from, to, isAll: false } : { from: to, to: from, isAll: false };
  }
  const rawDays = url.searchParams.get('days');
  const isAll = rawDays === '0' || rawDays === 'all' || rawDays === 'ALL';
  const days = isAll ? 0 : Math.min(3650, Math.max(1, Number(rawDays) || 1));
  const range = db.analytics.range(days);
  return { from: range.from, to: range.to, isAll: range.isAll };
}

function cacheKey({ from, to, isAll }) { return isAll ? 'all' : `${from}_${to}`; }

/** The immediately preceding period of equal length, for the dashboard's "vs previous period" deltas. */
function previousRange({ from, to, isAll }) {
  if (isAll) return null;
  const days = Math.round((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000) + 1;
  const shift = (day, delta) => {
    const d = new Date(`${day}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + delta);
    return d.toISOString().slice(0, 10);
  };
  return { from: shift(from, -days), to: shift(from, -1) };
}

function cachedAdminStats(range) {
  const key = cacheKey(range);
  const hit = adminStatsCache.get(key);
  const isPast = range.to && range.to < db.today();
  const ttl = isPast ? 300000 : ADMIN_STATS_TTL_MS;
  if (hit && Date.now() - hit.at < ttl) return hit.body;
  const body = adminStats(range);
  adminStatsCache.set(key, { at: Date.now(), body });
  // Ranges are a short fixed list in the UI; this only guards against a crafted `days`.
  if (adminStatsCache.size > 24) {
    for (const k of adminStatsCache.keys()) { adminStatsCache.delete(k); if (adminStatsCache.size <= 12) break; }
  }
  return body;
}

function adminStats({ from, to, isAll }) {
  const day = db.today();
  // "Today" (from === to === today) keeps the single-day metrics.* helpers (totalFor/top,
  // keyed on `day` directly) rather than the *Range variants — every other selection, including
  // a single day that is not today (Yesterday, or a one-day custom range), uses the ranged form.
  const isRange = !(from === to && from === day);
  // The immediately preceding period of equal length, so the dashboard can show "+12% vs
  // previous period" next to the range-scoped KPIs — skipped for "All time", which has no
  // meaningful predecessor.
  const prev = previousRange({ from, to, isAll });
  const prevCounts = prev ? db.analytics.countsRange(prev.from, prev.to) : null;
  const compare = prev && prevCounts ? {
    devices: prevCounts.devices,
    sessions: prevCounts.sessions,
    requests: db.metrics.totalRange('endpoint', prev.from, prev.to),
    gsrtcRequests: db.gsrtcCalls.stats(prev.from, prev.to).total,
  } : null;
  const dbInfo = db.databaseInfo();
  return {
    day,
    range: { from, to, isAll: Boolean(isAll) },
    compare,
    // The banner as it currently stands, so the dashboard's form can show its real state. It
    // used to render blank and unchecked however loud a notice was live, which meant the owner
    // had no way to tell an announcement was still up — or to take it down deliberately.
    banner: storedBanner(),
    server: {
      version: PKG.version,
      uptimeSec: Math.round((Date.now() - STARTED) / 1000),
      memoryMb: Math.round(process.memoryUsage().rss / 1048576),
      node: process.version,
      cacheEntries: cache.map.size,
      dbInfo,
    },
    traffic: {
      requests: isRange ? db.metrics.totalRange('endpoint', from, to) : db.metrics.totalFor('endpoint', day),
      byEndpoint: isRange ? db.metrics.topOverRange('endpoint', { from, to, limit: 50 }) : db.metrics.top('endpoint', { day, limit: 50 }),
      dailyRequests: db.metrics.daily('endpoint', isAll ? 365 : 30),
    },
    gsrtc: db.gsrtcCalls.stats(from, to, isAll),
    subsystems: {
      token: tokenProvider.getStatus?.() || null,
      phone: phoneProxy.getStatus?.() || null,
      prewarmer: corridorPrewarmer.config?.enabled ? { enabled: true, isCommuterHours: corridorPrewarmer.isCommuterHours?.() } : null,
    },
    buses: {
      lookupsToday: isRange ? db.metrics.totalRange('plate', from, to) : db.metrics.totalFor('plate', day),
      topPlates: isRange ? db.metrics.topOverRange('plate', { from, to, limit: 60 }) : db.metrics.top('plate', { day, limit: 60 }),
      watchedNow: tracker.stats().watching,
      activeWatched: tracker.watchingList(60),
    },
    routes: {
      searchesToday: isRange ? db.metrics.totalRange('route', from, to) : db.metrics.totalFor('route', day),
      topRoutes: namedRoutes(isRange ? db.metrics.topOverRange('route', { from, to, limit: 60 }) : db.metrics.top('route', { day, limit: 60 })),
    },
    stations: {
      total: db.stations.count(),
      located: db.stations.located(),
      bySource: db.stations.bySource(),
      progress: db.stations.exploreProgress(),
      flaggedAliases: db.stationAliases.flaggedMismatches(50),
    },
    people: {
      ...db.analytics.overviewRange(from, to),
      retention: db.analytics.retention(from, to),
      cohorts: db.analytics.cohorts(isAll ? 365 : 14),
      daily: db.analytics.daily(isAll ? 365 : 30),
      hours: db.analytics.hoursRange(from, to),
      platforms: db.analytics.platformsRange(from, to),
      entries: db.analytics.entriesRange(from, to),
      firstScreens: db.analytics.firstScreens(from, to),
      // What riders came to do, and what they looked up first. Written on every session since
      // the columns existed and, until now, read by nothing.
      firstActions: db.analytics.firstActions(from, to),
      firstPlates: db.analytics.firstSearches('plate', from, to, 12),
      firstRoutes: db.analytics.firstSearches('route', from, to, 12),
      recent: db.analytics.recentSessions(50),
      busHistory: db.analytics.busHistory(from, to, isAll ? 200 : 150),
      regulars: db.analytics.regulars(from, to, isAll ? 150 : 100),
      sessionList: db.analytics.sessionList(from, to, isAll ? 500 : 300),
      eventCounts: db.analytics.eventsRange(from, to, 200),
      funnels: {
        onboarding: db.analytics.funnelRange([
          ['Opened the app', 'app:browser'],
          ['Saw the permission ask', 'onboard:primer-shown'],
          ['Installed', 'onboard:install-accepted'],
        ], from, to),
        alerts: db.analytics.funnelRange([
          ['Tracked a bus', 'screen:track'],
          ['Saw alert option', 'act:alert-nudge-shown'],
          ['Turned on alert', 'act:alert-on'],
        ], from, to),
      },
    },
    usage: {
      byHour: db.metrics.top('hour', { day, limit: 24 }).sort((a, b) => a.key.localeCompare(b.key)),
      platforms: db.metrics.top('platform', { day, limit: 10 }),
      events: db.metrics.top('event', { day, limit: 60 }),
      dailyEvents: db.metrics.daily('event', isAll ? 365 : 14),
    },
    community: {
      occupancy: db.occupancyToday(from, to),
      replacements: db.replacementsToday(from, to),
      reportKinds: db.reportKindsToday?.(from, to) || [],
      ...db.stats(),
    },
    conductors: {
      stats: db.liveDispatches.stats?.() || { total: 0, phones: 0, depots: 0, topDepots: [], topDivisions: [] },
      recent: db.liveDispatches.recent?.(50) || [],
    },
    saved: db.savedItems.stats(),
    // Not scoped to the selected range on purpose: feedback arrives in ones and twos, and a
    // suggestion box you only see this week's entries in is one that loses things.
    feedback: {
      ...db.feedback.stats(),
      recent: db.feedback.list({ limit: 200 }),
    },
    push: push.stats(),
    tracker: tracker.stats(),
    geometry: geometry.stats(),
    uptime: uptime.all(),
    probe: probe.stats(),
    harvest: harvest.stats(),
    apiLogs: {
      ...db.apiLogs.stats(from, to),
      recent: db.apiLogs.recent(isAll ? 500 : 100),
    },
    telemetry: {
      busPositionsCount: dbInfo.counts?.bus_positions ?? db.busPositions.count(),
      timetableSearchesCount: dbInfo.counts?.timetable_searches ?? db.timetableSearches.count(),
      pnrLookupsCount: dbInfo.counts?.pnr_lookups ?? db.pnrLookups.count(),
      userLocationsCount: dbInfo.counts?.user_locations ?? db.userLocations.count(),
      pickupPointsCount: dbInfo.counts?.pickup_points ?? db.pickupPoints.count(),
      stationAliasesCount: db.stations.aliasCount?.() || 0,
      missedSearchesCount: dbInfo.counts?.missed_searches ?? db.missedSearches.count(),
      clientErrorsCount: dbInfo.counts?.client_errors ?? db.clientErrors.count(),
      dispatchesCount: dbInfo.counts?.live_dispatches ?? (db.liveDispatches.count?.() || 0),
      userLocationsHeatmap: db.userLocations.heatmap(30),
      // These feed paginated tables on the dashboard, so the cap is how much history the owner
      // can page back through — not how much is shown at once. At 20 the Search Intel page
      // could only ever answer "what happened in the last few hours", which is the opposite of
      // what a crash log is for. Sized against the live table counts and the retention sweeps
      // that bound them: client_errors is kept 30 days (160 rows live, so 500 is all of it);
      // pnr_lookups and timetable_searches are kept 60 days and run to hundreds and thousands,
      // so those stay capped — this payload is refetched every 20s and shipping 3,000 rows of
      // it would cost the 1GB box more than the extra history is worth.
      missedSearchesTop: db.missedSearches.top(null, 100),
      clientErrorsTop: db.clientErrors.top(100),
      // First screen only. Everything past it comes from /admin/telemetry, which pages properly —
      // so this no longer has to choose between the owner's history and the size of a payload
      // refetched every 20s.
      clientErrorsRecent: db.clientErrors.recent(25),
      recentTimetableSearches: db.timetableSearches.recentWithNames?.(25) || db.timetableSearches.recent(25),
      recentPnrLookups: db.pnrLookups.recent(25),
      recentLocations: db.userLocations.recent(30),
      cityBreakdown: db.analytics.cityBreakdown?.(from, to, 20) || [],
      arrivalsTopRoutes: db.analytics.arrivalsTopRoutes?.() || [],
      punctuality: db.analytics.punctualityStats?.() || null,
      pnrTopRoutes: db.pnrLookups.topRoutes?.(10) || [],
      pnrClasses: db.pnrLookups.classBreakdown?.() || [],
      missedSearchDaily: db.missedSearches.daily?.(isAll ? 60 : 14) || [],
    },
  };
}

/**
 * An error response is never cacheable.
 *
 * Cloudflare sits in front of this origin and will cache a 404 that arrives without
 * cache-control — measured on the live site: /robots.txt was requested once before the file
 * existed, and the edge then served that 404 back with `cf-cache-status: HIT` for minutes after
 * the real file was deployed. A crawler asking in that window is told the file is missing, and
 * "Google couldn't fetch it" is exactly what that looks like from the outside.
 *
 * `extra` still wins, so a caller that genuinely wants a cacheable error can say so.
 */
function send(req, res, status, body, extra = {}) {
  const noStore = status >= 400 ? { 'cache-control': 'no-store' } : null;
  return sendBuffer(req, res, status, Buffer.from(JSON.stringify(body)),
    { 'content-type': 'application/json; charset=utf-8', ...noStore, ...extra });
}

function renderBlockedHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Access Blocked — ST Tracker</title>
<style>
body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0b0f19; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; box-sizing: border-box; }
.card { background: #131c2e; border: 1px solid #ef4444; border-radius: 18px; padding: 32px 28px; max-width: 520px; width: 100%; box-shadow: 0 20px 40px -15px rgba(239,68,68,0.25); text-align: center; box-sizing: border-box; }
.tag { display: inline-block; padding: 5px 12px; background: rgba(239,68,68,0.18); color: #fca5a5; border-radius: 9999px; font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; margin-bottom: 18px; }
.icon { width: 64px; height: 64px; margin: 0 auto 18px; color: #ef4444; }
h1 { margin: 0 0 14px; font-size: 22px; font-weight: 700; color: #f87171; line-height: 1.3; }
p { margin: 0 0 16px; font-size: 14.5px; line-height: 1.65; color: #e2e8f0; text-align: left; }
.gu { margin: 0 0 20px; font-size: 14px; line-height: 1.65; color: #cbd5e1; border-top: 1px solid #24324d; padding-top: 16px; text-align: left; }
.sub { font-size: 11.5px; color: #64748b; background: #0c1322; padding: 10px 14px; border-radius: 8px; border: 1px solid #1e293b; word-break: break-all; }
</style>
</head>
<body>
<div class="card">
  <div class="tag">Access Permanently Blocked</div>
  <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="12" cy="12" r="10"></circle>
    <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line>
  </svg>
  <h1>Access Revoked / ઍક્સેસ પ્રતિબંધિત છે</h1>
  <p>Your access to ST Tracker has been permanently terminated due to abusive behavior, harassment, and severe profanity directed at the developer and the application. Verbal abuse and harassment are strictly prohibited under terms of service and applicable laws.</p>
  <p class="gu">ડેવલપર અને સેવા પ્રત્યે અસભ્ય વર્તન, અત્યંત અભદ્ર ભાષા/ગાળાગાળી અને હેરાનગતિના કારણે તમારા ડિવાઇસ અને નેટવર્ક પર ST Tracker નો ઉપયોગ કાયમ માટે પ્રતિબંધિત કરવામાં આવ્યો છે. અપશબ્દો અને ગેરવર્તણૂક કોઈપણ સંજોગોમાં સહન કરવામાં આવશે નહીં.</p>
  <div class="sub"><strong>Status:</strong> Permanently Terminated &bull; Zero Tolerance Policy</div>
</div>
<script>
try { localStorage.setItem('st_banned', '1'); sessionStorage.setItem('st_banned', '1'); document.cookie = 'st_banned=1; Path=/; Max-Age=315360000; SameSite=Lax'; } catch(e){}
</script>
</body>
</html>`;
}

/* ------------------------------------------------------------------ server */
const server = http.createServer(async (req, res) => {
  const started = process.hrtime.bigint();
  const requestId = crypto.randomUUID().slice(0, 8);
  res.setHeader('x-request-id', requestId);

  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    return send(req, res, 400, { error: 'bad request' });
  }

  const finish = (status) => {
    const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
    log(status >= 500 ? 'error' : 'info', 'request', {
      id: requestId, method: req.method, path: url.pathname, status,
      ms: elapsedMs,
    });
    if (url.pathname.startsWith('/api/')) {
      db.apiLogs.record({
        type: 'client_api',
        method: req.method,
        endpoint: url.pathname,
        status,
        durationMs: elapsedMs,
        ip: clientIp(req),
        userAgent: req.headers['user-agent'] || '',
        reqBody: url.search || '',
        resBody: `HTTP ${status}`,
      });
    }
  };
  res.on('finish', () => finish(res.statusCode));

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      ...baseHeaders(req),
      'access-control-allow-methods': 'GET, HEAD, POST, OPTIONS',
      'access-control-allow-headers': 'accept, content-type',
      'access-control-max-age': '86400',
    });
    return res.end();
  }

  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'POST') {
    return send(req, res, 405, { error: 'method not allowed' }, { allow: 'GET, HEAD, POST, OPTIONS' });
  }
  // Writes are API-only; there is nothing to POST to a static file. The admin login is the one
  // exception, and it only exists when a password has been configured.
  if (req.method === 'POST' && !url.pathname.startsWith('/api/')
      && !(admin.enabled && url.pathname.startsWith('/admin'))) {
    return send(req, res, 405, { error: 'method not allowed' }, { allow: 'GET, HEAD, OPTIONS' });
  }

  if (url.pathname === '/health') {
    const handler = routes['GET /health'];
    const { body, ttl } = await handler([], url.searchParams);
    return send(req, res, 200, body, {
      'cache-control': ttl ? `public, max-age=${ttl}` : 'no-store',
    });
  }

  const clientIpAddr = clientIp(req);
  const cookieHeader = String(req.headers.cookie || '');
  const cookieBanned = cookieHeader.includes('st_banned=1');
  const deviceHeader = req.headers['x-device-id'] || req.headers['x-device'];
  const queryDevice = url.searchParams.get('device');
  const cookieDeviceMatch = cookieHeader.match(/st_device(?:_id)?=([a-f0-9]{16,64})/i);
  const deviceCandidate = (typeof deviceHeader === 'string' ? deviceHeader : '') ||
    (typeof queryDevice === 'string' ? queryDevice : '') ||
    (cookieDeviceMatch ? cookieDeviceMatch[1] : '');

  const blockCheck = (url.pathname !== '/health' && url.pathname !== '/api/health') && (
    cookieBanned
      ? { blocked: true, reason: 'Abusive conduct and profanity against developer' }
      : db.blocklist.isBlocked({ ip: clientIpAddr, device: deviceCandidate })
  );

  if (blockCheck) {
    res.setHeader('Set-Cookie', 'st_banned=1; Path=/; Max-Age=315360000; SameSite=Lax');
    if (url.pathname.startsWith('/api/')) {
      return send(req, res, 403, {
        error: 'access_blocked',
        blocked: true,
        reason: 'Your access to ST Tracker has been permanently revoked due to abusive conduct, harassment, and severe profanity directed at the developer.',
        reason_gu: 'ડેવલપર અને સેવા પ્રત્યે અસભ્ય વર્તન, અત્યંત અભદ્ર ભાષા અને હેરાનગતિના કારણે તમારા ડિવાઇસ અને નેટવર્ક પર ST Tracker નો ઉપયોગ કાયમ માટે પ્રતિબંધિત કરવામાં આવ્યો છે.'
      });
    }
    if (url.pathname === '/' || url.pathname === '/index.html') {
      return sendBuffer(req, res, 403, Buffer.from(renderBlockedHtml()), {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store'
      });
    }
    return send(req, res, 403, { error: 'access_blocked', blocked: true });
  }

  // Digital Asset Links: proves to Android that this site and the TWA app are the same
  // party, which is what removes the browser chrome. Served from env so the fingerprint is
  // never committed, and 404s honestly until a signing key exists.
  if (url.pathname === '/.well-known/assetlinks.json') {
    const fingerprint = (process.env.TWA_FINGERPRINT || '').trim();
    const pkg = process.env.TWA_PACKAGE || 'in.shivrajsinh.sttracker';
    if (!fingerprint) return send(req, res, 404, { error: 'no TWA app is linked to this site' });
    return send(req, res, 200, [{
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: [fingerprint] },
    }], { 'cache-control': 'public, max-age=3600' });
  }

  /*
   * Sponsor banner image, streamed from our own origin.
   *
   * The owner sets an image URL that lives on some third-party host, but the app's CSP img-src
   * is a tight allowlist — a banner loaded straight from that host is blocked and never shows.
   * Fetching it here and serving it as `/si/<id>` puts it back under 'self', keeps the third
   * party out of the page entirely, lets us reject anything that is not actually an image, and
   * caches it so a banner seen by thousands of riders is fetched from the source once an hour,
   * not once a view.
   */
  if (url.pathname.startsWith('/si/')) {
    const id = Number(url.pathname.slice(4));
    const s = id ? db.sponsors.get(id) : null;
    if (!s || !s.image) return serveStatic(req, res, '/404.html', { status: 404 });
    const cached = sponsorImageCache.get(id);
    if (cached && Date.now() - cached.at < SPONSOR_IMG_TTL_MS) {
      return sendBuffer(req, res, 200, cached.buf, {
        'content-type': cached.type, 'cache-control': 'public, max-age=3600',
        'x-content-type-options': 'nosniff',
      });
    }
    try {
      const ac = new AbortController();
      const to = setTimeout(() => ac.abort(), 6000);
      const up = await fetch(s.image, { signal: ac.signal, redirect: 'follow' }).finally(() => clearTimeout(to));
      const type = String(up.headers.get('content-type') || '');
      if (!up.ok || !type.startsWith('image/')) return serveStatic(req, res, '/404.html', { status: 404 });
      const ab = await up.arrayBuffer();
      if (ab.byteLength > 512 * 1024) return serveStatic(req, res, '/404.html', { status: 404 }); // a banner is small
      const buf = Buffer.from(ab);
      sponsorImageCache.set(id, { buf, type, at: Date.now() });
      return sendBuffer(req, res, 200, buf, {
        'content-type': type, 'cache-control': 'public, max-age=3600',
        'x-content-type-options': 'nosniff',
      });
    } catch {
      return serveStatic(req, res, '/404.html', { status: 404 });
    }
  }

  /*
   * A sponsor click: count it, then 302 to the sponsor's own link. The destination is the URL
   * the owner stored, never anything from the request, so this cannot be turned into an open
   * redirect. Short path (/s/<id>) so it is compact in the DOM and in logs.
   */
  if (url.pathname.startsWith('/s/')) {
    const id = Number(url.pathname.slice(3));
    const s = id ? db.sponsors.get(id) : null;
    if (!s || !s.link) return serveStatic(req, res, '/404.html', { status: 404 });
    db.sponsors.recordClick(id);
    res.writeHead(302, { ...baseHeaders(req), location: s.link, 'cache-control': 'no-store' });
    return res.end();
  }

  if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) {
    return handleAdmin(req, res, url);
  }

  if (!url.pathname.startsWith('/api/')) {
    // Every distinct `/?from=..&to=..&fromName=..` link is a different URL for Google to crawl and
    // index, all showing the same shell. They were showing up in Search Console (some carrying the
    // dead 15004 id). Keep the app itself indexable and drop the parameterised copies.
    if (url.pathname === '/' && APP_LINK_PARAMS.some((k) => url.searchParams.has(k))) {
      res.setHeader('x-robots-tag', 'noindex, follow');
    }
    return serveStatic(req, res, url.pathname);
  }

  if (rateLimited(clientIp(req))) {
    return send(req, res, 429, { error: 'too many requests' }, { 'retry-after': '30' });
  }

  const segments = url.pathname.split('/').filter(Boolean);      // ['api', kind, ...rest]

  // Aggregate counters for the dashboard. Keyed on the thing requested, never on the requester
  // — there is no identifier recorded here to group by, which is what keeps the app's own
  // "no tracking" promise true by construction rather than by remembering to be careful.
  try {
    db.metrics.bump('endpoint', segments[1] || 'root');
    // Only well-formed keys are counted. The bump happens before the route handler validates
    // anything, so without this a rejected request still left its junk in the table — the QA
    // suite's own XSS probe showed up in "most tracked buses" — and anyone could have padded
    // the table with arbitrary strings simply by asking for them.
    let plate = '';
    try { plate = decodeURIComponent(segments[2] || ''); } catch {}
    if (segments[1] === 'vehicle' && /^[A-Z]{2}-?[0-9]{1,2}-?[A-Z]{0,3}-?[0-9]{1,4}$/i.test(plate)) {
      db.metrics.bump('plate', plate.toUpperCase());
    }
    if (segments[1] === 'timetable') {
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      if (/^\d{1,7}$/.test(from || '') && /^\d{1,7}$/.test(to || '')) {
        db.metrics.bump('route', `${from}>${to}`);
      }
    }
    // When the app is used, in IST — the shape of a commuter day, which is what tells you
    // whether the morning board or the evening one deserves the next piece of work.
    db.metrics.bump('hour', istHour());
    // Which platforms actually turn up. This is the number that decides whether the iOS work
    // or the Play Store wrapper is worth doing, and guessing it would be guessing badly.
    db.metrics.bump('platform', platformOf(req.headers['user-agent']));
  } catch { /* metrics are never worth failing a request over */ }

  try {
    if (req.method === 'POST') {
      // Nested paths like /api/push/subscribe or /api/internal/token need two or three segments.
      const threePart = `POST /api/${segments[1] || ''}/${segments[2] || ''}/${segments[3] || ''}`;
      const twoPart = `POST /api/${segments[1] || ''}/${segments[2] || ''}`;
      const onePart = `POST /api/${segments[1] || ''}`;
      const handler = postRoutes[threePart] || postRoutes[twoPart] || postRoutes[onePart];
      if (!handler) return send(req, res, 404, { error: 'unknown endpoint' });

      const isFeedback = segments[1] === 'feedback';
      // The phone proxy posts whole upstream responses back here (base64). VehicleMaster alone is
      // ~900KB (~1.2MB encoded), so the default 8KB cap would silently reject every large response
      // — which is exactly what left fleet/plate-search empty and timetables timing out.
      const isProxyResult = segments[1] === 'internal' && segments[2] === 'proxy' && segments[3] === 'result';
      const bodyLimit = (isFeedback || isProxyResult) ? 8 * 1024 * 1024 : MAX_BODY_BYTES;
      const payload = await readJson(req, bodyLimit);
      const sliceCount = postRoutes[threePart] ? 4 : (postRoutes[twoPart] ? 3 : 2);
      const rest = segments.slice(sliceCount);
      const { body } = await handler(rest, url.searchParams, payload, req);
      return send(req, res, 200, body, { 'cache-control': 'no-store' });
    }

    if (segments[1] === 'feedback' && segments[2] === 'screenshot') {
      const authed = admin.validSession(admin.readCookie(req.headers?.cookie));
      if (!authed) return send(req, res, 401, { error: 'unauthorized' });
      const filename = segments[3];
      if (!filename || !/^fb_\d+_[a-f0-9]+\.(jpg|png|webp)$/.test(filename)) {
        return send(req, res, 404, { error: 'not found' });
      }
      const ext = filename.split('.').pop();
      const mimeType = ext === 'png' ? 'image/png' : (ext === 'webp' ? 'image/webp' : 'image/jpeg');
      const filePath = path.join(ROOT, '.data', 'feedback-screenshots', filename);
      try {
        const data = await fsp.readFile(filePath);
        return sendBuffer(req, res, 200, data, {
          'content-type': mimeType,
          'cache-control': 'private, max-age=86400',
          'x-content-type-options': 'nosniff',
        });
      } catch {
        return send(req, res, 404, { error: 'not found' });
      }
    }

    const threePart = `GET /api/${segments[1] || ''}/${segments[2] || ''}/${segments[3] || ''}`;
    const twoPart = `GET /api/${segments[1] || ''}/${segments[2] || ''}`;
    const onePart = `GET /api/${segments[1] || ''}`;
    const handler = routes[threePart] || routes[twoPart] || routes[onePart];
    if (!handler) return send(req, res, 404, { error: 'unknown endpoint' });

    const sliceCount = routes[threePart] ? 4 : (routes[twoPart] ? 3 : 2);
    const { body, ttl, headers = {} } = await handler(segments.slice(sliceCount), url.searchParams, null, req);
    return send(req, res, 200, body, {
      'cache-control': ttl ? `public, max-age=${ttl}` : 'no-store',
      ...headers,
    });
  } catch (e) {
    if (e instanceof URIError) return send(req, res, 400, { error: 'malformed encoding' });
    if (e instanceof BadRequest) {
      return send(req, res, e.status || 400, { error: e.message, ...(e.extra || {}) });
    }
    if (e instanceof UpstreamError || e instanceof SoapError) {
      log('warn', 'upstream failure', { id: requestId, path: url.pathname, detail: e.detail, message: e.message });
      const clientMessage = (e.message || '').replace(/^[A-Za-z0-9_]+:\s*/, '');
      return send(req, res, e.status, { error: clientMessage || 'service unavailable' });
    }
    log('error', 'unhandled', { id: requestId, path: url.pathname, message: e?.message, stack: e?.stack });
    return send(req, res, 500, { error: 'internal error' });
  }
});

server.headersTimeout = 20000;
server.requestTimeout = 30000;
server.keepAliveTimeout = 65000;

try {
  db.open();
} catch (e) {
  log('error', 'database unavailable — push, history and reports are disabled', { message: e.message });
}

/**
 * Housekeeping.
 *
 * Nothing was calling the sweeps, so every table this app has ever written was growing without
 * limit — reports and fired alerts included, long before analytics existed. On a 1 GB instance
 * that is a slow leak with a hard floor. Runs shortly after boot so a fresh deploy tidies up,
 * then every six hours.
 *
 * Retention is deliberate rather than incidental: the privacy policy tells riders their
 * analytics are deleted after 90 days, and this is the code that has to make that true.
 */
/**
 * How long each table is kept. One definition, used by both the timer and the dashboard's
 * button, because the two disagreeing is not a difference anyone would notice from outside —
 * the rows are simply gone.
 */
const RETENTION = { eventKeepDays: 90, apiKeepDays: 2, busKeepDays: 3 };

let housekeepingRunning = false;
async function housekeeping() {
  if (housekeepingRunning) return;
  housekeepingRunning = true;
  try {
    db.reports.sweep();
    db.alerts.sweep();
    db.metrics.sweep(180);
    // db.maintainAsync() covers events/sessions, api_logs, bus_positions, user_locations,
    // timetable_searches, missed_searches, client_errors and pnr_lookups in chunked batches
    // so live rider traffic stays responsive during the sweep.
    // eventKeepDays is pinned to 90 explicitly — that number is the privacy policy's promise to
    // riders, not maintain()'s own shorter default, and must not silently drift under it.
    const result = await db.maintainAsync({ ...RETENTION, skipInfoCount: true });
    log('info', 'housekeeping done', { ...db.stats(), deleted: result.deleted });
  } catch (e) {
    log('warn', 'housekeeping failed', { message: e.message });
  } finally {
    housekeepingRunning = false;
  }
}
setTimeout(housekeeping, 60000).unref();
setInterval(housekeeping, 6 * 3600 * 1000).unref();

if (probe.config?.enabled) probe.start();
// Only worth running when there is somewhere for an alert to go; start() is a no-op otherwise.
watch.start();
loopLag.start((ms) => log('warn', 'event loop stalled', { ms }));
if (harvest.config?.enabled) harvest.start(db);
if (geocode.config?.enabled) geocode.start(db);
if (conductors.stats().enabled) conductors.start();
if (corridorPrewarmer.config?.enabled) {
  corridorPrewarmer.start(async (from, to, date) => {
    const key = `tt:${from}:${to}:${date}:0:1:80`;
    const { data } = await cached(key, TTL.timetable,
      () => gsrtc.timetable({ from, to, date, type: '0', page: 1, pageSize: 80 }),
      { staleMs: STALE.timetable });
    if (Array.isArray(data) && data.length > 0) {
      db.timetableSearches.record({
        fromId: from,
        toId: to,
        date,
        totalBuses: data.length,
        resultsJson: JSON.stringify(data),
        ip: 'prewarmer',
      });
      return true;
    }
    return false;
  });
}

const restored = tracker.restore();

server.listen(PORT, BIND, () => {
  log('info', 'listening', {
    trackerRestored: restored,
    url: `http://localhost:${PORT}/`,
    upstream: new URL(upstreamConfig.host).host,
    rateLimitRpm: RATE_LIMIT_RPM,
    version: PKG.version,
  });
  // Do not pre-warm db.databaseInfo() at boot: counting every table (including multi-million-row
  // events) synchronously on the single Node thread freezes the server ~30 s on every restart.
  // Admin endpoints compute and cache databaseInfo() on demand when opened.
});

/* ------------------------------------------------------------------ lifecycle */
process.on('unhandledRejection', (e) => log('error', 'unhandledRejection', { message: String(e) }));
process.on('uncaughtException', (e) => log('error', 'uncaughtException', { message: e?.message, stack: e?.stack }));

let shuttingDown = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (shuttingDown) process.exit(1);
    shuttingDown = true;
    log('info', 'shutting down', { signal });
    server.close(async () => {
      await tracker.shutdown();   // flush the history so a deploy restarts warm
      db.apiLogs?.flush?.();
      db.close();
      process.exit(0);
    });
    setTimeout(async () => {
      await tracker.shutdown().catch(() => {});
      db.apiLogs?.flush?.();
      process.exit(0);
    }, 8000).unref();
  });
}
