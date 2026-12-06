import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEST_DB = path.join(ROOT, '.data', 'test-tt-fallback.db');

process.env.DB_FILE = TEST_DB;
process.env.DB_PATH = TEST_DB;

const db = await import('../server/db.mjs');
db.open();

after(() => {
  db.close();
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(`${TEST_DB}${suffix}`); } catch {}
  }
});

test('timetableSearches.findLatest retrieves most recent results_json', () => {
  assert.equal(db.timetableSearches.findLatest('test-nonexistent-1', 'test-nonexistent-2'), null);

  const mockRows = [
    { ArrivalTime: '7:10 AM', RouteName: 'Bodeli to Surat', ServiceType: 'Mini Bus' },
    { ArrivalTime: '7:30 AM', RouteName: 'Rajpipla to Surat', ServiceType: 'Express' },
  ];

  db.timetableSearches.record({
    fromId: 'test-from-999',
    toId: 'test-to-999',
    date: '2026-09-11',
    totalBuses: 2,
    resultsJson: JSON.stringify(mockRows),
  });

  const latest = db.timetableSearches.findLatest('test-from-999', 'test-to-999');
  assert.ok(latest, 'should find stored timetable');
  assert.equal(latest.date, '2026-09-11');
  assert.equal(latest.rows.length, 2);
  assert.equal(latest.rows[0].ArrivalTime, '7:10 AM');
});

test('timetableSearches.record batch-upserts active plates inside savepoint and maintainAsync sweeps in chunks', async () => {
  const uniq = `batch-${Date.now()}`;
  const busRows = Array.from({ length: 12 }, (_, i) => ({
    BusNo: `GJ-03-BT-${String(1000 + i)}`,
    TripId: `trip-${uniq}-${i}`,
    ArrivalTime: '8:00 AM',
    RouteName: 'Rajkot to Ahmedabad',
    BusRunningStatus: 'Scheduled',
  }));

  db.timetableSearches.record({
    fromId: `from-${uniq}`,
    toId: `to-${uniq}`,
    date: '2026-12-06',
    totalBuses: busRows.length,
    resultsJson: JSON.stringify(busRows),
  });

  const resolved = db.activePlateTrips.get('GJ03BT1005');
  assert.ok(resolved, 'batch savepoint should persist active_plate_trips rows');
  assert.equal(resolved.tripId, `trip-${uniq}-5`);

  const res = await db.maintainAsync({ batchSize: 100 });
  assert.equal(res.ok, true);
  assert.equal(typeof res.deleted.api_logs, 'number');
  assert.equal(typeof res.deleted.pnr_lookups, 'number');
});
