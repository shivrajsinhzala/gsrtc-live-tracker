#!/usr/bin/env node
/**
 * Station Geolocation Harvester for ST-Tracker
 *
 * Scans Gujarat transit hubs and regional coordinates to extract and update
 * exact GPS coordinates for bus stations and village stops in the local SQLite database.
 *
 * Usage:
 *   node scripts/harvest-stations.mjs [--dry-run]
 */

import { gsrtc, ymd } from '../server/upstream.mjs';
import * as db from '../server/db.mjs';

const DRY_RUN = process.argv.includes('--dry-run');

// Gujarat transit hubs & regional grid coordinates
const GUJARAT_GRID = [
  // Major Cities & Divisions
  { name: 'Ahmedabad Geeta Mandir', lat: 23.0138, lng: 72.5926 },
  { name: 'Ahmedabad Ranip', lat: 23.0685, lng: 72.5756 },
  { name: 'Rajkot Central', lat: 22.2910, lng: 70.8023 },
  { name: 'Vadodara Central', lat: 22.3114, lng: 73.1812 },
  { name: 'Surat Central', lat: 21.2050, lng: 72.8406 },
  { name: 'Bhavnagar', lat: 21.7645, lng: 72.1465 },
  { name: 'Junagadh', lat: 21.5222, lng: 70.4579 },
  { name: 'Amreli', lat: 21.6032, lng: 71.2221 },
  { name: 'Jamnagar', lat: 22.4707, lng: 70.0577 },
  { name: 'Bhuj (Kutch)', lat: 23.2420, lng: 69.6669 },
  { name: 'Gandhidham', lat: 23.0753, lng: 70.1337 },
  { name: 'Mehsana', lat: 23.5979, lng: 72.3881 },
  { name: 'Palanpur', lat: 24.1724, lng: 72.4346 },
  { name: 'Godhra', lat: 22.7758, lng: 73.6149 },
  { name: 'Nadiad', lat: 22.6916, lng: 72.8634 },
  { name: 'Anand', lat: 22.5645, lng: 72.9289 },
  { name: 'Bharuch', lat: 21.7051, lng: 72.9959 },
  { name: 'Ankleshwar', lat: 21.6264, lng: 73.0033 },
  { name: 'Navsari', lat: 20.9467, lng: 72.9280 },
  { name: 'Valsad', lat: 20.6101, lng: 72.9342 },
  { name: 'Vapi', lat: 20.3893, lng: 72.9106 },
  { name: 'Surendranagar', lat: 22.7275, lng: 71.6370 },
  { name: 'Morbi', lat: 22.8120, lng: 70.8378 },
  { name: 'Himatnagar', lat: 23.5977, lng: 73.0040 },
  { name: 'Patan', lat: 23.8493, lng: 72.1266 },
  { name: 'Veraval / Somnath', lat: 20.9077, lng: 70.3678 },
  { name: 'Porbandar', lat: 21.6417, lng: 69.6293 },
  { name: 'Dwarka', lat: 22.2442, lng: 68.9685 },
  { name: 'Dahod', lat: 22.8373, lng: 74.2543 },
  { name: 'Modasa', lat: 23.4631, lng: 73.2985 },
  { name: 'Vyara (Tapi)', lat: 21.1118, lng: 73.3934 },
  { name: 'Ahwa (Dang)', lat: 20.7584, lng: 73.6842 },
  { name: 'Rajpipla (Narmada)', lat: 21.7891, lng: 73.5654 },
  { name: 'Botad', lat: 22.1702, lng: 71.6664 },
  { name: 'Dhrangadhra', lat: 22.9892, lng: 71.4608 },
  { name: 'Mahuva', lat: 21.0914, lng: 71.7633 },
  { name: 'Mandvi (Kutch)', lat: 22.8335, lng: 69.3562 },
  { name: 'Anjar', lat: 23.1128, lng: 70.0270 },
  { name: 'Deesa', lat: 24.2586, lng: 72.1812 },
  { name: 'Tharad', lat: 24.3948, lng: 71.6267 },
  { name: 'Radhanpur', lat: 23.8329, lng: 71.6045 },
  { name: 'Keshod', lat: 21.3024, lng: 70.2520 },
  { name: 'Una', lat: 20.8242, lng: 71.0396 },
  { name: 'Savarkundla', lat: 21.3323, lng: 71.3090 },
  { name: 'Gondal', lat: 21.9619, lng: 70.7985 },
  { name: 'Jetpur', lat: 21.7554, lng: 70.7850 },
  { name: 'Upleta', lat: 21.7371, lng: 70.2811 },
  { name: 'Dhoraji', lat: 21.7350, lng: 70.4500 },
  { name: 'Wankaner', lat: 22.6133, lng: 70.9381 },
  { name: 'Chhota Udepur', lat: 22.3108, lng: 74.0118 },
  { name: 'Lunawada', lat: 23.1322, lng: 73.6148 },
  { name: 'Santrampur', lat: 23.1895, lng: 73.8887 },
  { name: 'Halol', lat: 22.5028, lng: 73.4700 },
  { name: 'Petlad', lat: 22.4735, lng: 72.8021 },
  { name: 'Khambhat', lat: 22.3131, lng: 72.6190 },
  { name: 'Borsad', lat: 22.4115, lng: 72.9009 },
  { name: 'Dakor', lat: 22.7562, lng: 73.1497 },
  { name: 'Dhandhuka', lat: 22.3734, lng: 71.9798 },
  { name: 'Sanand', lat: 22.9926, lng: 72.3789 },
  { name: 'Viramgam', lat: 23.1250, lng: 72.0333 },
  { name: 'Kadi', lat: 23.2986, lng: 72.3312 },
  { name: 'Kalol', lat: 23.2386, lng: 72.4969 },
  { name: 'Visnagar', lat: 23.7005, lng: 72.5489 },
  { name: 'Unjha', lat: 23.8037, lng: 72.3965 },
  { name: 'Siddhpur', lat: 23.9167, lng: 72.3833 },
  { name: 'Kheralu', lat: 23.8872, lng: 72.6194 },
  { name: 'Vadnagar', lat: 23.7845, lng: 72.6414 },
  { name: 'Idar', lat: 23.8378, lng: 73.0033 },
  { name: 'Khedbrahma', lat: 24.0322, lng: 73.0450 },
  { name: 'Bhiloda', lat: 23.7667, lng: 73.2667 },
  { name: 'Bayad', lat: 23.2272, lng: 73.2242 },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function harvest() {
  console.log(`\n==============================================`);
  console.log(`🚌 GSRTC Station Geolocation Harvester`);
  console.log(`==============================================`);

  let initialGeocoded = 0;
  try {
    const stats = db.stations.stats?.() || {};
    initialGeocoded = stats.geocoded || 0;
  } catch {}

  console.log(`[Status] Initial stations with GPS: ${initialGeocoded}`);
  console.log(`[Target] Scanning ${GUJARAT_GRID.length} Gujarat Transit Points...`);

  let harvestedStations = 0;
  const stationsToLearn = [];

  for (let i = 0; i < GUJARAT_GRID.length; i++) {
    const hub = GUJARAT_GRID[i];
    process.stdout.write(`  [${i + 1}/${GUJARAT_GRID.length}] Scanning near ${hub.name}... `);

    try {
      const depots = await gsrtc.nearbyStations(hub.lat, hub.lng);
      if (Array.isArray(depots) && depots.length) {
        let added = 0;
        for (const s of depots) {
          const lat = parseFloat(s.Center_Lat);
          const lng = parseFloat(s.Center_Lon);
          if (s.StationId && Number.isFinite(lat) && Number.isFinite(lng) && lat > 20 && lat < 25 && lng > 68 && lng < 75) {
            stationsToLearn.push([
              s.StationId,
              s.StationName,
              s.StationNameGuj || '',
              lat,
              lng,
            ]);
            added++;
          }
        }
        console.log(`found ${depots.length} stations (+${added} valid)`);
        harvestedStations += added;
      } else {
        console.log(`no stations returned`);
      }
    } catch (e) {
      console.log(`error: ${e.message}`);
    }

    await sleep(250);
  }

  if (stationsToLearn.length) {
    console.log(`\n[Database] Saving ${stationsToLearn.length} geocoded station records...`);
    if (!DRY_RUN) {
      try {
        db.stations.learn(stationsToLearn);
        console.log(`[Database] Stations updated successfully!`);
      } catch (e) {
        console.error(`[Database] Error saving stations:`, e.message);
      }
    } else {
      console.log(`[Dry Run] Skipped writing to database.`);
    }
  }

  let finalGeocoded = 0;
  try {
    const stats = db.stations.stats?.() || {};
    finalGeocoded = stats.geocoded || 0;
  } catch {}

  console.log(`\n==============================================`);
  console.log(`🎉 Harvester Complete!`);
  console.log(`   Geocoded stations before: ${initialGeocoded}`);
  console.log(`   Geocoded stations after:  ${finalGeocoded}`);
  console.log(`==============================================\n`);
  process.exit(0);
}

harvest().catch((err) => {
  console.error(err);
  process.exit(1);
});
