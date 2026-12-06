/**
 * Unit tests for server/uptime.mjs health detection and recovery logic.
 *
 *   node --test scripts/test-uptime.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { stateOf, calcUptimePct, record, snapshot, limitedOverall } from '../server/uptime.mjs';

test('empty or invalid sample returns unknown', () => {
  assert.equal(stateOf(null), 'unknown');
  assert.equal(stateOf({ samples: [] }), 'unknown');
});

test('sustained failures mark service as down', () => {
  assert.equal(stateOf({ samples: [1, 1, 1, 0, 0, 0] }), 'down');
  assert.equal(stateOf({ samples: [0, 0, 0] }), 'down');
  assert.equal(stateOf({ samples: [0, 0, 0, 0] }), 'down');
});

test('flapping or intermittent failures mark service as degraded', () => {
  // 1 success, 1 failure alternating
  assert.equal(stateOf({ samples: [1, 0, 1, 0, 1, 0] }), 'degraded');
  // Multiple failures in recent window with only 1 recent success
  assert.equal(stateOf({ samples: [1, 1, 0, 0, 1] }), 'degraded');
});

test('services recovering after outage are recognized as recovering or ok', () => {
  // Outage followed by 2 consecutive successes
  assert.equal(stateOf({ samples: [...Array(20).fill(0), 1, 1] }), 'recovering');
  assert.equal(calcUptimePct({ samples: [...Array(20).fill(0), 1, 1] }, 'recovering'), 100);

  // Outage followed by 4 consecutive successes (like the user screenshot)
  assert.equal(stateOf({ samples: [...Array(20).fill(0), 1, 1, 1, 1] }), 'recovering');
  assert.equal(calcUptimePct({ samples: [...Array(20).fill(0), 1, 1, 1, 1] }, 'recovering'), 100);

  // Outage followed by 5+ consecutive successes is fully ok
  assert.equal(stateOf({ samples: [...Array(20).fill(0), 1, 1, 1, 1, 1] }), 'ok');
  assert.equal(calcUptimePct({ samples: [...Array(20).fill(0), 1, 1, 1, 1, 1] }, 'ok'), 100);
});

test('healthy services with isolated single blip remain ok', () => {
  assert.equal(stateOf({ samples: [1, 1, 1, 1, 0, 1, 1, 1, 1] }), 'ok');
  assert.ok(calcUptimePct({ samples: [1, 1, 1, 1, 0, 1, 1, 1, 1] }, 'ok') >= 95);
});

test('fully healthy service returns ok and 100%', () => {
  assert.equal(stateOf({ samples: Array(20).fill(1) }), 'ok');
  assert.equal(calcUptimePct({ samples: Array(20).fill(1) }, 'ok'), 100);
});

test('snapshot overall switches to recovering or ok when services are turning green', () => {
  // Simulate recovering services
  record('GetVehicleCurrentStatus_V1', true, 500);
  record('Page_GetSourceDestinationWiseBusList_V1', true, 400);
  record('GetServiceDetailsByTripCode', true, 600);
  record('GetStationList_V1', true, 300);

  const snap = snapshot();
  assert.ok(['recovering', 'ok'].includes(snap.overall), `Expected overall recovering or ok, got ${snap.overall}`);
});


test('route and stops is measured by the schedule lookup, not the retired tracker call', () => {
  const snap = snapshot();
  const route = snap.services.find((s) => s.name === 'Route and stops');
  assert.ok(route, 'the headline list must still contain Route and stops');
  assert.equal(route.id, 'GetServiceDetailsByTripCode');
  assert.ok(!snap.services.some((s) => s.id === 'GetBusTrackerDetails_V1'),
    'a call the operator switched off must not hold a headline row red forever');
});

test('limitedOverall reports limited when live tracking is down while schedules work, even if conductors harvester is off', () => {
  const partialOutage = {
    overall: 'down',
    services: [
      { id: 'GetVehicleCurrentStatus_V1', state: 'down' },
      { id: 'Page_GetSourceDestinationWiseBusList_V1', state: 'ok' },
      { id: 'GetServiceDetailsByTripCode', state: 'ok' },
    ],
  };
  assert.equal(limitedOverall({ ...partialOutage }, { conductorsEnabled: false, dispatchedCount: 0 }).overall, 'limited');

  const fullOutage = {
    overall: 'down',
    services: [
      { id: 'GetVehicleCurrentStatus_V1', state: 'down' },
      { id: 'Page_GetSourceDestinationWiseBusList_V1', state: 'down' },
      { id: 'GetServiceDetailsByTripCode', state: 'down' },
    ],
  };
  assert.equal(limitedOverall({ ...fullOutage }, { conductorsEnabled: false, dispatchedCount: 0 }).overall, 'down');
});
