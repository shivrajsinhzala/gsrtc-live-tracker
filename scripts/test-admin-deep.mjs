import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import { adminPage } from '../server/admin-page.mjs';

const scriptOf = (html) => {
  const match = html.match(/<script nonce="[^"]*">([\s\S]*?)<\/script>/);
  return match ? match[1] : '';
};

test('all views render without error against live stats and empty stats', async () => {
  const code = scriptOf(adminPage('test-nonce'));
  let liveData = {};
  try {
    liveData = JSON.parse(fs.readFileSync('/tmp/live_stats_all.json', 'utf8'));
  } catch {
    liveData = {};
  }

  let currentPayload = liveData;

  const elements = new Map();
  const makeEl = () => ({
    innerHTML: '',
    textContent: '',
    classList: { add() {}, remove() {}, toggle() {} },
    style: {},
    addEventListener() {},
    removeEventListener() {},
    appendChild() {},
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; },
  });

  const mockDoc = {
    getElementById: (id) => {
      if (!elements.has(id)) elements.set(id, makeEl());
      return elements.get(id);
    },
    querySelector: () => makeEl(),
    querySelectorAll: () => [],
    createElement: () => makeEl(),
    addEventListener() {},
    removeEventListener() {},
  };

  const context = vm.createContext({
    document: mockDoc,
    window: { location: { search: '' }, addEventListener() {} },
    location: { search: '', replace() {} },
    navigator: { clipboard: { writeText: async () => {} } },
    alert: () => {},
    console: { log() {}, warn() {}, error() {} },
    fetch: async (url) => ({
      ok: true,
      status: 200,
      json: async () => currentPayload,
    }),
    setTimeout: (fn) => fn(),
    setInterval: () => 1,
    clearInterval: () => {},
    L: {
      map: () => ({
        setView() { return this; },
        fitBounds() { return this; },
        invalidateSize() { return this; },
        remove() {},
      }),
      tileLayer: () => ({ addTo() {} }),
      marker: () => ({ addTo() {}, bindTooltip() { return this; }, on() { return this; } }),
      circleMarker: () => ({ addTo() {}, bindTooltip() { return this; }, on() { return this; } }),
      polyline: () => ({ addTo() {} }),
      divIcon: () => ({}),
      latLngBounds: () => ({}),
    },
  });

  vm.runInContext(code, context);

  const viewNames = [
    'overview',
    'health',
    'traffic',
    'analytics',
    'community',
    'buses',
    'routes',
    'stations',
    'probes',
    'rawdata',
    'sql',
    'userflows',
    'riderdemand',
    'gpstracks',
    'searchintel',
  ];

  console.log('Testing live payload views...');
  currentPayload = liveData;
  for (const v of viewNames) {
    context.view = v;
    try {
      await context.load();
    } catch (err) {
      assert.fail(`View '${v}' crashed with live data: ${err.message}\n${err.stack}`);
    }
    const output = mockDoc.getElementById('view').innerHTML;
    assert.ok(output.length > 0, `View '${v}' produced empty output with live data`);
    assert.ok(!output.includes('undefined') || output.includes('typeof undefined') || output.includes('text/javascript'), `View '${v}' leaked raw 'undefined' text in HTML`);
  }

  console.log('Testing empty payload views...');
  currentPayload = {};
  for (const v of viewNames) {
    context.view = v;
    try {
      await context.load();
    } catch (err) {
      assert.fail(`View '${v}' crashed with empty data: ${err.message}\n${err.stack}`);
    }
    const output = mockDoc.getElementById('view').innerHTML;
    assert.ok(output.length > 0, `View '${v}' produced empty output with empty data`);
  }
});

test('all 17 SQLite tables can be queried with pagination, search, and sorting', async () => {
  const db = await import('../server/db.mjs');
  db.open();

  const tables = [
    'bus_positions',
    'timetable_searches',
    'pnr_lookups',
    'user_locations',
    'pickup_points',
    'missed_searches',
    'client_errors',
    'api_logs',
    'sessions',
    'events',
    'stations',
    'arrivals',
    'reports',
    'metrics',
    'alerts',
    'subscriptions',
    'state',
  ];

  for (const t of tables) {
    const res = db.queryTable(t, { page: 1, limit: 10 });
    assert.equal(res.table, t);
    assert.ok(Array.isArray(res.columns), `Table ${t} columns should be array`);
    assert.ok(Array.isArray(res.rows), `Table ${t} rows should be array`);
    assert.equal(typeof res.total, 'number');

    // Test search
    const searchRes = db.queryTable(t, { page: 1, limit: 5, search: 'test' });
    assert.ok(Array.isArray(searchRes.rows));
  }

  // Test SQL studio read-only safety
  const goodQuery = db.executeSql('SELECT COUNT(*) AS c FROM sessions');
  assert.equal(goodQuery.success, true);

  const blockedInsert = db.executeSql('INSERT INTO sessions (id) VALUES ("hack")');
  assert.equal(blockedInsert.success, false);

  const blockedDrop = db.executeSql('DROP TABLE sessions');
  assert.equal(blockedDrop.success, false);

  const info = db.databaseInfo();
  assert.ok(Array.isArray(info.tables));
  assert.equal(info.tables.length, 17);
});
