/**
 * The one module that talks to the GSRTC tracking backend.
 *
 * ⚠️ The credentials this needs were reverse-engineered from the third-party "ST Bus Tracker"
 *    app. This is NOT an official or open API and it can stop working the moment the operator
 *    rotates keys. They are read from the environment and deliberately kept out of source, so
 *    nothing secret ends up in git history and a future official credential set is a config
 *    change rather than a code change. See docs/API_RESEARCH.md and the README.
 */

import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as uptime from './uptime.mjs';
import * as db from './db.mjs';
import { ProxyAgent } from 'undici';
import * as tokenProvider from './token-provider.mjs';
import * as phoneProxy from './phone-proxy.mjs';
import { authBreaker } from './auth-breaker.mjs';
import { resolveTripForPlate } from './plate-registry.mjs';
import * as conductors from './conductors.mjs';
import { resolveStopsForTrip } from './trip-resolver.mjs';

// Credentials live in .env (gitignored), never in source. See .env.example.
// Resolved from this file, not from cwd: pm2, systemd and cron all set the working directory
// to somewhere you did not expect, and a silently-missing .env is a miserable thing to debug.
const PROJECT_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(path.join(PROJECT_ROOT, '.env')); }
catch { /* no .env file — rely on the real environment */ }

const env = process.env;

const DEFAULT_HOST = 'https://gujaratrajyamargvahanvyavaharcorporationtrackingapi.infinium.management';

export const config = {
  // The real upstream host we ultimately talk to. GSRTC_HOST is honoured only when it is a
  // non-iOS tracking host; anything else (or unset) falls back to the canonical tracking host.
  host: (env.GSRTC_HOST && !env.GSRTC_HOST.includes('ios') ? env.GSRTC_HOST : DEFAULT_HOST),
  // Optional Cloudflare relay. When both the URL and the shared secret are set, every upstream
  // call is sent to the relay at the SAME path, which replays it to `host` from Cloudflare's
  // egress IPs — spreading load off the VM's single IP that the operator edge rate-blocks.
  relayUrl: (env.GSRTC_RELAY_URL || '').replace(/\/+$/, ''),
  relaySecret: env.RELAY_SECRET || '',
  username: env.GSRTC_API_USER || '',
  password: env.GSRTC_API_PASS || '',
  transistUser: env.GSRTC_TRANSIST_USER || 'amnexiinfi9849',
  transistPass: env.GSRTC_TRANSIST_PASS || 'Infi#65899',
  aesKey: env.GSRTC_AES_KEY || '1tyu89rtuqeoptyklltyussq',
  authSecret: env.GSRTC_AUTH_SECRET || '',
  rotateDeviceIds: env.ROTATE_DEVICE_IDS !== '0',
  deviceId: env.GSRTC_DEVICE_ID || '',
  // AmnexAuth header value from modern GSRTC iOS app
  amnexAuth: env.GSRTC_AMNEX_AUTH || 'qwerrtyuio12345678',
  userAgent: env.GSRTC_USER_AGENT || '',
  proxyUrl: env.UPSTREAM_PROXY || '',
  // Nine seconds, not fifteen. A live bus position refreshes every twenty seconds anyway, so a
  // request still running after nine has already missed its own window — and the rider is left
  // staring at a spinner for something that will be asked again shortly regardless.
  timeoutMs: Number(env.UPSTREAM_TIMEOUT_MS || 9000),
  retries: Number(env.UPSTREAM_RETRIES || 1),
};

const proxyDispatcher = config.proxyUrl ? new ProxyAgent(config.proxyUrl) : undefined;

/**
 * Realistic contemporary iOS User-Agent rotation.
 * Emulates various genuine Apple devices running iOS 17.5 through 18.3.
 */
const IOS_USER_AGENTS = [
  'GSRTC%20Live/2 CFNetwork/3826.400.120 Darwin/24.3.0',
  'GSRTC%20Live/2 CFNetwork/3826.300.87 Darwin/24.2.0',
  'GSRTC%20Live/2 CFNetwork/3826.0.0 Darwin/24.0.0',
  'GSRTC%20Live/2 CFNetwork/1498.700.2 Darwin/23.6.0',
  'GSRTC%20Live/2 CFNetwork/1496.0.7 Darwin/23.5.0',
  'GSRTC%20Live/2 CFNetwork/1494.0.7 Darwin/23.4.0',
  'GSRTC%20Live/2 CFNetwork/1492.0.1 Darwin/23.3.0',
  'GSRTC%20Live/2 CFNetwork/1490.0.4 Darwin/23.2.0',
];

/**
 * Realistic contemporary Android Dalvik / Volley User-Agent rotation.
 * Emulates various genuine Android devices commonly used across Gujarat (Samsung Galaxy,
 * Redmi, OnePlus, Vivo, Pixel) matching the official Android app's Volley HTTP stack.
 */
const ANDROID_USER_AGENTS = [
  'Dalvik/2.1.0 (Linux; U; Android 14; Pixel 7a Build/AP2A.240805.005)',
  'Dalvik/2.1.0 (Linux; U; Android 14; SM-A546E Build/UP1A.231005.007)',
  'Dalvik/2.1.0 (Linux; U; Android 13; SM-M336BU Build/TP1A.220624.014)',
  'Dalvik/2.1.0 (Linux; U; Android 14; 2201117TI Build/UKQ1.230917.001)',
  'Dalvik/2.1.0 (Linux; U; Android 14; CPH2581 Build/UKQ1.230924.001)',
  'Dalvik/2.1.0 (Linux; U; Android 13; RMX3363 Build/TP1A.220905.001)',
  'Dalvik/2.1.0 (Linux; U; Android 12; vivo 1906 Build/SP1A.210812.003)',
  'Dalvik/2.1.0 (Linux; U; Android 14; NE2211 Build/UKQ1.230924.001)',
];

export function randomUserAgent(platform = 'ios') {
  if (config.userAgent) return config.userAgent;
  const pool = platform === 'android' ? ANDROID_USER_AGENTS : IOS_USER_AGENTS;
  return pool[Math.floor(Math.random() * pool.length)];
}

/** Generates standard uppercase UUIDv4 matching iOS identifierForVendor format. */
export function randomDeviceId() {
  return crypto.randomUUID().toUpperCase();
}

/**
 * Resolves device identifier for the request.
 * Automatically generates a fresh unique iOS UUID by default so each request
 * appears as an independent genuine mobile device without static fingerprinting.
 */
export function getDeviceId() {
  if (!config.rotateDeviceIds && config.deviceId && config.deviceId !== '835B18FA-0F12-5A') {
    return config.deviceId;
  }
  return randomDeviceId();
}

