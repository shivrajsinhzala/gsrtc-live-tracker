/**
 * Tests for the server-side ETA model loader (server/eta-model.mjs) and its contract with the
 * shared runtime maths (web/js/insight.js). The key assertion is the integration one: a slice the
 * server would hand a client must be directly consumable by insight.routeEtaMinutes.
 *
 *   node --test scripts/test-eta-server.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import * as etaModel from '../server/eta-model.mjs';
import { routeEtaMinutes } from '../web/js/insight.js';

test('the committed model loads and reports stats', () => {
  assert.equal(etaModel.ready(), true);
  const s = etaModel.stats();
  assert.equal(s.ready, true);
  assert.ok(s.segments > 0, 'expected a non-empty segment table');
  assert.ok(s.trainDays > 0);
});

test('routeSlice returns only the requested route, keyed for insight.js', () => {
  const slice = etaModel.routeSlice('Mangrol to Narayan Sarovar');
  assert.ok(slice, 'slice should exist');
  assert.equal(slice.route, 'mangrol to narayan sarovar');
  const keys = Object.keys(slice.segments);
  assert.ok(keys.length > 0, 'known route should have segments');
  assert.ok(keys.every((k) => k.startsWith('mangrol to narayan sarovar|')),
    'slice must not leak other routes');
});

test('a slice is directly consumable by insight.routeEtaMinutes', () => {
  const route = 'Mangrol to Narayan Sarovar';
  const slice = etaModel.routeSlice(route);
  // Consecutive stops that exist in this route's segments.
  const stops = ['Mangrol', 'Keshod', 'Vanthli', 'Junagadh'];
  const eta = routeEtaMinutes(slice, route, stops, 0, 3, () => 20);
  assert.ok(eta, 'expected an ETA');
  assert.ok(eta.minutes > 0);
  assert.ok(eta.coverage > 0, 'at least some segments should come from the model');
});

test('unknown route yields an empty but valid slice', () => {
  const slice = etaModel.routeSlice('No Such Route 99');
  assert.deepEqual(Object.keys(slice.segments), []);
});

test('blank route yields null', () => {
  assert.equal(etaModel.routeSlice(''), null);
  assert.equal(etaModel.routeSlice(null), null);
});
