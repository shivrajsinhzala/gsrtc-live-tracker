/**
 * Renders every admin dashboard view end-to-end in a sandboxed vm context, against both real
 * (or best-effort live) data and completely empty data, and asserts nothing throws and nothing
 * leaks a raw 'undefined' into the rendered HTML.
 *
 * The dashboard is a single template-literal string (server/admin/*.mjs -> server/admin-page.mjs),
 * so `node --check` never sees this code execute; this is the harness that actually runs it.
 * The mock DOM/fetch/canvas here is intentionally more complete than a minimal stub, because the
 * dashboard now does real interactive work in mount() (canvas charts via a ResizeObserver, table
 * search inputs that call .focus()/.setSelectionRange(), several distinct fetch-backed endpoints
 * per view) that a bare-bones stub would silently skip rather than exercise.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import { adminPage } from '../server/admin-page.mjs';

const scriptOf = (html) => {
  const match = html.match(/<script nonce="[^"]*">([\s\S]*?)<\/script>/);
  return match ? match[1] : '';
};

const VIEW_NAMES = [
  'overview', 'health', 'capacity', 'apilogs', 'people', 'sessions', 'userflows',
  'buses', 'conductors', 'saved', 'gpstracks', 'stations', 'aliases', 'community', 'riderdemand',
  'searchintel', 'rawdata',
];

function fakeCtx2d() {
  const grad = { addColorStop() {} };
  return {
    clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {},
    arc() {}, fillText() {}, setTransform() {}, createLinearGradient: () => grad,
    measureText: (s) => ({ width: String(s).length * 6 }),
    fillStyle: '', strokeStyle: '', font: '', lineWidth: 1, lineJoin: '', lineCap: '', textAlign: '',
  };
}

function makeEl(tag) {
  const el = {
    tagName: (tag || 'div').toUpperCase(),
    innerHTML: '', textContent: '', value: '',
    dataset: {}, style: {}, disabled: false, checked: false,
    parentElement: null,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    addEventListener() {}, removeEventListener() {},
    appendChild(child) { if (child) child.parentElement = el; return child; },
    querySelector: () => makeEl(), querySelectorAll: () => [],
    closest: () => null,
    focus() {}, setSelectionRange() {}, click() {}, remove() {}, scrollTo() {},
    setAttribute() {}, getAttribute: () => null,
    getBoundingClientRect: () => ({ width: 300, height: 150, top: 0, left: 0 }),
    getContext: () => fakeCtx2d(),
  };
  return el;
}

function buildContext(getPayload) {
  const elements = new Map();
  const byId = (id) => {
    if (!elements.has(id)) elements.set(id, makeEl());
    return elements.get(id);
  };
  const mockDoc = {
    readyState: 'complete',
    documentElement: { setAttribute() {}, removeAttribute() {}, classList: { toggle() {} } },
    getElementById: byId,
    // '#id'-style selectors resolve to the same cached element getElementById returns, so
    // code that mixes $('#content') and getElementById('content') (as real browser code and
    // this dashboard both do) sees one consistent element instead of two disconnected mocks.
    querySelector: (sel) => (typeof sel === 'string' && sel[0] === '#' ? byId(sel.slice(1)) : makeEl()),
    querySelectorAll: () => [],
    createElement: (tag) => makeEl(tag),
    addEventListener() {}, removeEventListener() {},
    body: makeEl(),
  };

  const fetchImpl = async (url) => {
    const u = String(url);
    const body =
      u.indexOf('/admin/raw/') === 0 || u.indexOf('/admin/raw/') !== -1
        ? { table: 'x', total: 0, page: 1, limit: 50, pages: 1, columns: [], rows: [] }
        : u.indexOf('/admin/aliases') !== -1
          ? { total: 0, page: 1, limit: 30, rows: [] }
          : u.indexOf('/admin/gps-trail') !== -1
            ? { plate: '', points: [] }
            : u.indexOf('/admin/session-detail') !== -1
              ? { id: 'x', device: 'abcdefgh', started_at: Date.now(), last_at: Date.now(), platform: '', standalone: 0, lang: '', entry: '', events: 0, city: '', path: [] }
              : u.indexOf('/admin/stats') !== -1
                ? getPayload()
                : { ok: true };
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  };

  return vm.createContext({
    document: mockDoc,
    window: {
      location: { hash: '' }, addEventListener() {}, removeEventListener() {},
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      devicePixelRatio: 1,
      scrollTo() {},
    },
    location: { hash: '', search: '', replace() {} },
    navigator: { clipboard: { writeText: async () => {} } },
    localStorage: (() => {
      const store = {};
      return { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
    })(),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '#888888' }),
    alert: () => {}, confirm: () => true,
    console: { log() {}, warn() {}, error() {} },
    fetch: fetchImpl,
    setTimeout: (fn) => { if (typeof fn === 'function') fn(); return 1; },
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval: () => {},
    ResizeObserver: class { observe() {} disconnect() {} },
    URLSearchParams,
    performance: { now: () => 0 },
    Blob: class { constructor() {} },
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
    L: {
      map: () => ({ setView() { return this; }, fitBounds() { return this; }, invalidateSize() { return this; }, remove() {}, on() { return this; } }),
      tileLayer: () => ({ addTo() { return this; } }),
      marker: () => ({ addTo() { return this; }, bindTooltip() { return this; }, on() { return this; } }),
      circleMarker: () => ({ addTo() { return this; }, bindTooltip() { return this; }, on() { return this; } }),
      polyline: () => ({ addTo() { return this; }, getBounds: () => ({ pad: () => ({}) }) }),
      featureGroup: () => ({ getBounds: () => ({ pad: () => ({}) }) }),
      divIcon: () => ({}),
      latLngBounds: () => ({}),
    },
  }, {}, { microtaskMode: 'afterEvaluate' });
}

async function renderAllViews(label, getPayload) {
  const code = scriptOf(adminPage('test-nonce'));
  const context = buildContext(getPayload);
  vm.runInContext(code, context);
  await context.load();
  for (const v of VIEW_NAMES) {
    try {
      context.switchView(v);
    } catch (err) {
      assert.fail(`[${label}] view '${v}' crashed: ${err.message}\n${err.stack}`);
    }
    const output = context.document.getElementById('content').innerHTML;
    assert.ok(output.length > 0, `[${label}] view '${v}' produced empty output`);
    assert.ok(!/[^a-zA-Z]undefined[^a-zA-Z]/.test(output), `[${label}] view '${v}' leaked raw 'undefined' into its HTML`);
  }
}

test('all views render without error against live stats and empty stats', async () => {
  let liveData = null;
  try {
    liveData = JSON.parse(fs.readFileSync('/tmp/live_stats_all.json', 'utf8'));
  } catch {
    liveData = null;
  }

  await renderAllViews('empty payload', () => emptyPayload());
  if (liveData) await renderAllViews('live payload', () => liveData);
});

/** A structurally-complete but all-empty adminStats() payload, matching server/proxy.mjs's shape. */
function emptyPayload() {
  return {
    day: '2026-01-01',
    range: { from: '2026-01-01', to: '2026-01-01', isAll: false },
    compare: { devices: 0, sessions: 0, requests: 0 },
    banner: null,
    server: { version: '0.0.0', uptimeSec: 0, memoryMb: 0, node: 'v22', cacheEntries: 0, dbInfo: { file: '', sizeKb: 0, dbSizeBytes: 0, dbSizeMb: '0.0', walSizeMb: '0.0', totalRows: 0, counts: {}, tables: [] } },
    traffic: { requests: 0, byEndpoint: [], dailyRequests: [] },
    buses: { lookupsToday: 0, topPlates: [], watchedNow: 0, activeWatched: [] },
    routes: { searchesToday: 0, topRoutes: [] },
    stations: { total: 0, located: 0, bySource: [], progress: { located: 0, explored: 0 }, flaggedAliases: [] },
    people: {
      sessions: 0, devices: 0, events: 0, avgSessionSec: 0, bouncedPct: 0,
      retention: { total: 0, returning: 0, new: 0, returningPct: 0 },
      cohorts: [], daily: [], hours: [], platforms: [], entries: [], firstScreens: [],
      recent: [], busHistory: [], regulars: [], sessionList: [], eventCounts: [],
      funnels: { onboarding: [], alerts: [] },
    },
    community: { occupancy: [], replacements: [], subscriptions: 0, pendingAlerts: 0, arrivals: 0, reports: 0 },
    push: { enabled: true, sent: 0, failed: 0, expired: 0 },
    tracker: { enabled: true, persisted: false, watching: 0, maxPlates: 80, withFixes: 0, polls: 0, errors: 0, pollsPerSecond: 0, backingOff: false },
    geometry: { enabled: true, hits: 0, fetched: 0, failed: 0, skipped: 0, cached: 0 },
    uptime: [],
    probe: { enabled: true, everySec: 0, checks: 0, perDay: 0 },
    harvest: { enabled: true, everyMin: 0, routes: [], trackMax: 40, runs: 0, trips: 0, arrivals: 0, errors: 0, watched: 0, located: 0, explored: 0 },
    apiLogs: { total: 0, errors: 0, avgMs: 0, byStatus: [], recent: [] },
    telemetry: {
      busPositionsCount: 0, timetableSearchesCount: 0, pnrLookupsCount: 0, userLocationsCount: 0,
      pickupPointsCount: 0, stationAliasesCount: 0, missedSearchesCount: 0, clientErrorsCount: 0,
      userLocationsHeatmap: [], missedSearchesTop: [], clientErrorsTop: [], clientErrorsRecent: [],
      recentTimetableSearches: [], recentPnrLookups: [], recentLocations: [], cityBreakdown: [],
      arrivalsTopRoutes: [], missedSearchDaily: [],
    },
  };
}

