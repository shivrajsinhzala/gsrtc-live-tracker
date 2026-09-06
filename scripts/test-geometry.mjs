import test from 'node:test';
import assert from 'node:assert/strict';
import { encodePolyline, decodePolyline, matchTrail, stats, pruneMedianLoops } from '../server/geometry.mjs';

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

test('pruneMedianLoops removes multi-kilometre U-turn highway detours', () => {
  const points = [
    [20.94762, 72.95920], // Near Navsari exit on NH 48
    [20.94733, 72.95899], // 38m away, across median
    [20.94805, 72.95618], // Turning into Navsari town
  ];

  // Mock legs where leg 0 has a 5.1km U-turn loop down to Sisodra for a 38m straight gap
  const legs = [
    {
      distance: 5110.9,
      steps: [
        { geometry: { coordinates: [[72.95920, 20.94762], [72.97823, 20.93332], [72.95899, 20.94733]] } }
      ]
    },
    {
      distance: 343.0,
      steps: [
        { geometry: { coordinates: [[72.95899, 20.94733], [72.95750, 20.94780], [72.95618, 20.94805]] } }
      ]
    }
  ];

  const cleaned = pruneMedianLoops(points, legs);
  assert.ok(Array.isArray(cleaned) && cleaned.length > 1);

  // Assert that min latitude is never near Sisodra (20.9333)
  const lats = cleaned.map(p => p[0]);
  assert.ok(Math.min(...lats) > 20.945, 'anomalous 5km U-turn loop to Sisodra must be pruned');

  // Assert that normal leg points are preserved
  assert.ok(cleaned.some(p => Math.abs(p[0] - 20.94780) < 1e-4));
});

test('pruneMedianLoops removes short and medium residential alley loops', () => {
  const points = [
    [20.92500, 72.93777],
    [20.92420, 72.93850], // 115m straight distance along NH 48
  ];
  // OSRM detoured 620m through village alleyways because of minor GPS drift
  const legs = [
    {
      distance: 620.0,
      steps: [
        { geometry: { coordinates: [[72.93777, 20.92500], [72.94200, 20.92800], [72.93850, 20.92420]] } }
      ]
    }
  ];

  const cleaned = pruneMedianLoops(points, legs);
  assert.ok(Array.isArray(cleaned) && cleaned.length === 2);
  // Replaces the 620m village loop with direct connection [pStart, pEnd]
  assert.deepEqual(cleaned[0], points[0]);
  assert.deepEqual(cleaned[1], points[1]);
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
