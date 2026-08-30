#!/usr/bin/env node
/**
 * scripts/seed-stations.mjs
 *
 * Bulk-import all 18,912 GSRTC station records from seed-stations.json into the
 * live database. Safe to run multiple times — existing records are updated only
 * if they have no Gujarati name yet. Coordinates are never overwritten.
 *
 *   node scripts/seed-stations.mjs
 *   DB_FILE=/path/to/st-tracker.db node scripts/seed-stations.mjs
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const seedPath = path.join(__dirname, 'seed-stations.json');
const stations = JSON.parse(readFileSync(seedPath, 'utf8'));
console.log(`Loaded ${stations.length} stations from seed file`);

const db = await import('../server/db.mjs');

const pairs = stations.map(s => [
  String(s.StationId),
  String(s.StationName || '').trim(),
  String(s.StationNameGuj || '').trim(),
  null,
  null,
]);

const count = db.stations.learn(pairs, 'operator');
console.log(`Imported / updated ${count} station records`);

// Seed booking aliases (e.g. Morbi New, Morbi Housing, Morbi Orpat, Bapunagar)
try {
  const aliasPath = path.join(__dirname, 'seed-aliases.json');
  const aliases = JSON.parse(readFileSync(aliasPath, 'utf8'));
  console.log(`Loaded ${aliases.length} aliases from seed file`);
  const aliasCount = db.stationAliases.learn(aliases);
  console.log(`Imported / updated ${aliasCount} station aliases`);
} catch (e) {
  console.warn('Could not seed aliases:', e.message);
}

console.log('Done.');
