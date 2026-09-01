import * as db from '../server/db.mjs';
import { runNow } from '../server/gazetteer.mjs';

console.log('--- Seeding Gujarat Station Coordinates ---');
console.log('Total stations in DB:', db.stations.count());
console.log('Located stations before:', db.stations.located());

const result = runNow(db);
if (!result.ok) {
  console.error(result.error);
  process.exit(1);
}

console.log(`Loaded gazetteer, indexed ${result.indexed} distinct lookup keys.`);
console.log(`Scanned ${result.scanned} unlocated stations in DB.`);
console.log(`Matched ${result.matched} stations (Direct: ${result.directMatches}, Gu: ${result.guMatches}, Sub: ${result.normalizedMatches}).`);
console.log(`Successfully placed ${result.placed} new stations!`);
console.log('Located stations after:', result.locatedAfter);
