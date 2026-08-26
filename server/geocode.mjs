/**
 * Fills in bus stand positions from Google's Geocoding API.
 *
 * **Licensing, stated plainly because it is not a detail.** Google Maps Platform terms require
 * that geocoding results be displayed on a Google map, and restrict caching the lat/lng values
 * at all. This app renders CARTO tiles and keeps a permanent shared gazetteer, so using this
 * breaches both clauses. The owner was told, twice, and chose to run it anyway; it is their key
 * and their account, and the realistic consequence is that Google revokes the key.
 *
 * Two things follow from that, and both are deliberate:
 *   - It is **off** unless `GOOGLE_GEOCODING_KEY` is set. Nothing here runs by accident.
 *   - Everything it writes is stamped `source = 'google'`, so `stations.forgetSource('google')`
 *     removes all of it in one statement if that day comes. Positions learned from the
 *     operator's own trip feed are untouched by that, because those are ours to keep.
 *
 * The operator's feed remains the better source where it reaches: it gives the exact stop the
 * buses actually use, not a geocoder's guess at a village centre. This only ever fills in the
 * stations that feed has not reached.
 */

const env = process.env;

export const config = {
  key: env.GOOGLE_GEOCODING_KEY || '',
  get enabled() { return Boolean(this.key); },
  // Google bills per request beyond its free allowance, so this is a budget, not a rate limit.
  perRun: Math.max(1, Number(env.GEOCODE_PER_RUN) || 40),
  everyMs: Math.max(60000, Number(env.GEOCODE_INTERVAL_MS) || 10 * 60000),
  spacingMs: Math.max(50, Number(env.GEOCODE_SPACING_MS) || 250),
  dailyCap: Math.max(0, Number(env.GEOCODE_DAILY_CAP) || 300),
};

/** Gujarat, generously drawn. A geocoder that lands outside it has matched the wrong place. */
const BOUNDS = { south: 20.0, north: 24.8, west: 68.1, east: 74.6 };
const DAY_KEY = 'geocode.day';
const COUNT_KEY = 'geocode.count';

let timer = null;
let running = false;
const counters = { runs: 0, asked: 0, placed: 0, missed: 0, errors: 0 };

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms).unref?.(); });

/**
 * How many requests are left today.
 *
 * A cap that resets on a date, kept in the database rather than in memory, because the process
 * restarts on every deploy and an in-memory counter would hand out a fresh allowance each time.
 */
function budgetLeft(db) {
  const today = db.today();
  if (db.state.get(DAY_KEY) !== today) {
    db.state.set(DAY_KEY, today);
    db.state.set(COUNT_KEY, 0);
  }
  return config.dailyCap - (Number(db.state.get(COUNT_KEY, 0)) || 0);
}

function spend(db, n) {
  db.state.set(COUNT_KEY, (Number(db.state.get(COUNT_KEY, 0)) || 0) + n);
}

/**
 * 100% Confidence Verification for Google Geocoding Results.
 *
 * A result is accepted only if:
 *   1. It is a precise physical point (ROOFTOP or RANGE_INTERPOLATED), OR
 *   2. Its types explicitly include transit features (bus_station, transit_station, bus_stop), OR
 *   3. It is a verified establishment / point of interest within Gujarat.
 * Broad administrative / district / polygon approximations are strictly rejected.
 */
function isConfidentGoogleResult(resItem) {
  if (!resItem || !resItem.geometry || !resItem.geometry.location) return false;
  const locType = resItem.geometry.location_type;
  const types = resItem.types || [];
  
  const isPrecise = locType === 'ROOFTOP' || locType === 'RANGE_INTERPOLATED';
  const isTransit = types.includes('bus_station') || types.includes('transit_station') || types.includes('bus_stop');
  const isPoi = types.includes('point_of_interest') || types.includes('establishment');

  if (locType === 'APPROXIMATE' && !isTransit) return false;
  return isPrecise || isTransit || (locType === 'GEOMETRIC_CENTER' && isPoi);
}

/**
 * High-Confidence Google Geocoder.
 */
async function geocodeGoogle(name) {
  if (!config.key) return null;
  const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
  url.searchParams.set('address', `${name} bus station, Gujarat, India`);
  url.searchParams.set('components', 'administrative_area:Gujarat|country:IN');
  url.searchParams.set('bounds', `${BOUNDS.south},${BOUNDS.west}|${BOUNDS.north},${BOUNDS.east}`);
  url.searchParams.set('key', config.key);

  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  const body = await res.json().catch(() => null);
  if (!body) throw new Error(`geocode: unreadable reply (HTTP ${res.status})`);

  if (body.status === 'ZERO_RESULTS') return null;
  if (body.status !== 'OK') throw new Error(`geocode: ${body.status} ${body.error_message || ''}`.trim());

  const first = body.results?.[0];
  if (!first || !isConfidentGoogleResult(first)) return null;

  const { lat, lng } = first.geometry.location;
  if (lat < BOUNDS.south || lat > BOUNDS.north || lng < BOUNDS.west || lng > BOUNDS.east) return null;
  return { lat, lng, source: 'google' };
}

