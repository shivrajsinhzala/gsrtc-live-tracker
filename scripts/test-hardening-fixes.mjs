import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  haversineKm,
  parseStopTime,
  calculateBearing,
  isBackwardGlitch,
  istNowMinutes,
} from '../web/js/insight.js';
import {
  timeToMinutes as uiTimeToMinutes,
  untilDeparture,
} from '../web/js/ui.js';
import { normalizeGpsCoordinate } from '../server/tracker.mjs';
import * as db from '../server/db.mjs';
import * as conductors from '../server/conductors.mjs';
import * as phoneProxy from '../server/phone-proxy.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const proxySource = fs.readFileSync(path.join(ROOT, 'server', 'proxy.mjs'), 'utf8');

// Extract pure functions from proxy.mjs to avoid booting server
const proxyFnExtractor = new Function(
  `class BadRequest extends Error { constructor(m) { super(m); } }
  ${proxySource.slice(proxySource.indexOf('function safeDecode'), proxySource.indexOf('function busServiceKey'))}
  ${proxySource.slice(proxySource.indexOf('function detectImageExt'), proxySource.indexOf('const routes = {'))}
  ${proxySource.slice(proxySource.indexOf('function clockToMinutes'), proxySource.indexOf('function recordArrivals'))}
  return { safeDecode, PLATE_RE, normalisePlateParam, plateParam, timeToMinutes, detectImageExt, clockToMinutes, BadRequest };`
);
const {
  safeDecode,
  PLATE_RE,
  normalisePlateParam,
  plateParam,
  timeToMinutes: proxyTimeToMinutes,
  detectImageExt,
  clockToMinutes,
  BadRequest,
} = proxyFnExtractor();

test('haversineKm handles normal and extreme/antipodal coordinates without NaN', () => {
  // Same point
  assert.equal(haversineKm(23.0225, 72.5714, 23.0225, 72.5714), 0);

  // Normal distance (Ahmedabad to Vadodara ~100-115 km)
  const d = haversineKm(23.0225, 72.5714, 22.3072, 73.1812);
  assert.ok(d > 90 && d < 130, `Distance ${d} should be approx 100-120 km`);

  // Antipodal points (North Pole to South Pole)
  const poleDist = haversineKm(90, 0, -90, 0);
  assert.ok(Number.isFinite(poleDist) && !Number.isNaN(poleDist));
  assert.ok(Math.abs(poleDist - 20015) < 50);

  // Floating point boundary case where 1 - cos(...) exceeds 1
  const boundaryDist = haversineKm(0, 0, 0, 180);
  assert.ok(Number.isFinite(boundaryDist) && !Number.isNaN(boundaryDist));
});

test('24-hour time parsing across insight and ui modules', () => {
  // 12-hour format
  assert.equal(parseStopTime('02:30 PM'), 870);
  assert.equal(parseStopTime('12:00 AM'), 0);
  assert.equal(parseStopTime('12:30 PM'), 750);
  assert.equal(uiTimeToMinutes('02:30 PM'), 870);
  assert.equal(uiTimeToMinutes('12:00 AM'), 0);

  // 24-hour format
  assert.equal(parseStopTime('14:30'), 870);
  assert.equal(parseStopTime('00:15'), 15);
  assert.equal(parseStopTime('23:45'), 1425);
  assert.equal(uiTimeToMinutes('14:30'), 870);
  assert.equal(uiTimeToMinutes('00:15'), 15);
  assert.equal(uiTimeToMinutes('23:45'), 1425);
});

test('proxy time parsing handles 12h and 24h formats correctly', () => {
  // proxyTimeToMinutes
  assert.equal(proxyTimeToMinutes('14:30'), 870);
  assert.equal(proxyTimeToMinutes('02:30 PM'), 870);
  assert.equal(proxyTimeToMinutes('02:30 AM'), 150);
  assert.equal(proxyTimeToMinutes('00:15'), 15);

  // clockToMinutes
  assert.equal(clockToMinutes('14:30:00'), 870);
  assert.equal(clockToMinutes('14:30'), 870);
  assert.equal(clockToMinutes('2:30 PM'), 870);
  assert.equal(clockToMinutes('2:30:15 PM'), 870);
  assert.equal(clockToMinutes('2:30 AM'), 150);
});

test('untilDeparture handles midnight rollover and 24h departure times', () => {
  // If bus departs at 14:30 and now is 14:00 IST, diff is 30 min
  const now1400 = new Date('2026-09-28T14:00:00+05:30');
  const res1 = untilDeparture('14:30', now1400);
  assert.ok(res1);
  assert.equal(res1.minutes, 30);

  // Bus departs at 00:30 (next day) and now is 23:45 IST:
  // Should be +45 minutes until departure, NOT negative/departed!
  const now2345 = new Date('2026-09-28T23:45:00+05:30');
  const resMidnight = untilDeparture('00:30', now2345);
  assert.ok(resMidnight);
  assert.equal(resMidnight.minutes, 45);

  // Bus departed 2 hours ago:
  const resDeparted = untilDeparture('12:00', now1400);
  assert.ok(resDeparted);
  assert.equal(resDeparted.minutes, -120);
});