test('all 23 SQLite tables can be queried with pagination, search, and sorting', async () => {
  const db = await import('../server/db.mjs');
  db.open();

  const tables = [
    'bus_positions', 'timetable_searches', 'pnr_lookups', 'user_locations', 'pickup_points',
    'missed_searches', 'client_errors', 'api_logs', 'sessions', 'events', 'stations', 'arrivals',
    'reports', 'metrics', 'alerts', 'subscriptions', 'state', 'station_aliases', 'feedback',
    'live_dispatches', 'user_saved_buses', 'user_saved_commutes', 'active_plate_trips',
  ];

  for (const t of tables) {
    const res = db.queryTable(t, { page: 1, limit: 10 });
    assert.equal(res.table, t);
    assert.ok(Array.isArray(res.columns), `Table ${t} columns should be array`);
    assert.ok(Array.isArray(res.rows), `Table ${t} rows should be array`);
    assert.equal(typeof res.total, 'number');

    const searchRes = db.queryTable(t, { page: 1, limit: 5, search: 'test' });
    assert.ok(Array.isArray(searchRes.rows));
  }

  const goodQuery = db.executeSql('SELECT COUNT(*) AS c FROM sessions');
  assert.equal(goodQuery.success, true);

  const blockedInsert = db.executeSql('INSERT INTO sessions (id) VALUES ("hack")');
  assert.equal(blockedInsert.success, false);

  const blockedDrop = db.executeSql('DROP TABLE sessions');
  assert.equal(blockedDrop.success, false);

  const info = db.databaseInfo();
  assert.ok(Array.isArray(info.tables));
  assert.equal(info.tables.length, tables.length);
});

test('higher page size limits up to 2000 are supported across admin queries', async () => {
  const db = await import('../server/db.mjs');
  db.open();
  const res = db.queryTable('stations', { page: 1, limit: 1000 });
  assert.equal(res.limit, 1000);

  const aliases = db.stationAliases.list({ page: 1, limit: 2000 });
  assert.equal(aliases.limit, 2000);
});

test('the dashboard markup includes page size selector options', () => {
  const html = adminPage('test-nonce');
  assert.ok(html.includes('page-size-select'), 'should contain page-size-select');
  assert.ok(html.includes('DEFAULT_PAGE_SIZES'), 'should contain DEFAULT_PAGE_SIZES declaration');
});

