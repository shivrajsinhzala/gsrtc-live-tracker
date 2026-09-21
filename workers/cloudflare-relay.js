/**
 * Cloudflare Worker Edge Relay for GSRTC ST Tracker
 *
 * Proxies requests from the Oracle Cloud VM to GSRTC's backend via Cloudflare's
 * global edge network (including Mumbai/India POPs).
 *
 * Benefits:
 * 1. GSRTC backend observes traffic coming from Cloudflare's dynamic egress IP pool
 *    instead of a single static Oracle Cloud VM datacenter IP.
 * 2. 100,000 free requests/day on Cloudflare Workers free tier.
 * 3. Minimal latency overhead (<15ms).
 *
 * Multi-host failover: the operator retires these hosts without notice — on 2026-09-19
 * the primary host started answering IIS 404 for every .asmx path, which took the whole
 * app down (every method failing, tracker backing off, status red). The relay now walks
 * TARGET_HOSTS in order and only passes a response back when a host actually serves it.
 * A 404 ("this API is not deployed here") or a network error moves on to the next host;
 * anything else — 200, an auth rejection, a 500 — is an answer from the API itself and is
 * returned as-is. The serving host is reported in the `x-relay-host` response header
 * (`none` when every host was exhausted).
 *
 * Deployment:
 * - Option A: Copy & paste this file directly into Cloudflare Dashboard -> Workers & Pages -> gsrtc-relay -> Edit code -> Save.
 * - Option B: Deploy using wrangler: `npx wrangler deploy workers/cloudflare-relay.js --name gsrtc-relay`
 *
 * Verify the new code is live:
 *   GET https://<worker>.workers.dev/healthz   -> {"status":"ok",...,"relay":"failover-v3"}
 * Check which upstream hosts currently serve the API (one tiny unauthenticated POST each):
 *   GET https://<worker>.workers.dev/healthz?probe=1
 * Run the Play Integrity handshake experiment against the newer JSON API:
 *   GET https://<worker>.workers.dev/healthz?integrity=1
 *
 * Path routing: `.asmx` paths fail over across TARGET_HOSTS (the old API), while the
 * newer JSON API paths (`/TransistService/*` without `.asmx`, `/api/integrity/*`) route
 * to TRACKING_API_HOST. The server therefore needs only this one base URL for both.
 *
 * Configuration in ST Tracker .env:
 * GSRTC_RELAY_URL="https://gsrtc-relay.<your-subdomain>.workers.dev"
 */

const RELAY_VERSION = 'failover-v3';

// Known Infinium .asmx hosts, most-preferred first. When one retires the API it starts
// answering 404 for every .asmx path and the relay walks to the next.
const TARGET_HOSTS = [
  'gsrtcmobileapiios.infinium.management',
  'gujaratrajyamargvahanvyavaharcorporationmobileapi.infinium.management',
];

// The newer JSON API host (official GSRTC app): JSON bodies under /TransistService/*,
// gated by a Play Integrity handshake at /api/integrity/*. Deliberately NOT in
// TARGET_HOSTS — it 404s .asmx paths by design (different API shape), not by outage,
// so failing .asmx traffic over to it would only add latency.
const TRACKING_API_HOST = 'gujaratrajyamargvahanvyavaharcorporationtrackingapi.infinium.management';
const TRACKING_API = `https://${TRACKING_API_HOST}`;

// Newer JSON API paths. Matched with the trailing slash so `/TransistService.asmx/...`
// (old API — note the dot, not a slash) never routes here; a test pins that boundary.
const TRACKING_PREFIXES = ['/TransistService/', '/api/integrity/'];

function isTrackingPath(pathname) {
  return TRACKING_PREFIXES.some((p) => pathname === p.slice(0, -1) || pathname.startsWith(p));
}

// Per-host attempt budget. Timetable calls legitimately take up to ~25s; past this the
// attempt is abandoned and the next host is tried instead of stalling the request.
const ATTEMPT_TIMEOUT_MS = 28000;

// Diagnostic probes answer in milliseconds; they are only ever fetched by a human
// checking health, never in the request path.
const PROBE_TIMEOUT_MS = 10000;

const SCRUB_HEADERS = ['cf-connecting-ip', 'cf-ray', 'cf-visitor', 'x-forwarded-proto'];

function scrubbedHeaders(request, host) {
  // Clone and overwrite Host to match upstream SSL SNI.
  const headers = new Headers(request.headers);
  headers.set('Host', host);
  for (const h of SCRUB_HEADERS) headers.delete(h);
  return headers;
}

async function readBody(request) {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined;
  const buf = await request.arrayBuffer();
  return buf.byteLength > 0 ? buf : undefined;
}

function jsonResponse(obj, status = 200, headers = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function snippet(text) {
  return String(text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}

function passThrough(upstreamResponse, host) {
  const responseHeaders = new Headers(upstreamResponse.headers);
  responseHeaders.set('x-relayed-by', 'st-tracker-edge');
  responseHeaders.set('x-relay-host', host);
  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });
}