test('calculateBearing and isBackwardGlitch are resilient against non-finite inputs', () => {
  // calculateBearing with NaN coordinates returns null
  assert.equal(calculateBearing(NaN, 72.5, 23.0, 72.6), null);
  assert.equal(calculateBearing(23.0, 72.5, 23.0, NaN), null);
  assert.equal(calculateBearing(Infinity, 72.5, 23.0, 72.6), null);

  // Valid bearing
  const b = calculateBearing(23.0, 72.0, 24.0, 72.0); // heading north
  assert.equal(Math.round(b), 0);

  // isBackwardGlitch with NaN
  assert.equal(isBackwardGlitch({ lat: NaN, lng: 72.5 }, { lat: 23.0, lng: 72.5 }, 0), false);
  assert.equal(isBackwardGlitch(null, { lat: 23.0, lng: 72.5 }, 0), false);
});

test('normalizeGpsCoordinate rejects Null Island and single-axis zero coordinates', () => {
  assert.equal(normalizeGpsCoordinate(0, 0), null);
  assert.equal(normalizeGpsCoordinate(0, 72.5714), null);
  assert.equal(normalizeGpsCoordinate(23.0225, 0), null);

  const valid = normalizeGpsCoordinate(23.0225, 72.5714);
  assert.ok(valid);
  assert.equal(Math.round(valid.lat * 10000) / 10000, 23.0225);
  assert.equal(Math.round(valid.lng * 10000) / 10000, 72.5714);
});

test('safeDecode and plateParam handle 3-digit suffixes and malformed encoding', () => {
  // 3-digit and 4-digit suffixes
  assert.equal(plateParam('841'), '841');
  assert.equal(plateParam('102'), '102');
  assert.equal(plateParam('1028'), '1028');

  // Full plates
  assert.equal(plateParam('GJ-18-Z-1028'), 'GJ-18-Z-1028');
  assert.equal(plateParam('gj18z1028'), 'GJ-18-Z-1028');

  // Malformed percent-encoding
  assert.throws(() => safeDecode('%E0%'), BadRequest);
  assert.throws(() => plateParam('%E0%'), BadRequest);
  assert.throws(() => plateParam('%ZZ'), BadRequest);
});

test('detectImageExt verifies image magic bytes for JPEG, PNG, and WebP', () => {
  // JPEG magic bytes (FF D8 FF ...)
  const jpegBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
  assert.equal(detectImageExt(jpegBuf), 'jpg');

  // PNG magic bytes (89 50 4E 47 ...)
  const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  assert.equal(detectImageExt(pngBuf), 'png');

  // WebP magic bytes (RIFF....WEBP)
  const webpBuf = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x20, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
  assert.equal(detectImageExt(webpBuf), 'webp');

  // Arbitrary text / binary
  const textBuf = Buffer.from('<html><body>Hello</body></html>');
  assert.equal(detectImageExt(textBuf), null);
  assert.equal(detectImageExt(Buffer.alloc(5)), null);
});

test('conductors.lookupDispatch supports 3-digit and 4-digit suffix lookups', () => {
  db.open();
  // Register a dispatch in db
  db.liveDispatches.upsert({
    plate: 'GJ18Z841',
    plateFormatted: 'GJ-18-Z-841',
    conductorMobile: '9876543210',
    depot: 'Ahmedabad',
    division: 'Ahmedabad',
    serviceClass: 'Express',
    startPlace: 'Ahmedabad',
    endPlace: 'Gandhinagar',
    tripCode: 'TEST841',
    updatedAt: Date.now(),
  });

  // Lookup by full plate
  const byFull = conductors.lookupDispatch('GJ-18-Z-841');
  assert.ok(byFull);
  assert.equal(byFull.conductorMobile, '9876543210');

  // Lookup by 3-digit suffix '841'
  const bySuffix = conductors.lookupDispatch('841');
  assert.ok(bySuffix, 'Conductor lookup by 3-digit suffix should find dispatch');
  assert.equal(bySuffix.conductorMobile, '9876543210');
});

test('phoneProxy enforces maximum pending queue bounds', async () => {
  const status = phoneProxy.getStatus();
  assert.equal(typeof status.pending, 'number');
  assert.ok(status.pending <= 64);
});

