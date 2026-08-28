/**
 * Maps our own station names onto the reservation service's own place-id space, so
 * `gsrtc.currentServiceDetails` can be searched by `startPlaceID`/`endPlaceID`.
 *
 * `GetAddressPlaceList` (~5,500 rows) is the only way this service answers "what places do you
 * know" — there is no per-name lookup — so it is fetched once and cached in memory rather than
 * called on every request. The names in it are a different vocabulary from the TransistService
 * station names the rest of this app uses ("RAJKOT BUSPORT" here vs. "Rajkot" there), so lookups
 * are a best-effort normalized match, not an id join.
 *
 * A wrong or missing match here can only ever cause a *missed* conductor number, never a wrong
 * one attributed to the wrong bus: the caller always confirms the result by matching VehicleNo
 * exactly before using anything from it (see `server/proxy.mjs`).
 */

import { addressPlaceList } from './gsrtc-soap.mjs';

const REFRESH_MS = 24 * 60 * 60 * 1000;
const DEPOT_HINTS = ['BUSPORT', 'BUS PORT', 'BUS STAND', 'BUSSTAND', 'BUS STATION', 'CENTRAL', 'DIVISION OFFICE'];

let byExactName = new Map();   // normalized name -> [{ placeID, placeName }]
let loadedAt = 0;
let loading = null;

function normalize(name) {
  return String(name || '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function ensureLoaded() {
  if (Date.now() - loadedAt < REFRESH_MS && byExactName.size) return;
  if (loading) return loading;
  loading = (async () => {
    try {
      const result = await addressPlaceList();
      const wrapper = Array.isArray(result) ? result[0] : result;
      const rows = wrapper?.PlaceList;
      if (!Array.isArray(rows) || !rows.length) return; // keep whatever cache we already had
      const map = new Map();
      for (const row of rows) {
        const placeID = row?.PlaceID;
        const placeName = row?.PlaceName;
        if (!placeID || !placeName) continue;
        const key = normalize(placeName);
        if (!key) continue;
        if (!map.has(key)) map.set(key, []);
        map.get(key).push({ placeID: String(placeID), placeName: String(placeName) });
      }
      if (map.size) {
        byExactName = map;
        loadedAt = Date.now();
      }
    } catch {
      // Stale cache (or none) is fine — the caller treats "no match" as "don't show a number".
    } finally {
      loading = null;
    }
  })();
  return loading;
}

/**
 * Best-effort: the reservation-system place id for a station name from our own gazetteer.
 * Returns null rather than guessing when nothing reasonable is found.
 * @param {string} stationName
 * @returns {Promise<string|null>}
 */
export async function findPlaceId(stationName) {
  await ensureLoaded();
  const wanted = normalize(stationName);
  if (!wanted || !byExactName.size) return null;

  const exact = byExactName.get(wanted);
  if (exact?.length) return pickDepot(exact);

  // City names in our gazetteer ("Rajkot") are usually a prefix of this service's depot name
  // ("RAJKOT BUSPORT"), never the reverse — so only prefix matches in that direction are tried.
  let candidates = [];
  for (const [key, entries] of byExactName) {
    if (key === wanted || key.startsWith(`${wanted} `)) candidates = candidates.concat(entries);
  }
  if (!candidates.length) return null;
  return pickDepot(candidates);
}

/** Among several stands for the same place, prefer the one that reads like the main depot. */
function pickDepot(entries) {
  const hinted = entries.find((e) => DEPOT_HINTS.some((h) => e.placeName.includes(h)));
  if (hinted) return hinted.placeID;
  return entries.slice().sort((a, b) => a.placeName.length - b.placeName.length)[0].placeID;
}
