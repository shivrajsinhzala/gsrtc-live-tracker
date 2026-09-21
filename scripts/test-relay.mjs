/**
 * The edge relay fails over between upstream hosts — and only when it should.
 *
 * On 2026-09-19 the primary Infinium host started answering IIS 404 for every .asmx
 * path, taking the whole app down. The relay now walks its host list on a 404 (or a
 * network error) and returns the first host that actually serves the API. A 401/403/500
 * is the API itself answering and must NOT fail over — retrying those only doubles the
 * load on an operator that is already saying no.
 *
 * The worker module uses only standard web APIs (Request/Response/Headers/fetch), so it
 * runs unmodified under Node with fetch stubbed per test.
 */
import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/cloudflare-relay.js';

const realFetch = globalThis.fetch;
let calls;

function stubFetch(handler) {
  calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts });
    return handler(String(url), opts);
  };
}

afterEach(() => { globalThis.fetch = realFetch; });

const req = (path, init = {}) => new Request(`https://relay.test${path}`, {
  method: 'POST',
  headers: {
    'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
    Authorization: 'token',
    AmnexAuth: 'auth',
    'cf-connecting-ip': '1.2.3.4',
    'cf-ray': 'abc',
  },
  body: 'APIUserName=u&APIPassword=p',
  ...init,
});

const upstream = (text, status = 200, contentType = 'text/xml') =>
  new Response(text, { status, headers: { 'content-type': contentType } });

const hosts = () => calls.map((c) => new URL(c.url).host);

describe('relay health', () => {
  it('answers /healthz without touching upstream, stamped with the relay version', async () => {
    stubFetch(() => { throw new Error('must not fetch upstream'); });
    const res = await worker.fetch(new Request('https://relay.test/healthz'));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.service, 'gsrtc-relay');
    assert.equal(body.relay, 'failover-v3');
    assert.equal(body.hosts, 2);
    assert.equal(calls.length, 0);
  });

  it('/healthz?probe=1 checks every host and reports which serve the API', async () => {
    stubFetch((url) => {
      if (url.includes('gsrtcmobileapiios')) return upstream('<html>404</html>', 404, 'text/html');
      return upstream('INVALID AUTHENTICATION.', 200, 'text/plain');
    });
    const res = await worker.fetch(new Request('https://relay.test/healthz?probe=1'));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.hosts.length, 2);
    assert.equal(body.hosts[0].alive, false);
    assert.equal(body.hosts[0].status, 404);
    assert.equal(body.hosts[1].alive, true);
    // One small unauthenticated POST per host, nothing more.
    assert.equal(calls.length, 2);
    for (const c of calls) {
      assert.match(c.url, /TransistService\.asmx\/GetStationList_V1$/);
      assert.equal(c.opts.method, 'POST');
    }
  });
});

