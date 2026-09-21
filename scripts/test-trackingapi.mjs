/**
 * The newer JSON API client: handshake once, then Bearer on everything.
 *
 * When the .asmx API was retired on every host (2026-09-19), the official app's JSON
 * API kept serving — gated by a Play Integrity handshake (GET nonce, POST session with
 * X-Integrity-Token, Bearer on data calls). This pins the client's behavior: the
 * handshake threading, the single retry on a refused bearer, and the error contract
 * (answered vs unanswered) that the status panel depends on to tell "saying no" apart
 * from "offline".
 *
 * server/trackingapi.mjs deliberately does not import upstream.mjs (which exits the
 * process without .asmx credentials), so this file runs with no environment at all.
 */
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { tracking, call, extractToken, TrackingApiError, _internals, config } from '../server/trackingapi.mjs';
import * as uptime from '../server/uptime.mjs';

const realFetch = globalThis.fetch;
let calls;

function stubFetch(handler) {
  calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts: opts || {} });
    return handler(String(url), opts || {});
  };
}

afterEach(() => { globalThis.fetch = realFetch; });
beforeEach(() => { _internals.resetSession(); });

const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status, headers: { 'content-type': 'application/json' },
});

/** The happy path: nonce, session, then data. */
function stubHappy(t = 'bearer-1') {
  stubFetch((url) => {
    if (url.endsWith('/api/integrity/nonce')) return json({ nonce: 'n-1' });
    if (url.endsWith('/api/integrity/session')) return json({ token: t });
    if (url.endsWith('/TransistService/GetVehicleCurrentStatus_V1')) {
      return json([{ VehicleNo: 'GJ-18-ZT-1028', Latitude: '22.60', Longitude: '70.94' }]);
    }
    throw new Error(`unexpected url ${url}`);
  });
}

describe('trackingapi handshake', () => {
  it('threads nonce into the session call and the bearer into the data call', async () => {
    stubHappy();
    const rows = await tracking.vehicleStatus('GJ-18-ZT-1028', '2026-09-19');
    assert.equal(rows[0].Latitude, '22.60');
    assert.equal(calls.length, 3);
    assert.match(calls[0].url, /\/api\/integrity\/nonce$/);
    assert.equal(calls[1].opts.headers['X-Integrity-Token'], config.integrityToken);
    assert.equal(JSON.parse(calls[1].opts.body).nonce, 'n-1');
    assert.equal(calls[2].opts.headers.Authorization, 'Bearer bearer-1');
    assert.equal(calls[2].opts.headers['content-type'], 'application/json');
    const sent = JSON.parse(calls[2].opts.body);
    assert.equal(sent.VehicleNo, 'GJ-18-ZT-1028');
    assert.equal(sent.scheduleDate, '2026-09-19');
  });

  it('reuses the bearer — one handshake, not one per call', async () => {
    stubHappy();
    await tracking.vehicleStatus('GJ-18-ZT-1028', '2026-09-19');
    await tracking.vehicleStatus('GJ-18-ZT-1028', '2026-09-19');
    assert.equal(calls.filter((c) => c.url.endsWith('/api/integrity/nonce')).length, 1);
    assert.equal(calls.length, 4);
  });

  it('extractToken accepts a bare string, { token }, and nested variants', () => {
    assert.equal(extractToken('abc'), 'abc');
    assert.equal(extractToken({ token: 't1' }), 't1');
    assert.equal(extractToken({ sessionToken: 't2' }), 't2');
    assert.equal(extractToken({ Bearer: 't3' }), 't3');
    assert.equal(extractToken({ data: { accessToken: 't4' } }), 't4');
    assert.equal(extractToken([{ session: 't5' }]), 't5');
    assert.equal(extractToken({}), '');
    assert.equal(extractToken('  '), '');
  });

  it('a refused bearer refreshes the session and retries exactly once', async () => {
    let sessions = 0;
    stubFetch((url, opts) => {
      if (url.endsWith('/api/integrity/nonce')) return json({ nonce: 'n' });
      if (url.endsWith('/api/integrity/session')) {
        sessions += 1;
        return json({ token: `bearer-${sessions}` });
      }
      // First bearer refused, second accepted.
      if (opts.headers.Authorization === 'Bearer bearer-1') return json({ error: 'bad' }, 401);
      return json([{ VehicleNo: 'GJ-18-ZT-1028' }]);
    });
    const rows = await tracking.vehicleStatus('GJ-18-ZT-1028', '2026-09-19');
    assert.equal(rows.length, 1);
    assert.equal(sessions, 2);
  });

  it('a persistently refused bearer surfaces as answered (up, saying no)', async () => {
    stubFetch((url) => {
      if (url.endsWith('/api/integrity/nonce')) return json({ nonce: 'n' });
      if (url.endsWith('/api/integrity/session')) return json({ token: 'bearer-x' });
      return json({ error: 'bad' }, 401);
    });
    await assert.rejects(tracking.vehicleStatus('GJ-18-ZT-1028', '2026-09-19'), (e) => {
      assert.ok(e instanceof TrackingApiError);
      assert.equal(e.answered, true);
      return true;
    });
    // One retry, then give up — not a loop.
    assert.equal(calls.filter((c) => c.url.endsWith('/api/integrity/session')).length, 2);
  });
});

