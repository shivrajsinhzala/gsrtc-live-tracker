/**
 * The app's first piece of real state.
 *
 * Everything until now lived in the browser or in memory, which was the right call while the
 * app only ever answered "where is this bus". Push notifications, on-time history and crowd
 * reports all need something that outlives a request and a restart — and all three need the
 * same thing, so they share one small SQLite file.
 *
 * `node:sqlite` ships with Node, so this stays dependency-free. It is marked experimental on
 * Node 22 (the deploy target); the API used here is only the boring part of it — prepare,
 * run, get, all — and the file format is plain SQLite, so nothing is trapped if it changes.
 *
 * Privacy: no accounts, no names, no device identifiers. A push subscription is an opaque
 * endpoint URL the browser gave us, and a crowd report stores a *hash* of the reporter's IP
 * (salted, truncated) purely to rate-limit abuse — never the address itself.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const PROJECT_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = process.env.DB_FILE || path.join(PROJECT_ROOT, '.data', 'st-tracker.db');

// A per-install secret so IP hashes cannot be reversed with a rainbow table, and cannot be
// correlated with hashes from any other deployment.
const IP_SALT = process.env.IP_HASH_SALT || crypto.randomBytes(16).toString('hex');

let db = null;

export function open() {
  if (db) return db;
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  db = new DatabaseSync(FILE);

  // WAL keeps readers from blocking on the writer, which matters because the tracker writes
  // arrivals on its own loop while requests are being served.
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec('PRAGMA busy_timeout = 5000');
  migrate();
  return db;
}

function migrate() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS subscriptions (
      id          INTEGER PRIMARY KEY,
      endpoint    TEXT NOT NULL UNIQUE,
      p256dh      TEXT NOT NULL,
      auth        TEXT NOT NULL,
      created_at  INTEGER NOT NULL,
      last_ok_at  INTEGER,
      failures    INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id            INTEGER PRIMARY KEY,
      sub_id        INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
      plate         TEXT NOT NULL,
      label         TEXT NOT NULL DEFAULT '',
      lat           REAL NOT NULL,
      lng           REAL NOT NULL,
      radius_km     REAL NOT NULL DEFAULT 1,
      created_at    INTEGER NOT NULL,
      expires_at    INTEGER NOT NULL,
      fired_at      INTEGER
    );
    CREATE INDEX IF NOT EXISTS alerts_pending ON alerts (plate) WHERE fired_at IS NULL;

    /*
     * One row per stop a bus was actually observed reaching, as clock minutes past midnight.
     *
     * Not a delay: the operator rewrites a stop's ETA to the actual time once the bus passes
     * it, so its feed contains no fixed schedule to measure against. What it does contain is
     * the truth about when the bus really got there. Enough of those and the *typical* arrival
     * at a stop emerges from the data itself — which is a better answer than the timetable
     * anyway, and one the operator cannot give you.
     */
    CREATE TABLE IF NOT EXISTS arrivals (
      id            INTEGER PRIMARY KEY,
      plate         TEXT NOT NULL,
      route         TEXT NOT NULL DEFAULT '',
      stop_name     TEXT NOT NULL,
      service_day   TEXT NOT NULL,
      arrived_min   INTEGER NOT NULL,
      observed_at   INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS arrivals_lookup ON arrivals (route, stop_name);
    CREATE UNIQUE INDEX IF NOT EXISTS arrivals_once
      ON arrivals (plate, service_day, stop_name);

    CREATE TABLE IF NOT EXISTS reports (
      id            INTEGER PRIMARY KEY,
      plate         TEXT NOT NULL,
      kind          TEXT NOT NULL,
      route         TEXT NOT NULL DEFAULT '',
      service_day   TEXT NOT NULL,
      created_at    INTEGER NOT NULL,
      reporter      TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS reports_recent ON reports (plate, created_at);
  `);

  // `reports` shipped before occupancy and replacements existed, so live databases have the
  // table without these columns. ALTER is additive and safe to re-run behind the pragma check;
  // recreating the table would throw away every report already collected.
  addColumn('reports', 'level', 'INTEGER');
  addColumn('reports', 'detail', "TEXT NOT NULL DEFAULT ''");

  // Reports collected under the old four-kind scheme. Without this they keep level = NULL and
  // are read as *status* reports, so a bus someone called full would quietly count as neither
  // full nor anything else. 'full' and 'seats' map onto the new scale; 'no_show' is the same
  // claim 'cancelled' now makes; 'departed' kept its name and needs nothing.
  db.exec(`UPDATE reports SET level = ${OCCUPANCY.full}  WHERE kind = 'full'  AND level IS NULL`);
  db.exec(`UPDATE reports SET level = ${OCCUPANCY.seats} WHERE kind = 'seats' AND level IS NULL`);
  db.exec("UPDATE reports SET kind = 'cancelled' WHERE kind = 'no_show'");
}

function addColumn(table, name, decl) {
  const present = db.prepare(
    'SELECT COUNT(*) AS n FROM pragma_table_info(?) WHERE name = ?',
  ).get(table, name).n;
  if (!present) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${decl}`);
}

