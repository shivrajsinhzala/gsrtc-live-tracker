/**
 * Tells the owner when the app has gone wrong, without waiting for a rider to say so.
 *
 * On 14-15 September track failures ran at 59.8% and then 108.5% — more failures than attempts,
 * counting retries — for two days, and the first anyone knew of it was a one-star review reading
 * "API is dead / This is useless". Everything needed to see it was already being recorded. Nobody
 * was told, because nothing here ever told anybody.
 *
 * Two rules, because that incident needed the second one:
 *
 *   1. An upstream method the app depends on stops answering. This is the obvious rule and the
 *      one the probe already has the evidence for.
 *
 *   2. Riders' browsers start throwing. This is the rule that would actually have caught
 *      September's outage. The operator's API was fine throughout — verified afterwards at 100%
 *      uptime over 60 samples — and the fault was a ReferenceError in the bundle we had just
 *      shipped. An uptime probe calls upstream directly and so is blind to it by construction:
 *      it tests the thing that was working. The only place a bad deploy shows up server-side is
 *      the crash reports arriving from the people it broke.
 *
 * Both rules are deliberately slow to fire and quick to recover. A pager that cries wolf gets
 * muted, and a muted pager is the state this module exists to get out of.
 */

import * as uptime from './uptime.mjs';
import * as push from './push.mjs';
import * as tokenProvider from './token-provider.mjs';
import { authBreaker } from './auth-breaker.mjs';
import { clientErrorBurst, ownerSubs } from './db.mjs';

const env = process.env;

/** How often to look. The probe runs about once a minute, so this adds no upstream traffic. */
export const INTERVAL_MS = Number(env.WATCH_INTERVAL_MS || 120_000);

/**
 * Consecutive bad looks before saying anything.
 *
 * A single degraded reading is usually one slow request. Three in a row, two minutes apart, is
 * six minutes of a method being unwell, which is long enough to be real and short enough to
 * still be worth waking up for.
 */
const CONFIRM = Number(env.WATCH_CONFIRM || 3);

/** Never repeat the same firing alert more often than this. */
const REPEAT_MS = Number(env.WATCH_REPEAT_MS || 60 * 60 * 1000);

/**
 * What counts as a burst of client-side errors.
 *
 * The baseline is not zero: browser extensions, in-app webviews and genuinely odd devices throw
 * a steady trickle that the shield in web/js/stats.js filters most, but not all, of. September's
 * incident ran at about 170 in a day from a single fault, and normal days sit far below that, so
 * the threshold is set per window rather than per day and requires several distinct devices —
 * one person with a broken extension is not an outage.
 */
const ERROR_BURST = Number(env.WATCH_ERROR_BURST || 25);
const ERROR_BURST_DEVICES = Number(env.WATCH_ERROR_DEVICES || 5);

/**
 * Token dead-man's switch thresholds.
 *
 * The rooted phone mints and POSTs a fresh Play Integrity token every 3 minutes. Allow two
 * missed pushes plus a buffer (7 min) before calling the bridge stale, and escalate regardless
 * of push timing once the live token is within LOW_MIN minutes of death. START_GRACE_MS gives a
 * freshly (re)started server time for the phone's next push to land before this rule can fire.
 */
const TOKEN_STALE_SEC = Number(env.WATCH_TOKEN_STALE_SEC || 7 * 60);
const TOKEN_LOW_MIN = Number(env.WATCH_TOKEN_LOW_MIN || 6);
const START_GRACE_MS = Number(env.WATCH_START_GRACE_MS || 4 * 60 * 1000);
const startedAt = Date.now();

/** Rule state, in memory on purpose: a restart genuinely does not know what was happening. */
const state = new Map();

function ruleState(id) {
  if (!state.has(id)) state.set(id, { bad: 0, good: 0, firing: false, notifiedAt: 0, since: 0 });
  return state.get(id);
}

/**
 * Advances one rule and returns the notification to send, or null.
 *
 * The asymmetry is the point: CONFIRM consecutive bad looks to start complaining, but a single
 * good one to stop. Under-reporting a recovery is harmless; under-reporting a fault is the whole
 * problem. A rule that has recovered is reset completely, so the next incident is judged fresh.
 */
function step(id, bad, { title, body, recoveredTitle, recoveredBody, confirm = CONFIRM }) {
  const s = ruleState(id);
  const now = Date.now();

  if (bad) {
    s.bad += 1;
    s.good = 0;
    if (s.bad < confirm) return null;
    if (!s.firing) {
      s.firing = true;
      s.since = now;
      s.notifiedAt = now;
      return { title, body };
    }
    // Still broken. Say so again, but rarely — this is a reminder, not a new event.
    if (now - s.notifiedAt >= REPEAT_MS) {
      s.notifiedAt = now;
      const mins = Math.round((now - s.since) / 60000);
      return { title, body: `${body} — ongoing for ${mins} min` };
    }
    return null;
  }

  s.good += 1;
  s.bad = 0;
  if (!s.firing) return null;
  s.firing = false;
  const mins = Math.round((now - s.since) / 60000);
  s.since = 0;
  s.notifiedAt = 0;
  return { title: recoveredTitle, body: `${recoveredBody} Lasted about ${mins} min.` };
}

/** Rule 1: an upstream method riders depend on is down or degraded. */
function checkUpstream() {
  const snap = uptime.snapshot();
  const hurt = snap.services.filter((x) => x.state === 'down' || x.state === 'degraded');
  const names = hurt.map((x) => x.name).join(', ');
  return step('upstream', hurt.length > 0, {
    title: hurt.some((x) => x.state === 'down') ? 'GSRTC API is down' : 'GSRTC API is degraded',
    body: names ? `Affected: ${names}` : '',
    recoveredTitle: 'GSRTC API recovered',
    recoveredBody: 'All monitored methods are answering again.',
  });
}

