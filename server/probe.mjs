/**
 * Active health checks, so the status page can answer at 3am as well as at rush hour.
 *
 * **Only what real traffic has not already exercised.** A fixed round of every endpoint on a
 * timer would add roughly fourteen thousand synthetic requests a day to an API this app reuses
 * without an agreement, purely to power a widget — and during the hours anyone is looking at
 * the status, organic traffic has already answered the question for free. So a probe fires only
 * for a method nothing has called recently, which means it is close to silent by day and does
 * the work at night when the app is idle.
 *
 * Probes deliberately do not go through the HTTP layer: they call the upstream client directly,
 * so they are recorded by `uptime` (which is the point) and are invisible to the request
 * counters, the plate popularity tallies and the per-device analytics (which is also the point
 * — synthetic traffic in a usage report is a lie about how the app is used).
 */

import { gsrtc, ymd } from './upstream.mjs';
import * as uptime from './uptime.mjs';

const env = process.env;

export const config = {
  enabled: env.PROBE_ENABLED !== '0',
  everyMs: Math.max(30000, Number(env.PROBE_INTERVAL_MS) || 60000),
  // A method called organically inside this window needs no probe: real traffic just proved it.
  staleMs: Math.max(45000, Number(env.PROBE_STALE_MS) || 2 * 60 * 1000),
  spacingMs: 1500,
};

/**
 * One safe, cheap call per method.
 *
 * Each is a read that the app makes constantly anyway, with arguments chosen to be as light as
 * possible — a well-known station name rather than a broad search, a single plate rather than
 * the whole fleet.
 */
const CHECKS = [
  ['GetStationList_V1', () => gsrtc.stations('Rajkot')],
  ['GetBusServiceTypeList', () => gsrtc.serviceTypes()],
  ['GetNearByDepotList_V1', () => gsrtc.nearbyStations(22.3039, 70.8022)],
  ['GetVehicleCurrentStatus_V1', () => gsrtc.vehicleStatus('GJ-18-ZT-1028')],
  // A real two-station search, kept to one small page. Rajkot to Morbi is the busiest pair in
  // the app's own numbers, so this is a query the operator serves constantly anyway.
  ['Page_GetSourceDestinationWiseBusList_V1',
    () => gsrtc.timetable({ from: '470', to: '462', date: ymd(), pageSize: '1' })],
  // GetBusTrackerDetails_V1 is deliberately absent: it needs a TripId from a service that is
  // actually running, so there is no cheap synthetic call. It reports on organic traffic only,
  // and shows as "not used recently" the rest of the time, which is the honest answer.
];

let timer = null;
let running = false;

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms).unref?.(); });

async function tick() {
  if (running) return;
  running = true;
  try {
    const seen = Object.fromEntries(uptime.all().map((s) => [s.id, s.lastOkAt || s.lastFailAt || 0]));
    const stale = CHECKS.filter(([method]) => Date.now() - (seen[method] || 0) > config.staleMs);

    for (const [, run] of stale) {
      // Errors are the observation, not a failure of the probe — `call()` has already recorded
      // the outcome by the time it throws.
      await run().catch(() => {});
      // Spaced out rather than fired together: a burst of parallel requests is the shape of
      // traffic that gets an unofficial client noticed.
      await sleep(config.spacingMs);
    }
  } finally {
    running = false;
  }
}

/**
 * Refreshes anything stale, without making the caller wait.
 *
 * Called when someone actually opens the status panel, which is the one moment the answer has
 * to be current. The periodic timer keeps things warm; this closes the gap between "the last
 * check was a minute ago" and "somebody is looking right now". It returns immediately — a
 * status page that hangs while it probes a backend that is down is the worst of both.
 */
export function refreshIfStale() {
  if (!config.enabled) return;
  tick().catch(() => {});
}

export function start() {
  if (!config.enabled || timer) return;
  // Not immediately on boot: a deploy restarts the process, and probing every method the moment
  // it comes up turns each release into a burst.
  setTimeout(tick, 20000).unref();
  timer = setInterval(tick, config.everyMs);
  timer.unref();
}

export function stop() {
  clearInterval(timer);
  timer = null;
}

export const stats = () => ({
  enabled: config.enabled,
  everySec: Math.round(config.everyMs / 1000),
  staleAfterSec: Math.round(config.staleMs / 1000),
  checks: CHECKS.length,
});
