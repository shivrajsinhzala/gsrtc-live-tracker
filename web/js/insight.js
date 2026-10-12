/* Derived intelligence.
 *
 * The operator gives us a position, a stop list with cumulative distances, and a schedule.
 * It does not tell you the thing you actually want to know: when will this bus reach *my* stop,
 * and is it late. Everything in here is computed from those three inputs, client-side.
 *
 * Pure functions, no DOM — so the numbers can be reasoned about (and corrected) in one place.
 * Every result carries a `confidence`, because an estimate presented as a fact is a lie.
 */

/** Great-circle distance in km. Lives here, not in ui.js, so this module stays DOM-free
    and the server can share exactly the same speed and movement maths. */
export function haversineKm(a, b, c, d) {
  let lat1, lng1, lat2, lng2;
  if (typeof a === 'number' && typeof b === 'number' && typeof c === 'number' && typeof d === 'number') {
    lat1 = a; lng1 = b; lat2 = c; lng2 = d;
  } else {
    lat1 = a?.lat ?? a?.latitude ?? 0;
    lng1 = a?.lng ?? a?.lon ?? a?.longitude ?? 0;
    lat2 = b?.lat ?? b?.latitude ?? 0;
    lng2 = b?.lng ?? b?.lon ?? b?.longitude ?? 0;
  }
  const R = 6371, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  const la1 = lat1 * rad, la2 = lat2 * rad;
  const x = Math.min(1, Math.max(0, Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2));
  return 2 * R * Math.asin(Math.sqrt(x));
}

const MIN_USABLE_KMH = 8;      // below this, the "speed" is GPS jitter or a tea stop
const MAX_PLAUSIBLE_KMH = 110; // an ST bus doing more than this is a bad fix, not a fast bus
// Against straight lines between sparse stops, a bus on a perfectly normal road can sit this
// far from the chord joining two of them. Wide, but it has to be.
const MAX_OFF_ROUTE_KM = 8;
// Against the real road, it does not: a bus is on the road or it is not. Anything past this
// is a bad fix or the wrong route entirely.
const MAX_OFF_ROAD_KM = 1.5;
// A stop should sit essentially on the road; further than this and the geometry is not for
// this route, so the whole road index is rejected rather than trusted selectively.
const MAX_STOP_OFF_ROAD_KM = 4.0;

/* ------------------------------------------------------------------ speed */

/**
 * Smoothed speed from the fixes we have collected this session.
 * Rejects the outliers a noisy consumer GPS feed produces, and reports how sure it is.
 */
export function speedFrom(fixes) {
  if (!fixes || fixes.length < 2) return { kmh: null, confidence: 'none' };

  const legs = [];
  for (let i = 1; i < fixes.length; i += 1) {
    const hours = (fixes[i].at - fixes[i - 1].at) / 3600000;
    if (hours <= 0) continue;
    const kmh = haversineKm(fixes[i - 1], fixes[i]) / hours;
    if (kmh <= MAX_PLAUSIBLE_KMH) legs.push(kmh);
  }
  if (!legs.length) return { kmh: null, confidence: 'none' };

  // Median over the recent window: one bad fix cannot drag the answer.
  const recent = legs.slice(-6).sort((a, b) => a - b);
  const mid = Math.floor(recent.length / 2);
  const kmh = recent.length % 2 ? recent[mid] : (recent[mid - 1] + recent[mid]) / 2;

  return {
    kmh,
    confidence: recent.length >= 4 ? 'good' : recent.length >= 2 ? 'fair' : 'low',
  };
}

