/**
 * The owner alert rules.
 *
 * This is code whose failure mode is silence. A bug here does not throw, does not show up on a
 * dashboard and does not break a screen — it simply means nobody is told, which is the exact
 * state the module was written to get out of after two days of 60% track failures went unnoticed
 * until a rider left a one-star review. So the rules are driven directly here rather than trusted.
 *
 *   node --test scripts/test-watch.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

// An isolated database, so a run never touches real devices or real crash reports.
process.env.DB_FILE = path.join(os.tmpdir(), `st-watch-test-${Date.now()}.db`);
// No VAPID keys: push stays disabled, notifyOwner is a no-op, and check() still returns what it
// *would* have sent. The rules are the subject here; delivery is test-push.mjs's job.
process.env.VAPID_PUBLIC_KEY = '';
process.env.VAPID_PRIVATE_KEY = '';
// Confirm on the third consecutive bad look, and never repeat inside the test's lifetime.
process.env.WATCH_CONFIRM = '3';
process.env.WATCH_REPEAT_MS = String(60 * 60 * 1000);

const uptime = await import('../server/uptime.mjs');
const watch = await import('../server/watch.mjs');

const VEHICLE = 'GetVehicleCurrentStatus_V1';

/** Fill the rolling window with healthy samples, which is where a real process starts. */
function healthy(n = 10) {
  for (let i = 0; i < n; i++) uptime.record(VEHICLE, true, 40);
}

/** One look by the watcher, returning the titles it would have pushed. */
const look = () => watch.check();

/**
 * Put the rules back to a known-quiet state.
 *
 * Rule state is deliberately sticky — the bad-look counter only clears on a *good* look, which
 * is what stops an intermittent fault resetting its own confirmation every time it blinks. That
 * means one test leaves its counter behind for the next, so a test that wants to count from zero
 * has to say so rather than assume it.
 */
async function settle() {
  healthy(60);
  await look();   // a good look: clears the counter and any firing state
}

test('a single bad sample says nothing', async () => {
  healthy();
  uptime.record(VEHICLE, false, 0, 'boom');
  assert.deepEqual(await look(), [], 'one blip is not an incident');
});

test('it alerts only after the failure is confirmed, and then only once', async () => {
  await settle();
  for (let i = 0; i < 6; i++) uptime.record(VEHICLE, false, 0, 'boom');

  assert.deepEqual(await look(), [], 'first bad look is not enough');
  assert.deepEqual(await look(), [], 'second bad look is not enough');

  const fired = await look();
  assert.equal(fired.length, 1, 'the third consecutive bad look alerts');
  assert.match(fired[0], /GSRTC API is (down|degraded)/);

  assert.deepEqual(await look(), [], 'it does not repeat inside the cooldown');
});

test('recovery is reported, and needs only one good look', async () => {
  healthy(60);
  const recovered = await look();
  assert.equal(recovered.length, 1, 'coming back is worth saying');
  assert.match(recovered[0], /recovered/i);

  assert.deepEqual(await look(), [], 'and is not repeated either');
});

test('after recovering, the next incident is judged from scratch', async () => {
  for (let i = 0; i < 6; i++) uptime.record(VEHICLE, false, 0, 'boom');
  assert.deepEqual(await look(), [], 'the confirm count starts again');
  assert.deepEqual(await look(), []);
  assert.equal((await look()).length, 1, 'and fires on the third, as the first time did');
});

test('a client-error burst needs both volume and spread', async () => {
  const db = await import('../server/db.mjs');
  const burst = Number(process.env.WATCH_ERROR_BURST || 25);

  // Plenty of crashes, but all from one device: that is somebody's broken extension, not an
  // outage, and treating it as one is how an alert channel earns its way into being ignored.
  for (let i = 0; i < burst + 10; i++) {
    db.clientErrors.record({ message: 'Boom', stack: '', url: '/', line: 0, col: 0, userAgent: 'x', device: 'same-device' });
  }
  const single = await watch.check();
  assert.ok(!single.some((t) => /browsers/i.test(t)), 'one device is not a burst');

  /*
   * The same volume spread across devices is the shape of a bad deploy, and this is the rule
   * that matters: on 15 September the operator's API was healthy throughout while the bundle we
   * had just shipped threw a ReferenceError in riders' browsers. An upstream probe is blind to
   * that by construction — it tests the half that was working — so if this branch does not fire,
   * the whole alerting system sleeps through the exact outage it was built for.
   */
  for (let i = 0; i < burst + 10; i++) {
    db.clientErrors.record({ message: 'metricList is not defined', device: 'device-' + i });
  }
  let fired = [];
  for (let i = 0; i < 3; i++) fired = await watch.check();
  assert.ok(fired.some((t) => /browsers/i.test(t)), 'many devices erroring is an incident');
});

// The failure this pins: a blocked device fingerprint. The bridge keeps delivering valid-looking
// tokens, so the dead-man's switch is happy, but the operator rejects every one. The owner has to
// be told *that* (and what to do), not just "API is down".
test('several different rejected tokens in a row raise the fingerprint alert once', async () => {
  const { authBreaker } = await import('../server/auth-breaker.mjs');
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => clock;
  try {
    clock += 10 * 60 * 1000;                     // past the startup grace window
    for (const tok of ['t1', 't2', 't3', 't4']) { authBreaker.recordRejected(tok); clock += 3 * 60 * 1000; }
    const first = await look();
    assert.ok(first.includes('Operator is rejecting fresh tokens — fingerprint likely blocked'), first.join(', '));
    assert.ok(!(await look()).includes('Operator is rejecting fresh tokens — fingerprint likely blocked'), 'not repeated');
    authBreaker.recordAccepted('t5');
    assert.ok((await look()).includes('Tokens accepted again'), 'recovery is announced');
  } finally {
    Date.now = realNow;
  }
});
