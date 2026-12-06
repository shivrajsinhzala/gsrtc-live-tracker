/**
 * Whether the operator's API is actually answering, per method.
 *
 * This app is a window onto someone else's system, reused without an agreement, and the whole
 * thing stops working the moment that system does. When that happens the app looks broken —
 * riders blame the app, not the backend it depends on — so the point of this is to be able to
 * say "GSRTC is not answering right now" instead of showing an empty screen and no explanation.
 *
 * Rolling windows in memory rather than rows in a table: the question is "is it working *now*",
 * which needs the last few minutes, not a year of history. A restart losing it is correct — a
 * process that just started genuinely does not know yet.
 */

// At one probe a minute this is a rolling hour, which is the span an uptime figure should
// cover: long enough to survive a single blip, short enough to still mean "right now".
const WINDOW = 60;           // samples kept per method
const STALE_MS = 6 * 60 * 1000;   // six missed probes is a fault, not a quiet patch

/** Method name to something a rider could read. Unknown methods fall back to the raw name. */
const LABELS = {
  GetVehicleCurrentStatus_V1: 'Live bus positions',
  VehicleMaster_V1: 'Bus list',
  GetStationList_V1: 'Station search',
  Page_GetSourceDestinationWiseBusList_V1: 'Timetables',
  GetBusServiceTypeList: 'Service types',
  GetNearByDepotList_V1: 'Nearby stations',
  // Route-and-stops used to be GetBusTrackerDetails_V1, which the operator switched off (it answers
  // HTTP 404). The stop list now comes from the reservation service's schedule lookup, so that is
  // the call this label measures.
  GetServiceDetailsByTripCode: 'Route and stops',
  GetBusTrackerDetails_V1: 'Route and stops (retired call)',
  Page_GetDepotWiseBusList: 'Depot departures',
};

/** The handful that riders actually depend on, in the order they matter. */
const HEADLINE = [
  'GetVehicleCurrentStatus_V1',
  'Page_GetSourceDestinationWiseBusList_V1',
  'GetServiceDetailsByTripCode',
  'GetStationList_V1',
  'GetNearByDepotList_V1',
  'Page_GetDepotWiseBusList',
];

const services = new Map();

const blank = () => ({ samples: [], lastOkAt: 0, lastFailAt: 0, lastError: '', calls: 0, dataErrors: 0 });

export function record(method, ok, ms, error = '', { dataError = false } = {}) {
  const s = services.get(method) || blank();
  if (dataError) s.dataErrors = (s.dataErrors || 0) + 1;
  s.samples.push(ok ? 1 : 0);
  if (s.samples.length > WINDOW) s.samples.shift();
  s.calls += 1;
  if (ok) s.lastOkAt = Date.now();
  else { s.lastFailAt = Date.now(); s.lastError = String(error).slice(0, 120); }
  if (typeof ms === 'number') {
    s.times = s.times || [];
    s.times.push(ms);
    if (s.times.length > WINDOW) s.times.shift();
  }
  services.set(method, s);
}

export function stateOf(s) {
  if (!s || !s.samples || !s.samples.length) return 'unknown';

  let consecutiveSuccesses = 0;
  let consecutiveFailures = 0;
  for (let i = s.samples.length - 1; i >= 0; i--) {
    if (s.samples[i] === 1) {
      if (consecutiveFailures === 0) consecutiveSuccesses += 1;
      else break;
    } else {
      if (consecutiveSuccesses === 0) consecutiveFailures += 1;
      else break;
    }
  }

  // Sustained hard failure -> down
  if (consecutiveFailures >= 3) return 'down';

  // Recent evaluation window (last 12 calls) to judge active health
  const recent = s.samples.slice(-12);
  const recentFailures = recent.filter((v) => v === 0).length;

  // Severe recent failures -> down
  if (consecutiveFailures >= 2 && recentFailures >= 4) return 'down';

  // Fully healthy:
  // - 5+ consecutive successes (fully stabilized after any past issue), OR
  // - 0 failures in the recent window, OR
  // - 3+ consecutive successes with at most 1 isolated blip in the recent window
  if (consecutiveSuccesses >= 5 || recentFailures === 0 || (consecutiveSuccesses >= 3 && recentFailures <= 1)) {
    return 'ok';
  }

  // Starting to work: 2+ consecutive successes after prior outage
  if (consecutiveSuccesses >= 2) {
    return 'recovering';
  }

  // Flapping / intermittent failures / latest call failed -> degraded
  if (consecutiveFailures > 0 || recentFailures >= 2) {
    return 'degraded';
  }

  return 'ok';
}

export function calcUptimePct(s, state) {
  if (!s || !s.samples || !s.samples.length) return null;

  // Evaluate recent window (last 20 samples, matching the visible heartbeat range)
  const recent = s.samples.slice(-20);
  const okRecent = recent.filter((v) => v === 1).length;
  const recentPct = Math.round((okRecent / recent.length) * 100);

  let consecutiveSuccesses = 0;
  for (let i = s.samples.length - 1; i >= 0; i--) {
    if (s.samples[i] === 1) consecutiveSuccesses += 1;
    else break;
  }

  if (state === 'ok') {
    if (consecutiveSuccesses >= 5 || recent.every((v) => v === 1)) {
      return 100;
    }
    return Math.max(recentPct, 95);
  }

  if (state === 'recovering') {
    return Math.max(recentPct, 100);
  }

  if (state === 'down') {
    return Math.min(recentPct, 20);
  }

  return recentPct;
}

