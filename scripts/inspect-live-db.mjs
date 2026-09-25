import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(__dirname, '..', '.data', 'st-tracker-live.db');

console.log('Connecting to live database copy at:', dbPath);
const db = new DatabaseSync(dbPath, { readOnly: true });

console.log('\n================ 1. PRAGMA INTEGRITY CHECK ================');
try {
  const integrity = db.prepare('PRAGMA integrity_check;').all();
  console.log('Integrity check result:', integrity);
} catch (e) {
  console.error('Integrity check error:', e);
}

try {
  const fkCheck = db.prepare('PRAGMA foreign_key_check;').all();
  console.log('Foreign key check (violations):', fkCheck.length);
} catch (e) {
  console.error('FK check error:', e);
}

console.log('\n================ 2. CLIENT ERRORS (Real Commuter Exceptions) ================');
try {
  const totalErrors = db.prepare('SELECT count(*) as c FROM client_errors').get().c;
  console.log(`Total client errors logged: ${totalErrors}`);

  const topKinds = db.prepare(`
    SELECT kind, count(*) as count 
    FROM client_errors 
    GROUP BY kind 
    ORDER BY count DESC 
    LIMIT 15
  `).all();
  console.log('\nTop Error Kinds:');
  console.table(topKinds);

  const sampleErrors = db.prepare(`
    SELECT id, kind, message, build, url, created_at, user_agent 
    FROM client_errors 
    ORDER BY id DESC 
    LIMIT 10
  `).all();
  console.log('\nRecent 10 Client Errors:');
  console.log(JSON.stringify(sampleErrors, null, 2));

  // Search for any unhandled TypeError or Leaflet crashes
  const unhandled = db.prepare(`
    SELECT kind, message, count(*) as count
    FROM client_errors
    WHERE message LIKE '%TypeError%' OR message LIKE '%null%' OR message LIKE '%undefined%'
    GROUP BY kind, message
    ORDER BY count DESC
    LIMIT 10
  `).all();
  console.log('\nTop Unhandled Type/Null Errors:');
  console.table(unhandled);
} catch (e) {
  console.error('client_errors error:', e.message);
}

console.log('\n================ 3. USER FEEDBACK (Real Commuter Voices) ================');
try {
  const feedbackStats = db.prepare(`
    SELECT rating, count(*) as count 
    FROM feedback 
    GROUP BY rating 
    ORDER BY rating DESC
  `).all();
  console.log('Feedback Rating Distribution:');
  console.table(feedbackStats);

  const textFeedback = db.prepare(`
    SELECT id, rating, message, route, plate, created_at 
    FROM feedback 
    WHERE message IS NOT NULL AND trim(message) != '' 
    ORDER BY id DESC 
    LIMIT 15
  `).all();
  console.log('\nRecent Text Feedback with Comments:');
  console.log(JSON.stringify(textFeedback, null, 2));
} catch (e) {
  console.error('feedback error:', e.message);
}

console.log('\n================ 4. MISSED SEARCHES (Failed Commuter Intent) ================');
try {
  const totalMissed = db.prepare('SELECT count(*) as c FROM missed_searches').get().c;
  console.log(`Total missed searches: ${totalMissed}`);

  const topMissed = db.prepare(`
    SELECT query, count(*) as count 
    FROM missed_searches 
    GROUP BY query 
    ORDER BY count DESC 
    LIMIT 25
  `).all();
  console.log('\nTop 25 Missed Queries:');
  console.table(topMissed);
} catch (e) {
  console.error('missed_searches error:', e.message);
}