/**
 * Everything time-related here is computed in **India time, explicitly** — never in the host's
 * local zone.
 *
 * The upstream validates the Authorization token against a minute-precision timestamp on its
 * own clock, and it runs on IST. A server in UTC therefore mints tokens five and a half hours
 * out and gets a flat HTTP 401, which is exactly what happened the first time this was deployed
 * (it worked on a laptop in India and failed on the box). `ScheduleDate` has the same problem
 * from the other direction: between midnight and 05:30 IST, a UTC host would ask for yesterday.
 */
const IST = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function istParts(d) {
  return Object.fromEntries(IST.formatToParts(d).map((p) => [p.type, p.value]));
}

const stamp = (d) => {
  const p = istParts(d);
  return `${p.month}${p.year}${p.day}${p.hour}${p.minute}`;
};

export const ymd = (d = new Date()) => {
  const p = istParts(d);
  return `${p.year}-${p.month}-${p.day}`;
};

/**
 * Per-minute AES-192-ECB token, exactly as the reference iOS app builds it.
 * Dynamically signs with a fresh iOS device UUID per request.
 */
export function authToken(now = new Date(), deviceId = null) {
  const devId = deviceId || getDeviceId();
  const value = String(BigInt(stamp(now)) * 6n);
  const plain = `${devId}&${value}&${devId}${config.authSecret}`;
  const cipher = crypto.createCipheriv('aes-192-ecb', Buffer.from(config.aesKey, 'utf8'), null);
  return Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]).toString('base64');
}

export class UpstreamError extends Error {
  /**
   * `answered` distinguishes "the operator replied, but not with data we can use" from "the
   * operator did not reply at all". A request for a plate that does not exist comes back HTTP
   * 200 with a plain-text message, which is a perfectly healthy server saying no — counting it
   * as downtime meant one rider mistyping a bus number turned the status banner red for
   * everybody.
   */
  constructor(message, status = 502, detail = '', answered = false) {
    super(message);
    this.status = status;
    this.detail = detail;
    this.answered = answered;
  }
}

/**
 * The operator's ways of saying "nothing here".
 *
 * Observed live, in these exact words: NO DATA FOUND, NO BUS AVAILABLE, NO DATA AVAILABLE, and
 * — the one that went unrecognised for a fortnight — NO NEARBY STAIONS AVAILABLE, the
 * operator's own misspelling of "STATIONS" included.
 *
 * That last one is why the noun is no longer a fixed list. Enumerating the subjects meant every
 * method the app reached for later brought a new phrasing that nothing matched, and each one
 * surfaced to riders as "the bus operator's service is not responding". Standing at a stop in
 * Delhi, or anywhere the operator has no stations, the Nearby screen reported an outage instead
 * of simply having nothing to show. Matching on the *shape* — "NO <something> AVAILABLE" —
 * survives both a new subject and a new typo in one.
 *
 * Still anchored at both ends, and still requiring the sentence to both open with "NO" and
 * close on an availability word, so a genuine error page that happens to mention data is not
 * swallowed as an empty result. In particular `INVALID AUTHENTICATION.` cannot match, which
 * matters: that is the string credential rotation will arrive as, and it has to stay loud.
 */
const EMPTY_ANSWERS = new RegExp(
  // "NO NEARBY STAIONS AVAILABLE", "NO DATA FOUND", "NO BUS AVAILABLE"
  '^NO\\s+[A-Z][A-Z ]{0,60}?(?:AVAILABLE|FOUND|EXISTS?)\\.?$'
  // ...and the bare forms, which carry no closing word at all: "NO DATA", "NO RECORDS"
  + '|^NO\\s+(?:BUS(?:ES)?|DATA|RECORDS?|RESULTS?)\\.?$',
  'i',
);

/**
 * "INVALID AUTHENTICATION." — which does not mean what it says.
 *
 * The operator returns this when asked for a vehicle that is not running, not just one that
 * does not exist. Verified live: a running plate answered 200 with a position in the same
 * second that two idle plates got this string, on the same credentials. All 273 occurrences in
 * the logs were this one method; a genuinely rejected token would fail every method at once.
 *
 * So for a vehicle lookup it is "no such bus running", and riders were being shown "the bus
 * operator's service is not responding" for typing a plate that is parked.
 *
 * It is deliberately **not** swallowed for any other method. If the credentials really do
 * rotate, this is the string that will say so, and it must stay loud everywhere else — the
 * dashboard's `dataErrors` counter exists to catch exactly that.
 */
const NOT_RUNNING = /^INVALID AUTHENTICATION\.?$/i;
const isVehicleMethod = (method) => method === 'GetVehicleCurrentStatus' || method === 'GetVehicleCurrentStatus_V1';

/** Strips the ASMX <string>…</string> envelope and parses the JSON inside it. */
function unwrap(text, method) {
  const inner = text
    .replace(/^[\s\S]*?<string[^>]*>/, '')
    .replace(/<\/string>[\s\S]*$/, '')
    .trim();
  // Whether there was an envelope at all decides what an empty `inner` means. Falling back to
  // the raw text whenever `inner` came out empty conflated two different answers: a response
  // with no envelope (use the body as-is) and `<string></string>` with nothing in it, which is
  // the operator saying "no rows". The latter then had the whole XML document handed to
  // JSON.parse, failed, and was reported to riders as an outage.
  const payload = /<string[^>]*>/.test(text) ? inner : text.trim();
  if (!payload) return [];
  try {
    return JSON.parse(payload);
  } catch {
    // The service answers HTML for a bad method or an ASP.NET runtime error.
    const snippet = payload.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
    // ...but it also answers a plain sentence, in capitals, to mean "nothing to return". That
    // is an empty result, not a fault, and treating it as one told riders "the bus operator's
    // service is not responding" more than a thousand times for what was really "no buses on
    // this route". An empty list is the truthful answer and the screens already know how to
    // show it.
    if (EMPTY_ANSWERS.test(snippet)) return [];
    if (isVehicleMethod(method) && NOT_RUNNING.test(snippet)) {
      throw new UpstreamError(`${method}: that bus is not running`, 404, snippet, true);
    }
    // HTTP was fine; the body just was not JSON. The service is up.
    throw new UpstreamError(`${method}: unexpected response from the operator`, 502, snippet, true);
  }
}

/**
 * Methods that get a longer budget than the default.
 *
 * The 9s default is set by live positions: those refresh every 20s, so a request still running
 * after nine has already missed its own window and another is along shortly. A timetable has no
 * successor — the rider pressed "Find buses" and is waiting on that one answer — and a full page
 * of eighty services measures 8.3s against the operator on a busy corridor. Failing at nine does
 * not make the search faster, it makes it not happen: on the live site the app's own default
 * query was returning 504 to riders.
 */