async function probeHost(host) {
  // One tiny unauthenticated call: a host serving the API answers 200 with
  // "INVALID AUTHENTICATION." (it validates auth, i.e. it is alive); a host that has
  // retired the API answers 404. Either way the host's state is known from the status.
  const started = Date.now();
  try {
    const res = await fetch(`https://${host}/TransistService.asmx/GetStationList_V1`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body: 'StationName=Rajkot',
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    const text = await res.text();
    return {
      host,
      status: res.status,
      ms: Date.now() - started,
      alive: res.status !== 404,
      hint: snippet(text),
    };
  } catch (err) {
    return {
      host,
      status: 0,
      ms: Date.now() - started,
      alive: false,
      hint: String(err?.message || err).slice(0, 80),
    };
  }
}

/** One step of the handshake experiment: status + timing + a body snippet. */
async function probeStep(url, opts) {
  const started = Date.now();
  try {
    const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    const text = await res.text();
    return { status: res.status, ms: Date.now() - started, body: snippet(text), raw: text };
  } catch (err) {
    return { status: 0, ms: Date.now() - started, body: String(err?.message || err).slice(0, 120), raw: '' };
  }
}

const publicStep = ({ status, ms, body }) => ({ status, ms, body });

async function integrityProbe() {
  // Fixed-URL handshake experiment against the newer JSON API (see docs/API_RESEARCH.md
  // "Auth flow"). Every URL is hardcoded and every credential sent is bogus — this can
  // only ever talk to the operator's own integrity/session/vehicle endpoints, never an
  // arbitrary target, so the endpoint is safe to leave deployed.
  //
  // The question it answers: does POST /api/integrity/session actually verify the
  // X-Integrity-Token with Google, or does it mint sessions loosely? And do the
  // /TransistService/* endpoints work without a Bearer at all? Five tiny requests,
  // human-triggered only.
  const report = {};

  const nonceStep = await probeStep(`${TRACKING_API}/api/integrity/nonce`, { method: 'GET' });
  report.nonce = publicStep(nonceStep);
  let nonce = '';
  try { nonce = JSON.parse(nonceStep.raw).nonce || ''; } catch { /* not JSON — reported as-is above */ }
  report.nonceValue = nonce;

  report.sessionBogusToken = publicStep(await probeStep(`${TRACKING_API}/api/integrity/session`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Integrity-Token': 'bogus-token-for-diagnostics' },
    body: JSON.stringify({ nonce }),
  }));

  report.sessionNoToken = publicStep(await probeStep(`${TRACKING_API}/api/integrity/session`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ nonce }),
  }));

  const vehicleBody = JSON.stringify({
    VehicleNo: 'GJ-18-ZT-1028',
    scheduleDate: new Date().toISOString().slice(0, 10),
  });
  report.vehicleNoAuth = publicStep(await probeStep(
    `${TRACKING_API}/TransistService/GetVehicleCurrentStatus_V1`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: vehicleBody },
  ));
  report.vehicleBogusBearer = publicStep(await probeStep(
    `${TRACKING_API}/TransistService/GetVehicleCurrentStatus_V1`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: 'Bearer bogus-bearer-for-diagnostics' },
      body: vehicleBody,
    },
  ));

  return report;
}

export default {
  async fetch(request) {
    const url = new URL(request.url);

    // Health check endpoint for testing the relay directly.
    if (url.pathname === '/healthz' || url.pathname === '/') {
      if (url.searchParams.get('probe') === '1') {
        const hosts = [];
        for (const host of TARGET_HOSTS) hosts.push(await probeHost(host));
        return jsonResponse({ status: 'ok', service: 'gsrtc-relay', relay: RELAY_VERSION, hosts });
      }
      if (url.searchParams.get('integrity') === '1') {
        return jsonResponse({
          status: 'ok', service: 'gsrtc-relay', relay: RELAY_VERSION,
          integrity: await integrityProbe(),
        });
      }
      return jsonResponse({
        status: 'ok', service: 'gsrtc-relay', relay: RELAY_VERSION, hosts: TARGET_HOSTS.length,
      });
    }

    // The upstream path, preserved verbatim — the relay adds no prefix of its own.
    const path = `${url.pathname}${url.search}`;
    const body = await readBody(request);

    // Newer JSON API: a single known host, so no failover — whatever it answers, even a
    // 404 for a wrong path, is passed straight back as its own response.
    if (isTrackingPath(url.pathname)) {
      try {
        const upstreamResponse = await fetch(`${TRACKING_API}${path}`, {
          method: request.method,
          headers: scrubbedHeaders(request, TRACKING_API_HOST),
          body,
          redirect: 'follow',
          signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
        });
        return passThrough(upstreamResponse, TRACKING_API_HOST);
      } catch (err) {
        return jsonResponse({
          error: 'Relay failed to reach upstream',
          host: TRACKING_API_HOST,
          message: String(err?.message || err),
        }, 502, { 'x-relayed-by': 'st-tracker-edge', 'x-relay-host': 'none' });
      }
    }

    let lastStatus = 502;
    let lastText = '';
    for (const host of TARGET_HOSTS) {
      try {
        const upstreamResponse = await fetch(`https://${host}${path}`, {
          method: request.method,
          headers: scrubbedHeaders(request, host),
          body,
          redirect: 'follow',
          signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
        });
        // 404 is the only status that fails over: it means "this API is not deployed
        // here", which is exactly what a retired host says. A 403/401/500 is the API
        // itself answering (blocked, bad credentials, bad params) and would almost
        // certainly repeat on the next host — retrying it only doubles the load.
        if (upstreamResponse.status !== 404) return passThrough(upstreamResponse, host);
        lastStatus = 404;
        lastText = await upstreamResponse.text();
      } catch (err) {
        lastStatus = 502;
        lastText = JSON.stringify({
          error: 'Relay failed to reach upstream',
          host,
          message: String(err?.message || err),
        });
      }
    }

    // Every host exhausted: report the last failure, marked as relay-served so it is
    // never mistaken for an answer from the API.
    return new Response(lastText || JSON.stringify({ error: 'Relay failed to reach upstream' }), {
      status: lastStatus,
      headers: {
        'content-type': lastStatus === 404 ? 'text/html' : 'application/json',
        'x-relayed-by': 'st-tracker-edge',
        'x-relay-host': 'none',
      },
    });
  },
};
