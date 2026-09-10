import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEST_DB = path.join(ROOT, '.data', 'test-tt-fallback.db');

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
