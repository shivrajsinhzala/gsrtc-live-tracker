import assert from 'node:assert/strict';
import { test } from 'node:test';
import { _internals, authToken } from '../server/upstream.mjs';
import * as harvest from '../server/harvest.mjs';
import * as conductors from '../server/conductors.mjs';
import * as probe from '../server/probe.mjs';

test('device ID spoofing generates valid unique uppercase UUIDs', () => {
  const uuidRegex = /^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/;
  
  const id1 = _internals.randomDeviceId();
  const id2 = _internals.randomDeviceId();

  assert.match(id1, uuidRegex, 'Device ID 1 must be a valid uppercase UUIDv4');
  assert.match(id2, uuidRegex, 'Device ID 2 must be a valid uppercase UUIDv4');
  assert.notEqual(id1, id2, 'Two subsequent device IDs must be distinct');
  assert.notEqual(id1, '835B18FA-0F12-5A', 'Must never equal static legacy device ID');
});

test('authToken uses unique device IDs across requests', () => {
  const t1 = authToken();
  const t2 = authToken();

  assert.ok(t1.length > 50, 'Token 1 should be a valid base64 payload');
  assert.ok(t2.length > 50, 'Token 2 should be a valid base64 payload');
  assert.notEqual(t1, t2, 'Tokens generated across calls should differ due to randomized device IDs');
});

test('User-Agent rotates across genuine iOS CFNetwork signatures', () => {
  const ua = _internals.randomUserAgent('ios');
  assert.match(ua, /^GSRTC%20Live\/2 CFNetwork\/[0-9.]+ Darwin\/[0-9.]+$/, 'User-Agent must match genuine iOS pattern');
});

test('User-Agent rotates across genuine Android Dalvik signatures', () => {
  const ua = _internals.randomUserAgent('android');
  assert.match(ua, /^Dalvik\/2\.1\.0 \(Linux; U; Android [0-9]+; .+ Build\/.+\)$/, 'User-Agent must match genuine Android pattern');
});

test('Background harvesters, gazetteer crawlers, and sync workers default to disabled', () => {
  assert.equal(harvest.config.enabled, false, 'Timetable harvester must default to disabled');
  assert.equal(harvest.config.trackPinned, false, 'Pinned corridor background polling must default to disabled');
  assert.equal(harvest.config.explore, false, 'Route exploration must default to disabled');
  assert.equal(conductors.stats().enabled, false, 'Conductor background sync must default to disabled');
  assert.equal(probe.config.enabled, false, 'Synthetic probes must default to disabled');
});

test('Upstream supports optional relay URL and proxy configuration', async () => {
  const { config } = await import('../server/upstream.mjs');
  assert.ok(typeof config.host === 'string' && config.host.length > 0, 'Host must be resolved');
  assert.equal(typeof config.proxyUrl, 'string', 'ProxyUrl config property must be defined');
});
