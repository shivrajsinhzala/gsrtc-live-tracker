import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(__dirname, '..', '.data', 'st-tracker-live.db');

const db = new DatabaseSync(dbPath, { readOnly: true });

console.log('================================================================');
console.log('      DEEP LIVE DATABASE FORENSIC QA & BUG AUDIT REPORT        ');
console.log('================================================================\n');

// -----------------------------------------------------------------------------
// SECTION 1: CLIENT ERRORS & FRONTEND CRASHES
// -----------------------------------------------------------------------------
console.log('>>> SECTION 1: CLIENT ERRORS & FRONTEND CRASHES');
const totalErrors = db.prepare('SELECT count(*) as c FROM client_errors').get().c;
console.log(`Total logged client errors: ${totalErrors}`);

// Group by error message pattern
const topErrorMessages = db.prepare(`
  SELECT 
    substr(message, 1, 90) as msg_prefix,
    count(*) as count,
    max(app_version) as latest_version,
    max(day) as latest_seen
  FROM client_errors
  GROUP BY msg_prefix
  ORDER BY count DESC
  LIMIT 20
`).all();
console.log('\nTop 20 Unique Client Error Messages:');
console.table(topErrorMessages);

// Filter specifically for errors seen in v3.2.0+
const recentErrors = db.prepare(`
  SELECT 
    id, app_version, substr(message, 1, 100) as msg, substr(stack, 1, 150) as stack, url, user_agent, day
  FROM client_errors
  WHERE app_version >= '3.2.0' OR day >= '2026-09-20'
  ORDER BY id DESC
  LIMIT 15
`).all();
console.log('\nErrors in Recent Builds (>= 3.2.0 or past 5 days):');
console.log(JSON.stringify(recentErrors, null, 2));

// -----------------------------------------------------------------------------
// SECTION 2: USER FEEDBACK AUDIT
// -----------------------------------------------------------------------------
console.log('\n>>> SECTION 2: USER FEEDBACK (BUG REPORTS & PAIN POINTS)');
const allFeedbackWithText = db.prepare(`
  SELECT id, rating, message, screen, app_version, datetime(created_at/1000, 'unixepoch', 'localtime') as created
  FROM feedback
  WHERE message IS NOT NULL AND trim(message) != ''
  ORDER BY id DESC
`).all();
console.log(`Total feedback entries with text: ${allFeedbackWithText.length}`);
console.log(JSON.stringify(allFeedbackWithText, null, 2));

// -----------------------------------------------------------------------------
// SECTION 3: MISSED SEARCHES AUDIT (WHAT ARE COMMUTERS NOT FINDING?)
// -----------------------------------------------------------------------------
console.log('\n>>> SECTION 3: MISSED SEARCHES AUDIT');
const missedByKind = db.prepare(`
  SELECT kind, count(*) as count
  FROM missed_searches
  GROUP BY kind
  ORDER BY count DESC
`).all();
console.log('Missed Searches by Kind:');
console.table(missedByKind);

const topMissedPlates = db.prepare(`
  SELECT query, count(*) as count, max(day) as latest_day
  FROM missed_searches
  WHERE kind = 'plate' OR kind = ''
  GROUP BY query
  ORDER BY count DESC
  LIMIT 25
`).all();
console.log('\nTop 25 Missed Bus Plates:');
console.table(topMissedPlates);

const topMissedStations = db.prepare(`
  SELECT query, count(*) as count, max(day) as latest_day
  FROM missed_searches
  WHERE kind = 'station' OR kind = 'route'
  GROUP BY query
  ORDER BY count DESC
  LIMIT 25
`).all();
console.log('\nTop 25 Missed Stations / Routes:');
console.table(topMissedStations);

// -----------------------------------------------------------------------------
// SECTION 4: API LOGS & UPSTREAM ERRORS
// -----------------------------------------------------------------------------
console.log('\n>>> SECTION 4: API LOGS & UPSTREAM ERRORS');
const errorsByDay = db.prepare(`
  SELECT day, status, count(*) as count
  FROM api_logs
  WHERE status >= 400
  GROUP BY day, status
  ORDER BY day DESC, count DESC
  LIMIT 30
`).all();
console.log('Error Status Codes by Day (Recent):');
console.table(errorsByDay);

// Upstream error details
const errorDetails = db.prepare(`
  SELECT substr(res_body, 1, 80) as err_snippet, count(*) as count, max(day) as latest
  FROM api_logs
  WHERE status >= 400 AND res_body IS NOT NULL AND trim(res_body) != ''
  GROUP BY err_snippet
  ORDER BY count DESC
  LIMIT 15
`).all();
console.log('\nTop Upstream Error Messages:');
console.table(errorDetails);

// -----------------------------------------------------------------------------
// SECTION 5: BUS POSITIONS & TELEMETRY ANOMALIES
// -----------------------------------------------------------------------------
console.log('\n>>> SECTION 5: BUS POSITIONS DATA QUALITY');
const totalFixes = db.prepare('SELECT count(*) as c FROM bus_positions').get().c;
console.log(`Total bus positions recorded: ${totalFixes}`);

