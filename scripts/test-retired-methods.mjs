// A method the operator answers HTTP 404 must stop being requested, and must not count as an outage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as phoneProxy from '../server/phone-proxy.mjs';
import { call, _internals } from '../server/upstream.mjs';
import * as uptime from '../server/uptime.mjs';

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
