// A method the operator answers HTTP 404 must stop being requested, and must not count as an outage.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DB_FILE = path.join(os.tmpdir(), `st-retired-test-${Date.now()}.db`);
process.env.DB_FILE = DB_FILE;
const testJwtPayload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64');
process.env.GSRTC_INTEGRITY_TOKEN = `eyJhbGciOiJub25lIn0.${testJwtPayload}.test`;

const db = await import('../server/db.mjs');
db.open();
const phoneProxy = await import('../server/phone-proxy.mjs');
const { call, gsrtc, inAppStats, _internals } = await import('../server/upstream.mjs');
const uptime = await import('../server/uptime.mjs');

after(() => {
  try { db.close(); } catch {}
  for (const f of [DB_FILE, `${DB_FILE}-wal`, `${DB_FILE}-shm`]) fs.rmSync(f, { force: true });
});

test('a phone proxy timeout is flagged so callers can tell it from a refusal', async () => {
  const p = phoneProxy.enqueue({ host: 'x', path: '/p', headers: {}, body: '' }, 20);
  await assert.rejects(p, (e) => e.timedOut === true);
});

test('phone proxy reports job latency once jobs complete', async () => {
  const p = phoneProxy.enqueue({ host: 'x', path: '/p', headers: {}, body: '' }, 5000);
  const [job] = await phoneProxy.poll({ max: 1, waitMs: 50 });
  phoneProxy.complete(job.id, 200, 'ok');
  await p;
  const { latency } = phoneProxy.getStatus();
  assert.ok(latency.samples >= 1);
  assert.equal(typeof latency.p50Ms, 'number');
});

test('a 404 from the retired method starts a pause; other methods and statuses do not', () => {
  const { retiredError, isRetired, retiredUntil } = _internals;
  retiredUntil.clear();
  assert.equal(retiredError('GetBusTrackerDetails_V1', 500), null);
  assert.equal(retiredError('Page_GetDepotWiseBusList', 404), null, 'only known-retirable methods are latched');
  assert.equal(isRetired('GetBusTrackerDetails_V1'), false);

  const err = retiredError('GetBusTrackerDetails_V1', 404);
  assert.equal(err.status, 404);
  assert.equal(err.detail, 'retired');
  assert.equal(err.answered, true);
  assert.equal(isRetired('GetBusTrackerDetails_V1'), true);
});

test('while paused the method is answered locally and never recorded against uptime', async () => {
  const { retiredError } = _internals;
  retiredError('GetBusTrackerDetails_V1', 404);
  const callsBefore = uptime.all().find((s) => s.id === 'GetBusTrackerDetails_V1')?.calls || 0;
  await assert.rejects(
    call('TransistService', 'GetBusTrackerDetails_V1', { TripId: 1, TripStatus: 1, TripStartTime: '' }),
    (e) => e.status === 404 && e.detail === 'retired',
  );
  const callsAfter = uptime.all().find((s) => s.id === 'GetBusTrackerDetails_V1')?.calls || 0;
  assert.equal(callsAfter, callsBefore);
});

test('a plate in cooldown is flagged until the pause ends', () => {
  const { coolInApp, inAppCooling } = _internals;
  assert.equal(inAppCooling('GJ-00-TEST-0001'), false);
  coolInApp('GJ-00-TEST-0001');
  assert.equal(inAppCooling('GJ-00-TEST-0001'), true);
});

test('in-app lookups are rationed per minute and riders keep headroom over background work', () => {
  const { takeLookup, lookupStamps } = _internals;
  lookupStamps.length = 0;
  // Default allowance is 4 a minute: background may use 2 of them, alerts 3, riders all 4.
  assert.equal(takeLookup(2), true);
  assert.equal(takeLookup(2), true);
  assert.equal(takeLookup(2), false, 'background is capped below the full allowance');
  assert.equal(takeLookup(1), true, 'an alert still has room');
  assert.equal(takeLookup(1), false);
  assert.equal(takeLookup(0), true, 'a rider can use the last slot');
  assert.equal(takeLookup(0), false, 'the allowance is spent');
  lookupStamps.length = 0;
});

test('a bus the app just said is not running is not asked about again straight away', () => {
  const { markNotRunning, knownNotRunning } = _internals;
  assert.equal(knownNotRunning('GJ-00-X-0001'), false);
  markNotRunning('GJ-00-X-0001');
  assert.equal(knownNotRunning('GJ-00-X-0001'), true);
});

test('in-app 401 records failure in uptime, logs to api_logs, and triggers shared auth cooldown', async () => {
  const { lookupStamps, resetInAppAuthCooldown, inAppAuthCooling } = _internals;
  resetInAppAuthCooldown();
  lookupStamps.length = 0;
  phoneProxy.setEnabled(true);
  await phoneProxy.poll({ max: 1, waitMs: 1 }); // mark phone alive

  const svcBefore = uptime.snapshot().services.find((s) => s.id === 'GetVehicleCurrentStatus_V1');
  const samplesBefore = svcBefore?.samples || 0;
  const enqueuedBefore = phoneProxy.getStatus().enqueued;

  const responder = (async () => {
    const [job] = await phoneProxy.poll({ max: 1, waitMs: 1000 });
    assert.ok(job && job.path === '/api/m/x7');
    phoneProxy.complete(job.id, 401, JSON.stringify({ error: 'Unauthorized' }));
  })();

  try {
    await assert.rejects(
      gsrtc.vehicleStatus('GJ-01-XX-4010', '2026-12-06'),
      (e) => e.status === 504,
    );
    await responder;

    assert.equal(inAppAuthCooling(), true, '401 must activate shared /api/m/x7 cooldown');
    const svcAfter = uptime.snapshot().services.find((s) => s.id === 'GetVehicleCurrentStatus_V1');
    assert.equal(svcAfter.samples, samplesBefore + 1, '401 must record a failure sample for Live bus positions');
    assert.equal(svcAfter.beats.at(-1), 0, 'latest heartbeat must be 0 (failure)');
    assert.equal(inAppStats().httpStatus['401'] >= 1, true);

    const enqueuedAfterFirst = phoneProxy.getStatus().enqueued;
    assert.equal(enqueuedAfterFirst, enqueuedBefore + 1);

    // Different plate while auth cooldown is active must not hit phoneProxy again.
    await assert.rejects(
      gsrtc.vehicleStatus('GJ-02-XX-9999', '2026-12-06'),
      (e) => e.status === 504,
    );
    assert.equal(phoneProxy.getStatus().enqueued, enqueuedAfterFirst, 'cooldown skips pointless /api/m/x7 calls');

    db.apiLogs.flush();
    const raw = new DatabaseSync(DB_FILE, { readOnly: true });
    const row = raw.prepare("SELECT status, endpoint, res_body FROM api_logs WHERE type = 'upstream_inapp' ORDER BY id DESC LIMIT 1").get();
    raw.close();
    assert.equal(row?.status, 401);
    assert.equal(row?.endpoint, 'api/m/x7');
    assert.match(row?.res_body || '', /Unauthorized/);
  } finally {
    resetInAppAuthCooldown();
    phoneProxy.setEnabled(false);
    lookupStamps.length = 0;
  }
});
