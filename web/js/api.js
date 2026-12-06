/* Client side of the API. Every call goes through the app's own proxy — the browser never
   holds upstream credentials. Adds timeouts, one retry on transient failure, and request
   de-duplication so a fast-typing user does not open twenty sockets. */
import { buses, recents, lastSeen } from './store.js';

const SAME_ORIGIN = `${location.protocol}//${location.host}`;
// When the page is opened straight off the filesystem or a different dev port, fall back to the proxy.
const BASE = location.protocol === 'file:' ? 'http://localhost:8787'
  : (location.port && location.port !== '8787' && location.hostname === 'localhost')
    ? 'http://localhost:8787' : SAME_ORIGIN;

const DEFAULT_TIMEOUT = 12000;
const inflight = new Map();

export class ApiError extends Error {
  constructor(kind, message, status = 0, body = null) {
    super(message);
    this.kind = kind;          // 'network' | 'upstream' | 'http' | 'abort'
    this.status = status;
    this.body = body;
  }
}

function deviceHeader() {
  try {
    const id = localStorage.getItem('st_device_id');
    return id ? { 'x-device-id': id } : {};
  } catch {
    return {};
  }
}

async function once(path, { timeout = DEFAULT_TIMEOUT, signal } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  const onOuterAbort = () => ctl.abort();
  signal?.addEventListener('abort', onOuterAbort);
  try {
    const headers = { accept: 'application/json', ...deviceHeader() };
    const res = await fetch(BASE + path, { signal: ctl.signal, headers });
    const text = await res.text();
    let body;
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    if (res.status === 403 && body?.blocked) {
      if (typeof window !== 'undefined' && typeof /** @type {any} */ (window).__handleBlockedAccess === 'function') {
        /** @type {any} */ (window).__handleBlockedAccess(body.reason || '');
      }
    }
    if (!res.ok) {
      const msg = body?.error || `HTTP ${res.status}`;
      throw new ApiError(res.status === 502 || res.status === 504 ? 'upstream' : 'http', msg, res.status);
    }
    return body;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (e.name === 'AbortError') {
      throw new ApiError(signal?.aborted ? 'abort' : 'network', 'timeout');
    }
    throw new ApiError('network', e.message || 'network error');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onOuterAbort);
  }
}

/** GET with de-duplication and one retry for transient failures. */
export async function get(path, opts = {}) {
  // A caller that brought its own AbortController owns this request's lifecycle. Sharing a
  // promise with it means one caller's abort rejects everyone else's call — and, worse, a
  // poll that aborts its predecessor would immediately adopt that same dying promise.
  if (opts.signal) return withRetry(path, opts);
  if (inflight.has(path)) return inflight.get(path);
  const p = withRetry(path, opts).finally(() => inflight.delete(path));
  inflight.set(path, p);
  return p;
}

async function withRetry(path, opts) {
  try {
    return await once(path, opts);
  } catch (e) {
    if (e.kind === 'network' || e.kind === 'upstream') {
      await new Promise((r) => setTimeout(r, 600));
      return once(path, opts);
    }
    throw e;
  }
}

const q = encodeURIComponent;

/** The write half of the API. Small JSON bodies only; nothing here is big or streamed. */
async function post(path, payload, { timeout = 12000 } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const headers = { 'content-type': 'application/json', accept: 'application/json', ...deviceHeader() };
    const res = await fetch(BASE + path, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload ?? {}),
      signal: ctl.signal,
    });
    const text = await res.text();
    let body;
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    if (res.status === 403 && body?.blocked) {
      if (typeof window !== 'undefined' && typeof /** @type {any} */ (window).__handleBlockedAccess === 'function') {
        /** @type {any} */ (window).__handleBlockedAccess(body.reason || '');
      }
    }
    if (!res.ok) throw new ApiError('http', body?.error || `HTTP ${res.status}`, res.status, body);
    return body;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(e.name === 'AbortError' ? 'network' : 'network', e.message || 'network error');
  } finally {
    clearTimeout(timer);
  }
}
const KNOWN_BUSES_KEY = 'st.known_buses.v2';
const PLATES_CACHE_KEY = 'st.plates_cache.v2';
const PLATES_CACHE_TTL = 7 * 24 * 60 * 60 * 1000; // 7 days

