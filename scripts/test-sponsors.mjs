/*
 * Sponsor serving and counting.
 *
 * This decides what banner a rider sees and what a sponsor is billed for, so the eligibility
 * rules and the counters are driven directly rather than trusted. A banner that serves when it
 * should not, or a click that is not counted, is money in the wrong direction.
 *
 *   node --test scripts/test-sponsors.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DB_FILE = path.join(os.tmpdir(), `st-sponsors-test-${Date.now()}.db`);
const db = await import('../server/db.mjs');
const S = db.sponsors;

const base = { name: 'Test', image: 'https://x.example/b.png', link: 'https://x.example/go', placement: 'all', active: 1 };
/** A clean slate, so a test that counts picks is not polluted by another test's rows. */
function wipe() { S.list().forEach((s) => S.remove(s.id)); }

test('only a complete, active, in-window sponsor is eligible to serve', () => {
  wipe();
  const ok = S.create({ ...base, name: 'Live' });
  S.create({ ...base, name: 'Paused', active: 0 });
  S.create({ ...base, name: 'NoImage', image: '' });
  S.create({ ...base, name: 'NoLink', link: '' });
  S.create({ ...base, name: 'Future', startsAt: Date.now() + 3600_000 });
  S.create({ ...base, name: 'Expired', endsAt: Date.now() - 3600_000 });

  for (let i = 0; i < 20; i++) assert.equal(S.pick('all')?.id, ok, 'served an ineligible sponsor');
});

test('a non-http(s) image or link is refused, not stored', () => {
  wipe();
  const id = S.create({ ...base, name: 'Bad', image: 'javascript:alert(1)', link: 'data:text/html,x' });
  const row = S.get(id);
  assert.equal(row.image, '', 'a non-http image must not be stored');
  assert.equal(row.link, '', 'a non-http link must not be stored');
  assert.equal(S.pick('all'), null, 'a sponsor with no image/link was served anyway');
});

test('placement targets the right screen, and "all" is everywhere', () => {
  wipe();
  const routesOnly = S.create({ ...base, name: 'RoutesOnly', placement: 'routes' });
  for (let i = 0; i < 20; i++) assert.equal(S.pick('track'), null, 'a routes-only sponsor served on the wrong screen');
  let seen = false;
  for (let i = 0; i < 40 && !seen; i++) if (S.pick('routes')?.id === routesOnly) seen = true;
  assert.ok(seen, 'a routes-only sponsor never served on routes');

  const everywhere = S.create({ ...base, name: 'All', placement: 'all' });
  let onTrack = false;
  for (let i = 0; i < 40 && !onTrack; i++) if (S.pick('track')?.id === everywhere) onTrack = true;
  assert.ok(onTrack, 'an "all" sponsor did not serve on track');
});

test('impressions and clicks are counted on the row and per day', () => {
  wipe();
  const id = S.create({ ...base, name: 'Counts' });
  S.recordImpression(id); S.recordImpression(id); S.recordClick(id);
  const row = S.get(id);
  assert.equal(row.impressions, 2);
  assert.equal(row.clicks, 1);
  const day = S.daily(id, 7)[0];
  assert.equal(day.impressions, 2, 'daily impressions not recorded');
  assert.equal(day.clicks, 1, 'daily clicks not recorded');
});

test('weighting favours the heavier sponsor without starving the other', () => {
  wipe();
  const heavy = S.create({ ...base, name: 'Heavy', weight: 9 });
  const light = S.create({ ...base, name: 'Light', weight: 1 });
  let h = 0, l = 0;
  for (let i = 0; i < 3000; i++) { const p = S.pick('all'); if (p?.id === heavy) h++; else if (p?.id === light) l++; }
  assert.ok(h > l * 3, 'the heavier sponsor should win clearly more often');
  assert.ok(l > 0, 'the lighter sponsor must still be served sometimes');
});

test('summary reports live slots and revenue booked from active in-window rows only', () => {
  wipe();
  S.create({ ...base, name: 'A', price: 1000 });
  S.create({ ...base, name: 'B', price: 500, active: 0 });          // paused: not booked
  S.create({ ...base, name: 'C', price: 700, endsAt: Date.now() - 1 }); // expired: not booked
  const sum = S.summary();
  assert.equal(sum.liveSlots, 1, 'only the one live slot should count');
  assert.equal(sum.revenueBooked, 1000, 'revenue should sum active in-window prices only');
  assert.equal(sum.total, 3, 'total counts every row regardless of state');
});
