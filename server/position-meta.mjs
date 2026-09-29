/**
 * How much a served bus position should be trusted.
 *
 * `asOf` is when the operator last actually confirmed the position (epoch ms), `source` says which
 * path produced it ('live' fetch, 'cache', the tracker's 'tracker' snapshot, or a 'fallback' that
 * has no GPS at all: a dispatch record, a depot-derived guess, a last-known station). The client
 * uses this to decide whether the fix may be called "live" and how old to say it is.
 *
 * Why this exists (2026-09-29): with the operator rejecting our token, old cached copies, the
 * tracker's last snapshot and GPS-less fallbacks were all returned looking exactly like a live fix.
 * The app stamped each "now", showed a green "Live, updated 12s ago", and the status page read
 * 100% for live positions, while the official app showed the bus somewhere else.
 */
export const POSITION_STALE_MS = 90_000;

export function positionMeta(asOf, source, stale = false, now = Date.now()) {
  const at = Number(asOf) || null;
  return { asOf: at, source, stale: Boolean(stale) || !at || (now - at) > POSITION_STALE_MS };
}