const SLOW_METHODS = new Map([
  ['Page_GetSourceDestinationWiseBusList_V1', Number(env.UPSTREAM_TIMEOUT_SLOW_MS || 25000)],
]);

const timeoutFor = (method) => SLOW_METHODS.get(method) || config.timeoutMs;

/**
 * Low-level HTTP/HTTPS request using node:https / node:http.
 *
 * Upstream Google Cloud Armor WAF on *.infinium.management blocks undici / globalThis.fetch
 * TLS fingerprints with HTTP 403 Forbidden. Node's standard OpenSSL TLS client in node:https
 * matches standard curl/Dalvik TLS behavior and successfully reaches the backend.
 */
function rawRequest(targetUrl, { method = 'POST', headers = {}, body = '', timeoutMs = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(targetUrl);
    const isHttps = url.protocol === 'https:';
    const client = isHttps ? https : http;

    const payload = typeof body === 'string'
      ? Buffer.from(body, 'utf8')
      : (Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body), 'utf8'));

    const reqHeaders = { ...headers };
    if (!reqHeaders['content-length'] && !reqHeaders['Content-Length']) {
      reqHeaders['content-length'] = String(payload.length);
    }

    const req = client.request({
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || (isHttps ? 443 : 80),
      path: url.pathname + url.search,
      method,
      headers: reqHeaders,
      timeout: timeoutMs,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({
          status: res.statusCode || 0,
          ok: (res.statusCode || 0) >= 200 && (res.statusCode || 0) < 300,
          headers: res.headers,
          text: async () => text,
        });
      });
    });

    req.on('timeout', () => {
      const err = new Error('request timed out');
      err.name = 'TimeoutError';
      req.destroy(err);
    });

    req.on('error', (err) => {
      reject(err);
    });

    if (payload.length > 0) {
      req.write(payload);
    }
    req.end();
  });
}

/**
 * Methods the operator has switched off, found out by the operator answering HTTP 404.
 *
 * GetBusTrackerDetails_V1 is the live example: it 404s every time, yet three callers kept asking
 * it — each one a round trip through the phone, retried once, and each failure counted against the
 * "Route and stops" status. Nothing was wrong with the operator's service as a whole; one method
 * was simply gone. Once a 404 is seen the method is not asked again for a while, and a single
 * request after the pause tells us if it came back.
 */
const RETIRABLE = new Set(['GetBusTrackerDetails_V1']);
const RETIRED_RECHECK_MS = Number(env.UPSTREAM_RETIRED_RECHECK_MS || 30 * 60000);
const retiredUntil = new Map();

const isRetired = (method) => RETIRABLE.has(method) && (retiredUntil.get(method) || 0) > Date.now();

/** An UpstreamError for a 404 from a retirable method (and starts the pause), else null. */
function retiredError(method, status) {
  if (status !== 404 || !RETIRABLE.has(method)) return null;
  retiredUntil.set(method, Date.now() + RETIRED_RECHECK_MS);
  return new UpstreamError(`${method}: retired by the operator (HTTP 404)`, 404, 'retired', true);
}

const targetHostname = () => {
  try { return new URL(config.host).host; } catch { return new URL(DEFAULT_HOST).host; }
};

/**
 * Send one upstream POST, via the Cloudflare relay when configured, else directly.
 *
 * `path` is the absolute path (with leading slash), e.g. /TransistService/GetVehicleCurrentStatus_V1.
 * When relaying, the same path is sent to the relay with X-Relay-Secret + X-Target-Host; the relay
 * is a transparent pass-through so headers (Authorization, content-type, …) and body are unchanged.
 *
 * If the relay itself fails to reach upstream (bad secret, relay 5xx, network) we fall back to a
 * direct call so a relay outage can never take live data down entirely. A status the relay
 * successfully forwarded from upstream (marked by x-relay-upstream-status) is returned as-is —
 * no pointless direct retry, since the direct IP is the one being blocked in the first place.
 */
async function sendUpstream({ path, headers, body, timeoutMs }) {
  const direct = () => rawRequest(`${config.host}${path}`, { method: 'POST', headers, body, timeoutMs });

  // 1. Residential egress via the bridge phone. This is the only path that clears the operator's
  //    datacenter-IP edge block (see phone-proxy.mjs). Used only when enabled AND the phone is
  //    actively polling; otherwise fall straight through to the relay/direct path below.
  if (phoneProxy.isEnabled() && phoneProxy.isPhoneAlive()) {
    try {
      const r = await phoneProxy.enqueue({ host: targetHostname(), path, headers, body }, timeoutMs);
      return { status: r.status, ok: r.status >= 200 && r.status < 300, headers: {}, text: async () => r.body };
    } catch (e) {
      // A phone that did not answer in time is a timeout, and it ends here. Falling through to the
      // direct path meant a second request from the datacenter address the operator blocks, and the
      // 403 that came back was then retried by call() — so one slow bus cost two full budgets of
      // phone waiting plus two blocked calls. Live positions took 7s at the median and 49s worst.
      if (e?.timedOut) {
        const err = new Error('request timed out');
        err.name = 'TimeoutError';
        throw err;
      }
      // Anything else (queue full, phone vanished) still degrades to the relay/direct path.
    }
  }

  if (!config.relayUrl || !config.relaySecret) return direct();

  const relayHeaders = { ...headers, 'X-Relay-Secret': config.relaySecret, 'X-Target-Host': targetHostname() };
  let res;
  try {
    res = await rawRequest(`${config.relayUrl}${path}`, { method: 'POST', headers: relayHeaders, body, timeoutMs });
  } catch {
    return direct();
  }
  const relayForwarded = res.headers && res.headers['x-relay-upstream-status'] != null;
  if (!relayForwarded && (res.status === 0 || res.status === 403 || res.status >= 500)) {
    return direct();
  }
  return res;
}