/** Moving / stopped, and for how long — the question people actually ask a tracker. */
export function movementFrom(fixes, thresholdKm = 0.03) {
  if (!fixes || fixes.length < 2) return { state: 'unknown' };

  const last = fixes[fixes.length - 1];
  let stillSince = last.at;
  for (let i = fixes.length - 1; i > 0; i -= 1) {
    if (haversineKm(fixes[i - 1], last) > thresholdKm) break;
    stillSince = fixes[i - 1].at;
  }
  const stillForMs = Date.now() - stillSince;

  // Two fixes in the same spot is not yet "stopped" — wait for a real gap.
  if (haversineKm(fixes[0], last) <= thresholdKm && stillForMs > 90000) {
    return { state: 'stopped', stillForMs };
  }
  const { kmh, confidence } = speedFrom(fixes);
  if (kmh != null && kmh >= MIN_USABLE_KMH) return { state: 'moving', kmh, confidence };
  if (stillForMs > 90000) return { state: 'stopped', stillForMs };
  return { state: 'unknown' };
}

/* ------------------------------------------------------------------ the route */

/** "6:33PM" / " 6:33:41 PM" -> minutes since midnight, or null. */
export function parseStopTime(value) {
  const m = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(?:([AP])M)?/i.exec(String(value || '').trim());
  if (!m) return null;
  let h = Number(m[1]);
  if (m[4]) {
    h = h % 12;
    if (/p/i.test(m[4])) h += 12;
  }
  return h * 60 + Number(m[2]);
}

/** Parses duration string ("02:05:00", "1:15", "2h 5m", "45m") into integer minutes. */
export function parseDurationMinutes(value) {
  if (!value) return 0;
  const str = String(value).trim();
  const hmMatch = /(?:(\d+)\s*h(?:rs?)?)?\s*(?:(\d+)\s*m(?:in)?)?/i.exec(str);
  if (hmMatch && (hmMatch[1] != null || hmMatch[2] != null) && /[hm]/i.test(str)) {
    const h = Number(hmMatch[1] || 0);
    const m = Number(hmMatch[2] || 0);
    return h * 60 + m;
  }
  const parts = str.split(':').map(Number);
  if (parts.length >= 2 && !parts.some(Number.isNaN)) {
    return parts[0] * 60 + parts[1];
  }
  return 0;
}

/**
 * Calculates destination arrival time given departure time ("7:10 AM") and duration ("02:05:00").
 * Returns e.g. "9:15 AM", or empty string if inputs cannot be parsed.
 */
