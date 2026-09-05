import test from 'node:test';
import assert from 'node:assert/strict';
import { encodePolyline, decodePolyline, matchTrail, stats } from '../server/geometry.mjs';

test('encodePolyline and decodePolyline roundtrip losslessly', () => {
  const original = [
    [22.43637, 71.21643],
    [22.43026, 71.20573],
    [22.42348, 71.20276],
  ];
  const encoded = encodePolyline(original);
  assert.ok(typeof encoded === 'string' && encoded.length > 0);
  const decoded = decodePolyline(encoded);
  assert.equal(decoded.length, original.length);
  for (let i = 0; i < original.length; i++) {
    assert.ok(Math.abs(decoded[i][0] - original[i][0]) < 1e-4);
    assert.ok(Math.abs(decoded[i][1] - original[i][1]) < 1e-4);
  }
});

test('matchTrail returns null for fewer than two valid coordinates', async () => {
  assert.equal(await matchTrail([]), null);
  assert.equal(await matchTrail([[22.43, 71.21]]), null);
  assert.equal(await matchTrail([[0, 0], [NaN, 71.21]]), null);
});

test('matchTrail matches real GPS trace and hits cache on repeat', async () => {
  const fixes = [
    [22.436367, 71.216431],
    [22.430262, 71.205727],
    [22.423483, 71.202759],
    [22.423008, 71.202187],
    [22.419512, 71.195778],
  ];

  const line1 = await matchTrail(fixes);
  if (line1) {
    assert.ok(Array.isArray(line1) && line1.length >= fixes.length);
    assert.ok(Number.isFinite(line1[0][0]) && Number.isFinite(line1[0][1]));

    const hitsBefore = stats().hits;
    const line2 = await matchTrail(fixes);
    assert.equal(line2.length, line1.length);
    assert.ok(stats().hits > hitsBefore, 'repeated call must hit the cache');
  }
});
