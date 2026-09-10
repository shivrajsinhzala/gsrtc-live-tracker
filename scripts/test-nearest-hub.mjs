import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEST_DB = path.join(ROOT, '.data', 'test-nearest-hub.db');

process.env.DB_PATH = TEST_DB;

const db = await import('../server/db.mjs');
db.open();

after(() => {
  db.close();
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(`${TEST_DB}${suffix}`); } catch {}
  }
});

test('nearestHub returns null for missing or unplaced station', () => {
  assert.equal(db.stations.nearestHub(null), null);
  assert.equal(db.stations.nearestHub(''), null);
  assert.equal(db.stations.nearestHub('non-existent-999'), null);
});

test('nearestHub finds closest depot and respects excludeIds', () => {
  // Seed a test village near Morbi and Rajkot
  // Hardmatia sample coords: lat 22.45, lng 70.80 (just north of Rajkot)
  db.stations.learn([
    ['test-hardmatia', 'Hardmatia', 'હડમતિયા', 22.45, 70.80],
  ]);

  const nearest = db.stations.nearestHub('test-hardmatia');
  assert.ok(nearest, 'nearest hub should be found');
  assert.equal(nearest.name, 'Rajkot');
  assert.ok(nearest.distanceKm > 0 && nearest.distanceKm < 30);

  // When excluding Rajkot (e.g. user already searched from/to Rajkot)
  const nextNearest = db.stations.nearestHub('test-hardmatia', ['470']);
  assert.ok(nextNearest, 'next nearest hub should be found');
  assert.notEqual(nextNearest.id, '470');
  assert.ok(nextNearest.distanceKm >= nearest.distanceKm);
});

test('nearestHub handles station being a major hub itself by excluding itself', () => {
  // Morbi id: 462, lat 22.80814, lng 70.82290
  db.stations.learn([
    ['462', 'Morbi', 'મોરબી', 22.80814, 70.82290],
  ]);

  const nearest = db.stations.nearestHub('462');
  assert.ok(nearest, 'should find closest neighbouring hub');
  assert.notEqual(nearest.id, '462', 'should never return itself as its own hub');
  assert.ok(['Tankara', 'Wankaner'].includes(nearest.name), `expected Tankara or Wankaner, got ${nearest.name}`);
});
