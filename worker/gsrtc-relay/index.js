/**
 * GSRTC API Relay Worker
 *
 * Sits between our Oracle Cloud VM and the GSRTC upstream API.
 * The Oracle VM's single IP (130.210.21.111) can be rate-blocked by the operator's
 * edge WAF; Cloudflare's egress IPs spread the load and are far harder to block.
 *
 * The Worker is intentionally thin: it does not parse, cache, or modify responses.
 * All business logic (auth token generation, retry, error mapping) stays in
 * server/upstream.mjs on the Node side.
 *
 * Transport (2026-09 rewrite): a TRANSPARENT pass-through. The VM calls the relay
 * at the SAME path it would call upstream (e.g. POST /TransistService/<Method>),
 * naming the real host in X-Target-Host. The Worker replays the method, path, body
 * and forwarded headers (Authorization: Bearer …, content-type, …) unchanged.
 * This is scheme-agnostic: it carries both the new Bearer/JSON REST calls and the
 * legacy form-urlencoded ASMX calls without knowing which is which.
 *
 * Security: a shared secret header (X-Relay-Secret) ensures only our server can
 * use this relay. Without it, anyone could use our Worker as a free proxy.
 */

const ALLOWED_HOSTS = [
  'gsrtcmobileapiios.infinium.management',
  'gujaratrajyamargvahanvyavaharcorporationmobileapi.infinium.management',
  'gujaratrajyamargvahanvyavaharcorporationtrackingapi.infinium.management',
];

const DEFAULT_TARGET_HOST = 'gujaratrajyamargvahanvyavaharcorporationtrackingapi.infinium.management';

// Hop-by-hop / CF-injected headers that must not be replayed to the upstream.
const STRIP_HEADERS = new Set([
  'x-relay-secret',
  'x-target-host',
  'host',
  'content-length',
  'connection',
  'cf-connecting-ip',
  'cf-ipcountry',
  'cf-ray',
  'cf-visitor',
  'cf-worker',
  'x-forwarded-for',
  'x-forwarded-proto',
  'x-real-ip',
]);

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') {
      return new Response('Method not allowed', { status: 405 });
    }

    // Validate relay secret — without this the Worker is a public proxy
    const secret = request.headers.get('X-Relay-Secret');
    if (!secret || !env.RELAY_SECRET || secret !== env.RELAY_SECRET) {
      return new Response('Forbidden', { status: 403 });
    }

    const host = request.headers.get('X-Target-Host') || DEFAULT_TARGET_HOST;
    if (!ALLOWED_HOSTS.includes(host)) {
      return new Response('Bad Request: host not in allowlist', { status: 400 });
    }

    // Preserve the exact path + query the VM used, e.g. /TransistService/GetVehicleCurrentStatus_V1
    const inUrl = new URL(request.url);
    const targetUrl = `https://${host}${inUrl.pathname}${inUrl.search}`;

    // Replay the caller's headers verbatim (minus hop-by-hop), so Authorization,
    // content-type, user-agent and accept all reach upstream exactly as the VM set them.
    const fwdHeaders = {};
    for (const [k, v] of request.headers) {
      if (!STRIP_HEADERS.has(k.toLowerCase())) fwdHeaders[k] = v;
    }

    const body = await request.arrayBuffer();

    try {
      const upstream = await fetch(targetUrl, {
        method: 'POST',
        headers: fwdHeaders,
        body,
        // CF Workers cap wall time; GSRTC timetable calls can take ~25s.
        signal: AbortSignal.timeout(28000),
      });

      const responseBody = await upstream.arrayBuffer();
      return new Response(responseBody, {
        status: upstream.status,
        headers: {
          'content-type': upstream.headers.get('content-type') || 'text/plain',
          'x-relay-upstream-status': String(upstream.status),
        },
      });
    } catch (err) {
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      return new Response(
        JSON.stringify({ relay_error: isTimeout ? 'upstream timeout' : err?.message }),
        { status: isTimeout ? 504 : 502, headers: { 'content-type': 'application/json' } },
      );
    }
  },
};
