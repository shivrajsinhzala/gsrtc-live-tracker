/**
 * Client for the newer Infinium JSON API (the one the official GSRTC app uses).
 *
 * When the classic `.asmx` API was retired on every known host (2026-09-19, all methods
 * answering IIS 404), this host kept serving: JSON bodies under `/TransistService/*`,
 * gated by a Play Integrity handshake at `/api/integrity/*`. Method names, parameters
 * and response fields mirror the old API (see docs/API_RESEARCH.md "how the app gets a
 * vehicle's location"), so this module mirrors `upstream.mjs`'s interface deliberately —
 * switching the app over is a matter of pointing calls here rather than there.
 *
 * Auth: GET /api/integrity/nonce → POST /api/integrity/session with
 * `X-Integrity-Token` → Bearer used on every data call. Whether the server actually
 * verifies that token with Google decides whether this module can work at all; the
 * relay's `/healthz?integrity=1` experiment answers that without touching this code.
 *
 * Deliberately does NOT import upstream.mjs: that module exits the process when the
 * .asmx credentials are unset, which would make this module untestable and unloadable
 * without them. The error class is duplicated in miniature instead — proxy.mjs must
 * catch it alongside UpstreamError when this client is wired in.
 */

import * as uptime from './uptime.mjs';
import * as db from './db.mjs';

const env = process.env;

export const TRACKING_API_HOST = 'gujaratrajyamargvahanvyavaharcorporationtrackingapi.infinium.management';

export const config = {
  // Through the relay by default: it routes these paths to the tracking host, so the
  // operator sees Cloudflare egress rather than the VM's IP — the same reason the .asmx
  // traffic never goes direct. Falls back to the host itself when no relay is set.
  host: env.GSRTC_RELAY_URL || env.TRACKING_API_HOST || `https://${TRACKING_API_HOST}`,
  integrityToken: env.GSRTC_INTEGRITY_TOKEN || 'diagnostic-token',
  // The official app speaks okhttp; a node default UA would be the only non-mobile
  // fingerprint in the operator's logs.
  userAgent: env.TRACKING_API_UA || 'okhttp/4.12.0',
  timeoutMs: Number(env.TRACKING_API_TIMEOUT_MS || 9000),
  sessionTtlMs: Number(env.TRACKING_API_SESSION_MS || 30 * 60 * 1000),
};

export class TrackingApiError extends Error {
  // Same contract as UpstreamError: `answered` means the operator replied but not with
  // usable data (auth refused, unexpected body) — up, but saying no — versus not
  // replying at all. proxy.mjs must treat the two identically.
  constructor(message, status = 502, detail = '', answered = false) {
    super(message);
    this.name = 'TrackingApiError';
    this.status = status;
    this.detail = detail;
    this.answered = answered;
  }
}

