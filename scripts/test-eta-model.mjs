/**
 * Tests for the learned segment-ETA layer in web/js/insight.js.
 *
 * These decide when the app trusts history over geometry, so the cases that matter most are the
 * ones where a segment is unseen and the estimate must fall back — or refuse — rather than invent.
 *
 *   node --test scripts/test-eta-model.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { etaKey, segmentEtaMinutes, routeEtaMinutes } from '../web/js/insight.js';

const model = {
  segments: {
    'a to c|a|b': [10, 12],   // good (>=10 samples)
    'a to c|b|c': [20, 6],    // fair (>=5)
    'a to c|c|d': [30, 3],    // low  (>=3)
  },
  routeMedian: { 'a to c': 18 },
  globalMedian: 25,
};

test('etaKey normalises case and collapses whitespace', () => {
  assert.equal(etaKey('  Ahmedabad   Terminal-2 '), 'ahmedabad terminal-2');
  assert.equal(etaKey('Rajkot'), etaKey('rajkot'));
  assert.equal(etaKey(null), '');
});

test('segmentEtaMinutes returns a learned time with a sample-based confidence', () => {
  assert.deepEqual(segmentEtaMinutes(model, 'A to C', 'A', 'B'),
    { minutes: 10, samples: 12, confidence: 'good' });
  assert.equal(segmentEtaMinutes(model, 'A to C', 'B', 'C').confidence, 'fair');
  assert.equal(segmentEtaMinutes(model, 'A to C', 'C', 'D').confidence, 'low');
});

test('segmentEtaMinutes returns null for an unseen segment or a missing model', () => {
  assert.equal(segmentEtaMinutes(model, 'A to C', 'A', 'Z'), null);
  assert.equal(segmentEtaMinutes(model, 'Other', 'A', 'B'), null);
  assert.equal(segmentEtaMinutes(null, 'A to C', 'A', 'B'), null);
  assert.equal(segmentEtaMinutes({}, 'A to C', 'A', 'B'), null);
});

test('segmentEtaMinutes matches keys case-insensitively', () => {
  assert.equal(segmentEtaMinutes(model, 'a to c', 'a', 'b').minutes, 10);
  assert.equal(segmentEtaMinutes(model, 'A TO C', ' A ', 'B').minutes, 10);
});

test('routeEtaMinutes sums learned segments and reports full coverage', () => {
  const stops = ['A', 'B', 'C', 'D'];
  const r = routeEtaMinutes(model, 'A to C', stops, 0, 3, () => 99);
  assert.equal(r.minutes, 60);        // 10 + 20 + 30, all learned
  assert.equal(r.coverage, 1);
  assert.equal(r.confidence, 'good');
});

test('routeEtaMinutes falls back per-segment and lowers coverage/confidence', () => {
  const stops = ['A', 'B', 'X', 'D'];    // B->X and X->D unseen
  const r = routeEtaMinutes(model, 'A to C', stops, 0, 3, () => 15);
  assert.equal(r.minutes, 10 + 15 + 15);
  assert.equal(Math.round(r.coverage * 100), 33);
  assert.equal(r.confidence, 'low');
});

test('routeEtaMinutes accepts stop objects, not just strings', () => {
  const stops = [{ name: 'A' }, { name: 'B' }, { LocationName: 'C' }];
  const r = routeEtaMinutes(model, 'A to C', stops, 0, 2, () => 99);
  assert.equal(r.minutes, 30);        // A->B (10) + B->C (20), both learned
  assert.equal(r.coverage, 1);
});

test('routeEtaMinutes refuses when a segment has neither data nor a usable fallback', () => {
  const stops = ['A', 'Z1', 'Z2'];
  assert.equal(routeEtaMinutes(model, 'A to C', stops, 0, 2, () => null), null);
  assert.equal(routeEtaMinutes(model, 'A to C', stops, 0, 2, () => NaN), null);
  // No fallback function at all, and the first segment is unseen -> refuse.
  assert.equal(routeEtaMinutes(model, 'A to C', ['A', 'Z1'], 0, 1), null);
});

test('routeEtaMinutes rejects invalid index ranges', () => {
  const stops = ['A', 'B', 'C'];
  assert.equal(routeEtaMinutes(model, 'A to C', stops, 2, 1, () => 5), null);  // to <= from
  assert.equal(routeEtaMinutes(model, 'A to C', stops, 0, 5, () => 5), null);  // out of range
  assert.equal(routeEtaMinutes(model, 'A to C', stops, -1, 2, () => 5), null); // negative
  assert.equal(routeEtaMinutes(model, 'A to C', stops, 1.5, 2, () => 5), null); // non-integer
  assert.equal(routeEtaMinutes(model, 'A to C', 'notarray', 0, 1, () => 5), null);
});

test('routeEtaMinutes with a single learned segment', () => {
  const r = routeEtaMinutes(model, 'A to C', ['A', 'B'], 0, 1, () => 99);
  assert.deepEqual(r, { minutes: 10, confidence: 'good', coverage: 1 });
});
