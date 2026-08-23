/**
 * Crowd reports: the occupancy scale, the status axis, and the migration between them.
 *
 * The migration is the part worth testing hardest. Reports are the one thing in this app that
 * cannot be re-fetched — the operator does not know the bus was full, so a rider's tap is the
 * only copy. A migration that drops or miscounts them destroys data that nobody can recover,
 * and it fails silently: the rows are still there, they just stop meaning anything.
 *
 *   node --test scripts/test-reports.mjs
 */

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DB_FILE = path.join(os.tmpdir(), `st-reports-test-${Date.now()}.db`);
process.env.DB_FILE = DB_FILE;
process.env.IP_HASH_SALT = 'test-salt';

/**
 * A database as it exists on the live server today: the reports table as first shipped, with
 * neither `level` nor `detail`, holding rows under the old four-kind scheme.
 */
function seedLegacyDatabase() {
  const legacy = new DatabaseSync(DB_FILE);
  legacy.exec(`
    CREATE TABLE reports (
      id            INTEGER PRIMARY KEY,
      plate         TEXT NOT NULL,
      kind          TEXT NOT NULL,
      route         TEXT NOT NULL DEFAULT '',
      service_day   TEXT NOT NULL,
      created_at    INTEGER NOT NULL,
      reporter      TEXT NOT NULL
    );
  `);
  const insert = legacy.prepare(
    'INSERT INTO reports (plate, kind, route, service_day, created_at, reporter) VALUES (?,?,?,?,?,?)',
  );
  const now = Date.now();
  insert.run('GJ-18-ZT-1028', 'full', 'Rajkot to Morbi', '2026-08-23', now, 'r1');
  insert.run('GJ-18-ZT-1028', 'seats', 'Rajkot to Morbi', '2026-08-23', now, 'r2');
  insert.run('GJ-18-ZT-1028', 'no_show', 'Rajkot to Morbi', '2026-08-23', now, 'r3');
  insert.run('GJ-18-ZT-1028', 'departed', 'Rajkot to Morbi', '2026-08-23', now, 'r4');
  legacy.close();
}

seedLegacyDatabase();
const db = await import('../server/db.mjs');

after(() => {
  db.close();
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(DB_FILE + suffix); } catch { /* already gone */ }
  }
});

test('the old four-kind reports survive the move to two axes', () => {
  db.open();   // runs the migration against the legacy table above

  const summary = db.reports.recentFor('GJ-18-ZT-1028');

  assert.equal(summary.total, 4, 'no report is lost in the migration');

  // 'full' and 'seats' were occupancy claims all along and must land on the scale, not in the
  // status list where nothing would ever read them again.
  assert.ok(summary.occupancy, 'the old occupancy reports still count as occupancy');
  assert.equal(summary.occupancy.samples, 2);
  assert.equal(summary.occupancy.level, db.OCCUPANCY.full,
    'the median of {seats, full} takes the upper of two, which is the cautious read');

  const kinds = Object.fromEntries(summary.status.map((r) => [r.kind, r.n]));
  assert.equal(kinds.cancelled, 1, "'no_show' is the same claim 'cancelled' now makes");
  assert.equal(kinds.no_show, undefined, 'and the retired name is gone');
  assert.equal(kinds.departed, 1, "'departed' kept its name and needed no change");
});

test('migrating twice changes nothing', () => {
  const before = JSON.stringify(db.reports.recentFor('GJ-18-ZT-1028'));
  db.close();
  db.open();
  assert.equal(JSON.stringify(db.reports.recentFor('GJ-18-ZT-1028')), before,
    'a redeploy re-runs the migration, so it has to be safe to repeat');
});

test('occupancy is a median, so one crowded boarding does not brand the bus', () => {
  db.open();
  const plate = 'GJ-18-Z-5555';
  const day = '2026-08-23';
  // Four riders find seats; one boards at the single packed moment.
  for (const [i, kind] of ['seats', 'seats', 'seats', 'empty', 'full'].entries()) {
    db.reports.add({
      plate, kind, level: db.OCCUPANCY[kind], route: 'r', serviceDay: day, reporter: `p${i}`,
    });
  }
  const { occupancy } = db.reports.recentFor(plate);
  assert.equal(occupancy.samples, 5);
  assert.equal(db.occupancyName(occupancy.level), 'seats',
    'the outlier does not move the answer the way a mean would');
});

test('a replacement names the bus that actually ran, and the crowd picks one', () => {
  db.open();
  const plate = 'GJ-18-Z-6666';
  const day = '2026-08-23';
  const add = (reporter, detail) => db.reports.add({
    plate, kind: 'replaced', detail, route: 'r', serviceDay: day, reporter,
  });
  add('a', 'GJ-18-Z-7777');
  add('b', 'GJ-18-Z-7777');
  add('c', 'GJ-18-Z-8888');   // one person disagrees

  const { replacement, status } = db.reports.recentFor(plate);
  assert.equal(replacement.plate, 'GJ-18-Z-7777', 'the most-named bus wins');
  assert.equal(replacement.n, 2);
  assert.equal(status.find((r) => r.kind === 'replaced').n, 3,
    'while the count still reflects everyone who reported a replacement');
});

test('one report per axis per hour — but the two axes are independent', () => {
  db.open();
  const plate = 'GJ-18-Z-9999';
  const day = '2026-08-23';
  const reporter = 'same-person';

  db.reports.add({ plate, kind: 'full', level: db.OCCUPANCY.full, route: '', serviceDay: day, reporter });

  assert.equal(db.reports.recentlyReported(plate, reporter, { occupancy: true }), true,
    'a second occupancy report from the same thumb is refused');
  assert.equal(db.reports.recentlyReported(plate, reporter, { occupancy: false }), false,
    'but watching that same bus get replaced is a different fact, and must still be tellable');
});
