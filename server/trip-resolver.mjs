/**
 * Trip and Route Stop Resolver for GSRTC Buses.
 *
 * GSRTC decommissioned the legacy GetBusTrackerDetails_V1 ASMX endpoint (returning HTTP 404).
 * This module reconstructs the complete stop-by-stop route with scheduled arrival times,
 * coordinates, intermediate stations, and road geometry using:
 *
 * 1. The official GSRTC reservation SOAP schedule (`serviceDetailsByTripCode`), which returns
 *    the exact stop-by-stop itinerary and scheduled times for active trip codes.
 * 2. Active dispatch indexing (`conductors.lookupDispatch` and `db.liveDispatches`).
 * 3. Corridor lookup fallback (`vehicleNosByPlaceId`) when origin/destination are known.
 * 4. Geocoded corridor stops from `db.stations` when SOAP schedule is unavailable.
 * 5. Local OSRM road geometry (`geometry.forStops`) snapping route points to actual Gujarat highways.
 */

import * as db from './db.mjs';
import * as soap from './gsrtc-soap.mjs';
import * as conductors from './conductors.mjs';
import * as tracker from './tracker.mjs';
import * as geometry from './geometry.mjs';
import { findPlaceId } from './reservation-places.mjs';

const CLEAN_WORD_REGEX = /\b(BUS\s*PORT|BUS\s*STAND|BUSSTAND|CENTRAL|TERMINAL\s*\d*|CROSS\s*ROAD(\s*X)?|HIGHWAY|ROAD|POINT)\b/gi;

/**
 * Resolves station coordinates, English name, and Gujarati name from db.stations.
 * @param {string} rawName Station or stand name (e.g. "AHMEDABAD GITA MANDIR BUS PORT")
 * @returns {{ name: string, nameGu: string, lat: number, lng: number }|null}
 */
export function resolveStationCoords(rawName) {
  if (!rawName) return null;
  const cleaned = String(rawName)
    .replace(CLEAN_WORD_REGEX, '')
    .replace(/\s+/g, ' ')
    .trim();

  for (const q of [cleaned, String(rawName).trim()]) {
    if (!q || q.length < 2) continue;
    const list = db.stations.search(q, 10);
    if (!list || !list.length) continue;

    // 1. Exact non-alias match with coordinates
    const nonAlias = list.find((s) => !s.isAlias && s.lat != null && s.lng != null);
    if (nonAlias) {
      return {
        name: nonAlias.name,
        nameGu: nonAlias.nameGu || nonAlias.name,
        lat: Number(nonAlias.lat),
        lng: Number(nonAlias.lng),
      };
    }

    // 2. City parent fallback (e.g. "Ahmedabad Nehrunagar" -> parent "Ahmedabad")
    const withCity = list.find((s) => s.cityName);
    if (withCity) {
      const cityList = db.stations.search(withCity.cityName, 5);
      const cityMatch = cityList.find((s) => !s.isAlias && s.lat != null);
      if (cityMatch) {
        return {
          name: withCity.name,
          nameGu: withCity.nameGu || withCity.name,
          lat: Number(cityMatch.lat),
          lng: Number(cityMatch.lng),
        };
      }
    }

    // 3. Any station with valid coordinates
    const anyValid = list.find((s) => s.lat != null && s.lng != null);
    if (anyValid) {
      return {
        name: anyValid.name,
        nameGu: anyValid.nameGu || anyValid.name,
        lat: Number(anyValid.lat),
        lng: Number(anyValid.lng),
      };
    }
  }

  return null;
}

/**
 * Extracts origin and destination city names from a route string ("Origin to Destination").
 */
export function parseRouteCities(routeStr) {
  if (!routeStr) return { from: '', to: '' };
  const clean = String(routeStr).replace(/\(.*?\)/g, '').trim();
  const parts = clean.split(/\bto\b|\bvia\b|[-–—/]/i).map((s) => s.trim()).filter((s) => s.length >= 2);
  if (parts.length >= 2) {
    return { from: parts[0], to: parts[parts.length - 1] };
  }
  return { from: parts[0] || '', to: '' };
}

/**
 * Normalizes a plate string for lookups.
 */
