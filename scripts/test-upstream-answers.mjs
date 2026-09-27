/**
 * Telling "nothing to show" apart from "the operator is broken".
 *
 * The operator answers a plain capitalised sentence rather than JSON when it has nothing to
 * return, and unwrap() has to recognise that as an empty result. Get it wrong in one direction
 * and riders are told the service is down when it simply has no buses on their route — that
 * happened 1,215 times in a single day. Get it wrong in the other and a real fault, including
 * the credential rotation this whole app depends on noticing, is swallowed as "no results" and
 * nothing ever says so.
 *
 * So both directions are pinned here, and the loud list matters more than the quiet one.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { _internals, UpstreamError } from '../server/upstream.mjs';

const { unwrap } = _internals;
const asmx = (body) => `<?xml version="1.0" encoding="utf-8"?><string xmlns="http://tempuri.org/">${body}</string>`;

test('the operator\'s ways of saying "nothing here" are empty results, not faults', () => {
  const quiet = [
    'NO DATA FOUND',
    'NO BUS AVAILABLE',
    'NO DATA AVAILABLE',
    // The one that was missed for a fortnight — the operator's own misspelling of STATIONS.
    // Riders outside Gujarat got "the bus operator's service is not responding" on the Nearby
    // screen because the noun was not in a hardcoded list.
    'NO NEARBY STAIONS AVAILABLE',
    'NO NEARBY STATIONS AVAILABLE',
    'NO RECORDS EXIST',
    'NO RESULT FOUND',
    'NO DATA',
    'NO BUSES',
    'no data found.',
  ];
  for (const body of quiet) {
    assert.deepEqual(unwrap(asmx(body), 'GetNearByDepotList_V1'), [],
      `"${body}" should be an empty list`);
  }
});

test('a real fault stays loud — especially the one credential rotation arrives as', () => {
  // If this is ever swallowed, the credentials can rotate and the app will report itself
  // healthy while answering nothing. It is the single most important case in this file.
  assert.throws(
    () => unwrap(asmx('INVALID AUTHENTICATION.'), 'GetStationList_V1'),
    (e) => e instanceof UpstreamError && e.status === 502,
    'INVALID AUTHENTICATION must not be treated as an empty result',
  );

  const loud = [
    'Server Error in Application. Runtime Error. No data available in this context.',
    'Object reference not set to an instance of an object',
    'Login failed for user',
    'NOTHING',
    'NO',
  ];
  for (const body of loud) {
    assert.throws(() => unwrap(asmx(body), 'GetStationList_V1'), UpstreamError,
      `"${body.slice(0, 40)}" must not be mistaken for an empty result`);
  }
});

test('INVALID AUTHENTICATION means "not running" only for the vehicle method', () => {
  // Verified live: a running plate answered with a position in the same second two idle plates
  // got this string on the same credentials. It is a 404 for that one method and a fault
  // everywhere else — a genuinely rejected token would fail every method at once.
  assert.throws(
    () => unwrap(asmx('INVALID AUTHENTICATION.'), 'GetVehicleCurrentStatus_V1'),
    (e) => e instanceof UpstreamError && e.status === 404 && e.answered === true,
  );
});

test('real payloads still parse, envelope or not', () => {
  assert.deepEqual(unwrap(asmx('[{"StationId":"1673"}]'), 'GetNearByDepotList_V1'),
    [{ StationId: '1673' }]);
  assert.deepEqual(unwrap('[{"a":1}]', 'GetStationList_V1'), [{ a: 1 }]);
  assert.deepEqual(unwrap(asmx(''), 'GetStationList_V1'), []);
});

test('formatTripAsVehicleStatus transforms route stop waypoints into live vehicle status row', async () => {
  const { formatTripAsVehicleStatus } = await import('../server/upstream.mjs');
  const details = [
    { LocationName: 'Veraval', LocationNameGuj: 'વેરાવળ', CurrentLat: '22.261955', CurrentLong: '70.799983', LastLocationCovered: 'Virpur (Gondal)', ETA: '10:20:51 AM' },
    { LocationName: 'Virpur (Gondal)', LocationNameGuj: 'વીરપુર (ગોંડલ)' },
    { LocationName: 'Gondal', LocationNameGuj: 'ગોંડલ' },
    { LocationName: 'Bhuj', LocationNameGuj: 'ભુજ' },
  ];
  const res = formatTripAsVehicleStatus('GJ-18-ZT-2628', details, { tripId: '129191857', start: '2:45 PM' });
  assert.equal(res.length, 1);
  const row = res[0];
  assert.equal(row.VehicleNo, 'GJ-18-ZT-2628');
  assert.equal(row.Status, 'Running');
  assert.equal(row.Latitude, '22.261955');
  assert.equal(row.Longitude, '70.799983');
  assert.equal(row.LastBusStation, 'Virpur (Gondal)');
  assert.equal(row.NextLocation, 'Gondal');
  assert.equal(row.RouteName, 'Veraval to Bhuj');
  assert.equal(row.TripId, '129191857');
  assert.equal(row.DepartureDateTime, '2:45 PM');
});

test('plate-registry indexes and resolves bus plates to active trips', async () => {
  const { registerPlateTrip, registerBuses, getPlateTrip, resolveTripForPlate } = await import('../server/plate-registry.mjs');
  registerPlateTrip('GJ-18-ZT-9999', { tripId: '987654321', start: '08:00 AM', route: 'Morbi to Rajkot' });
  const entry = getPlateTrip('GJ-18-ZT-9999');
  assert.ok(entry);
  assert.equal(entry.tripId, '987654321');
  assert.equal(entry.route, 'Morbi to Rajkot');

  // Test bulk registration from timetable buses
  registerBuses([
    { BusNo: 'GJ-18-Z-1234', TripId: '11223344', ArrivalTimeAtBoarding: '10:00 AM', RouteName: 'Ahmedabad to Surat' },
  ]);
  const resolved = resolveTripForPlate('GJ-18-Z-1234');
  assert.ok(resolved);
  assert.equal(resolved.tripId, '11223344');

  // Test short 4-digit bus number suffix resolution (e.g. "1234" -> "GJ-18-Z-1234")
  const resolvedShort = resolveTripForPlate('1234');
  assert.ok(resolvedShort);
  assert.equal(resolvedShort.tripId, '11223344');
});
