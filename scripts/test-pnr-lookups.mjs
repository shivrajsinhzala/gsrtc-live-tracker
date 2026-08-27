/**
 * The `pnr_lookups` migration, and what this table is allowed to claim.
 *
 * This table shipped describing a response the operator does not send. `GetPnrDetails` returns
 * RounteName / VehicleNo / Status — never a from/to station and never a passenger list — so
 * `from_station`, `to_station` and `passengers` were written empty on every row ever recorded,
 * while `status` was defaulted to a fabricated 'Found'. Sixty-two rows on the live server said
 * "Found" about lookups nobody had verified, next to three columns that had never once been
 * populated.
 *
 * That is the failure this pins: not a crash, but a table that reads like data and is not. The
 * migration has to add the two real columns, blank the fabricated fields, and — the part worth
 * testing hardest — leave the `pnr` and `at` of those rows alone, because "someone looked this
 * up, then" is the one genuine signal the old rows carry and it cannot be re-derived.
 *
 *   node --test scripts/test-pnr-lookups.mjs
 */

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DB_FILE = path.join(os.tmpdir(), `st-pnr-test-${Date.now()}.db`);
process.env.DB_FILE = DB_FILE;
process.env.IP_HASH_SALT = 'test-salt';

/** The table exactly as it shipped: no `route`, no `vehicle`. */
function seedLegacyDatabase() {
  const legacy = new DatabaseSync(DB_FILE);
  legacy.exec(`
    CREATE TABLE pnr_lookups (
      id           INTEGER PRIMARY KEY,
      pnr          TEXT NOT NULL,
      status       TEXT NOT NULL DEFAULT '',
      from_station TEXT NOT NULL DEFAULT '',
      to_station   TEXT NOT NULL DEFAULT '',
      journey_date TEXT NOT NULL DEFAULT '',
      passengers   TEXT NOT NULL DEFAULT '',
      device       TEXT NOT NULL DEFAULT '',
      ip           TEXT NOT NULL DEFAULT '',
      at           INTEGER NOT NULL,
      day          TEXT NOT NULL
    );
  `);
  const insert = legacy.prepare(
    `INSERT INTO pnr_lookups (pnr, status, from_station, to_station, journey_date, passengers, at, day)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  // The two shapes actually on the live server: the pre-fix rows defaulted to 'Found', and the
  // post-fix ones that passed the operator's literal "N/A" straight through. Both are junk.
  insert.run('G230325705', 'Found', '', '', '', '[]', 1787000000000, '2026-08-26');
  insert.run('G230245910', 'N/A', '', '', '', '[]', 1787100000000, '2026-08-27');
  legacy.close();
}

seedLegacyDatabase();
const db = await import('../server/db.mjs');
db.open();   // migrations run here, against the legacy table seeded above

after(() => {
  db.close();
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(`${DB_FILE}${suffix}`); } catch { /* already gone */ }
  }
});

const raw = () => new DatabaseSync(DB_FILE);

test('the migration adds the columns the operator actually fills', () => {
  const conn = raw();
  const cols = conn.prepare('SELECT name FROM pragma_table_info(?)').all('pnr_lookups')
    .map((r) => r.name);
  conn.close();
  assert.ok(cols.includes('route'), 'route column missing');
  assert.ok(cols.includes('vehicle'), 'vehicle column missing');
});

test('fabricated status and never-populated columns are blanked', () => {
  const conn = raw();
  const rows = conn.prepare('SELECT status, from_station, passengers FROM pnr_lookups ORDER BY id').all();
  conn.close();
  for (const row of rows) {
    assert.equal(row.status, '', 'a fabricated status survived the migration');
    assert.equal(row.from_station, '', 'a never-populated station survived');
    assert.equal(row.passengers, '', 'an empty passenger list survived as "[]"');
  }
});

test('the real signal on legacy rows — which PNR, and when — is left alone', () => {
  const conn = raw();
  const rows = conn.prepare('SELECT pnr, at, day FROM pnr_lookups ORDER BY id').all();
  conn.close();
  // The whole point of blanking rather than deleting. If a future change starts dropping these
  // rows instead, the lookup history goes with them and cannot be rebuilt from anywhere.
  assert.equal(rows.length, 2, 'legacy rows were deleted rather than cleaned');
  assert.equal(rows[0].pnr, 'G230325705');
  assert.equal(rows[0].at, 1787000000000);
  assert.equal(rows[1].pnr, 'G230245910');
  assert.equal(rows[1].at, 1787100000000);
});

test('a new lookup records the route and vehicle the operator does send', () => {
  db.pnrLookups.record({
    pnr: 'G230939624', status: 'RUNNING', route: 'Rajkot to Morbi',
    vehicle: 'GJ-27-TF-7864', journeyDate: '27/08/2026',
  });
  const conn = raw();
  const row = conn.prepare('SELECT * FROM pnr_lookups WHERE pnr = ?').get('G230939624');
  conn.close();
  assert.equal(row.route, 'Rajkot to Morbi');
  assert.equal(row.vehicle, 'GJ-27-TF-7864');
  assert.equal(row.status, 'RUNNING');
  assert.equal(row.journey_date, '27/08/2026');
});
