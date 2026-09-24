/**
 * Cloudflare Worker Edge Relay for GSRTC ST Tracker
 * 
 * Proxies requests from your Oracle Cloud VM to GSRTC's backend via Cloudflare's
 * global edge network (including Mumbai/India POPs).
 * 
 * Benefits:
 * 1. GSRTC backend observes traffic coming from Cloudflare's dynamic egress IP pool
 *    instead of a single static Oracle Cloud VM datacenter IP.
 * 2. 100,000 free requests/day on Cloudflare Workers free tier.
 * 3. Minimal latency overhead (<15ms).
 * 
 * Deployment:
 * - Option A: Copy & paste this file directly into Cloudflare Dashboard -> Workers & Pages -> Create Application -> Quick edit.
 * - Option B: Deploy using wrangler: `npx wrangler deploy workers/cloudflare-relay.js --name gsrtc-relay`
 * 
 * Configuration in ST Tracker .env:
 * GSRTC_RELAY_URL="https://gsrtc-relay.<your-subdomain>.workers.dev"
 */

const TARGET_HOST = 'gujaratrajyamargvahanvyavaharcorporationtrackingapi.infinium.management';

export default {
  async fetch(request) {
    const url = new URL(request.url);

    // Health check endpoint for testing the relay directly
    if (url.pathname === '/healthz' || url.pathname === '/') {
      return new Response(JSON.stringify({ status: 'ok', service: 'gsrtc-relay' }), {
        headers: { 'content-type': 'application/json' },
      });
    }

    // Build the upstream URL preserving path and query string
    const targetUrl = `https://${TARGET_HOST}${url.pathname}${url.search}`;

    // Clone headers and overwrite Host to match upstream SSL SNI
    const headers = new Headers(request.headers);
    headers.set('Host', TARGET_HOST);
    headers.delete('cf-connecting-ip');
    headers.delete('cf-ray');
    headers.delete('cf-visitor');
    headers.delete('x-forwarded-proto');

    let body = undefined;
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      const buf = await request.arrayBuffer();
      if (buf.byteLength > 0) body = buf;
    }

    try {
      const upstreamResponse = await fetch(targetUrl, {
        method: request.method,
        headers,
        body,
        redirect: 'follow',
      });

      const responseHeaders = new Headers(upstreamResponse.headers);
      responseHeaders.set('x-relayed-by', 'st-tracker-edge');

      return new Response(upstreamResponse.body, {
        status: upstreamResponse.status,
        statusText: upstreamResponse.statusText,
        headers: responseHeaders,
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: 'Relay failed to reach upstream', message: err.message }), {
        status: 502,
        headers: { 'content-type': 'application/json' },
      });
    }
  },
};
