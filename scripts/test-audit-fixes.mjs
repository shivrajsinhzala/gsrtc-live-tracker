/**
 * Regression tests for the bugs found in the 2026-09-29 audit (code review + production data).
 *
 *   node --test scripts/test-audit-fixes.mjs
 *
 * Each block names the failure it pins. Database tests run against a throwaway file.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DB_FILE = path.join(os.tmpdir(), `st-audit-test-${Date.now()}.db`);
process.env.DB_FILE = DB_FILE;
process.env.IP_HASH_SALT = 'test-salt';
process.env.ADMIN_PASSWORD = 'dashboard-pass';
process.env.BRIDGE_SECRET = 'bridge-secret-long-random';

const { createAuthBreaker } = await import('../server/auth-breaker.mjs');
const db = await import('../server/db.mjs');
db.open();
const raw = new DatabaseSync(DB_FILE);

after(() => {
  try { raw.close(); } catch {}
  for (const f of [DB_FILE, `${DB_FILE}-wal`, `${DB_FILE}-shm`]) fs.rmSync(f, { force: true });
});

/* ---------------------------------------------------------------- auth circuit breaker */
// 22,400 calls carrying a rejected token went to the operator in one morning.
test('breaker refuses a rejected token for the cooldown, then lets one probe through', () => {
  let t = 1_000;
  const b = createAuthBreaker({ cooldownMs: 30_000, now: () => t });
  assert.equal(b.shouldBlock('tok'), false, 'closed before any 401');
  b.recordRejected('tok');
  assert.equal(b.shouldBlock('tok'), true);
  t += 29_000;
  assert.equal(b.shouldBlock('tok'), true, 'still inside the cooldown');
  t += 2_000;
  assert.equal(b.shouldBlock('tok'), false, 'first caller after the cooldown is the probe');
  assert.equal(b.shouldBlock('tok'), true, 'everyone else keeps waiting while the probe is in flight');
});

test('a fresh token closes the breaker immediately', () => {
  const b = createAuthBreaker({ cooldownMs: 30_000, now: () => 5 });
  b.recordRejected('old');
  assert.equal(b.shouldBlock('new'), false);
});

test('an accepted token resets the breaker', () => {
  let t = 0;
  const b = createAuthBreaker({ cooldownMs: 30_000, now: () => t });
  b.recordRejected('tok');
  t += 31_000;
  assert.equal(b.shouldBlock('tok'), false);
  b.recordAccepted('tok');
  assert.equal(b.shouldBlock('tok'), false);
  assert.equal(b.status().open, false);
});


/* ---------------------------------------------------------------- rejection streak (fingerprint block) */
// 2026-09-29: the phone kept pushing fresh tokens for ~7 h and the operator 401'd every one.
test('the breaker counts distinct rejected tokens and clears only on a real acceptance', () => {
  let t = 0;
  const b = createAuthBreaker({ cooldownMs: 30_000, now: () => t });
  for (const tok of ['a', 'b', 'c']) { b.recordRejected(tok); t += 180_000; }
  b.recordRejected('c');                       // same token again is still one token
  const st = b.status();
  assert.equal(st.rejectedTokens, 3);
  assert.ok(st.rejectedForMs >= 360_000);
  b.recordAccepted('c');
  assert.equal(b.status().rejectedTokens, 0);
});

/* ---------------------------------------------------------------- arrivals */
// One 07:08 arrival at Dehgam was stored eight times, once per boarding-station schedule.
test('the same physical arrival is stored once whatever sched_min it arrives with', () => {
  const base = { plate: 'GJ-18-ZT-9001', route: 'A to B', stopName: 'Dehgam', serviceDay: '2026-09-07', arrivedMin: 428 };
  assert.equal(db.arrivals.record({ ...base, schedMin: 467 }), true);
  assert.equal(db.arrivals.record({ ...base, schedMin: 468 }), false);
  assert.equal(db.arrivals.record({ ...base, schedMin: 560 }), false);
  const n = raw.prepare('SELECT COUNT(*) c FROM arrivals WHERE plate = ?').get(base.plate).c;
  assert.equal(n, 1);
});

