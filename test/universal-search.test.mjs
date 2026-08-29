import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUniversalQuery } from '../web/js/ui.js';

test('parseUniversalQuery identifies plate formats', () => {
  assert.equal(parseUniversalQuery('GJ-18-ZT-2996')?.type, 'plate');
  assert.equal(parseUniversalQuery('GJ18ZT2996')?.type, 'plate');
  assert.equal(parseUniversalQuery('GJ-18-Z-4077')?.type, 'plate');
  assert.equal(parseUniversalQuery('7837')?.type, 'plate');
  assert.equal(parseUniversalQuery('1028')?.type, 'plate');
  assert.equal(parseUniversalQuery('G231250242')?.type, 'plate');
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
