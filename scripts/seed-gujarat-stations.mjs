import fs from 'fs';
import * as db from '../server/db.mjs';

function normalizeName(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/\s*\([^)]*\)/g, '') // remove (parenthesis info)
    .replace(/\b(bus|stand|station|st|depot|chokdi|cross|road|rd|gam|patiya|fata|fatao|highway|bypass|crossroad|circle|toll|naka|gate)\b/gi, '')
    .replace(/[^a-z0-9]/gi, '')
    .trim();
}

async function run() {
  console.log('--- Seeding Gujarat Station Coordinates ---');
  console.log('Total stations in DB:', db.stations.count());
  console.log('Located stations before:', db.stations.located());

  if (!fs.existsSync('./data/gujarat-gazetteer.json')) {
    console.error('Missing ./data/gujarat-gazetteer.json');
    return;
  }

  const gazetteer = JSON.parse(fs.readFileSync('./data/gujarat-gazetteer.json', 'utf8'));
  console.log(`Loaded ${gazetteer.length} Gujarat GIS records.`);

  // Build index by normalized name and alternate names
  const index = new Map();
  for (const item of gazetteer) {
    const lat = item.lat;
    const lng = item.lng;
    if (!lat || !lng) continue;

    const kMain = normalizeName(item.name);
    if (kMain && !index.has(kMain)) {
      index.set(kMain, { lat, lng, name: item.name });
    }

    const kAscii = normalizeName(item.asciiname);
    if (kAscii && !index.has(kAscii)) {
      index.set(kAscii, { lat, lng, name: item.name });
    }

    for (const alt of item.alt || []) {
      const altTrim = String(alt).trim();
      if (!altTrim) continue;
      // If Gujarati text
      if (/[\u0A80-\u0AFF]/.test(altTrim)) {
        if (!index.has(altTrim)) {
          index.set(altTrim, { lat, lng, name: item.name });
        }
      } else {
        const kAlt = normalizeName(altTrim);
        if (kAlt && !index.has(kAlt)) {
          index.set(kAlt, { lat, lng, name: item.name });
        }
      }
    }
  }

  console.log(`Indexed ${index.size} distinct lookup keys.`);

  // Query unlocated stations from SQLite
  const unlocated = db.stations.unlocatedAll();
  console.log(`Scanning ${unlocated.length} unlocated stations in DB...`);

  const pairs = [];
  let directMatches = 0;
  let guMatches = 0;
  let normalizedMatches = 0;

  for (const st of unlocated) {
    const rawName = String(st.name || '').trim();
    const rawGu = String(st.name_gu || '').trim();
    const norm = normalizeName(rawName);

    let match = null;
    if (rawGu && index.has(rawGu)) {
      match = index.get(rawGu);
      guMatches++;
    } else if (norm && index.has(norm)) {
      match = index.get(norm);
      directMatches++;
    } else {
      // 1. Try town name before parenthesis (e.g., "Kothariya" from "Kothariya (Wankaner)")
      const beforeParen = rawName.replace(/\s*\([^)]*\).*/g, '').trim();
      const normParen = normalizeName(beforeParen);
      if (normParen && normParen.length >= 3 && index.has(normParen)) {
        match = index.get(normParen);
        normalizedMatches++;
      } else {
        // 2. Try town name inside parenthesis if the outside was generic like "Gam" or "Cross"
        const insideParen = (rawName.match(/\(([^)]+)\)/)?.[1] || '').trim();
        const normInside = normalizeName(insideParen);
        if (normInside && normInside.length >= 3 && index.has(normInside)) {
          match = index.get(normInside);
          normalizedMatches++;
        } else {
          // 3. Try sub-part before hyphen, comma, or slash
          const sub = rawName.split(/[-–—/,]/)[0]?.trim();
          const normSub = normalizeName(sub);
          if (normSub && normSub.length >= 3 && index.has(normSub)) {
            match = index.get(normSub);
            normalizedMatches++;
          }
        }
      }
    }

    if (match) {
      pairs.push([st.id, st.name, st.name_gu, match.lat, match.lng]);
    }
  }

  console.log(`Matched ${pairs.length} stations (Direct: ${directMatches}, Gu: ${guMatches}, Sub: ${normalizedMatches}).`);

  const placed = db.stations.learn(pairs, 'gazetteer');
  console.log(`Successfully placed ${placed} new stations!`);
  console.log('Located stations after:', db.stations.located());
}

run().catch(console.error);
