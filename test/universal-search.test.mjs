import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUniversalQuery, normalisePlate, formatPlateInput } from '../web/js/ui.js';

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

test('scorePlateMatch accurately matches fuzzy, partial series, and typo plate queries', async () => {
  const { scorePlateMatch } = await import('../server/proxy.mjs');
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