// Coordinates out of Gujarat bounds (approx lat 20.0-24.8, lng 68.0-74.5)
const outOfBoundsFixes = db.prepare(`
  SELECT id, plate, lat, lng, speed, at, day
  FROM bus_positions
  WHERE lat < 20.0 OR lat > 25.0 OR lng < 68.0 OR lng > 75.0
  LIMIT 20
`).all();
console.log(`Out of bounds GPS fixes (outside Gujarat corridor): ${outOfBoundsFixes.length}`);
if (outOfBoundsFixes.length > 0) {
  console.table(outOfBoundsFixes);
}

// Check for extreme or impossible speeds (> 110 km/h)
const supersonicBuses = db.prepare(`
  SELECT id, plate, lat, lng, speed, at, day
  FROM bus_positions
  WHERE speed > 110
  ORDER BY speed DESC
  LIMIT 10
`).all();
console.log(`Buses with speed > 110 km/h: ${supersonicBuses.length}`);
if (supersonicBuses.length > 0) {
  console.table(supersonicBuses);
}

// -----------------------------------------------------------------------------
// SECTION 6: TIMETABLE SEARCHES
// -----------------------------------------------------------------------------
console.log('\n>>> SECTION 6: TIMETABLE SEARCHES');
const totalTt = db.prepare('SELECT count(*) as c FROM timetable_searches').get().c;
const zeroResultsTt = db.prepare('SELECT count(*) as c FROM timetable_searches WHERE total_buses = 0').get().c;
console.log(`Total Timetable Searches: ${totalTt}, Zero Results: ${zeroResultsTt} (${((zeroResultsTt/totalTt)*100).toFixed(1)}%)`);

// Top searched corridors
const topCorridors = db.prepare(`
  SELECT from_id, to_id, count(*) as count, avg(total_buses) as avg_buses
  FROM timetable_searches
  GROUP BY from_id, to_id
  ORDER BY count DESC
  LIMIT 15
`).all();
console.log('\nTop 15 Searched Corridors:');
console.table(topCorridors);

// Corridors that frequently return 0 buses
const zeroCorridors = db.prepare(`
  SELECT from_id, to_id, count(*) as searches
  FROM timetable_searches
  WHERE total_buses = 0
  GROUP BY from_id, to_id
  HAVING searches >= 5
  ORDER BY searches DESC
  LIMIT 15
`).all();
console.log('\nCorridors that Returned 0 Buses (>=5 times):');
console.table(zeroCorridors);

// -----------------------------------------------------------------------------
// SECTION 7: STATIONS & GEOLOCATION GAPS
// -----------------------------------------------------------------------------
console.log('\n>>> SECTION 7: STATIONS & GEOLOCATION GAPS');
const totalStations = db.prepare('SELECT count(*) as c FROM stations').get().c;
const withCoords = db.prepare('SELECT count(*) as c FROM stations WHERE lat IS NOT NULL AND lng IS NOT NULL').get().c;
const withoutCoords = db.prepare('SELECT count(*) as c FROM stations WHERE lat IS NULL OR lng IS NULL').get().c;
console.log(`Total Stations: ${totalStations}, With Coordinates: ${withCoords}, Missing Coordinates: ${withoutCoords}`);

const missingCoordSample = db.prepare(`
  SELECT id, name, name_gu, seen_at
  FROM stations
  WHERE lat IS NULL OR lng IS NULL
  ORDER BY seen_at DESC
  LIMIT 10
`).all();
console.log('\nSample Stations Missing Coordinates:');
console.table(missingCoordSample);

// -----------------------------------------------------------------------------
// SECTION 8: BROADCAST & PUSH NOTIFICATION HEALTH
// -----------------------------------------------------------------------------
console.log('\n>>> SECTION 8: PUSH NOTIFICATION DELIVERY HEALTH');
const broadcastSummary = db.prepare(`
  SELECT status, count(*) as count
  FROM broadcast_log
  GROUP BY status
`).all();
console.log('Broadcast Deliveries:');
console.table(broadcastSummary);

const broadcastErrors = db.prepare(`
  SELECT error, count(*) as count
  FROM broadcast_log
  WHERE error IS NOT NULL AND error != ''
  GROUP BY error
`).all();
console.log('Broadcast Errors:');
console.table(broadcastErrors);

// Subscriptions with failures
const failingSubs = db.prepare(`
  SELECT count(*) as count
  FROM subscriptions
  WHERE failures > 0
`).get().count;
console.log(`Subscriptions with failures > 0: ${failingSubs}`);

// -----------------------------------------------------------------------------
// SECTION 9: ARRIVALS CONSISTENCY
// -----------------------------------------------------------------------------
console.log('\n>>> SECTION 9: ARRIVALS CONSISTENCY');
const totalArrivals = db.prepare('SELECT count(*) as c FROM arrivals').get().c;
const schedMinStats = db.prepare(`
  SELECT 
    count(CASE WHEN sched_min = -1 THEN 1 END) as missing_sched,
    count(CASE WHEN sched_min >= 0 THEN 1 END) as has_sched,
    min(CASE WHEN sched_min >= 0 THEN sched_min END) as min_sched,
    max(sched_min) as max_sched
  FROM arrivals
`).get();
console.log(`Total Arrivals: ${totalArrivals}`);
console.log('Scheduled minutes stats:', schedMinStats);

db.close();
console.log('\n================================================================');
console.log('                     AUDIT COMPLETE                             ');
console.log('================================================================');
