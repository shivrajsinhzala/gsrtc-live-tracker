/* Everything the app remembers lives here — in this browser only, never on a server.
   One namespaced key, one schema version, so a future format change can migrate cleanly. */

const KEY = 'st.tracker.v1';
const MAX_RECENT_PLATES = 8;
const MAX_RECENT_ROUTES = 8;

const DEFAULTS = {
  v: 1,
  settings: {
    lang: null,              // null → detectLang() → 'en' (English is default for all users)
    theme: 'system',         // system | light | dark
    fontStyle: 'default',    // default (SF Pro on Apple / Inter on Android) | crisp (Geist) | warm (Manrope)
    refresh: 20,             // seconds between live polls
    mapStyle: 'standard',    // CARTO Light (clean road map, no visual clutter)
    mapMode: 'auto',        // auto (follow app theme) | light (day) | dark (night)
    googleMaps: true,        // override basemap with Google Maps raster tiles (default for all)
    vibrations: true,        // subtle vibrations on taps and interactions
    haptics: true,           // alias for vibrations
    hapticStrength: 'medium',// light | medium | strong
    stats: true,             // anonymous feature counters; see stats.js and Settings
    alertSound: true,        // the chime an arrival alert makes while the app is open
    batterySaver: false,     // pauses animations, lightens map rendering, saves battery
    keepAwake: false,        // keeps screen awake during live tracking (battery intensive)
  },
  commutes: [],              // { id, fromId, fromName, fromGu, toId, toName, toGu }
  buses: [],                 // { plate, depot, division, label }
  recentPlates: [],          // { plate, at }
  recentRoutes: [],          // { fromId, fromName, toId, toName, at }
  lastSeen: {},              // plate -> { lat, lng, status, at }  (offline fallback)
  lastLocation: null,        // { lat, lng, at }
  hasLaunched: false,        // set on the very first boot; flips the opening screen after that
  usedDays: [],              // distinct YYYY-MM-DD the app was opened; how 'a regular' is decided
  ratePrompt: null,          // { askedAt, done } — the rating nudge's memory
  settingsMv: 3,             // tracks applied settings migrations
};

function migrate(res) {
  // settingsMv tracks which migrations have already run on this install.
  // Bump and add a new block here whenever defaults need to be pushed to all users.
  const mv = res.settingsMv || 0;

  if (mv < 2) {
    // v2.2.3: standardise all users onto Google Maps with Auto map theme.
    res.settings.googleMaps = true;
  }

  if (mv < 3) {
    // v2.2.4: switch everyone to standard map style and white (light) map mode by default.
    res.settings.mapStyle = 'standard'; // clean road map, no visual clutter
    res.settings.mapMode  = 'light';    // always white / day tiles
    res.settings.googleMaps = true;
  }

  if (mv < 4) {
    // v2.6.8: English is now the default language for all users.
    // Only explicit user choices stored in localStorage('st.lang') are kept.
    // Clearing settings.lang here ensures returning users who were auto-detected
    // as Gujarati get English on next boot (detectLang() now defaults to 'en').
    if (!localStorage.getItem('st.lang')) {
      res.settings.lang = null; // null → detectLang() → 'en'
    }
  }

  if (mv < 5) {
    // v3.2.24: map theme follows app theme ('auto') by default so dark mode does not blind riders at night.
    if (res.settings.mapMode === 'light' && !localStorage.getItem('st.mapMode.explicit')) {
      res.settings.mapMode = 'auto';
    }
  }

  res.settingsMv = 5;
  return res;
}


function read() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULTS);
    const parsed = JSON.parse(raw);
    const res = { ...structuredClone(DEFAULTS), ...parsed, settings: { ...DEFAULTS.settings, ...(parsed.settings || {}) } };
    return migrate(res);
  } catch {
    return structuredClone(DEFAULTS);
  }
}

let state = read();
const listeners = new Set();

function commit() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* quota or private mode — the app still works, it just forgets */
  }
  listeners.forEach((fn) => fn(state));
}

// Persist any migrations applied during read() immediately so they are not
// re-applied on the next load.  Must come after commit() is defined.
try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignored */ }

export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/**
 * A local, random id that says "the same install" for crowd reports.
 *
 * The per-hour report limit and the 30-second undo both need to tell one rider from another. That
 * used to be a hash of the IP, which behind the proxy is the same address for everybody — so the
 * first person to report a bus silenced everyone else for an hour, and an undo could withdraw a
 * stranger's report.
 *
 * Deliberately *not* the analytics device id: that one can be switched off and reset by the rider,
 * and reporting has to keep working when they do. It is also a link between the two datasets that
 * there is no reason to create.
 */
export function reporterId() {
  if (!state.reporterId) {
    state.reporterId = (crypto.randomUUID?.() || String(Math.random()).slice(2)).replace(/-/g, '');
    commit();
  }
  return state.reporterId;
}

export const settings = {
  get: () => state.settings,
  set(patch) { state.settings = { ...state.settings, ...patch }; commit(); },
};

/* ------------------------------------------------------------ saved buses */
export const buses = {
  list: () => state.buses,
  has: (plate) => state.buses.some((b) => b.plate === plate),
  toggle(bus) {
    const i = state.buses.findIndex((b) => b.plate === bus.plate);
    if (i >= 0) state.buses.splice(i, 1);
    else state.buses.unshift({ plate: bus.plate, depot: bus.depot || '', division: bus.division || '', label: bus.label || '' });
    commit();
    return i < 0;
  },
  remove(plate) {
    state.buses = state.buses.filter((b) => b.plate !== plate);
    commit();
  },
};

