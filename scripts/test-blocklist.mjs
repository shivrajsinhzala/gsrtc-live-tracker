import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DB_FILE = path.join(os.tmpdir(), `st-blocklist-test-${Date.now()}.db`);
const db = await import('../server/db.mjs');
const B = db.blocklist;

test('blocklist seeds the abusive device + exact IP (no subnet to avoid collateral)', () => {
  const dev = B.isBlocked({ device: '82c0ea4e4fef7e97f5737895' });
  assert.ok(dev);
  assert.equal(dev.blocked, true);
  assert.equal(dev.kind, 'device');

  // Exact IPv6 /128 is unique per device — safe to ban
  const ip = B.isBlocked({ ip: '2409:40c1:6006:1b6b:2900:15c6:e7bc:141e' });
  assert.ok(ip);
  assert.equal(ip.blocked, true);
  assert.equal(ip.kind, 'ip');

  // Subnet is NOT seeded — multiple Jio users on the same cell tower share the /64 prefix
  assert.equal(B.isBlocked({ ip: '2409:40c1:6006:1b6b:dead:beef:cafe:0001' }), null);
});

test('unblocked devices and IPs pass through normally', () => {
  assert.equal(B.isBlocked({ device: '1234567890abcdef12345678' }), null);
  assert.equal(B.isBlocked({ ip: '103.240.79.152' }), null);
  assert.equal(B.isBlocked({ ip: '2401:4900:7908:876e:617e:7e35:8480:4ac3' }), null);
});

test('dynamic adding and removing from blocklist', () => {
  const testDev = 'test_device_banned_id_9999';
  assert.equal(B.isBlocked({ device: testDev }), null);

  B.add({ kind: 'device', target: testDev, reason: 'test ban' });
  const hit = B.isBlocked({ device: testDev });
  assert.ok(hit);
  assert.equal(hit.blocked, true);
  assert.equal(hit.reason, 'test ban');

  B.remove(testDev);
  assert.equal(B.isBlocked({ device: testDev }), null);
});