describe('relay integrity experiment', () => {
  const stubIntegrity = () => stubFetch((url, opts) => {
    if (url.endsWith('/api/integrity/nonce')) {
      return upstream(JSON.stringify({ nonce: 'n-123' }), 200, 'application/json');
    }
    if (url.endsWith('/api/integrity/session')) {
      assert.equal(opts.method, 'POST');
      assert.ok(JSON.parse(opts.body).nonce !== undefined);
      return upstream(JSON.stringify({ error: 'invalid integrity token' }), 401, 'application/json');
    }
    if (url.endsWith('/TransistService/GetVehicleCurrentStatus_V1')) {
      assert.equal(opts.method, 'POST');
      const body = JSON.parse(opts.body);
      assert.equal(body.VehicleNo, 'GJ-18-ZT-1028');
      assert.match(body.scheduleDate, /^\d{4}-\d{2}-\d{2}$/);
      return upstream(JSON.stringify({ error: 'missing bearer' }), 401, 'application/json');
    }
    throw new Error(`unexpected url ${url}`);
  });

  it('runs the fixed handshake experiment and reports every step', async () => {
    stubIntegrity();
    const res = await worker.fetch(new Request('https://relay.test/healthz?integrity=1'));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.relay, 'failover-v3');
    const r = body.integrity;
    assert.equal(r.nonce.status, 200);
    assert.equal(r.nonceValue, 'n-123');
    assert.equal(r.sessionBogusToken.status, 401);
    assert.match(r.sessionBogusToken.body, /invalid integrity token/);
    assert.equal(r.sessionNoToken.status, 401);
    assert.equal(r.vehicleNoAuth.status, 401);
    assert.equal(r.vehicleBogusBearer.status, 401);
    // Five fixed requests, all to the tracking host — never anywhere else.
    assert.equal(calls.length, 5);
    for (const c of calls) {
      assert.equal(new URL(c.url).host,
        'gujaratrajyamargvahanvyavaharcorporationtrackingapi.infinium.management');
    }
  });

  it('threads the nonce into the session body and sends the bogus tokens as headers', async () => {
    stubIntegrity();
    await worker.fetch(new Request('https://relay.test/healthz?integrity=1'));
    const session = calls.filter((c) => c.url.endsWith('/api/integrity/session'));
    assert.equal(session.length, 2);
    assert.equal(session[0].opts.headers['X-Integrity-Token'], 'bogus-token-for-diagnostics');
    assert.equal(JSON.parse(session[0].opts.body).nonce, 'n-123');
    assert.equal(session[1].opts.headers['X-Integrity-Token'], undefined);
    const vehicle = calls.filter((c) => c.url.endsWith('/TransistService/GetVehicleCurrentStatus_V1'));
    assert.equal(vehicle.length, 2);
    assert.equal(vehicle[0].opts.headers.Authorization, undefined);
    assert.equal(vehicle[1].opts.headers.Authorization, 'Bearer bogus-bearer-for-diagnostics');
  });
});

describe('relay forwarding', () => {
  it('forwards method, path, query, body and auth headers, rewriting Host', async () => {
    stubFetch(() => upstream('<string>[]</string>'));
    const res = await worker.fetch(req('/TransistService.asmx/Method?a=1'));
    assert.equal(res.status, 200);
    assert.equal(await res.text(), '<string>[]</string>');
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /^https:\/\/gsrtcmobileapiios\.infinium\.management\/TransistService\.asmx\/Method\?a=1$/);
    assert.equal(calls[0].opts.method, 'POST');
    assert.equal(calls[0].opts.headers.get('host'), 'gsrtcmobileapiios.infinium.management');
    assert.equal(calls[0].opts.headers.get('authorization'), 'token');
    assert.equal(calls[0].opts.headers.get('amnexauth'), 'auth');
    // Edge metadata is scrubbed, never forwarded to the operator.
    assert.equal(calls[0].opts.headers.get('cf-connecting-ip'), null);
    assert.equal(calls[0].opts.headers.get('cf-ray'), null);
    assert.equal(res.headers.get('x-relayed-by'), 'st-tracker-edge');
    assert.equal(res.headers.get('x-relay-host'), 'gsrtcmobileapiios.infinium.management');
  });

  it('sends no body on GET', async () => {
    stubFetch(() => upstream('x'));
    await worker.fetch(new Request('https://relay.test/TransistService.asmx/Method'));
    assert.equal(calls[0].opts.body, undefined);
  });
});

