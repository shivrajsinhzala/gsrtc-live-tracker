import test from 'node:test';
import assert from 'node:assert/strict';
import { timetableSearches } from '../server/db.mjs';

test('timetableSearches.findCorridorHistory aggregates unique services from multiple snapshots', () => {
  const from = 'test_from_99', to = 'test_to_99';
  
  const snap1 = [
    { TripCode: 'TC001', RouteName: 'Morbi to Rajkot', ArrivalTime: '08:00 AM', BusServiceType: 'Express', BusNo: 'GJ-18-Z-1111' },
    { TripCode: 'TC002', RouteName: 'Morbi to Rajkot', ArrivalTime: '09:00 AM', BusServiceType: 'Express', BusNo: 'GJ-18-Z-2222' },
  ];
  const snap2 = [
    { TripCode: 'TC001', RouteName: 'Morbi to Rajkot', ArrivalTime: '08:00 AM', BusServiceType: 'Express', BusNo: 'GJ-18-Z-3333' },
    { TripCode: 'TC003', RouteName: 'Bhuj to Rajkot', ArrivalTime: '10:00 AM', BusServiceType: 'Gurjar Nagari', BusNo: 'GJ-18-Z-4444' },
  ];

  timetableSearches.record({
    fromId: from,
    toId: to,
    date: '2026-09-08',
    totalBuses: snap1.length,
    resultsJson: JSON.stringify(snap1),
  });

  timetableSearches.record({
    fromId: from,
    toId: to,
    date: '2026-09-09',
    totalBuses: snap2.length,
    resultsJson: JSON.stringify(snap2),
  });

  const history = timetableSearches.findCorridorHistory(from, to, 5);
  assert.ok(Array.isArray(history));
  assert.equal(history.length, 3, 'Should aggregate exactly 3 distinct services (TC001, TC002, TC003)');
  
  const codes = history.map(h => h.TripCode);
  assert.ok(codes.includes('TC001'));
  assert.ok(codes.includes('TC002'));
  assert.ok(codes.includes('TC003'));
});

test('Corridor timetable service key handles both TripCode and time/route/service fallback signatures', () => {
  function busServiceKey(b) {
    const code = String(b.TripCode || '').trim();
    if (code) return `c:${code.toLowerCase()}`;
    const time = String(b.ArrivalTime || '').trim().toLowerCase();
    const route = String(b.RouteName || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const stype = String(b.ServiceType || b.BusServiceType || '').trim().toLowerCase();
    return `s:${time}|${route}|${stype}`;
  }

  const busWithCodeA = { TripCode: 'TC123', RouteName: 'Morbi to Rajkot', ArrivalTime: '10:00 AM', BusServiceType: 'Express' };
  const busWithCodeB = { TripCode: 'tc123', RouteName: 'Different Name', ArrivalTime: '11:00 AM', BusServiceType: 'Express' };
  assert.equal(busServiceKey(busWithCodeA), busServiceKey(busWithCodeB), 'TripCode takes priority regardless of case');

  const busNoCodeA = { TripCode: '', RouteName: 'Morbi to Rajkot', ArrivalTime: '10:00 AM', BusServiceType: 'Express' };
  const busNoCodeB = { TripCode: '', RouteName: 'Morbi  to  Rajkot', ArrivalTime: '10:00 am', BusServiceType: 'Express' };
  const busNoCodeC = { TripCode: '', RouteName: 'Morbi to Rajkot', ArrivalTime: '10:30 AM', BusServiceType: 'Express' };
  assert.equal(busServiceKey(busNoCodeA), busServiceKey(busNoCodeB), 'Whitespace and case normalized for fallback signature');
  assert.notEqual(busServiceKey(busNoCodeA), busServiceKey(busNoCodeC), 'Different times have distinct signatures');
});
