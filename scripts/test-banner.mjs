/**
 * The owner's broadcast banner.
 *
 * This shipped write-only and stayed that way. The dashboard had a "Enable global banner alert"
 * switch, a message box and a type selector; saving it stored the value and answered "Broadcast
 * banner updated successfully!". Nothing ever read it back — no client fetched it, and the only
 * route that served it sat behind the admin session, so the app could not have read it even if
 * somebody had written the code to try. An owner announcing "tracking server maintenance
 * tonight" was talking to an empty room and being told it worked.
 *
 * That is the failure worth pinning, so the first test here is simply that /api/status carries
 * the thing at all.
 *
 *   node --test scripts/test-banner.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(ROOT, 'server', 'proxy.mjs'), 'utf8');

/**
 * Lifted by source: importing proxy.mjs starts a server, opens the database and arms timers,
 * which is far too much to do to test three pure functions. If they are renamed or removed this
 * fails loudly rather than quietly testing nothing.
 */
const start = source.indexOf('const BANNER_MAX');
const end = source.indexOf('function keyParam');
assert.ok(start > -1 && end > start, 'the banner helpers are no longer where this test looks');

const build = (stored) => new Function('db', `${source.slice(start, end)}
  return { storedBanner, readBanner, BANNER_MAX, BANNER_TYPES };`)(
  { state: { get: () => stored } },
);

test('the banner reaches riders at all — /api/status carries it', () => {
  // The bug: saved, and read by nobody. Both halves are asserted, because either one alone
  // leaves the owner talking to an empty room.
  assert.match(source, /'GET \/api\/status'[\s\S]{0,1200}banner: readBanner\(\)/,
    '/api/status no longer carries the broadcast banner — it would be write-only again');
  assert.match(source, /function readBanner\(\)/, 'readBanner is gone');
});

test('nothing is shown unless there is really something to say', () => {
  const cases = [
    [null, 'no banner ever set'],
    ['not json at all', 'a corrupt row'],
    [JSON.stringify({ enabled: false, message: 'Maintenance tonight' }), 'switched off'],
    [JSON.stringify({ enabled: true, message: '' }), 'switched on but empty'],
    [JSON.stringify({ enabled: true, message: '   ' }), 'switched on but blank'],
  ];
  for (const [stored, why] of cases) {
    const { readBanner } = build(stored);
    const got = readBanner();
    // A blank message must not produce a bar with nothing in it.
    assert.ok(got === null || !String(got.message).trim(), `${why} produced a banner: ${JSON.stringify(got)}`);
  }
});

test('a real banner comes through with its message and type', () => {
  const { readBanner } = build(JSON.stringify({
    enabled: true, message: 'GSRTC tracking is down tonight', type: 'alert', updatedAt: 42,
  }));
  const got = readBanner();
  assert.equal(got.message, 'GSRTC tracking is down tonight');
  assert.equal(got.type, 'alert');
  assert.equal(got.updatedAt, 42);
});

test('the type is one of the valid types the stylesheet knows', () => {
  // An unknown type used to travel through untouched and would land as a CSS class, so a typo
  // in the dashboard produced an unstyled bar rather than an obvious mistake.
  for (const bad of ['danger', 'critical', '', null, 42, 'info warn', '"><script>']) {
    const { readBanner } = build(JSON.stringify({ enabled: true, message: 'x', type: bad }));
    assert.ok(['info', 'warn', 'alert', 'success', 'ok'].includes(readBanner().type),
      `type ${JSON.stringify(bad)} survived as ${JSON.stringify(readBanner().type)}`);
  }
  for (const good of ['info', 'warn', 'alert', 'success', 'ok']) {
    const { readBanner } = build(JSON.stringify({ enabled: true, message: 'x', type: good }));
    assert.equal(readBanner().type, good);
  }
});

test('the message is capped', () => {
  const { readBanner, BANNER_MAX } = build(JSON.stringify({
    enabled: true, message: 'x'.repeat(5000),
  }));
  assert.equal(readBanner().message.length, BANNER_MAX);
  // Capped on the way in as well, so the database never holds the oversized copy.
  assert.match(source, /\.trim\(\)\.slice\(0, BANNER_MAX\)/,
    'the POST no longer caps the message before storing it');
});

test('the message is rendered as text, never as markup', () => {
  // It is operator-authored free text — the only string in the app written by a person rather
  // than chosen from the dictionary — so it is the one thing that must not reach innerHTML.
  const client = fs.readFileSync(path.join(ROOT, 'web', 'js', 'status.js'), 'utf8');
  assert.match(client, /#broadcast-msg'\)\.textContent = b\.message/,
    'the banner message is no longer set with textContent');
  assert.doesNotMatch(client, /innerHTML[^\n]*\bb\.message\b/,
    'the operator-authored message reaches innerHTML — it must stay text');
});
