import * as db from '../server/db.mjs';
import { gsrtc } from '../server/upstream.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function cleanName(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\b(bus|stand|station|st|depot|chokdi|cross|road|rd|gam|patiya)\b/gi, '')
    .replace(/[^a-z0-9]/gi, '')
    .trim();
}

async function harvestFromOsm() {
  console.log('Fetching OpenStreetMap Gujarat transit & place data...');
  const query = `
    [out:json][timeout:60];
    area["ISO3166-2"="IN-GJ"]->.gujarat;
    (
      node["amenity"="bus_station"](area.gujarat);
      node["highway"="bus_stop"](area.gujarat);
      node["public_transport"="platform"](area.gujarat);
      node["public_transport"="stop_position"](area.gujarat);
      node["place"~"town|city|village"](area.gujarat);
      way["amenity"="bus_station"](area.gujarat);
    );
    out center tags;
  `;

  try {
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      body: 'data=' + encodeURIComponent(query),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'GSRTC-ST-Tracker/1.55' },
      signal: AbortSignal.timeout(60000),
    });

    if (!res.ok) {
      console.warn('Overpass error:', res.status);
      return 0;
    }

    const data = await res.json();
    const elements = data.elements || [];
    console.log(`Received ${elements.length} OSM elements for Gujarat.`);

    // Build lookup maps
    const osmByName = new Map();
    for (const el of elements) {
      const lat = el.lat ?? el.center?.lat;
      const lng = el.lon ?? el.center?.lon;
      if (!isFinite(lat) || !isFinite(lng)) continue;
      if (lat < 20.0 || lat > 24.8 || lng < 68.1 || lng > 74.6) continue;

      const name = el.tags?.name || el.tags?.['name:en'] || '';
      const nameGu = el.tags?.['name:gu'] || '';

      if (name) {
        const k = cleanName(name);
        if (k && !osmByName.has(k)) osmByName.set(k, { lat, lng, source: 'osm' });
      }
      if (nameGu) {
        const kGu = String(nameGu).trim();
        if (kGu && !osmByName.has(kGu)) osmByName.set(kGu, { lat, lng, source: 'osm' });
      }
    }

    // Match against unlocated stations in DB
    const resUnlocated = db.executeSql(`SELECT id, name, name_gu FROM stations WHERE lat IS NULL`, 25000);
    const unlocated = resUnlocated.rows || [];
    console.log(`Scanning ${unlocated.length} unlocated stations in DB against OSM...`);

    const pairs = [];
    for (const st of unlocated) {
      const k = cleanName(st.name);
      const kGu = String(st.name_gu || '').trim();
      const match = osmByName.get(k) || (kGu ? osmByName.get(kGu) : null);

      if (match) {
        pairs.push([st.id, st.name, st.name_gu, match.lat, match.lng]);
      }
    }

    const placed = db.stations.learn(pairs, 'osm');
    console.log(`Placed ${placed} stations from OpenStreetMap!`);
    return placed;
  } catch (err) {
    console.error('OSM Harvest failed:', err.message);
    return 0;
  }
}

async function harvestFromGsrtcGrid() {
  console.log('Sweeping GSRTC official depot network across Gujarat...');
  const GUJARAT = { south: 20.1, north: 24.7, west: 68.1, east: 74.5 };
  const STEP = 0.18; // ~20 km grid spacing

  const cells = [];
  for (let lat = GUJARAT.south; lat <= GUJARAT.north; lat += STEP) {
    for (let lng = GUJARAT.west; lng <= GUJARAT.east; lng += STEP) {
      cells.push([Number(lat.toFixed(4)), Number(lng.toFixed(4))]);
    }
  }

  console.log(`Sweeping ${cells.length} geographic grid points...`);
  let totalLearned = 0;

  for (let i = 0; i < cells.length; i++) {
    const [lat, lng] = cells[i];
    try {
      const rows = await gsrtc.nearbyStations(String(lat), String(lng));
      if (Array.isArray(rows) && rows.length) {
        const pairs = rows.map((r) => [r.StationId, r.StationName, r.StationNameGuj, r.Center_Lat, r.Center_Lon]);
        const n = db.stations.learn(pairs, 'operator');
        totalLearned += n;
      }
    } catch {}

    if (i % 25 === 0 && i > 0) {
      console.log(`Progress: ${i}/${cells.length} grid cells checked (located: ${db.stations.located()})...`);
    }
    await sleep(200);
  }

  console.log(`GSRTC grid sweep complete! Total station updates: ${totalLearned}`);
}

async function main() {
  console.log('--- Starting Gujarat Station Geocoding Harvester ---');
  console.log('Stations before:', db.stations.count(), 'Located before:', db.stations.located());

  await harvestFromOsm();
  await harvestFromGsrtcGrid();

  console.log('--- Harvester Finished ---');
  console.log('Total stations now:', db.stations.count(), 'Located now:', db.stations.located());
}

main().catch(console.error);
