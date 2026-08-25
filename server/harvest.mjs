/**
 * Builds an observed timetable from services that have already run.
 *
 * The published schedule is a plan. What a commuter needs is what actually happens — and the
 * operator's own trip feed answers that, because it reports the real time a bus reached each
 * stop it has passed. Every one of those is a free observation; nothing has to be inferred.
 *
 * Until now those observations were only recorded when a rider happened to open a route view,
 * which needs trip context that typing a plate never provides. In a full day of traffic that
 * produced none at all. This collects them deliberately instead.
 *
 * **What makes it cheap.** It harvests only routes people actually search, only services that
 * have already departed (a bus yet to leave has nothing to report), and only once per service
 * per day — the unique index on `arrivals` makes a repeat a no-op, so there is no value in
 * asking twice. A busy route yields its whole day for roughly one request per service.
 *
 */

import { gsrtc, ymd } from './upstream.mjs';

const env = process.env;

export const config = {
  enabled: env.HARVEST_ENABLED !== '0',
  // Running more often does not multiply the work: a service already harvested is refused by
  // the unique index, so the day's total is bounded by how many *distinct* services run on the
  // chosen routes — a few hundred — however frequently the loop wakes up. A shorter interval
  // just spreads that same work out and catches each service sooner after it finishes.
  everyMs: Math.max(60000, Number(env.HARVEST_INTERVAL_MS) || 2 * 60000),
  routes: Math.max(1, Number(env.HARVEST_ROUTES) || 10),
  perRun: Math.max(1, Number(env.HARVEST_PER_RUN) || 15),
  spacingMs: 1200,
};

let timer = null;
let running = false;
const counters = { runs: 0, trips: 0, arrivals: 0, errors: 0 };

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms).unref?.(); });

/** Minutes since midnight IST, for comparing against a timetable's clock times. */
const IST_CLOCK = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function nowMinutesIST() {
  const [h, m] = IST_CLOCK.format(new Date()).split(':').map(Number);
  return h * 60 + m;
}

function clockToMinutes(value) {
  const m = /(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP])M/i.exec(String(value || '').trim());
  if (!m) return null;
  let hour = Number(m[1]) % 12;
  if (/p/i.test(m[3])) hour += 12;
  return hour * 60 + Number(m[2]);
}

/**
 * Routes that are always harvested, whatever the day's popularity looks like.
 *
 * Morbi and Rajkot in both directions: it is the corridor this app's community actually rides,
 * and leaving it to popularity meant it could be missed on a quiet morning or straight after a
 * restart, when the day's metrics are still empty. A timetable is only worth building if it is
 * built every day without a gap — one missing day is a hole in every median that follows.
 */
const PINNED = (env.HARVEST_PINNED || '470>462,462>470')
  .split(',').map((pair) => pair.trim().split('>'))
  .filter(([from, to]) => /^\d+$/.test(from || '') && /^\d+$/.test(to || ''));

/**
 * The station pairs worth harvesting: the pinned corridor first, then whatever people are
 * actually searching. Popularity is the right selector for the rest — an observed timetable
 * for a route nobody travels helps nobody.
 */
function topRoutes(db, limit) {
  const seen = new Set();
  const out = [];
  const add = ([from, to]) => {
    const key = `${from}>${to}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push([from, to]);
  };

  PINNED.forEach(add);
  db.metrics.top('route', { day: db.today(), limit: limit * 2 })
    .map((r) => String(r.key).split('>'))
    .filter(([from, to]) => /^\d+$/.test(from) && /^\d+$/.test(to))
    .forEach(add);

  return out.slice(0, Math.max(limit, PINNED.length));
}

/**
 * Services on this route that have already left, most recently first.
 *
 * A bus still to depart has reported nothing yet, and one that left ten hours ago was harvested
 * on an earlier pass. The window keeps each run to services whose data is both complete and new.
 */
function departedRecently(rows, { minAgo = 3, maxAgo = 900 } = {}) {
  const now = nowMinutesIST();
  return rows
    .map((row) => ({ row, at: clockToMinutes(row.ArrivalTime) }))
    .filter(({ row, at }) => {
      if (at == null || !row.TripId || !row.BusNo) return false;
      // Wrapped, because the clock does. At 00:15 a bus that left at 23:45 is fifteen minutes
      // in the past, not fourteen hundred in the future — and the plain subtraction made every
      // late-night service invisible to the harvester, permanently.
      const ago = ((now - at) + 1440) % 1440;
      return ago >= minAgo && ago <= maxAgo;
    })
    .sort((a, b) => (((now - a.at) + 1440) % 1440) - (((now - b.at) + 1440) % 1440))
    .map(({ row }) => row);
}

async function harvestRoute(db, from, to) {
  const rows = await gsrtc.timetable({ from, to, date: ymd(), pageSize: '80' });
  const candidates = departedRecently(rows || []).slice(0, config.perRun);

  for (const row of candidates) {
    const plate = String(row.BusNo || '').trim();
    const route = String(row.RouteName || '').trim();
    if (!plate || !route) continue;
    // The scheduled departure is what identifies this service among all the others on the route.
    const schedMin = clockToMinutes(row.ArrivalTime);

    try {
      const stops = await gsrtc.tripDetails({
        tripId: row.TripId, status: '1', start: row.ArrivalTimeAtBoarding,
      });
      counters.trips += 1;

      for (const stop of stops || []) {
        const arrivedMin = clockToMinutes(stop.ArrivedTime);
        const stopName = String(stop.LocationName || '').trim();
        if (arrivedMin === null || !stopName) continue;
        // A repeat for the same bus, stop and day is refused by the unique index, so a service
        // seen on an earlier pass costs nothing but the insert attempt.
        if (db.arrivals.record({
          plate, route, stopName, serviceDay: ymd(), arrivedMin, schedMin,
        })) counters.arrivals += 1;
      }
    } catch {
      counters.errors += 1;
    }
    await sleep(config.spacingMs);
  }
}

async function tick(db) {
  if (running) return;
  running = true;
  counters.runs += 1;
  try {
    for (const [from, to] of topRoutes(db, config.routes)) {
      try {
        await harvestRoute(db, from, to);
      } catch {
        counters.errors += 1;
      }
      await sleep(config.spacingMs);
    }
  } finally {
    running = false;
  }
}

export function start(db) {
  if (!config.enabled || timer) return;
  // Well after boot, so a deploy is never a burst.
  setTimeout(() => tick(db).catch(() => {}), 90000).unref();
  timer = setInterval(() => tick(db).catch(() => {}), config.everyMs);
  timer.unref();
}

export function stop() {
  clearInterval(timer);
  timer = null;
}

export const stats = () => ({
  enabled: config.enabled,
  everyMin: Math.round(config.everyMs / 60000),
  routes: config.routes,
  ...counters,
});