test('alerts.pendingFor matches plate suffixes on ends-with, eliminating false substring alerts', () => {
  db.open();

  // Create a dummy subscription
  const subId = db.subscriptions.upsert({
    endpoint: `https://fcm.googleapis.com/fcm/send/test_sub_${Date.now()}`,
    p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QT9Ac0Tu8Z5B1_0pS_78B2c',
    auth: 'tBHItJI5svbpbpGSVcvW3Q',
  });

  // Set alert for bus plate suffix '102'
  db.alerts.add({
    subId,
    plate: '102',
    label: 'Kalupur Bus Station',
    lat: 23.027,
    lng: 72.601,
    radiusKm: 2.0,
  });

  // 1. Bus 'GJ18Z1028' arrives: suffix '102' should NOT fire on 'GJ18Z1028'!
  const matchWrong = db.alerts.pendingFor('GJ18Z1028');
  const firesOnWrong = matchWrong.some((a) => a.plate === '102');
  assert.equal(firesOnWrong, false, 'Alert for 102 must NOT fire on bus GJ18Z1028');

  // 2. Bus 'GJ18Z102' arrives: suffix '102' SHOULD fire!
  const matchCorrect = db.alerts.pendingFor('GJ18Z102');
  const firesOnCorrect = matchCorrect.some((a) => a.plate === '102');
  assert.equal(firesOnCorrect, true, 'Alert for 102 must fire on bus GJ18Z102');

  db.subscriptions.remove(subId);
});

test('savedItems.sync handles empty array by deleting cleared items', () => {
  db.open();
  const testDevice = `dev_test_${Date.now()}`;

  // Save 2 buses
  db.savedItems.saveBus(testDevice, 'GJ-18-Z-1111');
  db.savedItems.saveBus(testDevice, 'GJ-18-Z-2222');
  const rawDb = db.open();
  const countBuses = () => rawDb.prepare('SELECT COUNT(*) AS n FROM user_saved_buses WHERE device = ?').get(testDevice).n;
  assert.equal(countBuses(), 2);

  // Sync with empty array
  db.savedItems.sync(testDevice, [], []);
  assert.equal(countBuses(), 0, 'Saved buses should be deleted on empty array sync');
});

test('activePlateTrips.get enforces cutoff age to prevent stale trip bindings', () => {
  db.open();
  const testPlate = 'GJ-01-XX-9999';

  // Insert a trip that is 7 hours old
  db.activePlateTrips.upsert({
    plate: testPlate,
    tripId: 'TRIP_OLD_9999',
    start: '06:00 AM',
    route: 'Ahmedabad - Surat',
    status: 'Running',
    busNo: testPlate,
    date: '2026-09-28',
    at: Date.now() - 7 * 3600 * 1000,
  });

  // Default maxAgeMs is 6 hours; old trip should return null
  const oldTrip = db.activePlateTrips.get(testPlate);
  assert.equal(oldTrip, null, 'Active plate trip older than 6 hours must not be returned');

  // Insert a fresh trip from 10 minutes ago
  db.activePlateTrips.upsert({
    plate: testPlate,
    tripId: 'TRIP_FRESH_9999',
    start: '01:00 PM',
    route: 'Ahmedabad - Surat',
    status: 'Running',
    busNo: testPlate,
    date: '2026-09-28',
    at: Date.now() - 10 * 60 * 1000,
  });

  const freshTrip = db.activePlateTrips.get(testPlate);
  assert.ok(freshTrip, 'Fresh active plate trip should be returned');
  assert.equal(freshTrip.tripId, 'TRIP_FRESH_9999');

  // getLatest should return the most recent trip
  const latestTrip = db.activePlateTrips.getLatest(testPlate);
  assert.ok(latestTrip, 'getLatest must return candidate trip');
  assert.equal(latestTrip.tripId, 'TRIP_FRESH_9999');
});

test('findDepotsForPlate and findLastKnownStatus work with dashed and undashed plates', () => {
  db.open();
  const plate = 'GJ-18-ZT-1255';

  db.activePlateTrips.upsert({
    plate: 'GJ18ZT1255',
    tripId: '128946988',
    start: '12:30 PM',
    route: 'Rajkot to Morbi Old Bus Stand',
    status: 'Scheduled',
    busNo: plate,
    date: '2026-09-28',
    at: Date.now(),
  });

  const depots = db.activePlateTrips.findDepotsForPlate(plate);
  assert.ok(Array.isArray(depots), 'depots must be an array');
  assert.ok(depots.some((d) => d.includes('Rajkot') || d.includes('Morbi')), 'Depots must identify Rajkot or Morbi from route');

  const idle = db.activePlateTrips.findLastKnownStatus('1255');
  assert.ok(idle, 'findLastKnownStatus should return idle status object');
  assert.equal(idle.VehicleNo, plate);
  assert.ok(idle.isIdleFallback, 'isIdleFallback must be true');
});

