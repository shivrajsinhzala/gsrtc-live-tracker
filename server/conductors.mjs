/**
 * GSRTC Conductor Contact & Trip Assignment Service.
 *
 * Automatically tracks and indexes live crew (conductor) phone numbers across Gujarat
 * using official GSRTC dispatch and live trip SOAP feeds.
 *
 * Data Sources:
 * 1. GetLiveTripCodesList + GetLiveTripCodeDetailsList: Background harvester cycling every ~2.5 min
 *    across all actively running trips in Gujarat.
 * 2. GetVechileNosByPlaceID: Route corridor crew lookup fallback when origin/destination are known.
 * 3. GetCurrentServiceDetails: Pre-departure booking assignment fallback.
 */

import { liveTripCodesList, liveTripCodeDetails, vehicleNosByPlaceId, currentServiceDetails } from './gsrtc-soap.mjs';
import { findPlaceId } from './reservation-places.mjs';
import * as db from './db.mjs';

const env = process.env;
const SYNC_ENABLED = env.CONDUCTORS_SYNC_ENABLED === '1';
const SYNC_INTERVAL_MS = Math.max(60000, Number(env.CONDUCTORS_SYNC_INTERVAL_MS) || (10 * 60 * 1000));
const ENTRY_MAX_AGE_MS = 6 * 60 * 60 * 1000; // retain observed conductors for 6 hours
// gsrtc.in is now the ONLY reachable upstream (the tracking API went behind Play
// Integrity / App Attest on 2026-09-19), so this harvester must not hammer it. A full
// sync is ~6,400 trips; without pacing that is a ~260 req/s burst. Keep concurrency low
// and put a deliberate gap between batches so the average stays gentle (~10-15 req/s).
const CONCURRENCY = Math.max(1, Number(env.CONDUCTORS_CONCURRENCY) || 5);
const BATCH_DELAY_MS = Math.max(0, Number(env.CONDUCTORS_BATCH_DELAY_MS) || 250);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// normalizedPlate (e.g. 'GJ18ZT2586') -> ConductorRecord
const conductors = new Map();

let syncTimer = null;
let isSyncing = false;
let lastSyncAt = 0;
let lastSyncDurationMs = 0;
let totalSyncRuns = 0;
let totalLookups = 0;
let hitLookups = 0;