test('a bus passing the same stop at a different time the same day is still recorded', () => {
  const base = { plate: 'GJ-18-ZT-9002', route: 'A to B', stopName: 'Tankara', serviceDay: '2026-09-07' };
  assert.equal(db.arrivals.record({ ...base, arrivedMin: 400, schedMin: 400 }), true);
  assert.equal(db.arrivals.record({ ...base, arrivedMin: 700, schedMin: 700 }), true);
});

/* ---------------------------------------------------------------- active_plate_trips */
// The depot list has no route/status/date; it used to overwrite a timetable row with ''.
test('a sparse upsert for the same trip keeps route, status and date', () => {
  db.activePlateTrips.upsert({ plate: 'GJ18ZT7001', tripId: '55', start: '9:00 AM', route: 'Rajkot to Morbi', status: 'Running', date: '2026-09-29' });
  db.activePlateTrips.upsert({ plate: 'GJ18ZT7001', tripId: '55', start: '', route: '', status: '', date: '' });
  const row = db.activePlateTrips.getLatest('GJ18ZT7001');
  assert.equal(row.route, 'Rajkot to Morbi');
  assert.equal(row.status, 'Running');
  assert.equal(row.date, '2026-09-29');
  assert.equal(row.start, '9:00 AM');
});

test('a different trip does not inherit the previous trip\'s route', () => {
  db.activePlateTrips.upsert({ plate: 'GJ18ZT7002', tripId: '1', route: 'Old route', status: 'Running', date: '2026-09-29' });
  db.activePlateTrips.upsert({ plate: 'GJ18ZT7002', tripId: '2', route: '', status: '', date: '' });
  assert.equal(db.activePlateTrips.getLatest('GJ18ZT7002').route, '');
});