describe('relay path routing', () => {
  it('newer JSON API paths route to the tracking host, returned as-is', async () => {
    stubFetch(() => upstream(JSON.stringify([{ VehicleNo: 'GJ-18-ZT-1028' }]), 200, 'application/json'));
    const res = await worker.fetch(new Request('https://relay.test/TransistService/GetVehicleCurrentStatus_V1', {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: 'Bearer t' },
      body: JSON.stringify({ VehicleNo: 'GJ-18-ZT-1028' }),
    }));
    assert.equal(res.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(new URL(calls[0].url).host,
      'gujaratrajyamargvahanvyavaharcorporationtrackingapi.infinium.management');
    assert.equal(calls[0].opts.headers.get('authorization'), 'Bearer t');
    assert.equal(res.headers.get('x-relay-host'),
      'gujaratrajyamargvahanvyavaharcorporationtrackingapi.infinium.management');
  });

  it('a 404 from the tracking host is its own answer — no failover, no rewrite', async () => {
    stubFetch(() => upstream(JSON.stringify({ error: 'no such method' }), 404, 'application/json'));
    const res = await worker.fetch(req('/TransistService/NoSuchMethod'));
    assert.equal(res.status, 404);
    assert.equal(calls.length, 1);
    assert.equal(res.headers.get('x-relay-host'),
      'gujaratrajyamargvahanvyavaharcorporationtrackingapi.infinium.management');
  });

  it('/TransistService.asmx (old API — dot, not slash) still routes to the .asmx hosts', async () => {
    stubFetch(() => upstream('<string>[]</string>'));
    await worker.fetch(req('/TransistService.asmx/GetStationList_V1'));
    assert.equal(calls.length, 1);
    assert.equal(new URL(calls[0].url).host, 'gsrtcmobileapiios.infinium.management');
  });
});

describe('relay failover', () => {
  it('a 404 on the primary falls through to the next host that serves', async () => {
    stubFetch((url) => (url.includes('gsrtcmobileapiios')
      ? upstream('<html>Not Found</html>', 404, 'text/html')
      : upstream('<string>[{}]</string>')));
    const res = await worker.fetch(req('/TrackingService.asmx/GetVehicleCurrentStatus'));
    assert.equal(res.status, 200);
    assert.equal(await res.text(), '<string>[{}]</string>');
    assert.deepEqual(hosts(), [
      'gsrtcmobileapiios.infinium.management',
      'gujaratrajyamargvahanvyavaharcorporationmobileapi.infinium.management',
    ]);
    assert.equal(res.headers.get('x-relay-host'),
      'gujaratrajyamargvahanvyavaharcorporationmobileapi.infinium.management');
  });

  it('a network error on one host tries the next', async () => {
    stubFetch((url) => {
      if (url.includes('gsrtcmobileapiios')) throw new TypeError('fetch failed');
      return upstream('<string>[]</string>');
    });
    const res = await worker.fetch(req('/TrackingService.asmx/VehicleMaster'));
    assert.equal(res.status, 200);
    assert.equal(calls.length, 2);
  });

  it('a 500 is the API answering — returned as-is, never failed over', async () => {
    stubFetch(() => upstream('ASP.NET error', 500, 'text/html'));
    const res = await worker.fetch(req('/TransistService.asmx/GetStationList_V1'));
    assert.equal(res.status, 500);
    assert.equal(calls.length, 1);
    assert.equal(res.headers.get('x-relay-host'), 'gsrtcmobileapiios.infinium.management');
  });

  it('a 403 is the API answering — returned as-is, never failed over', async () => {
    stubFetch(() => upstream('Forbidden', 403, 'text/html'));
    const res = await worker.fetch(req('/TransistService.asmx/GetStationList_V1'));
    assert.equal(res.status, 403);
    assert.equal(calls.length, 1);
  });

  it('when every host 404s, the last 404 page is returned marked x-relay-host: none', async () => {
    stubFetch((url) => upstream(`<html>404 from ${new URL(url).host}</html>`, 404, 'text/html'));
    const res = await worker.fetch(req('/TrackingService.asmx/GetVehicleCurrentStatus'));
    assert.equal(res.status, 404);
    assert.equal(calls.length, 2);
    assert.match(await res.text(), /gujaratrajyamargvahanvyavaharcorporationmobileapi/);
    assert.equal(res.headers.get('x-relay-host'), 'none');
    assert.equal(res.headers.get('x-relayed-by'), 'st-tracker-edge');
  });

  it('when every host is unreachable, a 502 JSON error is returned', async () => {
    stubFetch(() => { throw new TypeError('fetch failed'); });
    const res = await worker.fetch(req('/TrackingService.asmx/GetVehicleCurrentStatus'));
    assert.equal(res.status, 502);
    assert.equal(calls.length, 2);
    const body = await res.json();
    assert.equal(body.error, 'Relay failed to reach upstream');
  });
});
