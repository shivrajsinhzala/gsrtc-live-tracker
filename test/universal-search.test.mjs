import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseUniversalQuery, normalisePlate, formatPlateInput, normalisePnr } from '../web/js/ui.js';

/**
 * scorePlateMatch (and the parsePlateComponents helper it calls) live in server/proxy.mjs, but
 * that file must never be `import`-ed for a value — its top level unconditionally starts a real
 * HTTP server, opens the database and arms the housekeeping/tracker timers as a side effect
 * (see server/proxy.mjs's own `server.listen(...)` at module scope). A previous version of this
 * test did exactly that via a dynamic import, which left a live listener on the port with
 * nothing to close it — `npm test` would pass every assertion and then hang forever, since an
 * open TCP listener keeps Node's event loop alive. scripts/test-banner.mjs hit the same problem
 * earlier and solved it by lifting the needed functions out of the source text instead; this
 * follows that same pattern rather than reintroducing the import.
 */
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const proxySource = fs.readFileSync(path.join(ROOT, 'server', 'proxy.mjs'), 'utf8');
const scoreStart = proxySource.indexOf('export function parsePlateComponents');
const scoreEnd = proxySource.indexOf('async function fleet(date)');
assert.ok(scoreStart > -1 && scoreEnd > scoreStart,
  'parsePlateComponents/scorePlateMatch are no longer where this test looks');
const { scorePlateMatch } = new Function(
  `${proxySource.slice(scoreStart, scoreEnd).replaceAll('export function', 'function')}
  return { scorePlateMatch };`,
)();

test('parseUniversalQuery identifies plate formats and normalizes them', () => {
  const p1 = parseUniversalQuery('GJ-18-ZT-2996');
  assert.equal(p1?.type, 'plate');
  assert.equal(p1?.plate, 'GJ-18-ZT-2996');

  const p2 = parseUniversalQuery('GJ18ZT2996');
  assert.equal(p2?.type, 'plate');
  assert.equal(p2?.plate, 'GJ-18-ZT-2996');

  const p3 = parseUniversalQuery('GJ-18-Z-4077');
  assert.equal(p3?.type, 'plate');
  assert.equal(p3?.plate, 'GJ-18-Z-4077');

  const p4 = parseUniversalQuery('7837');
  assert.equal(p4?.type, 'plate');
  assert.equal(p4?.plate, '7837');

  const p5 = parseUniversalQuery('1028');
  assert.equal(p5?.type, 'plate');
  assert.equal(p5?.plate, '1028');

  const p6 = parseUniversalQuery('18ZT1255');
  assert.equal(p6?.type, 'plate');
  assert.equal(p6?.plate, 'GJ-18-ZT-1255');
});

test('parseUniversalQuery identifies PNR booking numbers', () => {
  const pnr1 = parseUniversalQuery('G231250242');
  assert.equal(pnr1?.type, 'pnr');
  assert.equal(pnr1?.pnr, 'G231250242');

  const pnr2 = parseUniversalQuery('G12006883');
  assert.equal(pnr2?.type, 'pnr');
  assert.equal(pnr2?.pnr, 'G12006883');

  // Long string of numbers without G automatically prepends G
  const pnr3 = parseUniversalQuery('231250242');
  assert.equal(pnr3?.type, 'pnr');
  assert.equal(pnr3?.pnr, 'G231250242');

  const pnr4 = parseUniversalQuery('233993561');
  assert.equal(pnr4?.type, 'pnr');
  assert.equal(pnr4?.pnr, 'G233993561');

  // Prefix with GJ out of vehicle plate habit normalises to G
  const pnr5 = parseUniversalQuery('GJ233931857');
  assert.equal(pnr5?.type, 'pnr');
  assert.equal(pnr5?.pnr, 'G233931857');
});

test('normalisePnr ensures leading G for long strings of numbers', () => {
  assert.equal(normalisePnr('231947929'), 'G231947929');
  assert.equal(normalisePnr('234049994'), 'G234049994');
  assert.equal(normalisePnr('G231947929'), 'G231947929');
  assert.equal(normalisePnr('g231947929'), 'G231947929');
  assert.equal(normalisePnr('12006883'), 'G12006883');
  assert.equal(normalisePnr('1234567890'), 'G1234567890');
  assert.equal(normalisePnr('GJ233931857'), 'G233931857');
  assert.equal(normalisePnr(' 234049994 '), 'G234049994');
});

test('parseUniversalQuery extracts plates and PNRs from shared SMS tickets', () => {
  const sms1 = parseUniversalQuery('GSRTC Ticket Bus No: GJ-18-ZT-0084 Seat 12');
  assert.equal(sms1?.type, 'plate');
  assert.equal(sms1?.plate, 'GJ-18-ZT-0084');

  const sms2 = parseUniversalQuery('Your GSRTC booking is confirmed. PNR: G230921083. Safe journey!');
  assert.equal(sms2?.type, 'pnr');
  assert.equal(sms2?.pnr, 'G230921083');

  const sms3 = parseUniversalQuery('Trip from Ahmedabad to Rajkot, Bus: GJ18ZT1255');
  assert.equal(sms3?.type, 'plate');
  assert.equal(sms3?.plate, 'GJ-18-ZT-1255');
});

