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

    /* One row per stop a bus was actually observed reaching, against what the timetable said. */
    CREATE TABLE IF NOT EXISTS arrivals (
      id            INTEGER PRIMARY KEY,
      plate         TEXT NOT NULL,
      route         TEXT NOT NULL DEFAULT '',
      stop_name     TEXT NOT NULL,
      service_day   TEXT NOT NULL,
      delay_min     INTEGER NOT NULL,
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
  /** Ignores a repeat for the same bus, day and stop — the tracker sees each one many times. */
  record({ plate, route, stopName, serviceDay, delayMin }) {
    try {
      stmt(`INSERT INTO arrivals (plate, route, stop_name, service_day, delay_min, observed_at)
            VALUES (?, ?, ?, ?, ?, ?)`)
        .run(plate, route || '', stopName, serviceDay, Math.round(delayMin), Date.now());
      return true;
    } catch {
      return false;   // unique index hit: already recorded today
    }
  },
  /**
   * How this service usually runs at this stop. Returns null below a sample size worth
   * quoting — "usually 12 minutes late" off one observation is a guess wearing a fact's coat.
   */
  reputation(route, stopName, { minSamples = 4 } = {}) {
    const row = stmt(`SELECT COUNT(*) AS samples,
                             AVG(delay_min) AS avg_delay,
                             SUM(CASE WHEN delay_min <= 5 THEN 1 ELSE 0 END) AS on_time
                      FROM arrivals
                      WHERE route = ? AND stop_name = ? AND observed_at > ?`)
      .get(route, stopName, Date.now() - 60 * 86400000);
    if (!row || row.samples < minSamples) return null;
    return {
      samples: row.samples,
      averageDelayMin: Math.round(row.avg_delay),
      onTimeRate: row.on_time / row.samples,
    };
  },
  count: () => stmt('SELECT COUNT(*) AS n FROM arrivals').get().n,
};

/* ------------------------------------------------------------------ crowd reports */
export const REPORT_KINDS = ['full', 'seats', 'no_show', 'departed'];

export const reports = {
  add({ plate, kind, route, serviceDay, reporter }) {
    stmt(`INSERT INTO reports (plate, kind, route, service_day, created_at, reporter)
          VALUES (?, ?, ?, ?, ?, ?)`)
      .run(plate, kind, route || '', serviceDay, Date.now(), reporter);
  },
  /** One reporter, one report per bus per hour — enough to stop a stuck thumb or a bored user. */
  recentlyReported(plate, reporter, withinMs = 3600000) {
    return stmt(`SELECT COUNT(*) AS n FROM reports
                 WHERE plate = ? AND reporter = ? AND created_at > ?`)
      .get(plate, reporter, Date.now() - withinMs).n > 0;
  },
  /** What people are saying about this bus right now. */
  recentFor(plate, withinMs = 90 * 60 * 1000) {
    const rows = stmt(`SELECT kind, COUNT(*) AS n, MAX(created_at) AS latest
                       FROM reports WHERE plate = ? AND created_at > ?
                       GROUP BY kind ORDER BY n DESC`)
      .all(plate, Date.now() - withinMs);
    const total = rows.reduce((sum, r) => sum + r.n, 0);
    return { total, kinds: rows };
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