console.log('\n================ 5. API LOGS & UPSTREAM HEALTH ================');
try {
  const totalLogs = db.prepare('SELECT count(*) as c FROM api_logs').get().c;
  console.log(`Total API logs: ${totalLogs}`);

  const statusCodes = db.prepare(`
    SELECT status, count(*) as count, round(avg(duration_ms), 1) as avg_ms
    FROM api_logs
    GROUP BY status
    ORDER BY count DESC
  `).all();
  console.log('\nAPI Status Code Breakdown:');
  console.table(statusCodes);

  const topFailingEndpoints = db.prepare(`
    SELECT endpoint, status, count(*) as count, round(avg(duration_ms), 1) as avg_ms
    FROM api_logs
    WHERE status >= 400
    GROUP BY endpoint, status
    ORDER BY count DESC
    LIMIT 15
  `).all();
  console.log('\nTop Failing Endpoints:');
  console.table(topFailingEndpoints);

  const slowestEndpoints = db.prepare(`
    SELECT endpoint, count(*) as calls, round(avg(duration_ms), 1) as avg_ms, max(duration_ms) as max_ms
    FROM api_logs
    GROUP BY endpoint
    HAVING calls > 20
    ORDER BY avg_ms DESC
    LIMIT 10
  `).all();
  console.log('\nSlowest Endpoints (>20 calls):');
  console.table(slowestEndpoints);
} catch (e) {
  console.error('api_logs error:', e.message);
}

console.log('\n================ 6. ALERTS & PUSH SUBSCRIPTIONS ================');
try {
  const activeAlerts = db.prepare(`SELECT * FROM alerts`).all();
  console.log(`Active alerts (${activeAlerts.length}):`, activeAlerts);

  const subCount = db.prepare(`SELECT count(*) as count FROM subscriptions`).get().count;
  console.log(`Total Web Push Subscriptions: ${subCount}`);

  const broadcastLogs = db.prepare(`
    SELECT id, kind, recipient_count, success_count, fail_count, created_at 
    FROM broadcast_log 
    ORDER BY id DESC 
    LIMIT 5
  `).all();
  console.log('\nRecent Broadcast Logs:');
  console.table(broadcastLogs);
} catch (e) {
  console.error('alerts error:', e.message);
}

console.log('\n================ 7. ARRIVALS & BUS TRACKING ANOMALIES ================');
try {
  const totalArrivals = db.prepare(`SELECT count(*) as c FROM arrivals`).get().c;
  console.log(`Total Arrival Records: ${totalArrivals}`);

  // Check for impossible negative arrival minutes or absurd delays
  const badArrivals = db.prepare(`
    SELECT count(*) as c
    FROM arrivals
    WHERE arrival_minutes < 0 OR arrival_minutes > 2880
  `).all();
  console.log('Arrivals with negative or >48h minutes:', badArrivals);

  // Check for duplicate arrivals for same service/station
  const duplicateArrivals = db.prepare(`
    SELECT service_id, station_id, date, count(*) as c
    FROM arrivals
    GROUP BY service_id, station_id, date
    HAVING c > 1
    LIMIT 5
  `).all();
  console.log('Duplicate arrivals count sample:', duplicateArrivals);
} catch (e) {
  console.error('arrivals error:', e.message);
}

console.log('\n================ 8. LIVE DISPATCHES & CONDUCTORS ================');
try {
  const totalDispatches = db.prepare(`SELECT count(*) as c FROM live_dispatches`).get().c;
  console.log(`Total Live Dispatches: ${totalDispatches}`);

  const badPhones = db.prepare(`
    SELECT id, plate, conductor_mobile, route_name
    FROM live_dispatches
    WHERE length(trim(conductor_mobile)) != 10 OR conductor_mobile NOT GLOB '[6-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'
    LIMIT 10
  `).all();
  console.log('Dispatches with non-standard Indian mobile numbers:', badPhones.length, badPhones);
} catch (e) {
  console.error('live_dispatches error:', e.message);
}

console.log('\n================ 9. PNR LOOKUPS ================');
try {
  const totalPnr = db.prepare(`SELECT count(*) as c FROM pnr_lookups`).get().c;
  const statusDist = db.prepare(`
    SELECT status, count(*) as count
    FROM pnr_lookups
    GROUP BY status
    ORDER BY count DESC
  `).all();
  console.log(`Total PNR Lookups: ${totalPnr}`);
  console.table(statusDist);
} catch (e) {
  console.error('pnr error:', e.message);
}

db.close();
console.log('\nAnalysis completed.');