const median = (arr) => {
  if (!arr?.length) return null;
  const sorted = [...arr].sort((a, b) => a - b);
  return Math.round(sorted[Math.floor(sorted.length / 2)]);
};

/**
 * What the app shows riders.
 *
 * `overall` is the worst state among the methods people actually depend on. A rarely-used
 * method failing is not an outage, and calling it one would train everyone to ignore the dot.
 */
export function snapshot() {
  const list = HEADLINE.map((method) => {
    const s = services.get(method);
    const samples = s?.samples || [];
    const state = stateOf(s);
    return {
      id: method,
      name: LABELS[method] || method,
      state,
      uptimePct: calcUptimePct(s, state),
      samples: samples.length,
      // The outcomes themselves, oldest first, so the app can draw a heartbeat rather than
      // quote an average. A run of failures and the same count scattered across an hour mean
      // very different things, and only the sequence shows which one happened.
      beats: samples.slice(-24),
      medianMs: median(s?.times),
      lastOkAt: s?.lastOkAt || 0,
      lastFailAt: s?.lastFailAt || 0,
    };
  });

  const rank = { down: 4, degraded: 3, recovering: 2, idle: 1, unknown: 0, ok: 0 };
  const worst = list.reduce((acc, x) => (rank[x.state] > rank[acc] ? x.state : acc), 'ok');
  // "idle" is an absence of evidence, not a fault; it must not colour the dot amber.
  let overall = worst === 'idle' ? 'ok' : worst;

  // If services are starting to see green, do not keep showing orange ('degraded') or red
  // ('down'): show green 'recovering' ("API starting to work") or 'ok' ("All systems normal").
  //
  // "Starting to work" uses the same bar stateOf() uses for a single method — two consecutive
  // successes, not one. A lone good probe in the middle of an outage is a blip, and turning the
  // dot green on it told riders things were fine seconds before the next failure.
  const active = list.filter((x) => x.samples > 0);
  const lastTwoGreen = (x) => x.beats.length >= 2 && x.beats.slice(-2).every((b) => b === 1);
  const allRecentGreen = active.length > 0 && active.every(lastTwoGreen);
  const coreMethods = ['GetVehicleCurrentStatus_V1', 'GetServiceDetailsByTripCode', 'Page_GetSourceDestinationWiseBusList_V1'];
  const coreServices = active.filter((x) => coreMethods.includes(x.id));
  const coreGreen = coreServices.length > 0
    && coreServices.every((x) => lastTwoGreen(x) || x.state === 'ok' || x.state === 'recovering');

  if (allRecentGreen) {
    overall = active.every((x) => x.state === 'ok') ? 'ok' : 'recovering';
  } else if (coreGreen && (overall === 'down' || overall === 'degraded')) {
    const greenCount = active.filter(lastTwoGreen).length;
    if (greenCount / active.length >= 0.5) overall = 'recovering';
  }

  // If live bus positions and route details are answering, the core tracking system is NOT down.
  // Demote 'down' to 'degraded' ("Some services are slow") rather than falsely declaring a total outage.
  const trackingOk = list.find((x) => x.id === 'GetVehicleCurrentStatus_V1')?.state === 'ok';
  const routesOk = list.find((x) => x.id === 'GetServiceDetailsByTripCode')?.state === 'ok';
  if (overall === 'down' && trackingOk && routesOk) {
    overall = 'degraded';
  }

  return {
    overall,
    checkedAt: Date.now(),
    services: list,
  };
}

/**
 * Downgrade a whole-system "down" to "limited" when live GPS tracking is blocked/unavailable
 * while scheduled timetables, route details, or harvested dispatches still answer.
 */
export function limitedOverall(snap, { conductorsEnabled = false, dispatchedCount = 0 } = {}) {
  if (!snap || snap.overall !== 'down') return snap;
  const byId = new Map((snap.services || []).map((s) => [s.id, s]));
  const trackingDown = byId.get('GetVehicleCurrentStatus_V1')?.state === 'down';
  const schedulesWorking = ['Page_GetSourceDestinationWiseBusList_V1', 'GetServiceDetailsByTripCode']
    .every((id) => {
      const st = byId.get(id)?.state;
      return st === 'ok' || st === 'recovering';
    });
  if ((trackingDown && schedulesWorking) || (conductorsEnabled && dispatchedCount > 200)) {
    snap.overall = 'limited';
  }
  return snap;
}

/** Everything, including methods not in the headline list — for the owner dashboard. */
export function all() {
  return [...services.entries()].map(([method, s]) => ({
    id: method,
    name: LABELS[method] || method,
    state: stateOf(s),
    calls: s.calls,
    // Answered-but-unusable replies. Sustained ones mean the credentials have rotated, not that
    // the operator is offline — the owner needs to see that; riders do not.
    dataErrors: s.dataErrors || 0,
    medianMs: median(s.times),
    lastError: s.lastError,
    lastOkAt: s.lastOkAt,
    lastFailAt: s.lastFailAt,
  })).sort((a, b) => b.calls - a.calls);
}