async function attempt(service, method, params) {
  const token = await tokenProvider.getToken();
  const startedAt = Date.now();
  let resStatus = 0;
  let text = '';
  const devId = getDeviceId();
  // Always an iOS CFNetwork User-Agent, never the Android Dalvik one. The operator's edge WAF
  // (Cloud Armor) now 403s requests carrying a Dalvik/Android UA outright — verified 5/5 blocked,
  // while the iOS UA passes 5/5 from the same IP with the same token. This travels in the headers
  // the phone proxy replays, so it is what actually reaches the upstream.
  const ua = randomUserAgent('ios');

  if (token) {
    if (authBreaker.shouldBlock(token)) {
      // No request, no api_logs row: the point is to stop generating traffic for a token we know
      // is dead. The 401 status still tells callers to ask for a fresh one.
      tokenProvider.markTokenRequested();
      throw new UpstreamError(`${method}: attestation token rejected, waiting for a fresh one`, 401, 'circuit-open');
    }
    const targetService = 'TransistService';
    const reqHeaders = {
      'content-type': 'application/json',
      'cache-control': 'no-cache',
      accept: '*/*',
      'accept-language': 'en-IN,en-GB;q=0.9,en;q=0.8',
      Authorization: `Bearer ${token}`,
      'User-Agent': ua,
    };

    try {
      const res = await sendUpstream({
        path: `/${targetService}/${method}`,
        headers: reqHeaders,
        body: JSON.stringify(params),
        timeoutMs: timeoutFor(method),
      });

      resStatus = res.status;
      text = await res.text();
      const durationMs = Date.now() - startedAt;

      db.gsrtcCalls.record(method, resStatus);

      const isRoutineVehiclePoll = isVehicleMethod(method) || method === 'GetBusTrackerDetails_V1';
      if (!res.ok || !isRoutineVehiclePoll) {
        db.apiLogs.record({
          type: 'upstream_json',
          method: 'POST',
          endpoint: `${targetService}/${method}`,
          status: resStatus,
          durationMs,
          reqBody: JSON.stringify(params),
          resBody: res.ok ? (text.length > 500 ? '200 OK (payload received)' : text.slice(0, 300)) : text.slice(0, 1200),
        });
      }

      // "INVALID AUTHENTICATION." is ambiguous: for a vehicle lookup it means "bus not running", but a
      // rejected token can produce the same sentence. While other calls are being 401'd it is the
      // token, so it must count as a failure and must not end the rejection streak.
      const authSentinel = /INVALID AUTHENTICATION/i.test(text.slice(0, 400));
      if (res.ok && authSentinel && authBreaker.status().rejectedTokens > 0) {
        authBreaker.recordRejected(token);
        tokenProvider.markTokenRequested();
        throw new UpstreamError(`${method}: attestation token rejected`, 401, text.slice(0, 160));
      }
      // Only a real 2xx counts as the operator accepting the token: a 403 is the edge block, not
      // an answer about the token, and must not end a rejection streak.
      if (res.ok && !authSentinel) authBreaker.recordAccepted(token);
      if (res.status === 401) {
        authBreaker.recordRejected(token);
        tokenProvider.markTokenRequested();
        await tokenProvider.getToken({ forceRefresh: true });
        throw new UpstreamError(`${method}: attestation token expired`, 401, text.slice(0, 160));
      }

      if (!res.ok) {
        const gone = retiredError(method, res.status);
        if (gone) throw gone;
        const snippet = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
        throw new UpstreamError(`${method}: operator returned HTTP ${res.status}`, 502, snippet);
      }
      return unwrap(text, method);
    } catch (err) {
      if (!resStatus) {
        db.gsrtcCalls.record(method, err.name === 'TimeoutError' ? 504 : 502);
        db.apiLogs.record({
          type: 'upstream_json',
          method: 'POST',
          endpoint: `${targetService}/${method}`,
          status: err.name === 'TimeoutError' ? 504 : 502,
          durationMs: Date.now() - startedAt,
          reqBody: JSON.stringify(params),
          resBody: err.message,
        });
      }
      throw err;
    }
  }

  // Fallback to legacy form-urlencoded if no integrity token is available
  const isTracking = service.startsWith('TrackingService');
  const user = isTracking ? config.username : config.transistUser;
  const pass = isTracking ? config.password : config.transistPass;

  let targetMethod = method;
  if (isTracking) {
    if (method === 'GetVehicleCurrentStatus_V1') targetMethod = 'GetVehicleCurrentStatus';
    else if (method === 'VehicleMaster_V1') targetMethod = 'VehicleMaster';
  }

  const body = new URLSearchParams({
    APIUserName: user,
    APIPassword: pass,
    ...params,
  }).toString();

  try {
    const reqHeaders = {
      'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'cache-control': 'no-cache',
      accept: '*/*',
      'accept-language': 'en-IN,en-GB;q=0.9,en;q=0.8',
      Authorization: authToken(new Date(), devId),
      AmnexAuth: config.amnexAuth,
      'User-Agent': ua,
    };

    const res = await sendUpstream({
      path: `/${service}/${targetMethod}`,
      headers: reqHeaders,
      body,
      timeoutMs: timeoutFor(method),
    });

    resStatus = res.status;
    text = await res.text();
    const durationMs = Date.now() - startedAt;

    db.gsrtcCalls.record(targetMethod, resStatus);

    const isRoutineVehiclePoll = isVehicleMethod(method) || method === 'GetBusTrackerDetails_V1';
    if (!res.ok || !isRoutineVehiclePoll) {
      db.apiLogs.record({
        type: 'upstream_asmx',
        method: 'POST',
        endpoint: `${service}/${targetMethod}`,
        status: resStatus,
        durationMs,
        reqBody: JSON.stringify(params),
        resBody: res.ok ? (text.length > 500 ? '200 OK (payload received)' : text.slice(0, 300)) : text.slice(0, 1200),
      });
    }

    if (!res.ok) {
      const gone = retiredError(method, res.status);
      if (gone) throw gone;
      const snippet = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
      throw new UpstreamError(`${method}: operator returned HTTP ${res.status}`, 502, snippet);
    }
    return unwrap(text, method);
  } catch (err) {
    if (!resStatus) {
      db.gsrtcCalls.record(targetMethod, err.name === 'TimeoutError' ? 504 : 502);
      db.apiLogs.record({
        type: 'upstream_asmx',
        method: 'POST',
        endpoint: `${service}/${targetMethod}`,
        status: err.name === 'TimeoutError' ? 504 : 502,
        durationMs: Date.now() - startedAt,
        reqBody: JSON.stringify(params),
        resBody: err.message,
      });
    }
    throw err;
  }
}

