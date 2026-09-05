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
