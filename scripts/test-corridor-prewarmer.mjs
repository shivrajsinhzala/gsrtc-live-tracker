/**
 * Tests for the predictive corridor pre-warmer.
 *
 *   node --test scripts/test-corridor-prewarmer.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';

const prewarmer = await import('../server/corridor-prewarmer.mjs');
const phoneProxy = await import('../server/phone-proxy.mjs');

test('TOP_CORRIDORS declares valid station pairs', () => {
  assert.ok(Array.isArray(prewarmer.TOP_CORRIDORS));
  assert.ok(prewarmer.TOP_CORRIDORS.length >= 10, 'expected at least 10 major corridors');
  for (const c of prewarmer.TOP_CORRIDORS) {
    assert.ok(/^\d+$/.test(c.from), `invalid from station ID: ${c.from}`);
    assert.ok(/^\d+$/.test(c.to), `invalid to station ID: ${c.to}`);
    assert.ok(c.name && typeof c.name === 'string', 'missing corridor name');
  }
});

test('isCommuterHours returns boolean', () => {
  const result = prewarmer.isCommuterHours();
  assert.equal(typeof result, 'boolean');
});

test('warmCorridor executes warmerFn and records success', async () => {
  let calledWith = null;
  prewarmer.init(async (from, to, date) => {
    calledWith = { from, to, date };
    return true;
  });

  const testCorridor = { from: '464', to: '470', name: 'Ahmedabad → Rajkot' };
  const ok = await prewarmer.warmCorridor(testCorridor);
  assert.equal(ok, true);
  assert.equal(calledWith.from, '464');
  assert.equal(calledWith.to, '470');

  const status = prewarmer.getStatus();
  assert.ok(status.warmed >= 1);
  assert.equal(status.lastCorridor, 'Ahmedabad → Rajkot');
});

test('warmCorridor handles warmerFn failure gracefully without throwing', async () => {
  prewarmer.init(async () => {
    throw new Error('upstream down');
  });

  const testCorridor = { from: '464', to: '470', name: 'Ahmedabad → Rajkot' };
  const ok = await prewarmer.warmCorridor(testCorridor);
  assert.equal(ok, false);

  const status = prewarmer.getStatus();
  assert.ok(status.errors >= 1);
});
