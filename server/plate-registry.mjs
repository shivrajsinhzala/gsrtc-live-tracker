/**
 * In-memory Plate -> Active Trip resolver and registry.
 *
 * GSRTC removed GetVehicleCurrentStatus_V1 from upstream, meaning buses can no longer
 * be tracked solely by plate string through that legacy ASMX method.
 *
 * However, GetBusTrackerDetails_V1 (TransistService) is fully operational and provides
 * real-time GPS coordinates (CurrentLat, CurrentLong, LastLocationCovered, ETA, etc.)
 * given an active TripId.
 *
 * This registry maintains an index of active bus plates to their running trips by:
 * 1. Listening to all timetable searches, corridor route queries, and depot departure boards.
 * 2. Searching SQLite timetable_searches for recent occurrences of the plate today.
 */

import * as db from './db.mjs';

// Normalized plate (e.g. 'GJ18ZT2628') -> { tripId, start, route, status, at }
const plateTrips = new Map();
const MAX_AGE_MS = 36 * 60 * 60 * 1000; // 36 hours

export function normalizePlate(str) {
  return String(str || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
}

/**
 * Register a single plate's active trip.
 */
export function registerPlateTrip(plate, { tripId, start = '', route = '', status = '', date = '' } = {}) {
  const norm = normalizePlate(plate);
  if (!norm || !tripId) return;
  plateTrips.set(norm, {
    tripId: String(tripId).trim(),
    start: String(start || '').trim(),
    route: String(route || '').trim(),
    status: String(status || '').trim(),
    at: Date.now(),
  });
  db.activePlateTrips.upsert({
    plate: norm,
    tripId,
    start,
    route,
    status,
    busNo: plate,
    date,
    at: Date.now(),
  });
}

/**
 * Bulk register buses from timetable or depot query results.
 */
export function registerBuses(buses) {
  if (!Array.isArray(buses)) return;
  for (const b of buses) {
    if (b && b.BusNo && b.TripId) {
      registerPlateTrip(b.BusNo, {
        tripId: b.TripId,
        start: b.ArrivalTimeAtBoarding || b.ArrivalTime || '',
        route: b.RouteName || '',
        status: b.BusRunningStatus || '',
      });
    }
  }
}

/**
 * Get active trip for plate from in-memory cache if fresh.
 */
export function getPlateTrip(plate) {
  const norm = normalizePlate(plate);
  if (!norm) return null;
  const entry = plateTrips.get(norm);
  if (entry) {
    if (Date.now() - entry.at > MAX_AGE_MS) {
      plateTrips.delete(norm);
      return null;
    }
    return entry;
  }
  // Suffix matching for short numeric bus numbers (e.g. "2230" -> "GJ18ZT2230")
  if (/^\d{3,4}$/.test(norm)) {
    for (const [key, val] of plateTrips.entries()) {
      if (key.endsWith(norm)) {
        if (Date.now() - val.at > MAX_AGE_MS) {
          plateTrips.delete(key);
          continue;
        }
        return val;
      }
    }
  }
  return null;
}

/**
 * Resolve an active trip for a vehicle plate across in-memory cache and SQLite archives.
 */
export function resolveTripForPlate(plate, day = '') {
  const norm = normalizePlate(plate);
  if (!norm) return null;

  // 1. In-memory cache
  const cached = getPlateTrip(norm);
  if (cached) return cached;

  // 2. Persistent SQLite active_plate_trips (fresh within 24h)
  const fromActive = db.activePlateTrips.get(norm, 24 * 3600 * 1000);
  if (fromActive && fromActive.tripId) {
    registerPlateTrip(fromActive.busNo || norm, fromActive);
    return fromActive;
  }

  // 3. SQLite timetable_searches archive for current day
  const fromDb = db.timetableSearches.findBusTrip(plate, day);
  if (fromDb && fromDb.tripId) {
    registerPlateTrip(fromDb.busNo || norm, fromDb);
    return fromDb;
  }

  // 4. Latest candidate from active_plate_trips if no fresh trip exists today
  const latest = db.activePlateTrips.getLatest(norm);
  if (latest && latest.tripId) {
    registerPlateTrip(latest.busNo || norm, latest);
    return latest;
  }

  // 5. SQLite timetable_searches archive (any date)
  const fromAnyDb = db.timetableSearches.findBusTrip(plate, '');
  if (fromAnyDb && fromAnyDb.tripId) {
    registerPlateTrip(fromAnyDb.busNo || norm, fromAnyDb);
    return fromAnyDb;
  }

  return null;
}

/**
 * Prune stale entries older than MAX_AGE_MS.
 */
export function prune() {
  const cutoff = Date.now() - MAX_AGE_MS;
  for (const [key, val] of plateTrips.entries()) {
    if (val.at < cutoff) plateTrips.delete(key);
  }
}

const pruneTimer = setInterval(prune, 30 * 60 * 1000);
if (pruneTimer.unref) pruneTimer.unref();
