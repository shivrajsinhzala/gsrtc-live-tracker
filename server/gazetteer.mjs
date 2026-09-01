import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const GAZETTEER_FILE = path.join(PROJECT_ROOT, 'data', 'gujarat-gazetteer.json');

function normalizeName(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/\s*\([^)]*\)/g, '') // remove (parenthesis info)
    .replace(/\b(bus|stand|station|st|depot|chokdi|cross|road|rd|gam|patiya|fata|fatao|highway|bypass|crossroad|circle|toll|naka|gate)\b/gi, '')
    .replace(/[^a-z0-9]/gi, '')
    .trim();
}

/**
 * Matches the static Gujarat GIS gazetteer (11,887 town/village records) against station names
 * that still have no coordinates, by normalized-name lookup with a few fallback strategies for
 * parenthetical/hyphenated names. Additive only — never deletes or overwrites a position that
 * already has a better (operator) source. Safe to re-run: the gazetteer of station names keeps
 * growing from the trip feed, so a later run can place names an earlier one couldn't match yet.
 *
 * Shared by scripts/seed-gujarat-stations.mjs (CLI) and the admin dashboard's
 * "Run Gazetteer Seeder" trigger (POST /admin/gazetteer/trigger) — same code path either way.
 */
export function runNow(db) {
  if (!fs.existsSync(GAZETTEER_FILE)) {
    return { ok: false, error: 'missing data/gujarat-gazetteer.json' };
  }

  const gazetteer = JSON.parse(fs.readFileSync(GAZETTEER_FILE, 'utf8'));

  const index = new Map();
  for (const item of gazetteer) {
    const lat = item.lat;
    const lng = item.lng;
    if (!lat || !lng) continue;

    const kMain = normalizeName(item.name);
    if (kMain && !index.has(kMain)) index.set(kMain, { lat, lng, name: item.name });

    const kAscii = normalizeName(item.asciiname);
    if (kAscii && !index.has(kAscii)) index.set(kAscii, { lat, lng, name: item.name });

    for (const alt of item.alt || []) {
      const altTrim = String(alt).trim();
      if (!altTrim) continue;
      if (/[઀-૿]/.test(altTrim)) {
        if (!index.has(altTrim)) index.set(altTrim, { lat, lng, name: item.name });
      } else {
        const kAlt = normalizeName(altTrim);
        if (kAlt && !index.has(kAlt)) index.set(kAlt, { lat, lng, name: item.name });
      }
    }
  }

  const unlocated = db.stations.unlocatedAll();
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
      const beforeParen = rawName.replace(/\s*\([^)]*\).*/g, '').trim();
      const normParen = normalizeName(beforeParen);
      if (normParen && normParen.length >= 3 && index.has(normParen)) {
        match = index.get(normParen);
        normalizedMatches++;
      } else {
        const insideParen = (rawName.match(/\(([^)]+)\)/)?.[1] || '').trim();
        const normInside = normalizeName(insideParen);
        if (normInside && normInside.length >= 3 && index.has(normInside)) {
          match = index.get(normInside);
          normalizedMatches++;
        } else {
          const sub = rawName.split(/[-–—/,]/)[0]?.trim();
          const normSub = normalizeName(sub);
          if (normSub && normSub.length >= 3 && index.has(normSub)) {
            match = index.get(normSub);
            normalizedMatches++;
          }
        }
      }
    }

    if (match) pairs.push([st.id, st.name, st.name_gu, match.lat, match.lng]);
  }

  const placed = db.stations.learn(pairs, 'gazetteer');
  return {
    ok: true,
    scanned: unlocated.length,
    indexed: index.size,
    matched: pairs.length,
    placed,
    directMatches,
    guMatches,
    normalizedMatches,
    locatedAfter: db.stations.located(),
  };
}
