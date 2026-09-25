/**
 * What is allowed into `events.detail`.
 *
 * This column is the only free-text-shaped field in the analytics table, and web/privacy.html
 * makes a specific factual promise about it to every rider: "Free text of any kind. Station
 * searches, and anything else you type, are never recorded. The single exception is a bus
 * number... and it is checked to be a valid number plate before it is stored, so it cannot
 * carry a message."
 *
 * There was no such check. The live database was inspected on 2026-08-27 and every value below
 * marked "observed" was really in it, put there by someone typing into the plate box and giving
 * up — including a GSTIN-shaped tax id and a PNR. The policy said one thing and the code did
 * another, which is the exact drift CLAUDE.md forbids.
 *
 * These tests exist so the promise and the code cannot separate again silently.
 *
 *   node --test scripts/test-stat-detail.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * `safeDetail` is module-private in proxy.mjs, which imports the whole server (and would start
 * timers and open a database just to test a pure function). It is lifted out by source instead
 * — if it is ever renamed or removed, this fails loudly rather than silently testing nothing.
 */
const source = fs.readFileSync(path.join(ROOT, 'server', 'proxy.mjs'), 'utf8');
const start = source.indexOf('const GJ_PLATE_RE');
const end = source.indexOf('const STAT_EVENTS = new Set([');
assert.ok(start > -1 && end > start, 'safeDetail and its regexes are no longer where this test looks');
const safeDetail = new Function(`${source.slice(start, end)}\nreturn safeDetail;`)();

test('the junk really found in the live database is rejected', () => {
  // Every one of these was observed in events.detail on the production server.
  const observed = [
    ['act:track', '24AAACG5587H1ZL', 'a GSTIN tax id typed into the plate box'],
    ['act:track', 'G229563748', 'a PNR typed into the plate box'],
    ['first-search:plate', '0712\\', 'raw keystrokes, including a backslash'],
    ['act:track', '0363', 'a half-typed plate'],
    ['act:track', '3797', 'a half-typed plate'],
  ];
  for (const [name, value, why] of observed) {
    assert.equal(safeDetail(name, value), '', `${why} was stored: ${value}`);
  }
});

test('a real plate survives, however clumsily it was typed', () => {
  assert.equal(safeDetail('act:track', 'GJ-18-ZT-1028'), 'GJ-18-ZT-1028');
  assert.equal(safeDetail('act:track', 'gj-18-zt-1028'), 'GJ-18-ZT-1028');
  assert.equal(safeDetail('act:track', 'GJ18ZT1028'), 'GJ18ZT1028');
  assert.equal(safeDetail('act:track', ' GJ-27-TF-7864 '), 'GJ-27-TF-7864');
  // Observed on the live server: a thumb repeating the dash. Recovered rather than dropped,
  // because it is a genuine plate and the rider did nothing wrong.
  assert.equal(safeDetail('act:track', 'GJ--18---ZT---1865'), 'GJ-18-ZT-1865');
});

test('nothing can smuggle a message through a plate-shaped event', () => {
  for (const attempt of [
    'call me on 9925645826',
    'GJ-18-ZT-1028 please help',
    '<script>alert(1)</script>',
    'my name is ___',
    'GJ-18-ZT-1028; DROP TABLE events',
  ]) {
    assert.equal(safeDetail('act:track', attempt), '', `smuggled through: ${attempt}`);
  }
});