// ScheduleDate is IST-anchored, same as upstream.mjs: the operator runs on India time
// and a UTC host asking after midnight IST would request yesterday's schedule.
const IST = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric', month: '2-digit', day: '2-digit',
});
export const istYmd = (d = new Date()) => {
  const p = Object.fromEntries(IST.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
};

let session = { token: '', at: 0 };
const sessionFresh = () => session.token && Date.now() - session.at < config.sessionTtlMs;

/**
 * Pulls a Bearer out of whatever shape the session endpoint answers with. The shape was
 * never observed (only the handshake's existence is documented), so this accepts a bare
 * string, `{ token }`, and the usual suspects case-insensitively rather than betting on
 * one field name.
 */
export function extractToken(payload) {
  if (typeof payload === 'string') {
    const t = payload.trim();
    return t ? t : '';
  }
  if (Array.isArray(payload)) {
    for (const item of payload) {
      const t = extractToken(item);
      if (t) return t;
    }
    return '';
  }
  if (payload && typeof payload === 'object') {
    const byLower = new Map(Object.entries(payload).map(([k, v]) => [k.toLowerCase(), v]));
    for (const key of ['token', 'sessiontoken', 'bearer', 'accesstoken', 'access_token',
      'session', 'gintegretoken', 'gintegretysession']) {
      const v = byLower.get(key);
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    for (const v of Object.values(payload)) {
      if (v && typeof v === 'object') {
        const t = extractToken(v);
        if (t) return t;
      }
    }
  }
  return '';
}

async function handshake() {
  const startedAt = Date.now();
  const nonceRes = await fetch(`${config.host}/api/integrity/nonce`, {
    headers: { accept: 'application/json', 'User-Agent': config.userAgent },
    signal: AbortSignal.timeout(config.timeoutMs),
  }).catch((e) => { throw new TrackingApiError(`integrity/nonce: ${e.message}`, 504); });
  const nonceText = await nonceRes.text();
  if (!nonceRes.ok) {
    throw new TrackingApiError('integrity/nonce: operator refused',
      502, snippet(nonceText), true);
  }
  let nonce = '';
  try { nonce = JSON.parse(nonceText).nonce || ''; } catch { /* reported below */ }
  if (!nonce) {
    throw new TrackingApiError('integrity/nonce: unexpected response from the operator',
      502, snippet(nonceText), true);
  }

  const sessRes = await fetch(`${config.host}/api/integrity/session`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      'X-Integrity-Token': config.integrityToken,
      'User-Agent': config.userAgent,
    },
    body: JSON.stringify({ nonce }),
    signal: AbortSignal.timeout(config.timeoutMs),
  }).catch((e) => { throw new TrackingApiError(`integrity/session: ${e.message}`, 504); });
  const sessText = await sessRes.text();
  if (!sessRes.ok) {
    // Answered, but saying no — the operator is up and the token was refused. Recorded
    // as reachable-with-data-error (like INVALID AUTHENTICATION on the old API), which
    // is the signal that says "attestation is enforced" rather than "GSRTC is offline".
    throw new TrackingApiError('integrity/session: operator refused the integrity token',
      502, snippet(sessText), true);
  }
  let token = '';
  try { token = extractToken(JSON.parse(sessText)); } catch { /* falls through to empty */ }
  if (!token) {
    throw new TrackingApiError('integrity/session: minted nothing usable',
      502, snippet(sessText), true);
  }
  session = { token, at: Date.now() };
  uptime.record('integrity/session', true, Date.now() - startedAt);
  return token;
}

const snippet = (text) => String(text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);

function logCall({ method, path, status, durationMs, reqBody, resBody }) {
  try {
    db.apiLogs.record({
      type: 'tracking_api', method: 'POST', endpoint: path, status, durationMs,
      reqBody: typeof reqBody === 'string' ? reqBody : JSON.stringify(reqBody || ''),
      resBody,
    });
  } catch { /* logging must never crash requests */ }
}

const isVehicleMethod = (method) => method === 'GetVehicleCurrentStatus_V1';