function cleanPlate(str) {
  return String(str || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
}

/**
 * Resolves the full stop-by-stop route for a trip or plate.
 *
 * @param {object} params
 * @param {string} [params.tripId] Numeric trip id or alphanumeric trip code
 * @param {string} [params.tripCode] Trip code (e.g. "1600ABDJMNEXP51")
 * @param {string} [params.plate] Bus plate (e.g. "GJ-18-ZT-2588")
 * @param {string} [params.route] Route name (e.g. "Ahmedabad to Jamnagar")
 * @param {string} [params.start] Scheduled departure time
 * @param {object} [params.liveBus] Live bus coordinates and position meta
 * @returns {Promise<Array<object>>} Formatted stop rows
 */
export async function resolveStopsForTrip({ tripId = '', tripCode = '', plate = '', route = '', start = '', liveBus = null } = {}) {
  const normPlate = cleanPlate(plate);
  let targetTripCode = String(tripCode || '').trim();

  // 1. If tripId itself looks like a trip code (contains letters and length >= 6), use it
  if (!targetTripCode && tripId && /[A-Za-z]/.test(tripId) && tripId.length >= 6) {
    targetTripCode = String(tripId).trim();
  }

  // 2. Lookup tripCode from active dispatches / conductors
  if (!targetTripCode && normPlate) {
    const dispatch = conductors.lookupDispatch(normPlate);
    if (dispatch?.tripCode) {
      targetTripCode = dispatch.tripCode;
    }
  }

  // 3. Fallback: Lookup corridor vehicles by place ID if route is known
  if (!targetTripCode && normPlate && route) {
    const { from, to } = parseRouteCities(route);
    if (from && to) {
      try {
        const [fromId, toId] = await Promise.all([findPlaceId(from), findPlaceId(to)]);
        if (fromId && toId) {
          const vehs = await soap.vehicleNosByPlaceId({ fromPlaceID: fromId, toPlaceID: toId });
          const match = Array.isArray(vehs) ? vehs.find((v) => cleanPlate(v?.VehicleNo) === normPlate) : null;
          if (match?.TripCode) {
            targetTripCode = match.TripCode;
          }
        }
      } catch {}
    }
  }

  // Live bus coordinates if currently tracked
  let busFix = liveBus;
  if (!busFix && normPlate) {
    const tracked = tracker.get(normPlate);
    if (tracked?.row) {
      const lat = parseFloat(tracked.row.Latitude);
      const lng = parseFloat(tracked.row.Longitude);
      if (Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)) {
        busFix = {
          lat,
          lng,
          lastStation: tracked.row.LastBusStation || '',
          nextLocation: tracked.row.NextLocation || '',
          locName: tracked.row.NextLocation ? `Near ${tracked.row.NextLocation}` : '',
        };
      }
    }
  }

  // 4. If we have a trip code, fetch stop-by-stop schedule from GSRTC SOAP service
  if (targetTripCode) {
    try {
      const soapStops = await soap.serviceDetailsByTripCode(targetTripCode);
      if (Array.isArray(soapStops) && soapStops.length > 0) {
        const rows = buildStopRowsFromSoap(soapStops, busFix);
        if (rows && rows.length >= 2) return rows;
      }
    } catch {}
  }

  // 5. Fallback: Build corridor stops from route, last bus station, and next location
  if (route || normPlate) {
    const corridorStops = await buildCorridorStops({ route, plate: normPlate, busFix });
    if (corridorStops && corridorStops.length >= 2) {
      return corridorStops;
    }
  }

  return [];
}

/**
 * Transforms SOAP schedule into standard ST Tracker stop rows.
 */
