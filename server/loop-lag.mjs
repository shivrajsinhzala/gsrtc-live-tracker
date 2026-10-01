/**
 * Event-loop stall detector.
 *
 * The server is one thread. Anything synchronous that runs long — a SQLite scan, a big JSON parse —
 * stops every request, including `/api/health`, until it finishes, and from the outside that looks
 * like nginx "upstream timed out" on endpoints that do no work at all. A retention DELETE that did a
 * full table scan froze the app for 66 seconds this way and nothing logged it, because a stalled
 * process cannot log. This notices afterwards: a timer that should fire every 250 ms and fires late
 * tells us how long the loop was held, and it is reported both in the log and in /api/health.
 */

import { monitorEventLoopDelay } from 'node:perf_hooks';

const TICK_MS = 250;
const STALL_MS = Number(process.env.LOOP_STALL_MS || 1000);

const histogram = monitorEventLoopDelay({ resolution: 20 });
let started = false;
let stalls = 0;
let worstStallMs = 0;
let lastStallAt = 0;
let lastStallMs = 0;

/** `onStall(lagMs)` is called for every stall at or above LOOP_STALL_MS (default one second). */
export function start(onStall = () => {}) {
  if (started) return;
  started = true;
  histogram.enable();
  let expected = Date.now() + TICK_MS;
  setInterval(() => {
    const lag = Date.now() - expected;
    expected = Date.now() + TICK_MS;
    if (lag >= STALL_MS) {
      stalls += 1;
      lastStallAt = Date.now();
      lastStallMs = Math.round(lag);
      if (lag > worstStallMs) worstStallMs = Math.round(lag);
      try { onStall(Math.round(lag)); } catch { /* reporting must never throw into the timer */ }
    }
  }, TICK_MS).unref();
}

export function stats() {
  const ms = (ns) => (Number.isFinite(ns) ? Math.round(ns / 1e6) : 0);
  return {
    p99Ms: ms(histogram.percentile(99)),
    maxMs: ms(histogram.max),
    stalls,
    worstStallMs,
    lastStallMs,
    lastStallAt,
  };
}