export function normalizePlate(str) {
  return String(str || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
}

function cleanText(v) {
  const s = String(v ?? '').trim();
  return s === '0' || s === 'N/A' || s === 'null' || s === 'undefined' ? '' : s;
}

function isValidPhone(num) {
  return /^\d{10}$/.test(String(num || '').trim());
}

/**
 * Harvests all currently active live trip codes across Gujarat and indexes their assigned conductors.
 */
export async function syncLiveTrips() {
  if (isSyncing) return conductors.size;
  isSyncing = true;
  const start = Date.now();
  try {
    const list = await liveTripCodesList();
    const rows = Array.isArray(list) ? list : [];
    const tripCodes = [];
    for (const item of rows) {
      const code = cleanText(item?.TripCode || item?.tripCode || (typeof item === 'string' ? item : ''));
      if (code && !tripCodes.includes(code)) tripCodes.push(code);
    }

    // Process in batches with bounded concurrency to protect upstream, pausing between
    // batches so a full sweep spreads over minutes rather than arriving as one burst.
    for (let i = 0; i < tripCodes.length; i += CONCURRENCY) {
      if (i > 0 && BATCH_DELAY_MS) await sleep(BATCH_DELAY_MS);
      const batch = tripCodes.slice(i, i + CONCURRENCY);
      await Promise.allSettled(batch.map(async (tc) => {
        try {
          const res = await liveTripCodeDetails(tc);
          const detail = Array.isArray(res) ? res[0] : res;
          if (!detail) return;
          const plateRaw = cleanText(detail.VehicleNo || detail.vehicleNo);
          const phoneRaw = cleanText(detail.ConductorNo || detail.conductorNo);
          const norm = normalizePlate(plateRaw);
          if (norm) {
            const record = {
              plate: norm,
              plateFormatted: plateRaw,
              conductorMobile: isValidPhone(phoneRaw) ? phoneRaw : '',
              depot: cleanText(detail.DepotName || detail.depotName),
              division: cleanText(detail.DivisonName || detail.divisonName),
              serviceClass: cleanText(detail.ClassName || detail.className),
              startPlace: cleanText(detail.StartPlaceName || detail.startPlaceName),
              endPlace: cleanText(detail.EndPlaceName || detail.endPlaceName),
              tripCode: tc,
              actualdate: cleanText(detail.Actualdate || detail.actualdate),
              updatedAt: Date.now(),
              source: 'live_trip',
            };
            conductors.set(norm, record);
            db.liveDispatches.upsert(record);
          }
        } catch {
          // Individual trip failure is silent; best-effort
        }
      }));
    }

    // Prune stale entries older than ENTRY_MAX_AGE_MS
    const cutoff = Date.now() - ENTRY_MAX_AGE_MS;
    for (const [key, val] of conductors.entries()) {
      if (val.updatedAt < cutoff) conductors.delete(key);
    }
    db.liveDispatches.prune(ENTRY_MAX_AGE_MS);

    lastSyncAt = Date.now();
    lastSyncDurationMs = Date.now() - start;
    totalSyncRuns += 1;
  } catch {
    // Top-level sync error is non-fatal
  } finally {
    isSyncing = false;
  }
  return conductors.size;
}

/**
 * Fast lookup for live dispatch state (route, destination, service class, conductor phone).
 * Checks memory first, then SQLite.
 * @param {string} plate
 * @returns {object|null}
 */
export function lookupDispatch(plate) {
  const norm = normalizePlate(plate);
  if (!norm) return null;
  const mem = conductors.get(norm);
  if (mem) return mem;
  if (/^\d{3,4}$/.test(norm)) {
    for (const [k, v] of conductors) {
      if (k.endsWith(norm)) return v;
    }
  }
  const fromDb = db.liveDispatches.get(norm);
  if (fromDb) {
    conductors.set(norm, fromDb);
    return fromDb;
  }
  return null;
}

/**
 * Looks up conductor details for a bus plate.
 * Checks in-memory live index first, falling back to on-demand corridor lookups if needed.
 * @param {object} params { plate, from, to }
 * @returns {Promise<object|null>}
 */
export async function getConductor({ plate, from = '', to = '' }) {
  totalLookups += 1;
  const norm = normalizePlate(plate);
  if (!norm) return null;

  // 1. Direct hit in the global live trip cache or database
  const cached = lookupDispatch(norm);
  if (cached && isValidPhone(cached.conductorMobile)) {
    hitLookups += 1;
    return {
      plate: norm,
      plateFormatted: cached.plateFormatted,
      conductorMobile: cached.conductorMobile,
      depot: cached.depot || null,
      division: cached.division || null,
      serviceClass: cached.serviceClass || null,
      startPlace: cached.startPlace || null,
      endPlace: cached.endPlace || null,
      tripCode: cached.tripCode || null,
      updatedAt: cached.updatedAt,
      source: cached.source,
    };
  }

  // 2. On-demand corridor search if origin and destination stops are known
  const fromClean = String(from || '').trim();
  const toClean = String(to || '').trim();
  if (fromClean && toClean) {
    try {
      const [startPlaceID, endPlaceID] = await Promise.all([
        findPlaceId(fromClean),
        findPlaceId(toClean),
      ]);

      if (startPlaceID && endPlaceID) {
        // Try GetVechileNosByPlaceID
        let placeRows;
        try {
          placeRows = await vehicleNosByPlaceId({ fromPlaceID: startPlaceID, toPlaceID: endPlaceID });
        } catch {}

        const pList = Array.isArray(placeRows) ? placeRows : [];
        const match = pList.find((r) => normalizePlate(r?.VehicleNo) === norm);
        const mobile = cleanText(match?.ConMobileNo || match?.conMobileNo);

        if (match && isValidPhone(mobile)) {
          const record = {
            plate: norm,
            plateFormatted: cleanText(match.VehicleNo),
            conductorMobile: mobile,
            depot: null,
            division: null,
            serviceClass: null,
            startPlace: cleanText(match.Orgin || match.fromPlace),
            endPlace: cleanText(match.Destination || match.toPlace),
            tripCode: cleanText(match.TripCode || match.tripCode),
            updatedAt: Date.now(),
            source: 'corridor',
          };
          conductors.set(norm, record);
          hitLookups += 1;
          return record;
        }

        // Fallback: Try GetCurrentServiceDetails
        let curRows;
        try {
          curRows = await currentServiceDetails({ startPlaceID, endPlaceID });
        } catch {}

        const cList = Array.isArray(curRows) ? curRows : [];
        const cMatch = cList.find((r) => normalizePlate(r?.VehicleNo) === norm);
        const cMobile = cleanText(cMatch?.ConductorMobileNo);

        if (cMatch && isValidPhone(cMobile)) {
          const record = {
            plate: norm,
            plateFormatted: cleanText(cMatch.VehicleNo),
            conductorMobile: cMobile,
            depot: null,
            division: null,
            serviceClass: null,
            startPlace: null,
            endPlace: null,
            tripCode: null,
            updatedAt: Date.now(),
            source: 'current_service',
          };
          conductors.set(norm, record);
          hitLookups += 1;
          return record;
        }
      }
    } catch {
      // Fallback failure is non-fatal
    }
  }

  return null;
}

/**
 * Starts background sync worker.
 */
export function start() {
  if (syncTimer || !SYNC_ENABLED) return;
  // Delay first run slightly after process boot
  setTimeout(() => {
    syncLiveTrips();
  }, 15000);
  syncTimer = setInterval(syncLiveTrips, SYNC_INTERVAL_MS);
  if (syncTimer.unref) syncTimer.unref();
}

/**
 * Stops background sync worker.
 */
export function stop() {
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
}

/**
 * Returns telemetry/diagnostics for health and dashboard views.
 */
export function stats() {
  return {
    enabled: SYNC_ENABLED,
    cachedConductors: conductors.size,
    lastSyncAt,
    lastSyncDurationMs,
    totalSyncRuns,
    totalLookups,
    hitLookups,
    hitRate: totalLookups ? Number((hitLookups / totalLookups).toFixed(3)) : 0,
  };
}