async function attempt(method, body, token) {
  const path = `TransistService/${method}`;
  const startedAt = Date.now();
  const reqBody = JSON.stringify(body);
  let res;
  try {
    res = await fetch(`${config.host}/${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        Authorization: `Bearer ${token}`,
        'User-Agent': config.userAgent,
      },
      body: reqBody,
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  } catch (e) {
    const timedOut = e.name === 'TimeoutError' || e.name === 'AbortError';
    logCall({ method, path, status: timedOut ? 504 : 502, durationMs: Date.now() - startedAt, reqBody, resBody: e.message });
    throw new TrackingApiError(`${method}: ${timedOut ? 'operator timed out' : e.message}`,
      timedOut ? 504 : 502);
  }
  const text = await res.text();
  const durationMs = Date.now() - startedAt;

  if (res.status === 401 || res.status === 403) {
    logCall({ method, path, status: res.status, durationMs, reqBody, resBody: text.slice(0, 1200) });
    throw new TrackingApiError(`${method}: operator refused the bearer`, 502, snippet(text), true);
  }
  if (res.status === 404 && isVehicleMethod(method)) {
    // Same convention as the old API's INVALID AUTHENTICATION for an idle plate: the
    // operator is up, this bus just has nothing to report.
    logCall({ method, path, status: 404, durationMs, reqBody, resBody: text.slice(0, 300) });
    throw new TrackingApiError(`${method}: that bus is not running`, 404, snippet(text), true);
  }
  if (!res.ok) {
    logCall({ method, path, status: res.status, durationMs, reqBody, resBody: text.slice(0, 1200) });
    throw new TrackingApiError(`${method}: operator returned HTTP ${res.status}`, 502, snippet(text));
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    // HTTP was fine; the body just was not JSON. The service is up.
    logCall({ method, path, status: res.status, durationMs, reqBody, resBody: text.slice(0, 300) });
    throw new TrackingApiError(`${method}: unexpected response from the operator`, 502, snippet(text), true);
  }
  // Routine vehicle polls are not logged on success — hundreds of thousands of rows a
  // day of 200 OK is how disks fill. Errors and every other method are always recorded.
  if (method !== 'GetVehicleCurrentStatus_V1' && method !== 'GetBusTrackerDetails_V1') {
    logCall({ method, path, status: res.status, durationMs, reqBody, resBody: '200 OK (payload received)' });
  }
  return data;
}

/** POST JSON to the tracking API with one bearer refresh on 401. Never retries timeouts. */
export async function call(method, body = {}) {
  const startedAt = Date.now();
  const run = async (retried) => {
    if (!sessionFresh()) await handshake();
    try {
      const result = await attempt(method, body, session.token);
      uptime.record(method, true, Date.now() - startedAt);
      return result;
    } catch (e) {
      const refused = e instanceof TrackingApiError && e.answered && /refused the bearer/.test(e.message);
      if (refused && !retried) {
        session = { token: '', at: 0 };
        return run(true);
      }
      throw e;
    }
  };
  try {
    return await run(false);
  } catch (e) {
    const err = e instanceof TrackingApiError ? e
      : new TrackingApiError(`${method}: ${e.message}`, 502);
    uptime.record(method, Boolean(err.answered), Date.now() - startedAt,
      err.detail || err.message, { dataError: Boolean(err.answered) });
    throw err;
  }
}

/* ------------------------------------------------------------------ methods */
// Same names and shapes as upstream.mjs's gsrtc, per docs/API_RESEARCH.md. Where the doc
// gives a body of "(filters)" or "(depot id)" the old .asmx parameter set is reused —
// the fields overlap everywhere they were both observed.

const FILLER = { IMEINo: '0', column1: '', column2: '', column3: '' };

export const tracking = {
  vehicleStatus: (vehicleNo, date) =>
    call('GetVehicleCurrentStatus_V1', { VehicleNo: vehicleNo, scheduleDate: date || istYmd() }),

  vehicleMaster: (date) => call('VehicleMaster_V1', { Date: date || istYmd() }),

  stations: (name) => call('GetStationList_V1', { StationName: name }),

  serviceTypes: () => call('GetBusServiceTypeList', { ...FILLER }),

  nearbyStations: (lat, lng) =>
    call('GetNearByDepotList_V1', { Lattitude: String(lat), Longitude: String(lng), ...FILLER }),

  timetable: ({ from, to, date, type = '0', journeyTime = '00:00', page = '1', pageSize = '80' }) =>
    call('Page_GetSourceDestinationWiseBusList_V1', {
      FromLocId: String(from), ToLocId: String(to), BusServiceTypeId: String(type),
      ScheduleDate: date || istYmd(), JourneyTime: journeyTime,
      PageSize: String(pageSize), PageNumber: String(page),
    }),

  tripDetails: ({ tripId, status = '1', start }) =>
    call('GetBusTrackerDetails_V1', {
      TripId: String(tripId), TripStatus: String(status), TripStartTime: start || '',
    }),

  depotBuses: ({ depotId, date, journeyTime = '00:00', page = '1', pageSize = '50' }) =>
    call('Page_GetDepotWiseBusList', {
      LocationId: String(depotId), ScheduleDate: date || istYmd(), JourneyTime: journeyTime,
      PageSize: String(pageSize), PageNumber: String(page),
    }),

  routePoints: (routeId) => call('GetRoutePoints_V1', { RouteId: String(routeId) }),
};

/** Test seam: the bearer cache is module state, so tests reset it between cases. */
export const _internals = {
  resetSession: () => { session = { token: '', at: 0 }; },
  sessionFresh,
};