describe('trackingapi errors', () => {
  it('a rejected integrity token is answered — attestation enforced, not offline', async () => {
    stubFetch((url) => {
      if (url.endsWith('/api/integrity/nonce')) return json({ nonce: 'n' });
      return json({ error: 'invalid integrity token' }, 401);
    });
    await assert.rejects(tracking.vehicleStatus('GJ-18-ZT-1028', '2026-09-19'), (e) => {
      assert.ok(e instanceof TrackingApiError);
      assert.equal(e.answered, true);
      assert.match(e.message, /refused the integrity token/);
      return true;
    });
  });

  it('a dead nonce endpoint is unanswered', async () => {
    stubFetch((url) => {
      if (url.endsWith('/api/integrity/nonce')) throw new TypeError('fetch failed');
      throw new Error('unreached');
    });
    await assert.rejects(tracking.vehicleStatus('GJ-18-ZT-1028', '2026-09-19'), (e) => {
      assert.ok(e instanceof TrackingApiError);
      assert.equal(e.answered, false);
      return true;
    });
  });

  it('a vehicle 404 is "not running", not an outage', async () => {
    stubFetch((url) => {
      if (url.endsWith('/api/integrity/nonce')) return json({ nonce: 'n' });
      if (url.endsWith('/api/integrity/session')) return json({ token: 'b' });
      return json({ error: 'not found' }, 404);
    });
    await assert.rejects(tracking.vehicleStatus('GJ-18-ZT-1028', '2026-09-19'), (e) => {
      assert.ok(e instanceof TrackingApiError);
      assert.equal(e.status, 404);
      assert.equal(e.answered, true);
      return true;
    });
  });

  it('a non-JSON 200 is unexpected-but-answered', async () => {
    stubFetch((url) => {
      if (url.endsWith('/api/integrity/nonce')) return json({ nonce: 'n' });
      if (url.endsWith('/api/integrity/session')) return json({ token: 'b' });
      return new Response('<html>weird</html>', { status: 200 });
    });
    await assert.rejects(tracking.vehicleStatus('GJ-18-ZT-1028', '2026-09-19'), (e) => {
      assert.ok(e instanceof TrackingApiError);
      assert.equal(e.answered, true);
      return true;
    });
  });

  it('calls record uptime under the same method names the panel already shows', async () => {
    stubHappy();
    await tracking.vehicleStatus('GJ-18-ZT-1028', '2026-09-19');
    const row = uptime.all().find((r) => r.id === 'GetVehicleCurrentStatus_V1');
    assert.ok(row);
    assert.ok(row.calls >= 1);
  });
});

describe('trackingapi methods', () => {
  it('posts JSON bodies shaped like the documented API', async () => {
    stubFetch((url) => {
      if (url.endsWith('/api/integrity/nonce')) return json({ nonce: 'n' });
      if (url.endsWith('/api/integrity/session')) return json({ token: 'b' });
      return json([]);
    });
    await tracking.stations('Rajkot');
    await tracking.timetable({ from: '470', to: '462', date: '2026-09-19' });
    await tracking.tripDetails({ tripId: '1', status: '1', start: '9/19/2026 8:00:00 AM' });
    const stationCall = calls.find((c) => c.url.endsWith('/TransistService/GetStationList_V1'));
    assert.equal(JSON.parse(stationCall.opts.body).StationName, 'Rajkot');
    const ttCall = calls.find((c) => c.url.endsWith('/TransistService/Page_GetSourceDestinationWiseBusList_V1'));
    const tt = JSON.parse(ttCall.opts.body);
    assert.equal(tt.FromLocId, '470');
    assert.equal(tt.ToLocId, '462');
    const tripCall = calls.find((c) => c.url.endsWith('/TransistService/GetBusTrackerDetails_V1'));
    assert.equal(JSON.parse(tripCall.opts.body).TripId, '1');
  });

  it('istYmd anchors the default date — tested through vehicleStatus', async () => {
    stubHappy();
    const { istYmd } = await import('../server/trackingapi.mjs');
    assert.match(istYmd(new Date('2026-09-19T18:30:00Z')), /^\d{4}-\d{2}-\d{2}$/);
    await tracking.vehicleStatus('GJ-18-ZT-1028');
    const sent = JSON.parse(calls[2].opts.body);
    assert.equal(sent.scheduleDate, istYmd());
  });
});