export function calcDestinationTime(departureTime, duration) {
  const depM = parseStopTime(departureTime);
  if (depM == null) return '';
  const durM = parseDurationMinutes(duration);
  if (durM <= 0) return '';
  const totalM = (depM + durM) % 1440;
  const h24 = Math.floor(totalM / 60);
  const min = totalM % 60;
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(min).padStart(2, '0')} ${ampm}`;
}

/**
 * Normalises the stop list into something arithmetic can be done on: cumulative km,
 * coordinates, and a *monotonic* schedule in minutes (an overnight run passes midnight,
 * so raw clock times go backwards and must be unwrapped before they can be compared).
 */
export function normaliseStops(rows) {
  const stops = [];
  let previous = null;
  let dayOffset = 0;

  rows.forEach((row, index) => {
    const km = parseFloat(row.Distance);
    const lat = parseFloat(row.LocationLat);
    const lng = parseFloat(row.LocationLong);
    let minutes = parseStopTime(row.ETA) ?? parseStopTime(row.ArrivedTime);

    if (minutes != null) {
      if (previous != null && minutes + dayOffset < previous) dayOffset += 1440;
      minutes += dayOffset;
      previous = minutes;
    }
    stops.push({
      index,
      name: row.LocationName,
      nameGu: row.LocationNameGuj,
      km: isFinite(km) ? km : null,
      lat: isFinite(lat) && lat !== 0 ? lat : null,
      lng: isFinite(lng) && lng !== 0 ? lng : null,
      scheduled: minutes,
    });
  });
  return stops;
}

/* ------------------------------------------------------------------ road geometry */

/**
 * Prepares a road polyline for repeated queries: cumulative distance at every vertex.
 *
 * Built once per route, then reused for every stop and every position fix. Without it each
 * lookup would re-walk six thousand points.
 */
export function buildRoadIndex(line) {
  if (!Array.isArray(line) || line.length < 2) return null;
  const points = line.filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng));
  if (points.length < 2) return null;

  const cumKm = new Array(points.length);
  cumKm[0] = 0;
  for (let i = 1; i < points.length; i += 1) {
    cumKm[i] = cumKm[i - 1] + haversineKm(
      { lat: points[i - 1][0], lng: points[i - 1][1] },
      { lat: points[i][0], lng: points[i][1] },
    );
  }
  return { points, cumKm, totalKm: cumKm[cumKm.length - 1] };
}

/**
 * Where a point sits on the road: distance along it, and how far off it the point is.
 *
 * This is what makes the estimates honest. Projecting onto straight lines between sparse
 * stops meant a bus following a perfectly normal road could look eight kilometres off course,
 * so the tolerance had to be set that wide — wide enough to accept genuinely wrong positions
 * too. Against the real road, "off route" means off route.
 */
export function snapToRoad(index, point) {
  if (!index || !point) return null;
  const { points, cumKm } = index;

  let best = { km: 0, offRouteKm: Infinity, vertex: 0 };
  for (let i = 1; i < points.length; i += 1) {
    const a = { lat: points[i - 1][0], lng: points[i - 1][1] };
    const b = { lat: points[i][0], lng: points[i][1] };
    const { fraction, offRouteKm } = projectOntoSegment(point, a, b);
    if (offRouteKm < best.offRouteKm) {
      const segmentKm = cumKm[i] - cumKm[i - 1];
      best = { km: cumKm[i - 1] + fraction * segmentKm, offRouteKm, vertex: i };
    }
  }
  return best;
}

/**
 * Positions the route's stops along the road, so distances between them are road distances
 * rather than straight lines. Returns null if the stops do not follow the road in order —
 * which means the geometry belongs to a different route and must not be trusted.
 */
export function placeStopsOnRoad(index, stops) {
  if (!index) return null;
  const placed = [];
  let previousKm = -1;
  for (const stop of stops) {
    if (stop.lat == null || stop.lng == null) return null;
    const snapped = snapToRoad(index, { lat: stop.lat, lng: stop.lng });
    if (!snapped || snapped.offRouteKm > MAX_STOP_OFF_ROAD_KM) return null;
    if (snapped.km < previousKm - 1) return null;   // stops out of order along the line
    previousKm = snapped.km;
    placed.push({ ...stop, roadKm: snapped.km });
  }
  return placed;
}

/** Where a point falls on the segment a→b: how far along (0–1) and how far off it (km). */
function projectOntoSegment(point, a, b) {
  const dx = b.lng - a.lng, dy = b.lat - a.lat;
  const lengthSquared = dx * dx + dy * dy;
  const fraction = lengthSquared > 0
    ? Math.min(1, Math.max(0, ((point.lng - a.lng) * dx + (point.lat - a.lat) * dy) / lengthSquared))
    : 0;
  const foot = { lat: a.lat + fraction * dy, lng: a.lng + fraction * dx };
  return { fraction, offRouteKm: haversineKm(point, foot) };
}

/**
 * Where the bus is on its line.
 *
 * Two sources, in order of trust:
 *   1. the operator's own "next stop", which beats anything we can infer;
 *   2. a geometric fit of the position against every segment of the stop chain.
 *
 * They are cross-checked against each other. When they disagree, or when the position sits
 * far off the line the stops describe (the stop list is sparse, so a real road can be many
 * kilometres from the straight line between two stops), the result says so — and everything
 * downstream declines to show a number rather than inventing one.
 */
export function locateOnRoute(stops, busPos, nextLocationName, roadIndex = null) {
  const usable = stops.filter((s) => s.km != null);
  if (!usable.length) return { km: null, nextIndex: -1, confidence: 'none' };

  const named = (nextLocationName || '').trim().toLowerCase();
  const anchorIndex = named
    ? stops.findIndex((s) => (s.name || '').trim().toLowerCase() === named)
    : -1;

  // With the real road, the fit is against the road itself and the tolerance can be tight.
  const onRoad = roadIndex ? snapToRoad(roadIndex, busPos) : null;
  let fit = null;
  if (onRoad) {
    const placed = placeStopsOnRoad(roadIndex, stops);
    if (placed) {
      // Translate road distance back onto the operator's own km scale, so every number
      // downstream — schedule interpolation, remaining distance — stays in one unit.
      let segment = 0;
      while (segment < placed.length - 2 && placed[segment + 1].roadKm <= onRoad.km) segment += 1;
      const a = placed[segment], b = placed[segment + 1];
      const span = b.roadKm - a.roadKm;
      const fraction = span > 0 ? Math.min(1, Math.max(0, (onRoad.km - a.roadKm) / span)) : 0;
      fit = {
        km: a.km + fraction * (b.km - a.km),
        offRouteKm: onRoad.offRouteKm,
        segment,
        viaRoad: true,
      };
    }
  }

  if (!fit && busPos) {
    for (let i = 0; i < stops.length - 1; i += 1) {
      const a = stops[i], b = stops[i + 1];
      if (a.lat == null || b.lat == null || a.km == null || b.km == null) continue;
      const { fraction, offRouteKm } = projectOntoSegment(busPos, a, b);
      if (!fit || offRouteKm < fit.offRouteKm) {
        fit = { km: a.km + fraction * (b.km - a.km), offRouteKm, segment: i };
      }
    }
  }

  // The tolerance depends on what we measured against.
  const tolerance = fit?.viaRoad ? MAX_OFF_ROAD_KM : MAX_OFF_ROUTE_KM;

  // The operator named the next stop: the bus is somewhere in the leg before it.
  if (anchorIndex > 0) {
    const from = stops[anchorIndex - 1].km;
    const to = stops[anchorIndex].km;
    // Agreement needs both: the fit lands in the right leg *and* the position is actually
    // near the line. A point a hundred kilometres away still projects somewhere.
    const agrees = fit && fit.offRouteKm <= tolerance && fit.km >= from - 5 && fit.km <= to + 5;
    return {
      km: agrees ? Math.min(Math.max(fit.km, from), to) : from,
      nextIndex: anchorIndex,
      confidence: agrees ? 'good' : 'fair',
    };
  }
  if (anchorIndex === 0) return { km: stops[0].km, nextIndex: 0, confidence: 'fair' };

  if (!fit) return { km: null, nextIndex: -1, confidence: 'none' };
  // No corroboration, and a fit that sits far from the line is not a position.
  return {
    km: fit.km,
    nextIndex: Math.min(fit.segment + 1, stops.length - 1),
    // A tight fit against the real road is worth more than a loose one against a chord.
    confidence: fit.offRouteKm > tolerance ? 'low' : (fit.viaRoad ? 'good' : 'fair'),
    viaRoad: Boolean(fit.viaRoad),
  };
}

/** The schedule, interpolated at an arbitrary point along the route. */
function scheduledMinutesAt(stops, km) {
  const timed = stops.filter((s) => s.km != null && s.scheduled != null);
  if (timed.length < 2 || km == null) return null;
  if (km <= timed[0].km) return timed[0].scheduled;

  for (let i = 1; i < timed.length; i += 1) {
    if (km <= timed[i].km) {
      const span = timed[i].km - timed[i - 1].km;
      const fraction = span > 0 ? (km - timed[i - 1].km) / span : 0;
      return timed[i - 1].scheduled + fraction * (timed[i].scheduled - timed[i - 1].scheduled);
    }
  }
  return timed[timed.length - 1].scheduled;
}

/** Returns minutes since midnight in Indian Standard Time (Asia/Kolkata). */
export function istNowMinutes(now = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
    }).formatToParts(now);
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? now.getHours());
    const m = Number(parts.find((p) => p.type === 'minute')?.value ?? now.getMinutes());
    return h * 60 + m;
  } catch {
    return now.getHours() * 60 + now.getMinutes();
  }
}

/** Minutes since midnight, on the same unwrapped scale the stop schedule uses (in IST). */
export function nowMinutes(stops, now = new Date()) {
  const raw = istNowMinutes(now);
  const first = stops?.find((s) => s.scheduled != null);
  // An overnight trip's schedule runs past 1440; drag "now" onto the same day if needed.
  if (first && first.scheduled > raw + 720) return raw + 1440;
  return raw;
}

/**
 * How late the bus is running, in minutes. Negative means early.
 * Compares the clock against where the schedule says it should be *at this point on the route*,
 * which is more honest than comparing against the last stop it happened to pass.
 */
export function delayMinutes(stops, busKm, confidence = 'good') {
  if (confidence === 'low' || confidence === 'none') return null;
  const expected = scheduledMinutesAt(stops, busKm);
  if (expected == null) return null;
  const delay = Math.round(nowMinutes(stops) - expected);
  // Beyond a couple of hours this is far more likely to be a schedule we misread than a
  // bus that is genuinely that late, so say nothing rather than something absurd.
  return Math.abs(delay) > 120 ? null : delay;
}

/**
 * When the bus reaches a given stop.
 *
 * Prefers the schedule shifted by the delay we just measured — that quietly accounts for the
 * dwell time and traffic the timetable was built around. Falls back to distance ÷ speed when
 * there is no usable schedule.
 */
export function etaToStop(stops, targetIndex, { busKm, delay, speedKmh } = {}) {
  const target = stops[targetIndex];
  if (!target || busKm == null || target.km == null) return null;

  const remainingKm = target.km - busKm;
  if (remainingKm <= 0) return { minutes: 0, remainingKm: 0, passed: true, confidence: 'good' };

  // Physical minimum duration constraint:
  // GSRTC buses cannot physically exceed 100 km/h on open expressways (governed at 75-80 km/h).
  // Any estimate that implies a higher speed is physically impossible and must be clamped.
  const minPhysicalMinutes = Math.ceil((remainingKm / 100) * 60);
  const effectiveSpeed = (speedKmh && speedKmh >= 25 && speedKmh <= 80) ? speedKmh : 48;
  const realisticMinutes = Math.max(minPhysicalMinutes, Math.round((remainingKm / effectiveSpeed) * 60));

  if (target.scheduled != null && delay != null) {
    let minutes = Math.round(target.scheduled + delay - nowMinutes(stops));
    if (minutes >= 0) {
      if (remainingKm > 3 && minutes < minPhysicalMinutes) {
        minutes = Math.max(minPhysicalMinutes, realisticMinutes);
        return { minutes, remainingKm, passed: false, basis: 'speed_clamped', confidence: 'fair' };
      }
      return { minutes, remainingKm, passed: false, basis: 'schedule', confidence: 'good' };
    }
  }

  // No usable schedule. Distance over speed can still answer it — but only with a speed we
  // have actually measured. Falling back to an invented speed here would mean guessing.
  if (!speedKmh || speedKmh < MIN_USABLE_KMH) return null;
  return {
    minutes: Math.max(minPhysicalMinutes, Math.round((remainingKm / speedKmh) * 60)),
    remainingKm,
    passed: false,
    basis: 'speed',
    confidence: 'fair',
  };
}

/**
 * Direct physical road ETA calculation between two GPS coordinates.
 * Multiplies straight-line Haversine by 1.25x road curvature factor and computes realistic driving time.
 */
export function physicalEta(fromPos, toPos, measuredSpeedKmh = null) {
  if (!fromPos || !toPos) return null;
  const fLat = parseFloat(fromPos.lat ?? fromPos.Latitude ?? fromPos[0]);
  const fLng = parseFloat(fromPos.lng ?? fromPos.Longitude ?? fromPos[1]);
  const tLat = parseFloat(toPos.lat ?? toPos.Latitude ?? toPos[0]);
  const tLng = parseFloat(toPos.lng ?? toPos.Longitude ?? toPos[1]);
  if (!Number.isFinite(fLat) || !Number.isFinite(fLng) || !Number.isFinite(tLat) || !Number.isFinite(tLng)) return null;

  const straightKm = haversineKm({ lat: fLat, lng: fLng }, { lat: tLat, lng: tLng });
  if (straightKm <= 0.25) return { minutes: 0, remainingKm: 0, passed: true, confidence: 'good' };

  // Road distance is typically 20-30% longer than straight-line in Gujarat
  const roadKm = Number((straightKm * 1.25).toFixed(1));
  const minMinutes = Math.ceil((roadKm / 100) * 60);
  const effectiveSpeed = (measuredSpeedKmh && measuredSpeedKmh >= 25 && measuredSpeedKmh <= 80)
    ? measuredSpeedKmh : 48;
  const minutes = Math.max(minMinutes, Math.round((roadKm / effectiveSpeed) * 60));
  return { minutes, remainingKm: roadKm, passed: false, basis: 'road_physics', confidence: 'fair' };
}

/* ------------------------------------------------------- learned segment ETA */

/* The geometric ETA above answers from distance and current speed. It cannot know that one
 * 30 km stretch is a fast bypass and another is a town crawl — only history knows that. The
 * functions below read an offline-built table of observed stop-to-stop travel times (see
 * scripts/build-eta-model.mjs) so a live ETA can prefer what buses on this exact segment have
 * actually done, and fall back to the geometric estimate wherever history is thin. The table is
 * plain data passed in; this module still touches nothing but its arguments. */

/** Stable lookup key for a route or stop name. The model builder and the runtime MUST derive
    keys the same way, so both import this one function. */
export function etaKey(name) {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Read a stop's name whether the list holds strings or stop objects. */
function stopNameOf(stop) {
  if (typeof stop === 'string') return stop;
  return stop?.name || stop?.LocationName || '';
}

/**
 * Learned travel time, in minutes, for a single stop-to-stop segment — or null when the model
 * has never seen that segment often enough to trust. Confidence is by sample count, so the
 * caller can decide when to believe it over geometry.
 */
export function segmentEtaMinutes(model, route, fromStop, toStop) {
  if (!model || !model.segments) return null;
  const hit = model.segments[`${etaKey(route)}|${etaKey(fromStop)}|${etaKey(toStop)}`];
  if (!hit) return null;
  const minutes = Array.isArray(hit) ? hit[0] : hit;
  const samples = Array.isArray(hit) ? (hit[1] ?? 0) : 0;
  if (!Number.isFinite(minutes)) return null;
  return { minutes, samples, confidence: samples >= 10 ? 'good' : samples >= 5 ? 'fair' : 'low' };
}

/**
 * Learned ETA in minutes across an ordered stop list, from stop `fromIdx` up to `toIdx`. Each
 * segment is answered from history where available and from `fallback(fromName, toName, i)`
 * otherwise; a segment with neither makes the whole estimate refuse (null) rather than guess.
 *
 * Returns { minutes, confidence, coverage } — coverage being the share of segments that came
 * from real data, which is what makes this honest: an ETA stitched mostly from fallbacks says so.
 */
export function routeEtaMinutes(model, route, stops, fromIdx, toIdx, fallback) {
  if (!Array.isArray(stops)) return null;
  if (!Number.isInteger(fromIdx) || !Number.isInteger(toIdx)) return null;
  if (fromIdx < 0 || toIdx > stops.length - 1 || toIdx <= fromIdx) return null;

  let total = 0;
  let learned = 0;
  const segments = toIdx - fromIdx;
  for (let i = fromIdx; i < toIdx; i += 1) {
    const from = stopNameOf(stops[i]);
    const to = stopNameOf(stops[i + 1]);
    const seg = segmentEtaMinutes(model, route, from, to);
    if (seg) {
      total += seg.minutes;
      learned += 1;
    } else {
      const guess = typeof fallback === 'function' ? fallback(from, to, i) : null;
      if (!Number.isFinite(guess)) return null;
      total += guess;
    }
  }
  const coverage = segments ? learned / segments : 0;
  const confidence = coverage >= 0.8 ? 'good' : coverage >= 0.4 ? 'fair' : 'low';
  return { minutes: Math.round(total), confidence, coverage };
}

/** The next stop the bus has not yet reached, when nothing better is known. */
export function nextStopIndex(stops, busKm) {
  if (busKm == null) return -1;
  return stops.findIndex((s) => s.km != null && s.km > busKm);
}

/* ------------------------------------------------------------------ freshness */

/**
 * How much to trust the position on screen. A tracker that shows a confident dot over a
 * twenty-minute-old fix is worse than one that admits it does not know.
 */
export function freshness(lastFixAt, { staleMs = 3 * 60 * 1000, deadMs = 15 * 60 * 1000 } = {}) {
  if (!lastFixAt) return 'none';
  const age = Date.now() - lastFixAt;
  if (age > deadMs) return 'dead';
  if (age > staleMs) return 'stale';
  return 'live';
}

/**
 * How often to ask for a new position. A parked bus does not need a poll every ten seconds,
 * and one closing on your stop deserves better than every minute.
 */
export function pollInterval(base, { movement, etaMinutes, freshness: fresh } = {}) {
  let seconds = base;
  if (movement === 'stopped') seconds = base * 2;
  if (fresh === 'dead') seconds = Math.max(base * 3, 60);
  if (etaMinutes != null && etaMinutes <= 10) seconds = Math.min(seconds, 10);
  return Math.min(Math.max(Math.round(seconds), 8), 180);
}

/**
 * Calculate spherical forward azimuth angle (0-360 deg) between two coordinates.
 */
export function calculateBearing(from, to) {
  if (!from || !to) return null;
  const fLat = from.lat ?? from.latitude;
  const fLng = from.lng ?? from.lon ?? from.longitude;
  const tLat = to.lat ?? to.latitude;
  const tLng = to.lng ?? to.lon ?? to.longitude;
  if (!Number.isFinite(fLat) || !Number.isFinite(fLng) || !Number.isFinite(tLat) || !Number.isFinite(tLng)) return null;
  if (fLat === tLat && fLng === tLng) return null;
  const lat1 = (fLat * Math.PI) / 180;
  const lat2 = (tLat * Math.PI) / 180;
  const dLng = ((tLng - fLng) * Math.PI) / 180;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const brng = (Math.atan2(y, x) * 180) / Math.PI;
  return (brng + 360) % 360;
}

/**
 * Dead-reckoning projection. Walks `fromPos` forward along the compass bearing `headingDeg` by
 * the distance a bus at `speedKmh` covers in `elapsedMs`, never past `maxKm`. Pure — no DOM, no
 * clock — so it is covered by `npm test`. Returns a fresh {lat,lng}, or `fromPos` unchanged when
 * the inputs don't justify moving the dot (no heading, speed below the usable floor, or no time).
 *
 * This is what lets one real fix every 35-60s read as a bus in continuous motion: the client
 * projects the marker between server fixes instead of leaving it frozen, so a scarce live GPS
 * budget stretches across far more rider-seconds. It is deliberately conservative — a straight
 * reach-forward, clamped so it can never overshoot the stop ahead — because a guess that runs
 * past the bus is worse than a dot that waits for the next real fix.
 */
export function projectAlong(fromPos, headingDeg, speedKmh, elapsedMs, maxKm = Infinity) {
  const lat = fromPos?.lat ?? fromPos?.latitude;
  const lng = fromPos?.lng ?? fromPos?.lon ?? fromPos?.longitude;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return fromPos;
  if (!Number.isFinite(headingDeg)) return fromPos;
  if (!Number.isFinite(speedKmh) || speedKmh < MIN_USABLE_KMH) return fromPos;
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return fromPos;

  let km = (speedKmh * elapsedMs) / 3600000;
  if (Number.isFinite(maxKm)) km = Math.min(km, Math.max(0, maxKm));
  if (!(km > 0)) return fromPos;

  const R = 6371; // km
  const d = km / R; // angular distance travelled
  const brng = (headingDeg * Math.PI) / 180;
  const lat1 = (lat * Math.PI) / 180;
  const lng1 = (lng * Math.PI) / 180;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brng));
  const lng2 = lng1 + Math.atan2(
    Math.sin(brng) * Math.sin(d) * Math.cos(lat1),
    Math.cos(d) - Math.sin(lat1) * Math.sin(lat2),
  );
  return { lat: (lat2 * 180) / Math.PI, lng: ((((lng2 * 180) / Math.PI) + 540) % 360) - 180 };
}

/**
 * Detects stale, out-of-order, or backward telemetry packets from upstream API replicas.
 * A scheduled bus travels monotonically forward along its trip; it does not jump backwards
 * hundreds of metres to points it already traversed minutes ago.
 */
export function isBackwardGlitch(fixes, candidatePos, { stops = null, nextLocationName = '', roadIndex = null } = {}) {
  if (!Array.isArray(fixes) || fixes.length < 2 || !candidatePos) return false;
  const cLat = candidatePos.lat ?? candidatePos.latitude;
  const cLng = candidatePos.lng ?? candidatePos.lon ?? candidatePos.longitude;
  if (!Number.isFinite(cLat) || !Number.isFinite(cLng)) return false;

  const current = fixes[fixes.length - 1];
  if (!current || !isFinite(current.lat) || !isFinite(current.lng)) return false;

  const distToCurrentKm = haversineKm(current, candidatePos);
  // Stationary jitter (< 10m) is normal when stopped at a depot or traffic light
  if (distToCurrentKm < 0.01) return false;

  // Massive teleports (> 40km) indicate trip switch / repositioning, handled separately
  if (distToCurrentKm > 40) return false;

  // 1. Route-based check if route stops are available
  if (Array.isArray(stops) && stops.length >= 2) {
    const locCurrent = locateOnRoute(stops, current, nextLocationName, roadIndex);
    const locCandidate = locateOnRoute(stops, candidatePos, nextLocationName, roadIndex);
    if (locCurrent?.km != null && locCandidate?.km != null) {
      // If candidate position drops backwards by more than 200m along the route
      if (locCandidate.km < locCurrent.km - 0.2) {
        return true;
      }
    }
  }

  // 1b. Road corridor check: direct progress along roadIndex geometry
  if (roadIndex && roadIndex.totalKm > 0) {
    const snapCur = snapToRoad(roadIndex, current);
    const snapCand = snapToRoad(roadIndex, candidatePos);
    if (snapCur && snapCand && snapCur.offRouteKm < 0.5 && snapCand.offRouteKm < 0.5) {
      // If candidate drops backwards along the corridor by more than 150m
      if (snapCand.km < snapCur.km - 0.15) {
        return true;
      }
    }
  }

  // 2. Spatial trail check against recent history
  // If the candidate position is within 100m of an older fix that the bus already passed,
  // while the current position has moved at least 250m further ahead:
  const checkCount = Math.min(fixes.length - 1, 8);
  for (let i = fixes.length - 2; i >= fixes.length - 1 - checkCount; i--) {
    const older = fixes[i];
    const distToOlder = haversineKm(older, candidatePos);
    const distOlderToCurrent = haversineKm(older, current);

    // Candidate matches an already visited point, and current has moved ahead
    if (distToOlder < 0.1 && distOlderToCurrent >= 0.25 && distToCurrentKm >= 0.2) {
      return true;
    }
  }

  // 3. Directional bearing reversal check
  if (fixes.length >= 3 && distToCurrentKm >= 0.05) {
    const prev = fixes[fixes.length - 2];
    const travelBearing = calculateBearing(prev, current);
    const candidateBearing = calculateBearing(current, candidatePos);
    if (travelBearing != null && candidateBearing != null) {
      let diff = Math.abs(travelBearing - candidateBearing);
      if (diff > 180) diff = 360 - diff;

      // Moving almost directly in reverse (> 125 degrees reversal)
      if (diff > 125) {
        // Verify if it is moving back towards fixes we already recorded
        for (let i = fixes.length - 2; i >= Math.max(0, fixes.length - 5); i--) {
          if (haversineKm(fixes[i], candidatePos) < distToCurrentKm) {
            return true;
          }
        }
      }
    }
  }

  return false;
}


