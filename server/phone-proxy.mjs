/**
 * Residential egress via the token-bridge phone.
 *
 * The operator's edge (Google Cloud Armor, `via: 1.1 google`) returns a generic 403 block page to
 * requests from datacenter/cloud IP ranges — which now includes our Oracle VM and Cloudflare's
 * egress — while letting residential/mobile IPs through to the app (which then does ordinary Bearer
 * auth). The token-bridge phone is on a mobile connection, so it — and only it — can reach the
 * upstream. See the [[gsrtc-edge-ip-asn-block]] note.
 *
 * Because the phone sits behind mobile-carrier NAT and cannot be dialled inbound, this is a PULL
 * tunnel, not a push proxy:
 *   1. `sendUpstream()` on the VM calls enqueue() and awaits a result.
 *   2. The phone long-polls poll() for queued jobs.
 *   3. The phone runs each job with its own curl, from its residential IP, and posts the raw
 *      response back to complete().
 *
 * The token stays server-side: the VM injects Authorization into each job's headers, so the phone
 * only replays what it is handed and never has to decrypt or hold the token itself.
 */

const env = process.env;

// Read from process.env lazily, not captured at import time: this module is evaluated during the
// import graph, before upstream.mjs's body runs loadEnvFile(), so a value captured here would miss
// a flag that lives only in .env. `override` lets an admin toggle it at runtime.
let override = null;
// The phone counts as reachable if it has polled within this window. When it has not (off, offline,
// Doze), sendUpstream falls back to the direct path so behaviour degrades predictably.
const PHONE_ALIVE_MS = Number(env.PROXY_PHONE_ALIVE_MS || 45000);

let seq = 0;
const pending = new Map(); // id -> { job, resolve, reject, timer, dispatchedAt }
const waiters = new Set(); // live long-poll wakeups waiting for the next enqueue
let lastPollAt = 0;
const stats = { enqueued: 0, dispatched: 0, completed: 0, timedOut: 0 };
// Round-trip time of recent jobs, enqueue to answer. Without it "the phone path is slow" is a guess:
// the server's own request logs time the long-poll, not the work, so a 6s poll looks like a 6s job.
const LATENCY_WINDOW = 200;
const latencies = [];
const recordLatency = (ms) => { latencies.push(ms); if (latencies.length > LATENCY_WINDOW) latencies.shift(); };
function latencySummary() {
  if (!latencies.length) return { samples: 0, p50Ms: null, p90Ms: null };
  const sorted = [...latencies].sort((a, b) => a - b);
  const at = (q) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]);
  return { samples: sorted.length, p50Ms: at(0.5), p90Ms: at(0.9) };
}

export function isEnabled() { return override !== null ? override : process.env.PROXY_VIA_PHONE === '1'; }
export function setEnabled(v) { override = Boolean(v); }
export function isPhoneAlive() { return lastPollAt > 0 && (Date.now() - lastPollAt) < PHONE_ALIVE_MS; }

export function getStatus() {
  return {
    enabled: isEnabled(),
    phoneAlive: isPhoneAlive(),
    lastPollAgoSeconds: lastPollAt ? Math.round((Date.now() - lastPollAt) / 1000) : null,
    pending: pending.size,
    idleWaiters: waiters.size,
    ...stats,
    latency: latencySummary(),
  };
}

/**
 * Queue one upstream POST for the phone to run, and resolve with { status, body } when the phone
 * returns it. Rejects after `timeoutMs` so a stuck/absent phone surfaces as a normal upstream
 * failure rather than hanging the caller.
 */
const MAX_PENDING_JOBS = 64;

export function enqueue({ host, path, headers, body }, timeoutMs = 9000) {
  if (pending.size >= MAX_PENDING_JOBS) {
    return Promise.reject(new Error('phone proxy queue full'));
  }
  return new Promise((resolve, reject) => {
    const id = `j${Date.now().toString(36)}${(seq++).toString(36)}`;
    const timer = setTimeout(() => {
      if (pending.delete(id)) {
        stats.timedOut++;
        const err = new Error('phone proxy timeout');
        err.timedOut = true;
        reject(err);
      }
    }, timeoutMs);
    pending.set(id, { job: { id, host, path, headers, body }, resolve, reject, timer, dispatchedAt: 0, enqueuedAt: Date.now() });
    stats.enqueued++;
    // Wake one waiting poll so the phone picks the job up immediately instead of after its
    // long-poll times out (which would be well past this job's own timeout).
    for (const wake of waiters) { wake(); break; }
  });
}

/**
 * Hand the phone up to `max` not-yet-dispatched jobs. If none are queued, wait up to `waitMs` for
 * one to arrive (long-poll) before returning []. Returns raw job objects; the HTTP layer formats
 * them for the wire.
 */
export async function poll({ max = 8, waitMs = 25000 } = {}) {
  lastPollAt = Date.now();
  const collect = () => {
    const out = [];
    for (const p of pending.values()) {
      if (p.dispatchedAt) continue;
      p.dispatchedAt = Date.now();
      stats.dispatched++;
      out.push(p.job);
      if (out.length >= max) break;
    }
    // If undispatched jobs still remain in pending and other workers are waiting, wake the next worker
    let hasMore = false;
    for (const p of pending.values()) {
      if (!p.dispatchedAt) { hasMore = true; break; }
    }
    if (hasMore) {
      for (const wake of waiters) { wake(); break; }
    }
    return out;
  };

  let jobs = collect();
  if (jobs.length) return jobs;

  // No work yet — wait for the next enqueue (or waitMs). The waiter removes itself from the set
  // when it fires, so `waiters` never accumulates stale callbacks that would swallow a wake.
  await new Promise((res) => {
    const finish = () => {
      if (!waiters.has(finish)) return;
      waiters.delete(finish);
      clearTimeout(t);
      res();
    };
    const t = setTimeout(finish, waitMs);
    waiters.add(finish);
  });
  lastPollAt = Date.now();
  return collect();
}

/** Resolve a queued job with the phone's response. `body` is the decoded response text. */
export function complete(id, status, body) {
  const p = pending.get(id);
  if (!p) return false;
  clearTimeout(p.timer);
  pending.delete(id);
  stats.completed++;
  recordLatency(Date.now() - p.enqueuedAt);
  p.resolve({ status: Number(status) || 0, body: String(body || '') });
  return true;
}
