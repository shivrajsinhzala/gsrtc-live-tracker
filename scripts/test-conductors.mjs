import test from 'node:test';
import assert from 'node:assert/strict';
import * as conductors from '../server/conductors.mjs';

test('normalizePlate handles varied formatting', () => {
  assert.equal(conductors.normalizePlate('GJ-18-ZT-2586'), 'GJ18ZT2586');
  assert.equal(conductors.normalizePlate('gj18zt2586'), 'GJ18ZT2586');
  assert.equal(conductors.normalizePlate('GJ 18 ZT 2586'), 'GJ18ZT2586');
  assert.equal(conductors.normalizePlate(''), '');
  assert.equal(conductors.normalizePlate(null), '');
});

test('getConductor returns null on non-existent plate without error', async () => {
  const res = await conductors.getConductor({ plate: 'GJ-99-ZZ-9999' });
  assert.equal(res, null);
});

test('stats reports metrics object', () => {
  const s = conductors.stats();
  assert.equal(typeof s.cachedConductors, 'number');
  assert.equal(typeof s.totalLookups, 'number');
  assert.equal(typeof s.hitLookups, 'number');
});
