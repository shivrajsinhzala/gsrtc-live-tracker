import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveStationCoords,
  parseRouteCities,
  resolveStopsForTrip,
  resolveGeometryForTrip,
} from '../server/trip-resolver.mjs';

test('resolveStationCoords resolves major Gujarat bus stands and stations', () => {
  const abd = resolveStationCoords('AHMEDABAD GITA MANDIR BUS PORT');
  assert.ok(abd, 'Ahmedabad Gita Mandir should resolve');
  assert.strictEqual(typeof abd.lat, 'number');
  assert.strictEqual(typeof abd.lng, 'number');
  assert.ok(abd.lat > 22 && abd.lat < 24);

  const jmn = resolveStationCoords('JAMNAGAR');
  assert.ok(jmn, 'Jamnagar should resolve');
  assert.ok(jmn.lat > 22 && jmn.lat < 23);

  const rjt = resolveStationCoords('RAJKOT BUSPORT');
  assert.ok(rjt, 'Rajkot Busport should resolve');
  assert.ok(rjt.lat > 22 && rjt.lat < 23);

  const sayla = resolveStationCoords('SAYLA HIGHWAY');
  assert.ok(sayla, 'Sayla Highway should resolve');
  assert.ok(sayla.lat > 22 && sayla.lat < 23);
});

test('parseRouteCities correctly extracts origin and destination', () => {
  assert.deepStrictEqual(parseRouteCities('Ahmedabad to Jamnagar'), { from: 'Ahmedabad', to: 'Jamnagar' });
  assert.deepStrictEqual(parseRouteCities('JAMNAGAR to AHMEDABAD GITA MANDIR BUS PORT'), { from: 'JAMNAGAR', to: 'AHMEDABAD GITA MANDIR BUS PORT' });
  assert.deepStrictEqual(parseRouteCities('Vapi to Bhuj (Volvo)'), { from: 'Vapi', to: 'Bhuj' });
  assert.deepStrictEqual(parseRouteCities('Morbi - Rajkot'), { from: 'Morbi', to: 'Rajkot' });
  assert.deepStrictEqual(parseRouteCities(''), { from: '', to: '' });
});

test('resolveStopsForTrip and resolveGeometryForTrip work with live SOAP tripCode', async () => {
  // 1600ABDJMNEXP51 is the Ahmedabad -> Jamnagar Gurjarnagri service
  const stops = await resolveStopsForTrip({ tripCode: '1600ABDJMNEXP51' });
  assert.ok(Array.isArray(stops), 'stops should be an array');
  assert.ok(stops.length >= 10, 'Ahmedabad to Jamnagar trip should have at least 10 stops');

  // Verify first and last stop names and ETA
  const first = stops[0];
  const last = stops[stops.length - 1];
  assert.ok(/Ahmedabad/i.test(first.LocationName), 'first stop should be Ahmedabad');
  assert.strictEqual(first.ETA, '16:00');
  assert.strictEqual(first.Distance, 0);

  assert.ok(/Jamnagar/i.test(last.LocationName), 'last stop should be Jamnagar');
  assert.strictEqual(last.ETA, '23:15');
  assert.ok(last.Distance > 200, 'trip distance should be over 200km');

  // Verify coordinates are present
  assert.ok(first.LocationLat && first.LocationLong);
  assert.ok(last.LocationLat && last.LocationLong);

  // Verify geometry resolution
  const geom = await resolveGeometryForTrip({ tripCode: '1600ABDJMNEXP51' });
  assert.ok(geom && Array.isArray(geom.line));
  assert.ok(geom.line.length > 500, 'road line should have hundreds of road waypoints');
});