const stmt = (sql) => open().prepare(sql);

/** Salted, truncated hash — enough to rate-limit one reporter, useless for identifying them. */
export function reporterHash(ip) {
  return crypto.createHash('sha256').update(`${IP_SALT}:${ip}`).digest('hex').slice(0, 16);
}

/* ------------------------------------------------------------------ subscriptions */
export const subscriptions = {
  upsert({ endpoint, p256dh, auth }) {
    stmt(`INSERT INTO subscriptions (endpoint, p256dh, auth, created_at)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth,
                                              failures = 0`)
      .run(endpoint, p256dh, auth, Date.now());
    return stmt('SELECT id FROM subscriptions WHERE endpoint = ?').get(endpoint).id;
  },
  remove(endpoint) {
    stmt('DELETE FROM subscriptions WHERE endpoint = ?').run(endpoint);
  },
  markFailure(id) {
    stmt('UPDATE subscriptions SET failures = failures + 1 WHERE id = ?').run(id);
    // A browser that has told us it is gone, or repeatedly refused us, is never coming back.
    stmt('DELETE FROM subscriptions WHERE id = ? AND failures >= 5').run(id);
  },
  markOk(id) {
    stmt('UPDATE subscriptions SET last_ok_at = ?, failures = 0 WHERE id = ?').run(Date.now(), id);
  },
  count: () => stmt('SELECT COUNT(*) AS n FROM subscriptions').get().n,
};

/* ------------------------------------------------------------------ alerts */
const ALERT_TTL_MS = 6 * 60 * 60 * 1000;   // nobody waits for a bus longer than this