function buildStopRowsFromSoap(soapStops, busFix) {
  const rows = [];
  let cumDistanceM = 0;
  let lastCoords = null;
  let lastCoveredIdx = -1;

  // First pass: resolve coordinates for each stop
  const resolvedStops = soapStops.map((s, index) => {
    const pName = s.PlaceName || s.PickPointName || `Stop ${index + 1}`;
    const coords = resolveStationCoords(s.PlaceName) || resolveStationCoords(s.PickPointName);
    return {
      raw: s,
      name: coords?.name || pName,
      nameGu: coords?.nameGu || coords?.name || pName,
      lat: coords?.lat != null ? coords.lat : null,
      lng: coords?.lng != null ? coords.lng : null,
      time: s.PickupPointTime || '',
      placeId: s.PlaceID || String(index + 1),
    };
  });

  // Second pass: compute cumulative km and identify last covered stop
  resolvedStops.forEach((stn, index) => {
    if (stn.lat != null && stn.lng != null) {
      if (lastCoords) {
        cumDistanceM += geometry.haversineM([lastCoords.lat, lastCoords.lng], [stn.lat, stn.lng]);
      }
      lastCoords = { lat: stn.lat, lng: stn.lng };
    }

    const distKm = Number((cumDistanceM / 1000).toFixed(1));

    // Check if bus has passed this stop
    if (busFix?.lastStation && stn.name.toLowerCase().includes(busFix.lastStation.toLowerCase())) {
      lastCoveredIdx = index;
    }

    rows.push({
      LocationId: String(stn.placeId),
      LocationName: stn.name,
      LocationNameGuj: stn.nameGu,
      LocationLat: stn.lat != null ? String(stn.lat) : '',
      LocationLong: stn.lng != null ? String(stn.lng) : '',
      Distance: distKm,
      ETA: stn.time,
      ArrivedTime: stn.time,
      CurrentLat: busFix?.lat != null ? String(busFix.lat) : '',
      CurrentLong: busFix?.lng != null ? String(busFix.lng) : '',
      CurrentLocationName: busFix?.locName || '',
      LastLocationCovered: '',
      KMTravelled: 0,
    });
  });

  // Calculate bus progress along route
  const lastCoveredName = lastCoveredIdx >= 0 ? rows[lastCoveredIdx].LocationName : '';
  const kmTravelled = lastCoveredIdx >= 0 ? rows[lastCoveredIdx].Distance : 0;

  rows.forEach((r) => {
    r.LastLocationCovered = lastCoveredName;
    r.KMTravelled = kmTravelled;
  });

  return rows;
}

/**
 * Builds corridor stops when a SOAP schedule is not available.
 */
async function buildCorridorStops({ route = '', plate = '', busFix = null }) {
  const places = [];
  const { from, to } = parseRouteCities(route);
  if (from) places.push(from);
  if (busFix?.lastStation && !places.some((p) => p.toLowerCase() === busFix.lastStation.toLowerCase())) {
    places.push(busFix.lastStation);
  }
  if (busFix?.nextLocation && !places.some((p) => p.toLowerCase() === busFix.nextLocation.toLowerCase())) {
    places.push(busFix.nextLocation);
  }
  if (to && !places.some((p) => p.toLowerCase() === to.toLowerCase())) {
    places.push(to);
  }

  if (places.length < 2) return [];

  const rows = [];
  let cumDistanceM = 0;
  let lastCoords = null;

  places.forEach((pName, index) => {
    const coords = resolveStationCoords(pName);
    if (!coords) return;

    if (lastCoords) {
      cumDistanceM += geometry.haversineM([lastCoords.lat, lastCoords.lng], [coords.lat, coords.lng]);
    }
    lastCoords = coords;

    const distKm = Number((cumDistanceM / 1000).toFixed(1));
    rows.push({
      LocationId: String(index + 1),
      LocationName: coords.name,
      LocationNameGuj: coords.nameGu,
      LocationLat: String(coords.lat),
      LocationLong: String(coords.lng),
      Distance: distKm,
      ETA: '',
      ArrivedTime: '',
      CurrentLat: busFix?.lat != null ? String(busFix.lat) : '',
      CurrentLong: busFix?.lng != null ? String(busFix.lng) : '',
      CurrentLocationName: busFix?.locName || '',
      LastLocationCovered: busFix?.lastStation || '',
      KMTravelled: 0,
    });
  });

  return rows;
}

/**
 * Resolves road geometry (polyline line) for a trip, route, or bus plate.
 * @param {object} params
 * @returns {Promise<{ line: Array<[number, number]>|null }>}
 */
export async function resolveGeometryForTrip(params) {
  const stops = await resolveStopsForTrip(params);
  if (!Array.isArray(stops) || stops.length < 2) {
    return { line: null };
  }

  const points = [];
  for (const s of stops) {
    const lat = parseFloat(s.LocationLat);
    const lng = parseFloat(s.LocationLong);
    if (Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)) {
      // De-duplicate adjacent identical coordinates
      if (!points.length || (points[points.length - 1][0] !== lat || points[points.length - 1][1] !== lng)) {
        points.push([lat, lng]);
      }
    }
  }

  if (points.length < 2) {
    return { line: null };
  }

  const line = await geometry.forStops(points);
  return { line };
}