test('the other detail-carrying events keep only their own shape', () => {
  assert.equal(safeDetail('act:search-route', '462>470'), '462>470');
  assert.equal(safeDetail('act:search-route', 'Morbi>Rajkot'), '');
  assert.equal(safeDetail('act:commute-add', '462>470'), '462>470');
  assert.equal(safeDetail('act:commute-add', 'Morbi>Rajkot'), '');
  assert.equal(safeDetail('act:commute-remove', '462>470'), '462>470');
  assert.equal(safeDetail('act:unsave', 'GJ-18-ZT-1028'), 'GJ-18-ZT-1028');
  assert.equal(safeDetail('act:alert-on', 'approaching'), 'approaching');
  assert.equal(safeDetail('act:alert-on', 'anything else'), '');
  assert.equal(safeDetail('first-search:route', 'Ahmedabad to Morbi'), 'Ahmedabad to Morbi');
  assert.equal(safeDetail('first-search:route', 'ring me to 99256'), '');
  assert.equal(safeDetail('err:track-failed', 'GJ-18-Z-9339:http-502'), 'GJ-18-Z-9339:http-502');
  assert.equal(safeDetail('err:track-failed', 'GJ-18-Z-9339:whatever they typed'), '');
});

test('an event with no declared detail shape carries none', () => {
  // The closed-list rule: adding an event does not silently grant it a free-text column.
  for (const name of ['screen:track', 'act:locate', 'onboard:tour-done', 'miss:station']) {
    assert.equal(safeDetail(name, 'anything at all'), '', `${name} was allowed a detail`);
  }
});

/**
 * The event-name allowlist, which must actually be consulted.
 *
 * `STAT_EVENTS` was declared and then never used. Verified against the running server on
 * 2026-08-27: a POST of `{"name":"call me on 9925645826 now"}` was accepted and written to
 * `events.name`, and counted in `metrics`. CLAUDE.md describes this list as "the safeguard —
 * the client cannot increment a counter that does not already exist server-side, so neither a
 * bug nor a hostile caller can turn /api/stat into somewhere to store text about a person".
 * That was true only because nobody had tried.
 *
 * The list is closed on purpose: dynamic names (`first-action:*`) are spelled out rather than
 * pattern-matched, so adding one is a decision somebody makes on this line.
 */
const allowStart = source.indexOf('const STAT_EVENTS = new Set([');
const allowEnd = source.indexOf(']);', allowStart);
assert.ok(allowStart > -1 && allowEnd > allowStart, 'STAT_EVENTS is no longer where this test looks');
const STAT_EVENTS = new Set(
  [...source.slice(allowStart, allowEnd).matchAll(/'([^']+)'/g)].map((m) => m[1]),
);

test('the allowlist is actually enforced, not merely declared', () => {
  // The guard must exist at the point events are recorded — the bug was a list nobody read.
  assert.match(source, /if \(!STAT_EVENTS\.has\(name\)\) continue;/,
    '/api/stat no longer checks the allowlist before recording an event name');
});

test('free text cannot become an event name', () => {
  for (const attempt of [
    'call me on 9925645826 now',
    'totally:not-a-real-event',
    '<script>alert(1)</script>',
    'screen:track extra words',
  ]) {
    assert.equal(STAT_EVENTS.has(attempt), false, `allowlisted by accident: ${attempt}`);
  }
});

test('every event the client can emit is on the list', () => {
  // The five below were emitted for months while absent from the list. Enforcing it without
  // them would have silently deleted the whole first-search/first-action funnel.
  for (const name of [
    'screen:track', 'screen:home', 'screen:routes', 'screen:nearby', 'screen:settings',
    'act:track', 'act:save', 'act:share', 'act:commute-add', 'act:locate', 'act:routes-map',
    'act:search-route', 'inactive:no-buses-found', 'act:try-tomorrow',
    'first-search:plate', 'first-search:route',
    'first-action:track-plate', 'first-action:track-from-home',
    'first-action:nearby-locate', 'first-action:search-route',
    'act:alert-nudge-shown', 'act:alert-nudge-off',
    'dwell:track-long', 'dwell:routes-long', 'dwell:home-long',
    'set:lang-en', 'set:lang-gu', 'set:theme-system', 'set:theme-dark', 'set:theme-light',
    'set:map-standard', 'set:map-detailed', 'set:map-satellite',
    'err:track-failed', 'err:timeout',
  ]) {
    assert.ok(STAT_EVENTS.has(name), `client emits ${name} but the allowlist would drop it`);
  }
});
