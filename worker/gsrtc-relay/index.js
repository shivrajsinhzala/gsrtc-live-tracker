/**
 * GSRTC API Relay Worker
 *
 * Sits between our Oracle Cloud VM and the GSRTC upstream API.
 * The Oracle VM's IP (130.210.21.111) can be blocked by the operator;
 * Cloudflare's IPs cannot be blocked without breaking the entire internet.
 *
 * The Worker is intentionally thin: it does not parse, cache, or modify responses.
 * All business logic (auth token generation, retry, error mapping) stays in
 * server/upstream.mjs on the Node side.
 *
 * Security: a shared secret header (X-Relay-Secret) ensures only our server
 * can use this relay. Without it, anyone could use our Worker as a free proxy.
 */

const ALLOWED_HOSTS = [
  'gsrtcmobileapiios.infinium.management',
  'gujaratrajyamargvahanvyavaharcorporationmobileapi.infinium.management',
  'gujaratrajyamargvahanvyavaharcorporationtrackingapi.infinium.management',
];

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') {
      return new Response('Method not allowed', { status: 405 });
    }

    // Validate relay secret — without this the Worker is a public proxy
    const secret = request.headers.get('X-Relay-Secret');
    if (!secret || secret !== env.RELAY_SECRET) {
      return new Response('Forbidden', { status: 403 });
    }

    // Parse the relay envelope: { host, path, headers, body }
    let payload;
    try {
      payload = await request.json();
    } catch {
      return new Response('Bad Request: invalid JSON body', { status: 400 });
    }

    const { host, path, headers: fwdHeaders, body } = payload;

    // Whitelist: only known GSRTC hosts allowed — prevent open-proxy abuse
    if (!host || !ALLOWED_HOSTS.includes(host)) {
      return new Response('Bad Request: host not in allowlist', { status: 400 });
    }

    const targetUrl = `https://${host}${path}`;

    try {
      const upstream = await fetch(targetUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'cache-control': 'no-cache',
          accept: '*/*',
          // Forward auth headers from Node side
          ...(fwdHeaders || {}),
        },
        body: body || '',
        // CF Workers have a 30s CPU time limit; GSRTC timetable calls can take 25s
        signal: AbortSignal.timeout(28000),
      });

      // Stream the raw response body back to the Oracle VM unchanged
      const responseBody = await upstream.text();

      return new Response(responseBody, {
        status: upstream.status,
        headers: {
          'content-type': upstream.headers.get('content-type') || 'text/plain',
          'x-relay-upstream-status': String(upstream.status),
        },
      });
    } catch (err) {
      // Timeout or network error reaching upstream
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      return new Response(
        JSON.stringify({ relay_error: isTimeout ? 'upstream timeout' : err?.message }),
        { status: isTimeout ? 504 : 502, headers: { 'content-type': 'application/json' } },
      );
    }
  },
};
