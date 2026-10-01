// busPositions.latestNear: the Nearby radar's source of already-known positions.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DB_FILE = path.join(os.tmpdir(), `st-near-test-${Date.now()}.db`);
process.env.DB_FILE = DB_FILE;
const db = await import('../server/db.mjs');
db.open();
after(() => { for (const f of [DB_FILE, `${DB_FILE}-wal`, `${DB_FILE}-shm`]) fs.rmSync(f, { force: true }); });

const box = { south: 22.0, north: 23.0, west: 70.0, east: 71.0 };

test('returns only the newest fix per plate inside the box and inside the window', () => {
  const now = Date.now();
  db.busPositions.record({ plate: 'GJ-01-A-1', lat: 22.5, lng: 70.5, speed: 10, at: now - 5 * 60000 });
  db.busPositions.record({ plate: 'GJ-01-A-1', lat: 22.6, lng: 70.6, speed: 20, at: now - 60000 });
  db.busPositions.record({ plate: 'GJ-01-B-2', lat: 22.7, lng: 70.7, speed: 0, at: now - 2 * 60000 });
  db.busPositions.record({ plate: 'GJ-01-C-3', lat: 24.5, lng: 70.5, speed: 0, at: now - 60000 });   // outside box
  db.busPositions.record({ plate: 'GJ-01-D-4', lat: 22.5, lng: 70.5, speed: 0, at: now - 30 * 60000 }); // too old

  const rows = db.busPositions.latestNear(box);
  assert.deepEqual(rows.map((r) => r.plate).sort(), ['GJ-01-A-1', 'GJ-01-B-2']);
  const a = rows.find((r) => r.plate === 'GJ-01-A-1');
  assert.equal(a.lat, 22.6, 'the newest fix wins');
  assert.equal(a.speed, 20);
});

test('an empty box answers an empty list, never an error', () => {
  assert.deepEqual(db.busPositions.latestNear({ south: 0, north: 1, west: 0, east: 1 }), []);
});