const STARTER_BUSES = [
  { plate: 'GJ-18-ZT-1028', depot: 'Morbi', division: 'Rajkot' },
  { plate: 'GJ-18-ZT-1936', depot: 'Wankaner', division: 'Rajkot' },
  { plate: 'GJ-27-TG-1936', depot: 'Bhuj(Volvo)', division: 'Bhuj' },
  { plate: 'GJ-18-ZT-3598', depot: 'Morbi', division: 'Rajkot' },
  { plate: 'GJ-18-ZT-4048', depot: 'Rapar', division: 'Bhuj' },
  { plate: 'GJ-18-ZT-1019', depot: 'Morbi', division: 'Rajkot' },
  { plate: 'GJ-27-TF-7864', depot: 'Bhuj(Volvo)', division: 'Bhuj' },
  { plate: 'GJ-18-ZT-2685', depot: 'Naliya', division: 'Bhuj' },
  { plate: 'GJ-18-Z-9931', depot: 'Morbi', division: 'Rajkot' },
  { plate: 'GJ-18-Z-9705', depot: 'Morbi', division: 'Rajkot' },
  { plate: 'GJ-18-ZT-2464', depot: 'Tankara', division: 'Rajkot' },
  { plate: 'GJ-18-ZT-1430', depot: 'Jamnagar', division: 'Jamnagar' },
  { plate: 'GJ-18-ZT-1585', depot: 'Morbi', division: 'Rajkot' },
  { plate: 'GJ-18-ZT-0276', depot: 'Morbi', division: 'Rajkot' },
  { plate: 'GJ-18-Z-7670', depot: 'Rajkot', division: 'Rajkot' },
  { plate: 'GJ-18-Z-7837', depot: 'Morbi', division: 'Rajkot' },
  { plate: 'GJ-18-ZT-1255', depot: 'Ahmedabad', division: 'Ahmedabad' },
  { plate: 'GJ-18-ZT-2996', depot: 'Rajkot', division: 'Rajkot' },
];

function readKnownBuses() {
  try {
    const raw = localStorage.getItem(KNOWN_BUSES_KEY);
    if (!raw) return [...STARTER_BUSES];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length ? parsed : [...STARTER_BUSES];
  } catch {
    return [...STARTER_BUSES];
  }
}

let knownBuses = readKnownBuses();

function saveKnownBuses(newBuses) {
  if (!Array.isArray(newBuses) || !newBuses.length) return;
  const map = new Map();
  for (const b of knownBuses) {
    if (b?.plate) map.set(b.plate, b);
  }
  for (const b of newBuses) {
    if (!b?.plate) continue;
    const existing = map.get(b.plate) || {};
    map.set(b.plate, {
      plate: b.plate,
      depot: b.depot || existing.depot || '',
      division: b.division || existing.division || '',
    });
  }
  knownBuses = Array.from(map.values()).slice(-600);
  try {
    localStorage.setItem(KNOWN_BUSES_KEY, JSON.stringify(knownBuses));
  } catch { /* ignored */ }
}

function readQueryCache() {
  try {
    const raw = localStorage.getItem(PLATES_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    const now = Date.now();
    const valid = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && v.exp > now && Array.isArray(v.data)) valid[k] = v;
    }
    return valid;
  } catch {
    return {};
  }
}

const plateQueryCache = readQueryCache();

function cacheQueryResults(key, data) {
  if (!key || !Array.isArray(data)) return;
  plateQueryCache[key] = { data, exp: Date.now() + PLATES_CACHE_TTL };
  try {
    const keys = Object.keys(plateQueryCache);
    if (keys.length > 100) {
      delete plateQueryCache[keys[0]];
    }
    localStorage.setItem(PLATES_CACHE_KEY, JSON.stringify(plateQueryCache));
  } catch { /* ignored */ }
}

function parsePlateParts(raw) {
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

function scorePlateMatch(candidatePlate, rawQuery) {
  if (!candidatePlate || !rawQuery) return 0;
  const cClean = candidatePlate.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const qClean = rawQuery.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cClean === qClean) return 1000;
  if (cClean.includes(qClean)) return 500;

  const q = parsePlateParts(rawQuery);
  const c = parsePlateParts(candidatePlate);
  if (!q || !c) return 0;

  let score = 0;
  if (q.num && c.num) {
    if (c.num === q.num) score += 400;
    else if (c.num.endsWith(q.num)) score += 150;
    else return 0;
  }
  if (q.rto) {
    if (c.rto === q.rto) score += 300;
    else return 0;
  }
  if (q.series) {
    if (c.series === q.series) score += 200;
    else if (c.series.startsWith(q.series)) score += 150;
    else if (c.series.includes(q.series)) score += 80;
    else score -= 50;
  } else if (!q.series && q.rto && q.num) {
    score += 100;
  }
  return Math.max(0, score);
}

