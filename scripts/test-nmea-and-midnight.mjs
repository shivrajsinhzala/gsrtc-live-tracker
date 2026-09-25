import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGpsCoordinate } from '../server/tracker.mjs';
import * as db from '../server/db.mjs';

test('normalizeGpsCoordinate handles decimal degrees and raw NMEA sentences', () => {
  // 1. Regular decimal degrees
  const regular = normalizeGpsCoordinate('22.8173', '70.8370');
  assert.ok(regular);
  assert.equal(Math.round(regular.lat * 10000) / 10000, 22.8173);
  assert.equal(Math.round(regular.lng * 10000) / 10000, 70.8370);

  // 2. Raw NMEA DDMM.MMMM / DDDMM.MMMM (like the bug found on GJ-18-ZT-2544)
  const nmea = normalizeGpsCoordinate('2238.0378', '7211.71');
  assert.ok(nmea);
  assert.equal(Math.round(nmea.lat * 1000) / 1000, 22.634);
  assert.equal(Math.round(nmea.lng * 1000) / 1000, 72.195);

  // 3. Invalid or out of bounds coordinates
  assert.equal(normalizeGpsCoordinate(0, 0), null);
  assert.equal(normalizeGpsCoordinate('NaN', '70.8'), null);
  assert.equal(normalizeGpsCoordinate('99999', '99999'), null);
});

test('arrivals reputation preserves chronological sequence across midnight', () => {
  const testRoute = 'Test Midnight Route';
  const testStop = 'Test Junction';
  const schedMin = 1435; // 23:55 PM
  const now = Date.now();

  // Insert 6 observations: 3 arrived 23:50 (-5 min), 3 arrived 00:05 (+10 min)
  for (let i = 0; i < 3; i++) {
    db.arrivals.record({
      plate: `GJ-18-Z-990${i}`,
      route: testRoute,
      stopName: testStop,
      serviceDay: '2026-09-25',
      arrivedMin: 1430, // 23:50 PM
      schedMin,
      observedAt: now,
    });
  }
  for (let i = 3; i < 6; i++) {
    db.arrivals.record({
      plate: `GJ-18-Z-990${i}`,
      route: testRoute,
      stopName: testStop,
      serviceDay: '2026-09-25',
      arrivedMin: 5, // 00:05 AM next morning
      schedMin,
      observedAt: now,
    });
  }

  const rep = db.arrivals.reputation(testRoute, testStop, schedMin, { minSamples: 5 });
  assert.ok(rep, 'reputation should exist with 6 samples');
  assert.equal(rep.samples, 6);
  // Spread should be 15 minutes (-5 to +10), NOT 1425 minutes!
  assert.ok(rep.spreadMin <= 20, `spreadMin ${rep.spreadMin} should be close to 15 min`);
  // Earliest should be 23:50 (1430) and latest should be 00:05 (5)
  assert.equal(rep.earliestMin, 1430);
  assert.equal(rep.latestMin, 5);
});