export const alerts = {
  add({ subId, plate, label, lat, lng, radiusKm }) {
    // One live alert per bus per subscriber; asking again replaces the old one.
    stmt('DELETE FROM alerts WHERE sub_id = ? AND plate = ? AND fired_at IS NULL').run(subId, plate);
    stmt(`INSERT INTO alerts (sub_id, plate, label, lat, lng, radius_km, created_at, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(subId, plate, label || '', lat, lng, radiusKm || 1, Date.now(), Date.now() + ALERT_TTL_MS);
  },
  removeFor(subId, plate) {
    stmt('DELETE FROM alerts WHERE sub_id = ? AND plate = ?').run(subId, plate);
  },
  /** Every plate with at least one alert waiting — this is what the tracker must watch. */
  pendingPlates() {
    return stmt(`SELECT DISTINCT plate FROM alerts
                 WHERE fired_at IS NULL AND expires_at > ?`).all(Date.now()).map((r) => r.plate);
  },
  pendingFor(plate) {
    return stmt(`SELECT a.*, s.endpoint, s.p256dh, s.auth
                 FROM alerts a JOIN subscriptions s ON s.id = a.sub_id
                 WHERE a.plate = ? AND a.fired_at IS NULL AND a.expires_at > ?`)
      .all(plate, Date.now());
  },
  markFired(id) {
    stmt('UPDATE alerts SET fired_at = ? WHERE id = ?').run(Date.now(), id);
  },
  sweep() {
    stmt('DELETE FROM alerts WHERE expires_at < ? OR fired_at < ?')
      .run(Date.now(), Date.now() - 24 * 3600 * 1000);
  },
  pendingCount: () => stmt('SELECT COUNT(*) AS n FROM alerts WHERE fired_at IS NULL').get().n,
};

/* ------------------------------------------------------------------ on-time history */
export const arrivals = {
  /** Ignores a repeat for the same bus, day and stop — a trip is fetched many times a day. */
  record({ plate, route, stopName, serviceDay, arrivedMin }) {
    if (!Number.isFinite(arrivedMin)) return false;
    try {
      stmt(`INSERT INTO arrivals (plate, route, stop_name, service_day, arrived_min, observed_at)
            VALUES (?, ?, ?, ?, ?, ?)`)
        .run(plate, route || '', stopName, serviceDay, Math.round(arrivedMin), Date.now());
      return true;
    } catch {
      return false;   // unique index hit: already recorded for this bus today
    }
  },

  /**
   * When this service *typically* reaches this stop, from observation.
   *
   * Reports the median rather than the mean: one bus stuck behind an accident for two hours
   * should not move the number people plan around. Returns null below a sample size worth
   * quoting — "usually twelve minutes late" from a single sighting is a guess wearing a
   * fact's coat.
   */
  reputation(route, stopName, { minSamples = 5, days = 60 } = {}) {
    const rows = stmt(`SELECT arrived_min FROM arrivals
                       WHERE route = ? AND stop_name = ? AND observed_at > ?
                       ORDER BY arrived_min`)
      .all(route, stopName, Date.now() - days * 86400000);
    if (rows.length < minSamples) return null;

    const values = rows.map((r) => r.arrived_min);
    const at = (q) => values[Math.min(values.length - 1, Math.floor(q * values.length))];
    const median = at(0.5);
    return {
      samples: values.length,
      typicalArrivalMin: median,
      earliestMin: values[0],
      latestMin: values[values.length - 1],
      // How tightly the service clusters. A wide spread means the timetable is a suggestion.
      spreadMin: at(0.9) - at(0.1),
    };
  },
  /** Every stop on a route we have enough observations for, in one query. */
  reputationForRoute(route, { minSamples = 5, days = 60 } = {}) {
    const rows = stmt(`SELECT stop_name, arrived_min FROM arrivals
                       WHERE route = ? AND observed_at > ?
                       ORDER BY stop_name, arrived_min`)
      .all(route, Date.now() - days * 86400000);

    const byStop = new Map();
    for (const row of rows) {
      if (!byStop.has(row.stop_name)) byStop.set(row.stop_name, []);
      byStop.get(row.stop_name).push(row.arrived_min);
    }

    const out = {};
    for (const [stop, values] of byStop) {
      if (values.length < minSamples) continue;
      const at = (q) => values[Math.min(values.length - 1, Math.floor(q * values.length))];
      out[stop] = {
        samples: values.length,
        typicalArrivalMin: at(0.5),
        spreadMin: at(0.9) - at(0.1),
      };
    }
    return out;
  },
  count: () => stmt('SELECT COUNT(*) AS n FROM arrivals').get().n,
};

/* ------------------------------------------------------------------ crowd reports */
/**
 * How full the bus is, as one ordered axis.
 *
 * Riders cannot count seats from the door, so the scale is what someone can actually judge in
 * the two seconds before boarding — and each rung names the thing they would have counted
 * anyway ("a few standing", "ten or more standing"). Being ordered is what makes the reports
 * combinable: five people tapping different rungs produce a median, where five unrelated
 * labels would only produce an argument.
 */
export const OCCUPANCY = {
  empty: 1,        // plenty of seats
  seats: 2,        // a few seats left
  standing: 3,     // no seats, a few standing
  crowded: 4,      // ten or more standing
  full: 5,         // cannot board
};

/**
 * What happened to the service itself, which is a different question from how full it is —
 * a cancelled bus has no occupancy, and a replaced one moves the answer to another plate.
 * Kept on its own axis so neither can drown out the other in a single count.
 */
export const STATUS_KINDS = ['cancelled', 'replaced', 'departed'];

/** How long a rider may take a report back. The client counts down against the same number. */
export const UNDO_MS = 30000;

export const REPORT_KINDS = [...Object.keys(OCCUPANCY), ...STATUS_KINDS];

/** Reverses OCCUPANCY so a stored level can be named again. */
export const occupancyName = (level) =>
  Object.keys(OCCUPANCY).find((k) => OCCUPANCY[k] === level) || null;

export const reports = {
  add({ plate, kind, level = null, detail = '', route, serviceDay, reporter }) {
    stmt(`INSERT INTO reports (plate, kind, level, detail, route, service_day, created_at, reporter)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(plate, kind, level, detail || '', route || '', serviceDay, Date.now(), reporter);
  },

  /**
   * One report per axis per bus per hour, per reporter.
   *
   * Per *axis*, not per bus: someone who says the bus is packed and then watches it get
   * replaced has two true things to tell us, and the old single limit silently swallowed the
   * second. Within an axis the limit still holds, which is what stops a stuck thumb.
   */
  recentlyReported(plate, reporter, { occupancy = false, withinMs = 3600000 } = {}) {
    return stmt(`SELECT COUNT(*) AS n FROM reports
                 WHERE plate = ? AND reporter = ? AND created_at > ?
                   AND level IS ${occupancy ? 'NOT NULL' : 'NULL'}`)
      .get(plate, reporter, Date.now() - withinMs).n > 0;
  },

  /**
   * What people are saying about this bus right now, on both axes.
   *
   * Occupancy is a median, for the same reason arrival times are: one person who boards at the
   * one packed moment should not permanently mark an empty bus as full. Status kinds are
   * counted, because "four people say it never came" is the whole signal.
   */
  recentFor(plate, withinMs = 90 * 60 * 1000) {
    const since = Date.now() - withinMs;

    const levels = stmt(`SELECT level FROM reports
                         WHERE plate = ? AND created_at > ? AND level IS NOT NULL
                         ORDER BY level`).all(plate, since).map((r) => r.level);

    const status = stmt(`SELECT kind, COUNT(*) AS n, MAX(created_at) AS latest
                         FROM reports WHERE plate = ? AND created_at > ? AND level IS NULL
                         GROUP BY kind ORDER BY n DESC`).all(plate, since);

    // Which bus people say took over. Only the most-named one; a single disagreement should
    // not present two answers as equally true.
    const replacement = stmt(`SELECT detail AS plate, COUNT(*) AS n
                              FROM reports
                              WHERE plate = ? AND created_at > ? AND kind = 'replaced' AND detail <> ''
                              GROUP BY detail ORDER BY n DESC LIMIT 1`).get(plate, since) || null;

    const occupancy = levels.length
      ? { level: levels[Math.floor(levels.length / 2)], samples: levels.length }
      : null;

    return {
      total: levels.length + status.reduce((sum, r) => sum + r.n, 0),
      occupancy,
      status,
      replacement,
    };
  },
  /**
   * Takes back the caller's most recent report for a bus, briefly.
   *
   * A five-rung scale invites a mis-tap, and being unable to correct one is worse than the
   * mistake: the rider either leaves a wrong answer standing for everyone or spams a second
   * report to drown it out. The window is short on purpose — once other riders have seen the
   * answer and acted on it, quietly withdrawing it is its own kind of wrong.
   *
   * Deleting the row also clears the per-hour limit, which is what makes a correction possible
   * rather than merely a deletion.
   */
  undo(plate, reporter, withinMs = UNDO_MS) {
    const row = stmt(`SELECT id FROM reports
                      WHERE plate = ? AND reporter = ? AND created_at > ?
                      ORDER BY created_at DESC LIMIT 1`)
      .get(plate, reporter, Date.now() - withinMs);
    if (!row) return false;
    stmt('DELETE FROM reports WHERE id = ?').run(row.id);
    return true;
  },
  sweep() {
    stmt('DELETE FROM reports WHERE created_at < ?').run(Date.now() - 30 * 86400000);
  },
  count: () => stmt('SELECT COUNT(*) AS n FROM reports').get().n,
};

export function stats() {
  try {
    return {
      subscriptions: subscriptions.count(),
      pendingAlerts: alerts.pendingCount(),
      arrivals: arrivals.count(),
      reports: reports.count(),
    };
  } catch {
    return { error: 'unavailable' };
  }
}

export function close() {
  try { db?.close(); } catch { /* already closed */ }
  db = null;
}