function matchLocalPlates(rawQuery) {
  if (!rawQuery || rawQuery.trim().length < 2) return [];
  const qClean = rawQuery.trim().toLowerCase();

  const candidates = new Map();
  for (const b of knownBuses) {
    if (b?.plate) candidates.set(b.plate, { plate: b.plate, depot: b.depot || '', division: b.division || '' });
  }

  try {
    for (const b of buses.list?.() || []) {
      if (b?.plate) {
        const cur = candidates.get(b.plate) || {};
        candidates.set(b.plate, { plate: b.plate, depot: b.depot || cur.depot || '', division: b.division || cur.division || '' });
      }
    }
  } catch {}

  try {
    for (const r of recents.plates?.() || []) {
      if (r?.plate && !candidates.has(r.plate)) {
        candidates.set(r.plate, { plate: r.plate, depot: '', division: '' });
      }
    }
  } catch {}

  try {
    for (const plate of Object.keys(lastSeen.all?.() || {})) {
      if (plate && !candidates.has(plate)) {
        candidates.set(plate, { plate, depot: '', division: '' });
      }
    }
  } catch {}

  const scored = [];
  for (const item of candidates.values()) {
    let score = scorePlateMatch(item.plate, rawQuery);
    if (!score) {
      if (item.depot?.toLowerCase().includes(qClean) || item.division?.toLowerCase().includes(qClean)) {
        score = 100;
      }
    }
    if (score > 0) {
      scored.push({ ...item, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.plate.localeCompare(b.plate));
  return scored.slice(0, 15).map(({ plate, depot, division }) => ({ plate, depot, division }));
}

const arr = (v) => (Array.isArray(v) ? v : []);

export const api = {
  base: BASE,
  health: () => get('/api/health', { timeout: 4000 }),

  /**
   * Live status for a plate, plus whatever the server has already been tracking for it.
   * Pass `focus` when this is the bus the user is looking at — the server polls those more
   * often. Returns `{ vehicle, track }`; `track` is null when the server has nothing yet.
   */
  async vehicle(plate, { date, focus = false, tripId, start, ...opts } = {}) {
    const params = new URLSearchParams();
    if (date) params.set('date', date);
    if (focus) params.set('focus', '1');
    if (tripId) params.set('tripId', tripId);
    if (start) params.set('start', start);
    const query = params.toString();
    const body = await get(`/api/vehicle/${q(plate)}${query ? `?${query}` : ''}`, opts);
    // `meta` says how old the position really is and where it came from ({ asOf, source, stale });
    // it is absent from an older server, which callers must treat as "as fresh as this response".
    return { vehicle: body?.vehicle || null, track: body?.track || null, meta: body?.meta || null };
  },

  /** Every bus currently running between two stations, positioned — powers the route map. */
  async live({ from, to, date, limit = 25 }, opts) {
    const body = await get(`/api/live?from=${q(from)}&to=${q(to)}&date=${q(date)}&limit=${limit}`,
      { timeout: 20000, ...opts });
    return { buses: arr(body?.buses), running: body?.running || 0 };
  },

  /* -------------------------------------------------------------- push + reports */
  status: () => get('/api/status', { timeout: 6000 }),
  pushKey: () => get('/api/push/key', { timeout: 8000 }),
  pushSubscribe: (payload) => post('/api/push/subscribe', payload),
  pushCancel: (payload) => post('/api/push/cancel', payload),
  pushTest: (payload) => post('/api/push/test', payload),
  reportUndo: (payload) => post('/api/report/undo', payload),
  reportResolve: (payload) => post('/api/report/resolve', payload),
  stat: (payload) => post('/api/stat', payload),
  statForget: (payload) => post('/api/stat/forget', payload),

  /** Tell the server what this bus is actually like right now. */
  report: (payload) => post('/api/report', payload),
  reports: (plate, route) => get(
    `/api/reports/${q(plate)}${route ? `?route=${encodeURIComponent(route)}` : ''}`,
    { timeout: 8000 },
  ),

  /** How a service usually runs at a stop; `{ samples: 0 }` when there is not enough data. */
  reputation: (route, stop, start) =>
    get(`/api/reputation?route=${q(route)}&stop=${q(stop)}&start=${q(start || '')}`, { timeout: 8000 }),

  /** The road line through a trip's stops; `null` when unavailable — draw straight lines then. */
  geometry: async ({ tripId, status = 1, start, plate, route }, opts) => {
    const body = await get(`/api/geometry?tripId=${q(tripId || '')}&status=${q(status)}`
      + `&start=${q(start || '')}`
      + (plate ? `&plate=${q(plate)}` : '')
      + (route ? `&route=${q(route)}` : ''), { timeout: 25000, ...opts });
    return body?.line || null;
  },

  /** Realistic road distance (km) and driving duration (minutes) between two points using OSRM. */
  roadEta: async (from, to, opts = {}) => {
    if (!from || !to) return null;
    const fLat = parseFloat(from.lat ?? from.Latitude ?? from[0]);
    const fLng = parseFloat(from.lng ?? from.Longitude ?? from[1]);
    const tLat = parseFloat(to.lat ?? to.Latitude ?? to[0]);
    const tLng = parseFloat(to.lng ?? to.Longitude ?? to[1]);
    if (!isFinite(fLat) || !isFinite(fLng) || !isFinite(tLat) || !isFinite(tLng)) return null;

    // 1. Try server proxy endpoint first (cached in memory)
    try {
      const body = await get(`/api/geometry/eta?fromLat=${fLat}&fromLng=${fLng}&toLat=${tLat}&toLng=${tLng}`, { timeout: 3500, ...opts });
      if (body && typeof body.durationMinutes === 'number') return body;
    } catch { /* proceed to direct client fallback */ }

    // 2. Direct client-side fetch: public OSRM / OSM routers
    const coords = `${fLng.toFixed(5)},${fLat.toFixed(5)};${tLng.toFixed(5)},${tLat.toFixed(5)}`;
    const routers = [
      `https://router.project-osrm.org/route/v1/driving/${coords}?overview=false`,
      `https://routing.openstreetmap.de/routed-car/route/v1/driving/${coords}?overview=false`,
    ];

    for (const url of routers) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
        if (!res.ok) continue;
        const data = await res.json();
        const route = data?.routes?.[0];
        if (route && typeof route.distance === 'number' && typeof route.duration === 'number') {
          const distanceKm = Number((route.distance / 1000).toFixed(1));
          const busMinutes = Math.max(
            Math.ceil((distanceKm / 75) * 60),
            Math.round((route.duration / 60) * 1.18),
          );
          return { distanceKm, durationMinutes: busMinutes, source: 'osrm_client' };
        }
      } catch {
        continue;
      }
    }
    return null;
  },

  /** Snaps GPS fixes to the real road network using OSRM with median loop pruning. */
  matchTrail: async (points, opts = {}) => {
    if (!Array.isArray(points) || points.length < 2) return null;

    // 1. Try server proxy endpoint first
    try {
      const body = await post('/api/geometry/match', { points }, { timeout: 3500, ...opts });
      if (Array.isArray(body?.line) && body.line.length > 1) return body.line;
    } catch { /* proceed to direct client-side OSM fallback */ }

    // 2. Direct client-side fetch: OSM router allows CORS (*) and serves residential visitor IPs
    const coords = points.map(([lat, lng]) => `${lng.toFixed(5)},${lat.toFixed(5)}`).join(';');
    try {
      const res = await fetch(`https://routing.openstreetmap.de/routed-car/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=true`, {
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) return null;
      const data = await res.json();
      const legs = data?.routes?.[0]?.legs;
      if (Array.isArray(legs) && legs.length > 0) {
        const clean = [];
        const haversineM = (p1, p2) => {
          const R = 6371000;
          const dLat = (p2[0] - p1[0]) * Math.PI / 180;
          const dLng = (p2[1] - p1[1]) * Math.PI / 180;
          const a = Math.sin(dLat / 2) ** 2
            + Math.cos(p1[0] * Math.PI / 180) * Math.cos(p2[0] * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
          return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        };

        for (let i = 0; i < legs.length; i++) {
          const leg = legs[i];
          const pStart = points[i];
          const pEnd = points[i + 1] || points[i];
          const straight = haversineM(pStart, pEnd);
          const isAnomalous = leg.distance > 2.5 * straight && (leg.distance - straight) > 1000;

          if (isAnomalous) {
            if (clean.length === 0) clean.push(pStart);
            clean.push(pEnd);
          } else {
            const stepCoords = (leg.steps || []).flatMap((s) =>
              (s.geometry?.coordinates || []).map(([lng, lat]) => [lat, lng])
            );
            if (stepCoords.length > 0) {
              if (clean.length === 0) clean.push(stepCoords[0]);
              for (let j = 1; j < stepCoords.length; j++) clean.push(stepCoords[j]);
            } else {
              if (clean.length === 0) clean.push(pStart);
              clean.push(pEnd);
            }
          }
        }
        if (clean.length > 1) return clean;
      }

      const coordinates = data?.routes?.[0]?.geometry?.coordinates;
      if (!Array.isArray(coordinates) || coordinates.length < 2) return null;

      return coordinates.map(([lng, lat]) => [lat, lng]);
    } catch {
      return null;
    }
  },

  /** Typical arrival times for every stop on a route we have enough data for. */
  /** Where particular stations are. Absent from the reply means we have not learned it yet. */
  stopPositions: (ids) => get(`/api/stops?ids=${q((ids || []).join(','))}`, { timeout: 6000 }),

  /** Bus stands inside a map viewport. Answered from our own gazetteer, never the operator. */
  stops: ({ south, west, north, east }) =>
    get(`/api/stops?south=${south}&west=${west}&north=${north}&east=${east}`, { timeout: 6000 }),

  /** What riders have said about a whole page of buses, in one call. */
  crowd: (plates) => get(`/api/crowd?plates=${q((plates || []).join(','))}`, { timeout: 6000 }),

  routeReputation: (route, start) =>
    get(`/api/reputation?route=${q(route)}&start=${q(start || '')}`, { timeout: 8000 }),

  /** Learned segment-ETA slice for one route (feeds insight.routeEtaMinutes). */
  etaSegments: (route) =>
    get(`/api/eta/segments?route=${q(route)}`, { timeout: 8000 }),

  /** Plate autocomplete over the cached fleet master with 7-day client cache and instant offline fallback. */
  plates: async (query, opts) => {
    const rawQ = (query || '').trim();
    if (rawQ.length < 2) return [];

    const normQ = rawQ.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const local = matchLocalPlates(rawQ);
    const cachedEntry = plateQueryCache[normQ]?.data || (normQ !== rawQ ? plateQueryCache[rawQ.toLowerCase()]?.data : null);

    // If completely offline, return instant local matches without delay
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return cachedEntry && cachedEntry.length ? cachedEntry : local;
    }

    try {
      const netRows = arr(await get(`/api/plates?q=${q(rawQ)}`, { timeout: 4500, ...(opts || {}) }));
      if (netRows.length > 0) {
        saveKnownBuses(netRows);
        cacheQueryResults(normQ, netRows);
        return netRows;
      }
      return local;
    } catch {
      // On network timeout, low connection or server error, fall back to cached results or local match
      if (cachedEntry && cachedEntry.length) return cachedEntry;
      return local;
    }
  },

  /** Station autocomplete (English + Gujarati names). */
  stations: async (query, opts) => arr(await get(`/api/stations/${q(query)}`, opts)),

  /** Stations near a coordinate, nearest first. */
  nearby: async (latOrObj, maybeLng, opts) => {
    const lat = typeof latOrObj === 'object' ? latOrObj.lat : latOrObj;
    const lng = typeof latOrObj === 'object' ? latOrObj.lng : maybeLng;
    const options = typeof latOrObj === 'object' ? maybeLng : opts;
    return arr(await get(`/api/nearby?lat=${lat}&lng=${lng}`, options));
  },

  /** Live moving buses radar near GPS coordinates within radius km. */
  nearbyBuses: async (latOrObj, maybeLng, maybeRadius, opts) => {
    const lat = typeof latOrObj === 'object' ? latOrObj.lat : latOrObj;
    const lng = typeof latOrObj === 'object' ? latOrObj.lng : maybeLng;
    const radius = typeof latOrObj === 'object' ? maybeLng : maybeRadius;
    const options = typeof latOrObj === 'object' ? maybeRadius : opts;
    return arr(await get(`/api/nearby/buses?lat=${lat}&lng=${lng}${radius ? `&radius=${radius}` : ''}`, { timeout: 20000, ...options }));
  },

  /** Real-time departures board for a depot / station. */
  depotDepartures: async (depotId, { date, page = 1, pageSize = 50 } = {}, opts) => {
    return arr(await get(`/api/depot/departures?depotId=${q(depotId)}${date ? `&date=${q(date)}` : ''}&page=${page}&pageSize=${pageSize}`, { timeout: 15000, ...opts }));
  },

  /** Buses between two stations on a date, enriched with live corridor dispatch vehicles. */
  timetable: async ({ from, to, date, type = 0, page = 1, pageSize = 80, fromName, toName, reference = 0, combine = 1 }, opts) =>
    arr(await get(`/api/timetable?from=${q(from)}&to=${q(to)}&date=${q(date)}&type=${q(type)}`
      + `&page=${page}&pageSize=${pageSize}`
      + (fromName ? `&fromName=${q(fromName)}` : '')
      + (toName ? `&toName=${q(toName)}` : '')
      + (reference ? `&reference=1` : '')
      + `&combine=${combine ? 1 : 0}`, { timeout: 20000, ...opts })),

  /** Check if a station is a sub-stop and has a parent central station or nearby hub. */
  stationParent: async (id, name, opts) =>
    get(`/api/station/parent?id=${q(id || '')}&name=${q(name || '')}${opts?.exclude ? `&exclude=${q(opts.exclude)}` : ''}`, opts),

  serviceTypes: async (opts) => arr(await get('/api/servicetypes', opts)),

  /** Stop-by-stop route with the live position — running trips only. */
  /** Stop-by-stop route with the live position. `plate` lets the server bank arrival times. */
  trip: async ({ tripId, status = 1, start, plate, route }, opts) =>
    arr(await get(`/api/trip?tripId=${q(tripId)}&status=${q(status)}&start=${q(start || '')}`
      + (plate ? `&plate=${q(plate)}` : '') + (route ? `&route=${q(route)}` : ''),
    { timeout: 15000, ...opts })),

  /** PNR lookup -> returns array of details (VehicleNo, TripCode, etc.). */
  pnr: async (pnrNo, opts) => arr(await get(`/api/pnr/${q(pnrNo)}`, { timeout: 15000, ...opts })),

  /** Full ticket tracking history (seats, fare, pickup/drop). */
  ticket: async ({ pnr, mobile }, opts) =>
    arr(await get(`/api/ticket?pnr=${q(pnr)}&mobile=${q(mobile)}`, { timeout: 15000, ...opts })),

  /** Trip code lookup -> returns vehicle plate and details. */
  tripCode: async (code, opts) => arr(await get(`/api/tripcode/${q(code)}`, { timeout: 15000, ...opts })),

  /** Pickup point sequence for a PNR / trip. */
  pickupPoints: async ({ pnr, trip, vehicle, status } = {}, opts) =>
    arr(await get(`/api/pickup-points?pnr=${q(pnr || '')}&trip=${q(trip || '')}&vehicle=${q(vehicle || '')}&status=${q(status || '')}`,
      { timeout: 15000, ...opts })),

  /** Conductor availability & masked metadata (phone number is never sent without verification). */
  conductor: async ({ plate, from = '', to = '' }, opts) => {
    const body = await get(`/api/conductor?plate=${q(plate)}&from=${q(from)}&to=${q(to)}`,
      { timeout: 10000, ...opts });
    return body?.available ? body : null;
  },

  /** Step 1: Request a timed verification challenge to unlock a conductor contact. */
  conductorChallenge: ({ plate, from = '', to = '' }) =>
    post('/api/conductor/challenge', { plate, from, to }),

  /** Step 2: Submit solved verification + PoW to reveal the conductor mobile number once. */
  conductorReveal: ({ plate, from = '', to = '', token, answer, powNonce }) =>
    post('/api/conductor/reveal', { plate, from, to, token, answer, powNonce }),

  /** Rider feedback: a rating, a message, or both. Anonymous by construction. */
  feedback: (payload) => post('/api/feedback', payload),

  /** The published rating, or {count: 0, average: null} while below the sample threshold. */
  ratings: () => get('/api/ratings'),
};