/**
 * Rule 2: riders' browsers are throwing.
 *
 * Counted over the interval just gone rather than since the last run, so a slow or skipped cycle
 * cannot inflate the window into a false alarm.
 */
function checkClientErrors() {
  const until = Date.now();
  const burst = clientErrorBurst(until - INTERVAL_MS, until);
  const bad = burst.count >= ERROR_BURST && burst.devices >= ERROR_BURST_DEVICES;
  const top = burst.top ? String(burst.top).slice(0, 80) : 'unknown error';
  return step('client-errors', bad, {
    title: 'Riders’ browsers are erroring',
    body: `${burst.count} crashes from ${burst.devices} devices: ${top}`,
    recoveredTitle: 'Browser errors back to normal',
    recoveredBody: 'Client crash reports have dropped back.',
  });
}

/**
 * Rule 3: the token bridge has stopped delivering — the dead-man's switch.
 *
 * The phone's 3-minute push is the only thing keeping live GSRTC calls authorised, so if it stops
 * for any reason — phone off, battery dead, offline, daemon wedged, minting broken — the app is
 * minutes from breaking. This rule fires on the *absence* of a push, which is the one failure the
 * phone can never report itself. Confirm is 1 because the 7-minute staleness window is already the
 * debounce, and the last good push bought ~20 min of token life, so there is real time to react
 * when it fires. It also catches a token quietly aging out even if pushes look recent.
 */
function checkToken() {
  // Let a freshly (re)started server wait for the phone's next push before judging it.
  if (Date.now() - startedAt < START_GRACE_MS) return null;
  const st = tokenProvider.getStatus();
  const ago = st.lastPushAgoSeconds;
  const stale = ago == null || ago > TOKEN_STALE_SEC;
  const dying = !st.valid || (st.remainingMinutes != null && st.remainingMinutes <= TOKEN_LOW_MIN);

  const agoTxt = ago == null ? 'never since restart' : `${Math.round(ago / 60)} min ago`;
  const lifeTxt = st.valid ? `${st.remainingMinutes} min of token life left` : 'the token has expired';
  return step('token', stale || dying, {
    confirm: 1,
    title: 'Token bridge stopped — live tracking about to break',
    body: `Phone last delivered a token ${agoTxt}; ${lifeTxt}. Check the minting phone.`,
    recoveredTitle: 'Token bridge recovered',
    recoveredBody: 'The phone is delivering fresh tokens again.',
  });
}

/**
 * Rule 4: the operator is rejecting our tokens — most likely a blocked device fingerprint.
 *
 * Rule 3 only sees the bridge *stop*. On 2026-09-29 the phone kept minting and pushing a fresh
 * token every 3 minutes, so rule 3 stayed quiet, while Google had blocked the device's Play
 * Integrity fingerprint and the operator answered 401 to every one of them for about seven hours.
 * Rule 1 did see "API down", but blamed the operator and said nothing about what to do. This rule
 * fires on the specific signature — several *different* tokens rejected in a row with no success
 * between — and names the fix: refresh the fingerprint on the phone (the module's recovery path).
 */
export const REJECTED_TOKENS_MIN = Number(env.WATCH_REJECTED_TOKENS || 3);
export const REJECTED_FOR_MS = Number(env.WATCH_REJECTED_MS || 6 * 60 * 1000);
function checkTokenRejected() {
  if (Date.now() - startedAt < START_GRACE_MS) return null;
  const st = authBreaker.status();
  const bad = st.rejectedTokens >= REJECTED_TOKENS_MIN && st.rejectedForMs >= REJECTED_FOR_MS;
  return step('token-rejected', bad, {
    confirm: 1,
    title: 'Operator is rejecting fresh tokens — fingerprint likely blocked',
    body: `${st.rejectedTokens} different tokens in a row got HTTP 401 over ${Math.round(st.rejectedForMs / 60000)} min. `
      + 'The phone is minting fine, so this is not the bridge: run the module fingerprint refresh (Integrity Box) on the phone.',
    recoveredTitle: 'Tokens accepted again',
    recoveredBody: 'The operator is accepting tokens again.',
  });
}

let timer = null;
let running = false;

/** One pass of every rule. Exported so a test, or the dashboard, can run it on demand. */
export async function check() {
  if (running) return [];
  running = true;
  const sent = [];
  try {
    for (const note of [checkUpstream(), checkClientErrors(), checkToken(), checkTokenRejected()]) {
      if (!note) continue;
      sent.push(note.title);
      try {
        // eslint-disable-next-line no-await-in-loop
        await push.notifyOwner({ ...note, tag: 'st-ops' });
      } catch (e) {
        // A failed alert must never take the server with it, but it has to be visible somewhere:
        // an alerting system that fails quietly is worse than none, because it is trusted.
        console.error(JSON.stringify({
          at: new Date().toISOString(), level: 'error', msg: 'owner alert failed',
          error: e?.message || String(e),
        }));
      }
    }
  } finally {
    running = false;
  }
  return sent;
}

export function start() {
  if (timer || !push.enabled) return;
  timer = setInterval(() => { check().catch(() => {}); }, INTERVAL_MS);
  timer.unref?.();
}

export function stop() {
  if (timer) clearInterval(timer);
  timer = null;
}

/** What the dashboard shows: whether anyone is listening, and what is firing right now. */
export function status() {
  return {
    enabled: push.enabled,
    devices: ownerSubs.count(),
    rules: [...state.entries()].map(([id, s]) => ({
      id, firing: s.firing, since: s.since || 0,
    })),
  };
}
