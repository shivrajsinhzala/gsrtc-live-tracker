/**
 * Circuit breaker for an upstream that keeps rejecting our token.
 *
 * On 2026-09-29 the operator answered 401 to ~22,400 calls in about seven hours (~3,500/hour)
 * because the token in memory had been rejected and every rider request, tracker poll and probe
 * kept sending it anyway. Nothing about the requests could succeed until a new token arrived, so
 * sending them only hammered the operator and slowed every rider's failure.
 *
 * Behaviour: after a 401 for token T, calls carrying T fail fast (no network) for `cooldownMs`.
 * Once the cooldown passes, exactly one call is let through as a probe and the window re-arms, so
 * recovery is detected within one cooldown of the operator coming back. A different token (the
 * bridge phone pushed a fresh one) closes the breaker immediately.
 *
 * It also keeps a *streak*: how many different tokens in a row the operator has rejected with no
 * acceptance in between. One rejected token is an expiry; several fresh ones in a row means the
 * tokens themselves are being refused, which is what a blocked Play Integrity device fingerprint
 * looks like (the phone kept minting and pushing perfectly valid-looking tokens all morning on
 * 2026-09-29 while the operator answered 401 to every one). The watcher reads this to tell the
 * owner the real cause instead of a generic "API is down".
 *
 * Pure and clock-injectable so it is covered by `npm test`.
 */

export function createAuthBreaker({ cooldownMs = 30_000, now = () => Date.now() } = {}) {
  let token = '';
  let until = 0;
  let trips = 0;
  let streak = new Set();     // distinct tokens rejected since the operator last accepted one
  let streakSince = 0;

  return {
    /** True when a call carrying `t` should be refused without touching the network. */
    shouldBlock(t) {
      if (!t || t !== token) return false;
      const at = now();
      if (at < until) return true;
      until = at + cooldownMs;     // half-open: this caller is the probe, re-arm for the rest
      return false;
    },
    /** The operator answered 401 for `t`. */
    recordRejected(t) {
      if (!t) return;
      token = t;
      until = now() + cooldownMs;
      trips += 1;
      if (!streak.size) streakSince = now();
      if (streak.size < 50) streak.add(t);
    },
    /** The operator accepted `t` (any non-401 answer): the token is fine, close the breaker. */
    recordAccepted(t) {
      if (!t) return;
      if (t === token) { token = ''; until = 0; }
      streak = new Set();      // any accepted token means tokens are working again
      streakSince = 0;
    },
    status() {
      return {
        open: Boolean(token) && now() < until,
        trips,
        retryInMs: Math.max(0, until - now()),
        rejectedTokens: streak.size,
        rejectedForMs: streak.size ? now() - streakSince : 0,
      };
    },
  };
}

/** The process-wide breaker: upstream.mjs feeds it, watch.mjs and /api/health read it. */
export const authBreaker = createAuthBreaker({ cooldownMs: Number(process.env.AUTH_BREAKER_MS) || 30_000 });