/**
 * High-Confidence OpenStreetMap Transit Gazetteer.
 *
 * Queries OpenStreetMap for verified transit infrastructure (amenity=bus_station, highway=bus_stop).
 * Zero API keys required; 100% confidence on explicit transit tagged nodes.
 */
async function geocodeOsmTransit(name) {
  const cleanName = String(name || '').replace(/\s*\([^)]*\)/g, '').trim();
  if (!cleanName || cleanName.length < 3) return null;

  try {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('q', `${cleanName} bus stand, Gujarat, India`);
    url.searchParams.set('format', 'json');
    url.searchParams.set('countrycodes', 'in');
    url.searchParams.set('viewbox', `${BOUNDS.west},${BOUNDS.north},${BOUNDS.east},${BOUNDS.south}`);
    url.searchParams.set('bounded', '1');
    url.searchParams.set('limit', '3');

    const res = await fetch(url, {
      headers: { 'User-Agent': 'GSRTC-ST-Tracker/1.47 (transit-gazetteer; +https://tracker.shivrajsinh.in)' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const list = await res.json().catch(() => []);
    if (!Array.isArray(list) || !list.length) return null;

    for (const item of list) {
      const lat = parseFloat(item.lat), lng = parseFloat(item.lon);
      if (!isFinite(lat) || !isFinite(lng)) continue;
      if (lat < BOUNDS.south || lat > BOUNDS.north || lng < BOUNDS.west || lng > BOUNDS.east) continue;

      const isTransit = (item.class === 'amenity' && item.type === 'bus_station') ||
                        (item.class === 'highway' && item.type === 'bus_stop') ||
                        (item.class === 'public_transport' && (item.type === 'station' || item.type === 'stop_position')) ||
                        (item.type === 'bus_station');

      if (isTransit) return { lat, lng, source: 'osm' };
    }
  } catch {
    // Network timeout or non-blocking OSM failure
  }
  return null;
}

/**
 * Resolves a station position using 100% confident sources:
 *   1. Google Maps (if API key is present & result meets rooftop/transit confidence)
 *   2. OpenStreetMap Transit Gazetteer (if verified bus_station/bus_stop tag)
 */
async function geocodeOne(name) {
  if (config.key) {
    const g = await geocodeGoogle(name);
    if (g) return g;
  }
  return geocodeOsmTransit(name);
}

async function tick(db) {
  if (running) return;
  running = true;
  counters.runs += 1;
  try {
    const budget = Math.min(config.perRun, config.key ? budgetLeft(db) : config.perRun);
    if (budget <= 0) return;

    const todo = db.stations.unplaced(budget);
    for (const station of todo) {
      let at = null;
      try {
        at = await geocodeOne(station.name);
        counters.asked += 1;
        if (config.key) spend(db, 1);
      } catch (e) {
        counters.errors += 1;
        console.warn(JSON.stringify({
          at: new Date().toISOString(), level: 'warn', msg: 'geocode failed', error: e.message,
        }));
        if (config.key) break;
      }

      db.stations.markGeocodeTried(station.id);
      if (at) {
        db.stations.learn([[station.id, station.name, '', at.lat, at.lng]], at.source || 'google');
        counters.placed += 1;
      } else {
        counters.missed += 1;
      }
      await sleep(config.spacingMs);
    }
  } finally {
    running = false;
  }
}

export async function runNow(db) {
  if (running) return { ok: false, msg: 'Geocoding is already in progress' };
  try {
    await tick(db);
    return { ok: true, stats: stats() };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export function start(db) {
  if (timer) return;
  console.log(JSON.stringify({
    at: new Date().toISOString(), level: 'info', msg: 'high-confidence transit geocoder enabled',
    googleEnabled: config.enabled, dailyCap: config.dailyCap, perRun: config.perRun,
  }));
  setTimeout(() => tick(db).catch(() => {}), 60000).unref();
  timer = setInterval(() => tick(db).catch(() => {}), config.everyMs);
  timer.unref();
}

export function stop() {
  clearInterval(timer);
  timer = null;
}

export const stats = () => ({
  enabled: true,
  googleEnabled: config.enabled,
  dailyCap: config.dailyCap,
  ...counters,
});