test('normalisePlate converts raw strings to standard plate formats', () => {
  assert.equal(normalisePlate('GJ18ZT1255'), 'GJ-18-ZT-1255');
  assert.equal(normalisePlate('gj18zt1255'), 'GJ-18-ZT-1255');
  assert.equal(normalisePlate('18zt1255'), 'GJ-18-ZT-1255');
  assert.equal(normalisePlate('GJ18Z4077'), 'GJ-18-Z-4077');
  assert.equal(normalisePlate('GJ1Z1234'), 'GJ-01-Z-1234');
  assert.equal(normalisePlate('1255'), '1255');
  assert.equal(normalisePlate('4065'), '4065');
});

test('formatPlateInput auto-populates dashes and prefixes without mangling pure digits', () => {
  assert.equal(formatPlateInput('gj'), 'GJ-');
  assert.equal(formatPlateInput('gj18'), 'GJ-18-');
  assert.equal(formatPlateInput('gj18zt'), 'GJ-18-ZT-');
  assert.equal(formatPlateInput('gj18zt1255'), 'GJ-18-ZT-1255');
  assert.equal(formatPlateInput('1255'), '1255');
  assert.equal(formatPlateInput('4065'), '4065');
  assert.equal(formatPlateInput('18zt1255'), 'GJ-18-ZT-1255');
});

test('scorePlateMatch accurately matches fuzzy, partial series, and typo plate queries', () => {
  assert.ok(scorePlateMatch('GJ-18-ZT-1028', 'GJ-18-Z-1028') > 800);
  assert.ok(scorePlateMatch('GJ-18-ZT-1028', 'GJ18Z1028') > 800);
  assert.ok(scorePlateMatch('GJ-18-ZT-1028', '18-1028') > 700);
  assert.ok(scorePlateMatch('GJ-18-ZT-1028', '1028') >= 500);
  assert.equal(scorePlateMatch('GJ-01-Z-1028', 'GJ-18-Z-1028'), 0); // wrong RTO
});

test('parseUniversalQuery identifies English route queries', () => {
  const r1 = parseUniversalQuery('Morbi to Rajkot');
  assert.equal(r1?.type, 'route');
  assert.equal(r1?.from, 'Morbi');
  assert.equal(r1?.to, 'Rajkot');

  const r2 = parseUniversalQuery('jasoda chokdi to gandhinagar');
  assert.equal(r2?.type, 'route');
  assert.equal(r2?.from, 'jasoda chokdi');
  assert.equal(r2?.to, 'gandhinagar');

  const r3 = parseUniversalQuery('Shivrajpur to kawant');
  assert.equal(r3?.type, 'route');
  assert.equal(r3?.from, 'Shivrajpur');
  assert.equal(r3?.to, 'kawant');

  const r4 = parseUniversalQuery('Ahmedabad -> Surat');
  assert.equal(r4?.type, 'route');
  assert.equal(r4?.from, 'Ahmedabad');
  assert.equal(r4?.to, 'Surat');

  const r5 = parseUniversalQuery('Morbi - Halvad');
  assert.equal(r5?.type, 'route');
  assert.equal(r5?.from, 'Morbi');
  assert.equal(r5?.to, 'Halvad');
});

test('parseUniversalQuery identifies Gujarati route queries', () => {
  const r1 = parseUniversalQuery('મોરબી થી રાજકોટ');
  assert.equal(r1?.type, 'route');
  assert.equal(r1?.from, 'મોરબી');
  assert.equal(r1?.to, 'રાજકોટ');

  const r2 = parseUniversalQuery('ગોંડલ છોટાઉદેપુર');
  assert.equal(r2?.type, 'route');
  assert.equal(r2?.from, 'ગોંડલ');
  assert.equal(r2?.to, 'છોટાઉદેપુર');
});

test('parseUniversalQuery identifies single stations', () => {
  const s1 = parseUniversalQuery('Morbi');
  assert.equal(s1?.type, 'station');
  assert.equal(s1?.station, 'Morbi');

  const s2 = parseUniversalQuery('Rajkot');
  assert.equal(s2?.type, 'station');
  assert.equal(s2?.station, 'Rajkot');
});

/*
 * A bare number is a bus number being typed, never a station.
 *
 * Reported from the live app: typing "12" and pressing Enter threw the rider off Home onto the
 * Routes screen with "No station found matching 12". The plate shapes only matched 3-4 digits
 * and the PNR shape only 10-14, so everything either side fell through to the station default
 * — two silent gaps, 1-2 digits and 5-9, both reachable by anyone typing a plate slowly.
 */
test('parseUniversalQuery treats bare digits as a plate, never a station', () => {
  for (const q of ['1', '9', '12', '123', '1234', '12345', '123456', '1234567']) {
    assert.equal(parseUniversalQuery(q)?.type, 'plate', `${q} should be a plate`);
  }
  // The PNR band is longer (8+ digits) and must keep winning over the plate fallback, auto-prepending G
  assert.equal(parseUniversalQuery('12345678')?.type, 'pnr');
  assert.equal(parseUniversalQuery('12345678')?.pnr, 'G12345678');
  assert.equal(parseUniversalQuery('1234567890')?.type, 'pnr');
  assert.equal(parseUniversalQuery('1234567890')?.pnr, 'G1234567890');
  assert.equal(parseUniversalQuery('G12006883')?.type, 'pnr');
  assert.equal(parseUniversalQuery('G12006883')?.pnr, 'G12006883');
  // Names are still stations, and two names are still a route.
  assert.equal(parseUniversalQuery('Morbi')?.type, 'station');
  assert.equal(parseUniversalQuery('Morbi to Rajkot')?.type, 'route');
});