/* ---------------------------------------------------------------- station search */
// Searching "vadodara" returned a gazetteer pseudo-station first; searches from it never find buses.
test('operator stations outrank gazetteer-only ones, and orphan aliases are dropped', () => {
  const ins = raw.prepare('INSERT INTO stations (id, name, name_gu, seen_at, lat, lng, source) VALUES (?, ?, ?, ?, ?, ?, ?)');
  ins.run('15004', 'Vadodara', 'વડોદરા', Date.now(), 22.3, 73.2, 'gazetteer');
  ins.run('502', 'Vadodara Central', 'વડોદરા સેન્ટ્રલ', Date.now(), 22.31, 73.18, 'operator');
  ins.run('4944', 'Vadodara Dodiya', 'વડોદરા ડોડીયા', Date.now(), null, null, 'operator');
  raw.prepare('INSERT INTO station_aliases (name, name_gu, station_id, city_name) VALUES (?, ?, ?, ?)')
    .run('Vadodara Ghost Circle', '', '99999', 'Vadodara');

  // The API layer keeps the first occurrence of each station id, so order is judged the same way.
  const ids = [...new Set(db.stations.search('vadodara', 10).map((r) => r.id))];
  assert.deepEqual(ids.slice(0, 3), ['502', '4944', '15004'], 'operator+coords, operator, then gazetteer');
  // Among equally good matches the hub (many aliases) leads over a same-named village stop.
  raw.prepare('INSERT OR REPLACE INTO stations (id, name, name_gu, seen_at, lat, lng, source) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('5349', 'Vadodara(Dehgam)', '', Date.now(), 22.31, 73.18, 'operator');
  const ids2 = [...new Set(db.stations.search('vadodara', 10).map((r) => r.id))];
  assert.ok(ids2.indexOf('502') < ids2.indexOf('5349'), 'Vadodara Central (hub) before Vadodara(Dehgam)');
  assert.ok(!ids.includes('99999'), 'alias for a missing station must not be offered');
});

/* ---------------------------------------------------------------- migrations */
test('boot repairs are recorded once in state', () => {
  for (const key of ['migr.arrivals_dedupe_v1', 'migr.pnr_mobile_purge_v1', 'migr.orphan_aliases_v1']) {
    assert.ok(raw.prepare('SELECT 1 FROM state WHERE key = ?').get(key), `${key} should be marked done`);
  }
});

/* ---------------------------------------------------------------- uptime snapshot */
test('one good probe in an outage does not turn the status dot green', async () => {
  const uptime = await import('../server/uptime.mjs');
  for (const m of ['GetVehicleCurrentStatus_V1', 'GetServiceDetailsByTripCode', 'Page_GetSourceDestinationWiseBusList_V1', 'GetStationList_V1']) {
    for (let i = 0; i < 8; i += 1) uptime.record(m, false, 100, 'HTTP 401');
    uptime.record(m, true, 100);
  }
  assert.ok(['degraded', 'down'].includes(uptime.snapshot().overall), 'a single success is a blip, not a recovery');
  for (const m of ['GetVehicleCurrentStatus_V1', 'GetServiceDetailsByTripCode', 'Page_GetSourceDestinationWiseBusList_V1', 'GetStationList_V1']) {
    uptime.record(m, true, 100);
  }
  assert.ok(['recovering', 'ok'].includes(uptime.snapshot().overall), 'two consecutive successes is a recovery');
});

/* ---------------------------------------------------------------- client autocomplete + reporter */
function fakeInput(value = '') {
  const handlers = {};
  return {
    dataset: {}, value, handlers,
    addEventListener(type, fn) { (handlers[type] ||= []).push(fn); },
    setAttribute() {}, removeAttribute() {}, closest: () => null,
    fire(type) { (handlers[type] || []).forEach((fn) => fn({})); },
  };
}

// Re-focusing a field that already held a picked station used to wipe its id.
test('refocusing an input with a picked station keeps dataset.val', async () => {
  globalThis.requestAnimationFrame = () => 0;
  const { autocomplete } = await import('../web/js/ui.js');
  const input = fakeInput('Rajkot');
  input.dataset.val = '470';
  const pop = { innerHTML: '', children: [], setAttribute() {}, id: 'p' };
  autocomplete(input, pop, { fetcher: async () => [], render: () => '', onPick() {}, delay: 0 });
  input.fire('focus');
  assert.equal(input.dataset.val, '470');
  input.fire('input');                     // a real edit still invalidates the pick
  assert.equal(input.dataset.val, '');
});

/* ---------------------------------------------------------------- legacy station ids */
// `/?from=15004&to=505` links are indexed and saved on devices; 15004 is a gazetteer row.
test('a gazetteer station id is translated to the operator station that is that place', () => {
  const ins = raw.prepare('INSERT OR REPLACE INTO stations (id, name, name_gu, seen_at, lat, lng, source) VALUES (?, ?, ?, ?, ?, ?, ?)');
  ins.run('15004', 'Vadodara', '', Date.now(), 22.29941, 73.20812, 'gazetteer');
  ins.run('502', 'Baroda', '', Date.now(), 22.31325, 73.18196, 'operator');            // main station, many aliases
  ins.run('9001', 'Vadodara Village Stop', '', Date.now(), 22.2996, 73.2082, 'operator'); // nearer, but no aliases
  ins.run('9002', 'Far Away', '', Date.now(), 24.5, 72.0, 'operator');
  const alias = raw.prepare('INSERT INTO station_aliases (name, name_gu, station_id, city_name) VALUES (?, ?, ?, ?)');
  for (const n of ['Baroda Central', 'Baroda Fatehganj', 'Baroda Chakli Circle']) alias.run(`x ${n}`, '', '502', 'Vadodara');
  assert.equal(db.stations.operatorIdFor('15004'), '502');
  assert.equal(db.stations.operatorIdFor('502'), '502', 'operator ids are untouched');
  assert.equal(db.stations.operatorIdFor('424242'), '424242', 'unknown ids are untouched');
  assert.equal(db.stations.operatorIdFor(''), '');
});

/* ---------------------------------------------------------------- bridge secret */
test('the bridge secret is accepted next to the dashboard password, wrong ones are not', async () => {
  const admin = await import('../server/admin.mjs');
  assert.equal(admin.checkBridgeSecret('bridge-secret-long-random'), true);
  assert.equal(admin.checkBridgeSecret('dashboard-pass'), true, 'migration window: old value still works');
  assert.equal(admin.checkBridgeSecret('nope'), false);
  assert.equal(admin.checkBridgeSecret(undefined), false);
  assert.equal(admin.checkPassword('bridge-secret-long-random'), false, 'the bridge secret never opens the dashboard');
});

/* ---------------------------------------------------------------- position trust */
// A stale/fallback position must never be presentable as live.
test('positionMeta: only a recently confirmed position is fresh', async () => {
  const { positionMeta, POSITION_STALE_MS } = await import('../server/position-meta.mjs');
  const now = 1_000_000;
  assert.equal(positionMeta(now - 5_000, 'live', false, now).stale, false);
  assert.equal(positionMeta(now - POSITION_STALE_MS - 1, 'live', false, now).stale, true, 'old is stale whatever served it');
  assert.equal(positionMeta(now - 1_000, 'cache', true, now).stale, true, 'the server says it served past-TTL data');
  const fb = positionMeta(null, 'fallback', false, now);
  assert.equal(fb.asOf, null);
  assert.equal(fb.stale, true, 'no confirmed fix at all (dispatch record, depot guess, station) is never live');
});

/* ---------------------------------------------------------------- live-positions health */
test('a dispatch fallback does not count as a successful live position', async () => {
  const uptime = await import('../server/uptime.mjs');
  const before = uptime.snapshot().services.find((x) => x.id === 'GetVehicleCurrentStatus_V1')?.beats.length || 0;
  const { gsrtc } = await import('../server/upstream.mjs');
  // No trip id and no known plate: nothing to resolve, so this walks straight to the fallbacks.
  await gsrtc.vehicleStatus('GJ-01-AA-0001', '2026-09-29').catch(() => {});
  const after = uptime.snapshot().services.find((x) => x.id === 'GetVehicleCurrentStatus_V1')?.beats.length || 0;
  assert.equal(after, before, 'the fallback path must not add a success');
});

/* ---------------------------------------------------------------- position reconciliation */
// Found 2026-10-01 against live traffic: gsrtc.vehicleStatus's dispatch/depot fallbacks return
// successfully (not a throw), so a fresh, successful fetch still produced a row with no real GPS
// fix, and it was stamped meta.source:'live', stale:false anyway.
test('reconcilePositionMeta downgrades a fresh fetch that has no real GPS fix', async () => {
  const { positionMeta, reconcilePositionMeta } = await import('../server/position-meta.mjs');
  const freshLive = positionMeta(Date.now(), 'live', false);

  const dispatchRow = { VehicleNo: 'GJ-18-ZT-2820', Status: 'Running (Dispatch Tracked)', isDispatchFallback: true, gpsPaused: true };
  const r1 = reconcilePositionMeta(freshLive, dispatchRow);
  assert.equal(r1.stale, true);
  assert.equal(r1.source, 'fallback');

  const scheduledRow = { VehicleNo: 'GJ-01-AA-0001', Status: 'Scheduled', Latitude: '', Longitude: '' };
  assert.equal(reconcilePositionMeta(freshLive, scheduledRow).stale, true);

  // A real GPS fix (the common case) must be left alone.
  const runningRow = { VehicleNo: 'GJ-01-AA-0002', Status: 'Running', Latitude: '22.3', Longitude: '70.8' };
  const r3 = reconcilePositionMeta(freshLive, runningRow);
  assert.equal(r3.stale, false);
  assert.equal(r3.source, 'live');

  // gpsPaused with a real (stale/idle) position still downgrades, but keeps its own source rather
  // than being forced to 'fallback' — it does have coordinates, just not a live one.
  const idleWithFix = { VehicleNo: 'GJ-01-AA-0003', gpsPaused: true, Latitude: '22.3', Longitude: '70.8' };
  const r4 = reconcilePositionMeta(freshLive, idleWithFix);
  assert.equal(r4.stale, true);
  assert.equal(r4.source, 'live');

  // isTripFallback without live GPS must be marked as fallback and stale
  const tripFallbackRow = { VehicleNo: 'GJ-01-AA-0004', isTripFallback: true, gpsPaused: true, Latitude: '', Longitude: '' };
  const r5 = reconcilePositionMeta(freshLive, tripFallbackRow);
  assert.equal(r5.stale, true);
  assert.equal(r5.source, 'fallback');

  assert.equal(reconcilePositionMeta(freshLive, null), freshLive, 'no row: meta is untouched');
});