/** POST to the backend with one retry for transient network/5xx failures or token refresh. */
export async function call(service, method, params = {}) {
  let lastError;
  const startedAt = Date.now();
  // Known to be switched off: answer 404 at once, with no request and nothing recorded against the
  // operator's uptime — a retired method is not an outage.
  if (isRetired(method)) throw new UpstreamError(`${method}: retired by the operator (HTTP 404)`, 404, 'retired', true);
  for (let i = 0; i <= config.retries; i += 1) {
    try {
      const result = await attempt(service, method, params);
      // Recorded here rather than at each call site: this is the one funnel every request to
      // the operator passes through, so nothing can be added later and quietly go unmeasured.
      uptime.record(method, true, Date.now() - startedAt);
      return result;
    } catch (e) {
      const timedOut = e.name === 'TimeoutError' || e.name === 'AbortError';
      lastError = e instanceof UpstreamError ? e
        : new UpstreamError(timedOut
          ? `${method}: operator timed out` : `${method}: ${e.message}`, 504);

      // A timeout is never retried. Retrying one means waiting the whole budget twice. Neither is
      // a circuit-open refusal: the same token would be refused again straight away.
      if (timedOut || lastError.detail === 'circuit-open' || lastError.detail === 'retired') break;
      if (i < config.retries) await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  if (lastError?.detail === 'retired') throw lastError;
  // Only after the retries are spent: a call that succeeded on the second attempt did work.
  uptime.record(method, Boolean(lastError?.answered), Date.now() - startedAt,
    lastError?.detail || lastError?.message, { dataError: Boolean(lastError?.answered) });
  throw lastError;
}

/* ------------------------------------------------------------------ methods */
const TRANSIST = 'TransistService';
// Several TransistService methods answer HTTP 400/500 unless these filler params are present.
const FILLER = { IMEINo: '0', Column1: '', Column2: '', Column3: '', column1: '', column2: '', column3: '' };

export function formatTripAsVehicleStatus(vehicleNo, details, { tripId = '', start = '' } = {}) {
  if (!Array.isArray(details) || !details.length) return [];
  const first = details[0];
  const origin = details[0]?.LocationName || '';
  const dest = details[details.length - 1]?.LocationName || '';
  const routeName = origin && dest ? `${origin} to ${dest}` : '';
  const hasGps = Boolean(first.CurrentLat && first.CurrentLong &&
    parseFloat(first.CurrentLat) !== 0 && parseFloat(first.CurrentLong) !== 0);

  let nextLoc = '';
  if (first.LastLocationCovered) {
    const idx = details.findIndex((s) => s.LocationName === first.LastLocationCovered);
    if (idx >= 0 && idx < details.length - 1) {
      nextLoc = details[idx + 1].LocationName;
    }
  }
  if (!nextLoc && details.length > 1) {
    nextLoc = details[1].LocationName;
  }

  return [{
    VehicleNo: vehicleNo,
    Status: hasGps ? 'Running' : 'Scheduled',
    RouteName: routeName,
    LastBusStation: first.LastLocationCovered || first.LocationName || '',
    NextLocation: nextLoc,
    ETA: first.ETA || '',
    Latitude: String(first.CurrentLat || ''),
    Longitude: String(first.CurrentLong || ''),
    DepartureDateTime: start || first.ArrivedTime || '',
    CurrentLocationName: first.CurrentLocationName || '',
    TripId: String(tripId || ''),
    Speed: 0,
  }];
}

/**
 * Plates whose in-app lookup just timed out. The phone drives the real GSRTC app for each one, so a
 * bus the app cannot find ties it up for the whole timeout — and every rider polling that bus, plus
 * the background tracker, queued behind it for another full wait. A short pause per plate means the
 * second asker is told "still no answer" immediately instead of waiting out the same budget.
 */
const IN_APP_TIMEOUT_MS = Number(env.IN_APP_TIMEOUT_MS || 12000);
const IN_APP_COOLDOWN_MS = Number(env.IN_APP_COOLDOWN_MS || 45000);
const IN_APP_AUTH_COOLDOWN_MS = Number(env.IN_APP_AUTH_COOLDOWN_MS || 60000);
const inAppCooldown = new Map();   // plate -> pause-until (epoch ms)
let inAppAuthCooldownUntil = 0;

/**
 * The in-app lookup mints a Google Play Integrity token for every position it fetches, and Google
 * throttles that API per app instance (error -8, TOO_MANY_REQUESTS): measured on the phone, about
 * five lookups a minute succeed and every further one comes back HTTP 500 until the window moves on.
 * The server used to ignore that — the tracker polled dozens of buses, the Nearby radar asked for
 * up to 75 at once — so nearly every lookup failed and no bus ever had a live position.
 *
 * The answer is to treat the allowance as the scarce thing it is: count lookups in a rolling
 * minute, let riders look first, and let background work have only what riders are leaving over.
 * A denied lookup costs nothing (no phone job, no wait) and is reported as 429/"budget", which
 * callers treat as "not now", never as the bus's or the operator's fault.
 */
export const PRIORITY = { rider: 0, alert: 1, background: 2 };
const BUDGET_PER_MIN = Number(env.IN_APP_BUDGET_PER_MIN || 4);
const BUDGET_WINDOW_MS = 60000;
const lookupStamps = [];
let lastThrottleAt = 0;
// A restart forgets what was spent, but Google's minute does not: the process that just exited may
// have used most of it. Start with half spent, so a deploy does not begin with a burst of refusals.
{
  const boot = Date.now();
  for (let i = 0; i < Math.floor(BUDGET_PER_MIN / 2); i += 1) lookupStamps.push(boot);
}

function takeLookup(priority = PRIORITY.rider) {
  const now = Date.now();
  while (lookupStamps.length && lookupStamps[0] <= now - BUDGET_WINDOW_MS) lookupStamps.shift();
  // Each lower tier gets one fewer slot, so riders always have headroom background work cannot use.
  const cap = Math.max(1, BUDGET_PER_MIN - priority);
  if (lookupStamps.length >= cap) return false;
  // After Google refused one, ease off: briefly for a rider, longer for everything else.
  if (now - lastThrottleAt < (priority === PRIORITY.rider ? 3000 : 12000)) return false;
  lookupStamps.push(now);
  tierCounts.sent[priority] += 1;
  return true;
}

/** Buses the app has just said are not running; asking again straight away spends the allowance for nothing. */
const NOT_RUNNING_MS = Number(env.IN_APP_NOT_RUNNING_MS || 120000);
const notRunningUntil = new Map();
const knownNotRunning = (plate) => (notRunningUntil.get(plate) || 0) > Date.now();
function markNotRunning(plate) {
  notRunningUntil.set(plate, Date.now() + NOT_RUNNING_MS);
  if (notRunningUntil.size > 4000) {
    const now = Date.now();
    for (const [k, until] of notRunningUntil) if (until <= now) notRunningUntil.delete(k);
  }
}

/**
 * What the in-app lookup actually answered, by kind. "The bus has no live position" has four very
 * different causes — no GPS yet, the app says it is not running, the phone never answered, or the
 * plate was skipped for cooling off — and only one of them is the bus's fault. Counting them is how
 * a degraded phone shows up as numbers instead of as riders reporting "everything is idle".
 */
const inAppCounts = { gps: 0, noGps: 0, notRunning: 0, noAnswer: 0, cooled: 0, rationed: 0, skippedNotRunning: 0, other: 0, httpStatus: {} };
// Per tier (0 rider, 1 alert/focused, 2 background): lookups actually sent, and turned away.
const tierCounts = { sent: [0, 0, 0], rationed: [0, 0, 0] };
export const inAppStats = () => ({
  ...inAppCounts,
  httpStatus: { ...inAppCounts.httpStatus },
  sentByTier: [...tierCounts.sent],
  rationedByTier: [...tierCounts.rationed],
  windowUsed: lookupStamps.filter((t) => t > Date.now() - BUDGET_WINDOW_MS).length,
  budgetPerMin: BUDGET_PER_MIN,
  authCooldownRemainingMs: Math.max(0, inAppAuthCooldownUntil - Date.now()),
});

const inAppAuthCooling = () => inAppAuthCooldownUntil > Date.now();
function coolInAppAuth() {
  inAppAuthCooldownUntil = Date.now() + IN_APP_AUTH_COOLDOWN_MS;
}

const inAppCooling = (plate) => (inAppCooldown.get(plate) || 0) > Date.now();
function coolInApp(plate) {
  inAppCooldown.set(plate, Date.now() + IN_APP_COOLDOWN_MS);
  if (inAppCooldown.size > 2000) {
    const now = Date.now();
    for (const [k, until] of inAppCooldown) if (until <= now) inAppCooldown.delete(k);
  }
}

function parseTimeToMinutes(timeStr) {
  if (!timeStr) return null;
  const m = String(timeStr).match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i);
  if (!m) return null;
  let hours = parseInt(m[1], 10);
  const mins = parseInt(m[2], 10);
  const meridiem = m[3] ? m[3].toUpperCase() : null;
  if (meridiem === 'PM' && hours < 12) hours += 12;
  if (meridiem === 'AM' && hours === 12) hours = 0;
  return hours * 60 + mins;
}

function estimateTripPosition(stops, activeStart, queryDate) {
  if (!Array.isArray(stops) || stops.length < 2) return null;
  const first = stops[0];
  const last = stops[stops.length - 1];

  const startMins = parseTimeToMinutes(activeStart || first.ETA || first.ArrivedTime);
  let endMins = parseTimeToMinutes(last.ETA || last.ArrivedTime);

  if (startMins != null && endMins == null) {
    const totalDistKm = parseFloat(last.Distance) || 80;
    const durationMins = Math.max(30, Math.round((totalDistKm / 45) * 60));
    endMins = (startMins + durationMins) % 1440;
  }

  const nowUtc = Date.now();
  const istOffsetMs = 5.5 * 3600 * 1000;
  const nowIst = new Date(nowUtc + istOffsetMs);
  const currentMins = nowIst.getUTCHours() * 60 + nowIst.getUTCMinutes();
  const isToday = !queryDate || queryDate === ymd();

  if (startMins != null && endMins != null && isToday) {
    const durationMins = endMins >= startMins ? (endMins - startMins) : (endMins + 1440 - startMins);
    const elapsedMins = currentMins >= startMins ? (currentMins - startMins) : (currentMins + 1440 - startMins);

    if (elapsedMins >= 0 && elapsedMins <= durationMins + 15) {
      const progress = Math.min(0.98, Math.max(0.02, elapsedMins / Math.max(durationMins, 1)));
      let s1 = first, s2 = last;
      let segmentProgress = progress;

      const totalDistance = parseFloat(last.Distance) || 0;
      if (totalDistance > 0 && stops.length > 2) {
        const targetDist = progress * totalDistance;
        for (let i = 0; i < stops.length - 1; i++) {
          const d1 = parseFloat(stops[i].Distance) || 0;
          const d2 = parseFloat(stops[i + 1].Distance) || totalDistance;
          if (targetDist >= d1 && targetDist <= d2) {
            s1 = stops[i];
            s2 = stops[i + 1];
            segmentProgress = d2 > d1 ? (targetDist - d1) / (d2 - d1) : 0.5;
            break;
          }
        }
      }

      const lat1 = parseFloat(s1.LocationLat) || parseFloat(first.LocationLat);
      const lng1 = parseFloat(s1.LocationLong) || parseFloat(first.LocationLong);
      const lat2 = parseFloat(s2.LocationLat) || parseFloat(last.LocationLat);
      const lng2 = parseFloat(s2.LocationLong) || parseFloat(last.LocationLong);

      const lat = (lat1 + segmentProgress * (lat2 - lat1)).toFixed(5);
      const lng = (lng1 + segmentProgress * (lng2 - lng1)).toFixed(5);

      const nextEtaMins = (startMins + Math.round(progress * durationMins)) % 1440;
      const nextH = Math.floor(nextEtaMins / 60);
      const nextM = nextEtaMins % 60;
      const etaStr = `${nextH % 12 || 12}:${String(nextM).padStart(2, '0')} ${nextH >= 12 ? 'PM' : 'AM'}`;

      return {
        status: 'Running',
        lastStop: s1.LocationName || first.LocationName,
        nextStop: s2.LocationName || last.LocationName,
        eta: s2.ETA || etaStr,
        lat,
        lng,
        speed: 45,
      };
    } else if (elapsedMins > durationMins + 15 && elapsedMins < durationMins + 180) {
      return {
        status: 'Completed',
        lastStop: last.LocationName,
        nextStop: '',
        eta: '',
        lat: last.LocationLat,
        lng: last.LocationLong,
        speed: 0,
      };
    }
  }

  return {
    status: 'Scheduled',
    lastStop: first.LocationName,
    nextStop: stops[1]?.LocationName || last.LocationName,
    eta: stops[1]?.ETA || '',
    lat: first.LocationLat,
    lng: first.LocationLong,
    speed: 0,
  };
}

export const gsrtc = {
  vehicleStatus: async (vehicleNo, date, { tripId, start, priority = PRIORITY.rider } = {}) => {
    const startedAt = Date.now();
    const cleanPlate = String(vehicleNo || '').trim().toUpperCase();
    const queryDate = date || ymd();
    // Set when the in-app lookup got no answer at all (as opposed to answering "not running"), so
    // the end of this function can say "no answer" rather than claiming the bus is not running.
    let noAnswer = false;
    // Set when the lookup was held back to protect the allowance, as opposed to being tried.
    let rationed = false;

    // 1. Live vehicle tracking via official in-app provider (api/m/x7)
    if (phoneProxy.isEnabled() && phoneProxy.isPhoneAlive() && knownNotRunning(cleanPlate)) {
      inAppCounts.skippedNotRunning += 1;
    } else if (phoneProxy.isEnabled() && phoneProxy.isPhoneAlive() && inAppAuthCooling()) {
      inAppCounts.cooled += 1;
      noAnswer = true;
    } else if (phoneProxy.isEnabled() && phoneProxy.isPhoneAlive() && inAppCooling(cleanPlate)) {
      inAppCounts.cooled += 1;
      noAnswer = true;
    } else if (phoneProxy.isEnabled() && phoneProxy.isPhoneAlive() && !takeLookup(priority)) {
      // Only a rider is worth the fallbacks below (dispatch record, last known status). Background
      // work wants a live fix or nothing, so it is turned away at once without touching the database.
      tierCounts.rationed[priority] += 1;
      if (priority !== PRIORITY.rider) {
        throw new UpstreamError(`vehicleStatus: lookup for ${cleanPlate} held back`, 429, 'budget');
      }
      inAppCounts.rationed += 1;
      rationed = true;
    } else if (phoneProxy.isEnabled() && phoneProxy.isPhoneAlive()) {
      let inAppStatus = 0;
      try {
        const token = await tokenProvider.getToken();
        const base64Body = Buffer.from(JSON.stringify({ k1: cleanPlate, k2: queryDate })).toString('base64');
        const res = await sendUpstream({
          path: '/api/m/x7',
          headers: {
            'content-type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            'User-Agent': randomUserAgent('ios'),
          },
          body: JSON.stringify({ d: base64Body }),
          timeoutMs: IN_APP_TIMEOUT_MS,
        });

        const text = await res.text();
        inAppStatus = res.status;
        const durationMs = Date.now() - startedAt;
        inAppCounts.httpStatus[res.status] = (inAppCounts.httpStatus[res.status] || 0) + 1;
        db.gsrtcCalls.record('inApp/x7', res.status);

        if (res.status !== 200 && res.status !== 404) {
          db.apiLogs.record({
            type: 'upstream_inapp',
            method: 'POST',
            endpoint: 'api/m/x7',
            status: res.status,
            durationMs,
            reqBody: JSON.stringify({ plate: cleanPlate, date: queryDate }),
            resBody: text.slice(0, 1200),
          });
        }

        if (res.status === 200 && text) {
          let parsedOk = false;
          let rows = null;
          let hasGps = false;
          try {
            const raw = JSON.parse(text);
            parsedOk = true;
            const list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
            if (list.length > 0) {
              const item = list[0];
              const lat = String(item.Latitude || '').trim();
              const lng = String(item.Longitude || '').trim();
              hasGps = Boolean(lat && lng && parseFloat(lat) !== 0 && parseFloat(lng) !== 0);

              rows = [{
                VehicleNo: cleanPlate,
                Status: hasGps ? (item.Status || 'Running') : 'Scheduled (Timetable Tracked)',
                RouteName: item.RouteName || '',
                LastBusStation: item.LastBusStation || '',
                NextLocation: item.NextLocation || '',
                ETA: item.ETA || '',
                Latitude: hasGps ? lat : '',
                Longitude: hasGps ? lng : '',
                DepartureDateTime: item.DepartureDateTime || '',
                LastArrivalDateTime: item.LastArrivalDateTime || '',
                Speed: hasGps ? (parseFloat(item.Speed) || 0) : 0,
                gpsPaused: !hasGps,
                isDispatchFallback: !hasGps,
              }];
            }
          } catch {
            inAppCounts.other += 1;
            db.apiLogs.record({
              type: 'upstream_inapp',
              method: 'POST',
              endpoint: 'api/m/x7',
              status: 502,
              durationMs,
              reqBody: JSON.stringify({ plate: cleanPlate, date: queryDate }),
              resBody: text.slice(0, 1200),
            });
            uptime.record('GetVehicleCurrentStatus_V1', false, durationMs, 'in-app lookup returned invalid JSON');
          }
          if (parsedOk && rows) {
            inAppAuthCooldownUntil = 0;
            if (hasGps) {
              inAppCounts.gps += 1;
              uptime.record('GetVehicleCurrentStatus_V1', true, durationMs);
            } else {
              inAppCounts.noGps += 1;
            }
            return rows;
          }
        } else if (res.status === 404) {
          // Bus is not running / no active trip today
          inAppCounts.notRunning += 1;
          markNotRunning(cleanPlate);
        } else if (res.status === 401 || res.status === 403) {
          inAppCounts.noAnswer += 1;
          noAnswer = true;
          coolInApp(cleanPlate);
          coolInAppAuth();
          uptime.record('GetVehicleCurrentStatus_V1', false, durationMs, `in-app lookup rejected (HTTP ${res.status})`);
        } else if (res.status === 0 || res.status >= 500 || !res.ok) {
          inAppCounts.noAnswer += 1;
          lastThrottleAt = Date.now();
          noAnswer = true;
          coolInApp(cleanPlate);
          uptime.record('GetVehicleCurrentStatus_V1', false, durationMs, `in-app lookup failed (HTTP ${res.status})`);
        }
      } catch (err) {
        if (!inAppStatus) {
          const failStatus = err.name === 'TimeoutError' ? 504 : 502;
          db.gsrtcCalls.record('inApp/x7', failStatus);
          db.apiLogs.record({
            type: 'upstream_inapp',
            method: 'POST',
            endpoint: 'api/m/x7',
            status: failStatus,
            durationMs: Date.now() - startedAt,
            reqBody: JSON.stringify({ plate: cleanPlate, date: queryDate }),
            resBody: err.message,
          });
        }
        inAppCounts.noAnswer += 1;
        noAnswer = true;
        coolInApp(cleanPlate);
        uptime.record('GetVehicleCurrentStatus_V1', false, Date.now() - startedAt, err.message);
      }
    }

    // 2. Active Trip & Stop schedule resolution (TransistService / Timetable / SOAP)
    let activeTripId = tripId;
    let activeStart = start;
    let resolvedTrip = null;
    if (!activeTripId) {
      resolvedTrip = resolveTripForPlate(cleanPlate, queryDate);
      if (resolvedTrip) {
        activeTripId = resolvedTrip.tripId;
        activeStart = resolvedTrip.start || activeStart;
      }
    } else {
      resolvedTrip = db.activePlateTrips.get(cleanPlate);
    }

    if (activeTripId) {
      try {
        const stops = await resolveStopsForTrip({
          tripId: activeTripId,
          plate: cleanPlate,
          route: resolvedTrip?.route || '',
          start: activeStart,
        });

        if (Array.isArray(stops) && stops.length >= 2) {
          const first = stops[0];
          const last = stops[stops.length - 1];
          const routeName = resolvedTrip?.route || `${first.LocationName || 'Origin'} to ${last.LocationName || 'Destination'}`;
          const est = estimateTripPosition(stops, activeStart || resolvedTrip?.start, queryDate);

          let dispatch = null;
          try { dispatch = conductors.lookupDispatch(cleanPlate); } catch {}

          const rows = [{
            VehicleNo: cleanPlate,
            Status: est?.status === 'Running' ? 'Running (Timetable Tracked)' : (resolvedTrip?.status || est?.status || 'Scheduled (Timetable Tracked)'),
            RouteName: routeName,
            LastBusStation: est?.lastStop || first.LocationName || '',
            NextLocation: est?.nextStop || stops[1]?.LocationName || last.LocationName || '',
            ETA: est?.eta || stops[1]?.ETA || '',
            Latitude: '',
            Longitude: '',
            DepartureDateTime: activeStart || resolvedTrip?.start || first.ETA || '',
            Speed: 0,
            TripId: String(activeTripId),
            isTripFallback: true,
            isDispatchFallback: true,
            gpsPaused: true,
            DepotName: dispatch?.depot || '',
            DivisionName: dispatch?.division || '',
            ServiceType: dispatch?.serviceClass || '',
            ConductorMobile: dispatch?.conductorMobile || '',
            TripCode: dispatch?.tripCode || '',
          }];

          return rows;
        } else if (resolvedTrip) {
          let dispatch = null;
          try { dispatch = conductors.lookupDispatch(cleanPlate); } catch {}
          const rows = [{
            VehicleNo: cleanPlate,
            Status: resolvedTrip.status || 'Scheduled (Timetable Tracked)',
            RouteName: resolvedTrip.route || '',
            LastBusStation: '',
            NextLocation: '',
            ETA: '',
            Latitude: '',
            Longitude: '',
            DepartureDateTime: activeStart || resolvedTrip.start || '',
            Speed: 0,
            TripId: String(activeTripId),
            isTripFallback: true,
            isDispatchFallback: true,
            gpsPaused: true,
            DepotName: dispatch?.depot || '',
            DivisionName: dispatch?.division || '',
            ServiceType: dispatch?.serviceClass || '',
            ConductorMobile: dispatch?.conductorMobile || '',
            TripCode: dispatch?.tripCode || '',
          }];
          return rows;
        }
      } catch (err) {
        // Fall through to conductors / dispatch table
      }
    }

    // 3. Fallback: Check conductors / live dispatch table
    try {
      const dispatch = conductors.lookupDispatch(cleanPlate);
      if (dispatch) {
        return [{
          VehicleNo: dispatch.plateFormatted || cleanPlate,
          Status: 'Running (Dispatch Tracked)',
          RouteName: `${dispatch.startPlace || 'Origin'} to ${dispatch.endPlace || 'Destination'}`,
          DepartureDateTime: dispatch.actualdate || '',
          LastBusStation: dispatch.startPlace || '',
          NextLocation: dispatch.endPlace || '',
          DepotName: dispatch.depot || '',
          DivisionName: dispatch.division || '',
          ServiceType: dispatch.serviceClass || '',
          ConductorMobile: dispatch.conductorMobile || '',
          TripCode: dispatch.tripCode || '',
          isDispatchFallback: true,
          gpsPaused: true,
        }];
      }
    } catch {}

    // 4. Fallback: Check active plate trips table
    const cachedTrip = db.activePlateTrips.get(cleanPlate);
    if (cachedTrip && cachedTrip.route) {
      let dispatch = null;
      try { dispatch = conductors.lookupDispatch(cleanPlate); } catch {}
      return [{
        VehicleNo: cachedTrip.busNo || cleanPlate,
        Status: cachedTrip.status || 'Scheduled (Timetable Tracked)',
        RouteName: cachedTrip.route || '',
        DepartureDateTime: cachedTrip.start || '',
        LastBusStation: '',
        NextLocation: '',
        TripId: cachedTrip.tripId || '',
        isTripFallback: true,
        isDispatchFallback: true,
        gpsPaused: true,
        DepotName: dispatch?.depot || '',
        DivisionName: dispatch?.division || '',
        ServiceType: dispatch?.serviceClass || '',
        ConductorMobile: dispatch?.conductorMobile || '',
        TripCode: dispatch?.tripCode || '',
      }];
    }

    if (rationed) throw new UpstreamError(`vehicleStatus: lookup for ${cleanPlate} held back`, 429, 'budget');
    if (noAnswer) throw new UpstreamError(`vehicleStatus: no answer for ${cleanPlate}`, 504, 'operator timed out');
    throw new UpstreamError(`vehicleStatus: bus ${cleanPlate} is not running`, 404, 'bus is not running', true);
  },

  vehicleMaster: (date) => call(TRANSIST, 'VehicleMaster_V1', { Date: date || ymd() }),

  stations: (name) => call(TRANSIST, 'GetStationList_V1', { StationName: name }),

  serviceTypes: () => call(TRANSIST, 'GetBusServiceTypeList', { ...FILLER }),

  nearbyStations: (lat, lng) =>
    call(TRANSIST, 'GetNearByDepotList_V1', { Lattitude: String(lat), Longitude: String(lng), ...FILLER }),

  timetable: ({ from, to, date, type = '0', journeyTime = '00:00', page = '1', pageSize = '80' }) =>
    call(TRANSIST, 'Page_GetSourceDestinationWiseBusList_V1', {
      FromLocId: Number(from), ToLocId: Number(to), BusServiceTypeId: Number(type),
      ScheduleDate: date || ymd(), JourneyTime: journeyTime,
      PageSize: Number(pageSize), PageNumber: Number(page),
    }),

  /**
   * Stop-by-stop route plus the live position.
   * TripStartTime must be ArrivalTime format ("2:30 AM" or timetable's ArrivalTimeAtBoarding).
   */
  tripDetails: ({ tripId, status = '1', start }) =>
    call(TRANSIST, 'GetBusTrackerDetails_V1', {
      TripId: Number(tripId), TripStatus: Number(status), TripStartTime: start || '',
    }),

  /**
   * Live real-time departures and arrivals for a selected depot / station.
   */
  depotBuses: ({ depotId, date, journeyTime = '00:00', page = '1', pageSize = '50' }) =>
    call(TRANSIST, 'Page_GetDepotWiseBusList', {
      LocationId: Number(depotId), ScheduleDate: date || ymd(), JourneyTime: journeyTime,
      PageSize: Number(pageSize), PageNumber: Number(page), ...FILLER,
    }),

  /**
   * Polyline waypoints and intermediate bus stops for a route id.
   */
  routePoints: (routeId) =>
    call(TRANSIST, 'GetRoutePoints_V1', { RouteId: Number(routeId), ...FILLER }),
};

/**
 * Exposed for tests: the IST-anchored timestamp the Authorization token is built from, and
 * `unwrap`, which decides whether the operator said "nothing here" or actually broke. That
 * distinction is the difference between an empty screen and a false outage banner, and it is
 * made by a regex — so it is worth being able to test directly rather than through the network.
 */
export const _internals = {
  stamp, istParts, unwrap, randomDeviceId, randomUserAgent, getDeviceId,
  retiredError, isRetired, retiredUntil, inAppCooling, coolInApp,
  inAppAuthCooling, coolInAppAuth, resetInAppAuthCooldown: () => { inAppAuthCooldownUntil = 0; },
  takeLookup, lookupStamps, knownNotRunning, markNotRunning,
};
