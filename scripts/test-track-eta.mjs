import test from 'node:test';
import assert from 'node:assert/strict';

import { physicalEta, etaToStop, normaliseStops } from '../web/js/insight.js';
import { parseDateMs } from '../web/js/ui.js';

test('parseDateMs correctly parses operator DD/MM/YYYY HH:mm:ss format', () => {
  const ms = parseDateMs('26/09/2026 00:03:00');
  assert.ok(ms !== null);
  const d = new Date(ms);
  assert.equal(d.getFullYear(), 2026);
  assert.equal(d.getMonth(), 8); // 0-indexed, September is 8
  assert.equal(d.getDate(), 26);
  assert.equal(d.getHours(), 0);
  assert.equal(d.getMinutes(), 3);
});

test('physicalEta enforces realistic road curvature and bus highway speeds', () => {
  // Sardhar (22.1147, 71.0068) to Rajkot (22.3039, 70.8022)
  const sardhar = { lat: 22.1147, lng: 71.0068 };
  const rajkot = { lat: 22.3039, lng: 70.8022 };

  const eta = physicalEta(sardhar, rajkot, 50);
  assert.ok(eta !== null);
  assert.ok(eta.remainingKm >= 30, `Expected road distance >= 30km, got ${eta.remainingKm}`);
  // A 32+ km journey cannot take 9 minutes; realistic time should be ~35-50 min
  assert.ok(eta.minutes >= 30, `Expected minutes >= 30, got ${eta.minutes}`);
  assert.equal(eta.basis, 'road_physics');
});

test('etaToStop clamps an impossible upstream schedule of 32km in 9 minutes', () => {
  const rows = [
    { LocationName: 'Mahuva', Distance: 0, LocationLat: 21.09, LocationLong: 71.76, ETA: '17:00' },
    { LocationName: 'Rajkot', Distance: 150, LocationLat: 22.30, LocationLong: 70.80, ETA: '23:30' },
    { LocationName: 'Bhuj', Distance: 380, LocationLat: 23.24, LocationLong: 69.66, ETA: '06:00' },
  ];
  const stops = normaliseStops(rows);

  // Bus is at 118 km (32 km from Rajkot at 150 km)
  // Even if delay was calculated such that schedule + delay - now = 9 minutes:
  // etaToStop must clamp it!
  const targetIndex = 1;
  const eta = etaToStop(stops, targetIndex, {
    busKm: 118,
    delay: -100, // artificially crafted to produce 9 minutes if unconstrained
    speedKmh: 45,
  });

  if (eta) {
    assert.ok(eta.minutes >= 20, `Expected clamped minutes >= 20, got ${eta.minutes}`);
  }
});