/* ------------------------------------------------------------ commutes */
export const commutes = {
  list: () => state.commutes,
  has: (fromId, toId) => state.commutes.some((c) => c.fromId === fromId && c.toId === toId),
  add(c) {
    if (commutes.has(c.fromId, c.toId)) return false;
    state.commutes.unshift({ id: `${c.fromId}-${c.toId}`, ...c });
    commit();
    return true;
  },
  remove(id) {
    state.commutes = state.commutes.filter((c) => c.id !== id);
    commit();
  },
  reverse(id) {
    const c = state.commutes.find((x) => x.id === id);
    if (!c) return;
    Object.assign(c, {
      id: `${c.toId}-${c.fromId}`,
      fromId: c.toId, fromName: c.toName, fromGu: c.toGu,
      toId: c.fromId, toName: c.fromName, toGu: c.fromGu,
    });
    commit();
  },
};

/* ------------------------------------------------------------ recents */
export const recents = {
  plates: () => state.recentPlates,
  routes: () => state.recentRoutes,
  pushPlate(plate) {
    if (!plate) return;
    const previous = state.recentPlates.find((r) => r.plate === plate);
    state.recentPlates = [{ plate, at: Date.now(), count: (previous?.count || 0) + 1 },
      ...state.recentPlates.filter((r) => r.plate !== plate)].slice(0, MAX_RECENT_PLATES);
    commit();
  },

  /**
   * The buses this device keeps coming back to.
   *
   * Nearly half of all lookups in the app are the same handful of plates, and people were
   * re-typing them daily — so the phone already knows the answer. Kept entirely on-device:
   * "which buses does this person follow" is a commute and a timetable, and the server has no
   * business holding it just to save someone a few keystrokes.
   */
  frequentPlates(min = 2, limit = 4) {
    return state.recentPlates
      .filter((r) => (r.count || 0) >= min)
      .sort((a, b) => (b.count || 0) - (a.count || 0) || b.at - a.at)
      .slice(0, limit);
  },
  /** Drops one plate. A recents list nobody can prune is a list people stop trusting. */
  removePlate(plate) {
    state.recentPlates = state.recentPlates.filter((r) => r.plate !== plate);
    commit();
  },
  pushRoute(r) {
    if (!r?.fromId || !r?.toId) return;
    state.recentRoutes = [{ ...r, at: Date.now() },
      ...state.recentRoutes.filter((x) => !(x.fromId === r.fromId && x.toId === r.toId))].slice(0, MAX_RECENT_ROUTES);
    commit();
  },
};

/* ------------------------------------------------------------ offline fallback */
export const lastSeen = {
  get: (plate) => state.lastSeen[plate] || null,
  /** Returns all cached entries as { [plate]: { lat, lng, row, at } }. */
  all: () => state.lastSeen,
  put(plate, data) {
    // Keep the caller's fix time: the offline card says "updated N ago" from this, and it must be
    // the age of the position, not the moment it was written down.
    state.lastSeen[plate] = { ...data, at: data.at || Date.now() };
    // keep the map small; only the last dozen buses matter offline
    const keys = Object.keys(state.lastSeen);
    if (keys.length > 12) {
      keys.sort((a, b) => state.lastSeen[a].at - state.lastSeen[b].at)
        .slice(0, keys.length - 12).forEach((k) => delete state.lastSeen[k]);
    }
    commit();
  },
};

export const location = {
  get: () => state.lastLocation || null,
  set: (coords) => {
    if (!coords || typeof coords.lat !== 'number' || typeof coords.lng !== 'number') return;
    state.lastLocation = { lat: coords.lat, lng: coords.lng, at: Date.now() };
    commit();
  },
};

/**
 * Whether the app has ever completed a boot on this device before.
 *
 * Used to send a first-time visitor straight to the Track screen — the one thing they came to
 * do — rather than the Home board, which has nothing to show someone who has never saved a
 * commute or looked up a bus yet. Every later launch opens on Home as usual.
 */

/**
 * How often someone actually uses this app, measured in distinct days rather than launches.
 *
 * Launch counts overstate it badly here: checking a bus is a thing people do three times in
 * ten minutes waiting at a stop, and that is one journey, not three. Distinct days is the
 * honest measure of a regular, and it is the gate on ever asking them for a rating.
 *
 * Only the last 30 days are kept; nothing here needs a longer memory and an unbounded array
 * in localStorage is a slow leak.
 */
export const usage = {
  noteToday() {
    const day = new Date().toISOString().slice(0, 10);
    const days = Array.isArray(state.usedDays) ? state.usedDays : [];
    if (days[days.length - 1] === day) return days.length;
    state.usedDays = [...days.filter((d) => d !== day), day].slice(-30);
    commit();
    return state.usedDays.length;
  },
  distinctDays: () => (Array.isArray(state.usedDays) ? state.usedDays.length : 0),
};

/** The rating nudge's memory: asked once, and never again once they have actually rated. */
export const ratePrompt = {
  get: () => state.ratePrompt || {},
  markAsked() { state.ratePrompt = { ...(state.ratePrompt || {}), askedAt: Date.now() }; commit(); },
  markDone() { state.ratePrompt = { ...(state.ratePrompt || {}), done: true }; commit(); },
};

export const onboarding = {
  isFirstLaunch: () => !state.hasLaunched,
  markLaunched() {
    if (state.hasLaunched) return;
    state.hasLaunched = true;
    commit();
  },
};

export function clearAll() {
  state = structuredClone(DEFAULTS);
  commit();
}
