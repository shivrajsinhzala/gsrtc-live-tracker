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
  db.exec('PRAGMA busy_timeout = 15000');
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = NORMAL');
  // Off by default in SQLite, which makes every ON DELETE CASCADE in the schema decorative:
  // removing a push subscription left its alerts behind as rows pointing at nothing.
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA cache_size = -8000');
  db.exec('PRAGMA mmap_size = 67108864');
  db.exec('PRAGMA temp_store = MEMORY');
  db.exec('PRAGMA wal_autocheckpoint = 1000');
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

    /* The owner's own devices, for operational alerts.
       Deliberately not a flag on the subscriptions table: that one is riders, it is swept by
       the failure rule and counted as reach on the dashboard, and an owner device belongs in
       none of those. Keeping it separate also means no rider query can ever return it. */
    CREATE TABLE IF NOT EXISTS owner_subs (
      id          INTEGER PRIMARY KEY,
      endpoint    TEXT NOT NULL UNIQUE,
      p256dh      TEXT NOT NULL,
      auth        TEXT NOT NULL,
      label       TEXT NOT NULL DEFAULT '',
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
      alert_type    TEXT NOT NULL DEFAULT 'approaching',
      was_near      INTEGER NOT NULL DEFAULT 0,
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
      sched_min     INTEGER NOT NULL DEFAULT -1,
      observed_at   INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS arrivals_lookup ON arrivals (route, stop_name);
    -- The uniqueness rule lives with the migrations below, not here: it spans sched_min, and an
    -- index naming that column cannot be created on a database old enough to predate it.

    /* Rider feedback: ratings, suggestions, bug reports.
       This is the first and only place the app stores free text a person typed. Everywhere
       else — the stat allowlist above all — deliberately cannot, so that neither a bug nor a
       hostile caller can turn an endpoint into somewhere to keep sentences about someone. The
       exception is made knowingly here, because a suggestion box that cannot hold a sentence
       is not a suggestion box. It is capped, rate limited, escaped everywhere it is shown, and
       web/privacy.html says it exists. The device column holds the resettable analytics id,
       not an identity; there is no name or contact field, because asking for one would
       make an anonymous box into a personal record. */
    CREATE TABLE IF NOT EXISTS feedback (
      id            INTEGER PRIMARY KEY,
      kind          TEXT NOT NULL,
      rating        INTEGER,
      message       TEXT NOT NULL DEFAULT '',
      app_version   TEXT NOT NULL DEFAULT '',
      screen        TEXT NOT NULL DEFAULT '',
      device        TEXT NOT NULL DEFAULT '',
      reporter      TEXT NOT NULL DEFAULT '',
      screenshot    TEXT NOT NULL DEFAULT '',
      created_at    INTEGER NOT NULL,
      handled       INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS feedback_recent ON feedback (created_at);
    CREATE INDEX IF NOT EXISTS feedback_rating ON feedback (rating);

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
  db.exec(`
    /* Per-device analytics.
       The device column holds a random identifier the app generates and stores locally. It is
       not derived from anything about the person or the hardware, is resettable from Settings,
       and is the only thread linking one visit to another. There is deliberately no location
       column: a feature trail keyed to a device is pseudonymous, but a movement trail is not --
       home and work re-identify someone with no name attached anywhere. */
    CREATE TABLE IF NOT EXISTS sessions (
      id          TEXT PRIMARY KEY,
      device      TEXT NOT NULL,
      started_at  INTEGER NOT NULL,
      last_at     INTEGER NOT NULL,
      day         TEXT NOT NULL,
      platform    TEXT NOT NULL DEFAULT '',
      standalone  INTEGER NOT NULL DEFAULT 0,
      lang        TEXT NOT NULL DEFAULT '',
      entry       TEXT NOT NULL DEFAULT '',
      events      INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS sessions_day ON sessions (day);
    CREATE INDEX IF NOT EXISTS sessions_device ON sessions (device, day);
    CREATE INDEX IF NOT EXISTS sessions_last_at ON sessions (last_at DESC);
    CREATE INDEX IF NOT EXISTS sessions_day_last_at ON sessions (day, last_at DESC);
    CREATE INDEX IF NOT EXISTS sessions_day_device ON sessions (day, device);

    CREATE TABLE IF NOT EXISTS events (
      id       INTEGER PRIMARY KEY,
      session  TEXT NOT NULL,
      device   TEXT NOT NULL,
      name     TEXT NOT NULL,
      detail   TEXT NOT NULL DEFAULT '',
      at       INTEGER NOT NULL,
      day      TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS events_session ON events (session, at);
    CREATE INDEX IF NOT EXISTS events_day ON events (day, name);
    CREATE INDEX IF NOT EXISTS events_name_at ON events (name, at DESC);
    CREATE INDEX IF NOT EXISTS events_name_day_cov ON events (name, day, detail, device, session);
    CREATE INDEX IF NOT EXISTS events_day_name_cov ON events (day, name, session, device);

    /* A local gazetteer of station id to name, learned from responses that happen to carry
       both. Station ids are what requests are made with, so without this the dashboard can
       only report that "470>462" was popular, which tells the owner nothing. */
    CREATE TABLE IF NOT EXISTS stations (
      id       TEXT PRIMARY KEY,
      name     TEXT NOT NULL,
      name_gu  TEXT NOT NULL DEFAULT '',
      seen_at  INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS station_aliases (
      name         TEXT PRIMARY KEY,
      name_gu      TEXT NOT NULL DEFAULT '',
      station_id   TEXT NOT NULL,
      city_name    TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS station_aliases_station_id ON station_aliases (station_id);

    -- Small durable notes the server keeps for itself: how far a long sweep got, and the like.
    -- Not analytics and not about anyone; nothing here is keyed on a person or a device.
    CREATE TABLE IF NOT EXISTS state (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS metrics (
      day   TEXT NOT NULL,
      kind  TEXT NOT NULL,
      key   TEXT NOT NULL,
      n     INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (day, kind, key)
    );

    /* Direct-sold sponsor banners. Not AdSense: an image and a link the owner sold to a local
       business, served at the top of the screens. Impressions and clicks are counted so a slot
       can be proven and renewed; the price is the owner's own record of what was agreed, not a
       payment the app processes. */
    CREATE TABLE IF NOT EXISTS sponsors (
      id          INTEGER PRIMARY KEY,
      name        TEXT NOT NULL,
      image       TEXT NOT NULL DEFAULT '',
      link        TEXT NOT NULL DEFAULT '',
      placement   TEXT NOT NULL DEFAULT 'all',
      weight      INTEGER NOT NULL DEFAULT 1,
      active      INTEGER NOT NULL DEFAULT 1,
      starts_at   INTEGER NOT NULL DEFAULT 0,
      ends_at     INTEGER NOT NULL DEFAULT 0,
      price       REAL NOT NULL DEFAULT 0,
      note        TEXT NOT NULL DEFAULT '',
      created_at  INTEGER NOT NULL,
      impressions INTEGER NOT NULL DEFAULT 0,
      clicks      INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS sponsor_stats (
      sponsor_id  INTEGER NOT NULL,
      day         TEXT NOT NULL,
      impressions INTEGER NOT NULL DEFAULT 0,
      clicks      INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (sponsor_id, day)
    );

    /* Full API request and response logging for traffic inspection and debugging */
    CREATE TABLE IF NOT EXISTS api_logs (
      id           INTEGER PRIMARY KEY,
      type         TEXT NOT NULL DEFAULT 'client',
      method       TEXT NOT NULL DEFAULT 'GET',
      endpoint     TEXT NOT NULL,
      status       INTEGER NOT NULL DEFAULT 200,
      duration_ms  REAL NOT NULL DEFAULT 0,
      ip           TEXT NOT NULL DEFAULT '',
      user_agent   TEXT NOT NULL DEFAULT '',
      req_body     TEXT NOT NULL DEFAULT '',
      res_body     TEXT NOT NULL DEFAULT '',
      at           INTEGER NOT NULL,
      day          TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS api_logs_at ON api_logs (at DESC);
    CREATE INDEX IF NOT EXISTS api_logs_day ON api_logs (day, endpoint);
    CREATE INDEX IF NOT EXISTS api_logs_status ON api_logs (status, at DESC);
    -- Covering index for apiLogs.stats(). Without it those aggregates are full table scans, and
    -- every api_logs row carries up to 2.5 KB of req_body/res_body inline — so one dashboard
    -- load read roughly 900 MB and blocked the event loop for 7.5 s. node:sqlite is synchronous
    -- and Node is single-threaded, so that is the entire site down, for every rider, per page
    -- view: on 2026-08-28 it produced 504s on /, /api/status and every static asset at once.
    -- Measured that day: 4508 ms before this index, 545 ms with it and a bounded date range.
    CREATE INDEX IF NOT EXISTS api_logs_stats ON api_logs (day, status, duration_ms);
    CREATE INDEX IF NOT EXISTS api_logs_stats_cov ON api_logs (day, type, status, duration_ms);

    /* Minute-by-minute vehicle GPS coordinate trail */
    CREATE TABLE IF NOT EXISTS bus_positions (
      id           INTEGER PRIMARY KEY,
      plate        TEXT NOT NULL,
      lat          REAL NOT NULL,
      lng          REAL NOT NULL,
      speed        REAL NOT NULL DEFAULT 0,
      heading      REAL NOT NULL DEFAULT 0,
      next_stop    TEXT NOT NULL DEFAULT '',
      at           INTEGER NOT NULL,
      day          TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS bus_positions_plate_at ON bus_positions (plate, at DESC);
    CREATE INDEX IF NOT EXISTS bus_positions_day ON bus_positions (day, plate);

    /* Historical archive of all corridor timetable queries and scheduled bus results */
    CREATE TABLE IF NOT EXISTS timetable_searches (
      id           INTEGER PRIMARY KEY,
      from_id      TEXT NOT NULL,
      to_id        TEXT NOT NULL,
      date         TEXT NOT NULL,
      total_buses  INTEGER NOT NULL DEFAULT 0,
      results_json TEXT NOT NULL DEFAULT '',
      device       TEXT NOT NULL DEFAULT '',
      ip           TEXT NOT NULL DEFAULT '',
      at           INTEGER NOT NULL,
      day          TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS timetable_searches_at ON timetable_searches (at DESC);
    CREATE INDEX IF NOT EXISTS timetable_searches_route ON timetable_searches (from_id, to_id);

    /* Active plate to trip index for instant live tracking lookups without scanning timetable archive */
    CREATE TABLE IF NOT EXISTS active_plate_trips (
      plate        TEXT PRIMARY KEY,
      trip_id      TEXT NOT NULL,
      start_time   TEXT NOT NULL DEFAULT '',
      route_name   TEXT NOT NULL DEFAULT '',
      status       TEXT NOT NULL DEFAULT '',
      bus_no       TEXT NOT NULL DEFAULT '',
      date         TEXT NOT NULL DEFAULT '',
      at           INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS active_plate_trips_at ON active_plate_trips (at DESC);

    /* Historical archive of all passenger PNR and ticket queries */
    CREATE TABLE IF NOT EXISTS pnr_lookups (
      id           INTEGER PRIMARY KEY,
      pnr          TEXT NOT NULL,
      status       TEXT NOT NULL DEFAULT '',
      from_station TEXT NOT NULL DEFAULT '',
      to_station   TEXT NOT NULL DEFAULT '',
      journey_date TEXT NOT NULL DEFAULT '',
      passengers   TEXT NOT NULL DEFAULT '',
      device       TEXT NOT NULL DEFAULT '',
      ip           TEXT NOT NULL DEFAULT '',
      at           INTEGER NOT NULL,
      day          TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS pnr_lookups_pnr ON pnr_lookups (pnr, at DESC);
    CREATE INDEX IF NOT EXISTS pnr_lookups_at ON pnr_lookups (at DESC);

    /* Geographic search origins of riders looking for nearby stands or using live location */
    CREATE TABLE IF NOT EXISTS user_locations (
      id           INTEGER PRIMARY KEY,
      lat          REAL NOT NULL,
      lng          REAL NOT NULL,
      accuracy     REAL NOT NULL DEFAULT 0,
      source       TEXT NOT NULL DEFAULT 'nearby',
      city         TEXT NOT NULL DEFAULT '',
      device       TEXT NOT NULL DEFAULT '',
      ip           TEXT NOT NULL DEFAULT '',
      at           INTEGER NOT NULL,
      day          TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS user_locations_at ON user_locations (at DESC);
    CREATE INDEX IF NOT EXISTS user_locations_device ON user_locations (device, at DESC);
    CREATE INDEX IF NOT EXISTS user_locations_city ON user_locations (city);
    CREATE INDEX IF NOT EXISTS user_locations_heatmap ON user_locations (at, lat, lng, city);

    /* Local gazetteer of boarding and pickup points for each bus stand */
    CREATE TABLE IF NOT EXISTS pickup_points (
      station_id   TEXT NOT NULL,
      point_id     TEXT NOT NULL,
      name         TEXT NOT NULL,
      name_gu      TEXT NOT NULL DEFAULT '',
      lat          REAL,
      lng          REAL,
      seen_at      INTEGER NOT NULL,
      PRIMARY KEY (station_id, point_id)
    );
    CREATE INDEX IF NOT EXISTS pickup_points_station ON pickup_points (station_id);

    /* Capture mistyped bus plates, unmatched routes, or zero-result station queries */
    CREATE TABLE IF NOT EXISTS missed_searches (
      id           INTEGER PRIMARY KEY,
      kind         TEXT NOT NULL DEFAULT 'plate',
      query        TEXT NOT NULL,
      device       TEXT NOT NULL DEFAULT '',
      ip           TEXT NOT NULL DEFAULT '',
      at           INTEGER NOT NULL,
      day          TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS missed_searches_query ON missed_searches (query, kind);
    CREATE INDEX IF NOT EXISTS missed_searches_at ON missed_searches (at DESC);
    CREATE INDEX IF NOT EXISTS missed_searches_at_day ON missed_searches (at, day);

    /* Detailed browser JavaScript crash traces and uncaught exceptions */
    CREATE TABLE IF NOT EXISTS client_errors (
      id           INTEGER PRIMARY KEY,
      message      TEXT NOT NULL,
      stack        TEXT NOT NULL DEFAULT '',
      url          TEXT NOT NULL DEFAULT '',
      line         INTEGER NOT NULL DEFAULT 0,
      col          INTEGER NOT NULL DEFAULT 0,
      user_agent   TEXT NOT NULL DEFAULT '',
      device       TEXT NOT NULL DEFAULT '',
      at           INTEGER NOT NULL,
      day          TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS client_errors_at ON client_errors (at DESC);
    CREATE INDEX IF NOT EXISTS client_errors_message ON client_errors (message);

    CREATE TABLE IF NOT EXISTS live_dispatches (
      plate       TEXT PRIMARY KEY,
      plate_fmt   TEXT NOT NULL DEFAULT '',
      phone       TEXT NOT NULL DEFAULT '',
      depot       TEXT NOT NULL DEFAULT '',
      division    TEXT NOT NULL DEFAULT '',
      class       TEXT NOT NULL DEFAULT '',
      start_place TEXT NOT NULL DEFAULT '',
      end_place   TEXT NOT NULL DEFAULT '',
      trip_code   TEXT NOT NULL DEFAULT '',
      at          INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS live_dispatches_at ON live_dispatches (at DESC);

    /* Banned devices, IPs, and subnets due to severe abuse or attacks */
    CREATE TABLE IF NOT EXISTS blocklist (
      id          INTEGER PRIMARY KEY,
      kind        TEXT NOT NULL,
      target      TEXT NOT NULL UNIQUE,
      reason      TEXT NOT NULL DEFAULT '',
      created_at  INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS blocklist_target ON blocklist (target);

    /* Commuters' starred / saved buses */
    CREATE TABLE IF NOT EXISTS user_saved_buses (
      device      TEXT NOT NULL,
      plate       TEXT NOT NULL,
      saved_at    INTEGER NOT NULL,
      PRIMARY KEY (device, plate)
    );
    CREATE INDEX IF NOT EXISTS user_saved_buses_plate ON user_saved_buses (plate, saved_at DESC);
    CREATE INDEX IF NOT EXISTS user_saved_buses_device ON user_saved_buses (device);

    /* Commuters' saved daily commute route corridors */
    CREATE TABLE IF NOT EXISTS user_saved_commutes (
      device      TEXT NOT NULL,
      route       TEXT NOT NULL,
      from_id     TEXT NOT NULL DEFAULT '',
      to_id       TEXT NOT NULL DEFAULT '',
      from_name   TEXT NOT NULL DEFAULT '',
      to_name     TEXT NOT NULL DEFAULT '',
      saved_at    INTEGER NOT NULL,
      PRIMARY KEY (device, route)
    );
    CREATE INDEX IF NOT EXISTS user_saved_commutes_route ON user_saved_commutes (route, saved_at DESC);
    CREATE INDEX IF NOT EXISTS user_saved_commutes_device ON user_saved_commutes (device);
  `);

  try {
    const seed = db.prepare('INSERT OR IGNORE INTO blocklist (kind, target, reason, created_at) VALUES (?, ?, ?, ?)');
    seed.run('device', '82c0ea4e4fef7e97f5737895', 'Abusive conduct and profanity against developer', Date.now());
    seed.run('ip', '2409:40c1:6006:1b6b:2900:15c6:e7bc:141e', 'Abusive conduct and profanity against developer', Date.now());
    seed.run('device', '92e9668bbd2efe142036cdfc', 'Abusive conduct and profanity against developer', Date.now());
    seed.run('ip', '2409:40c1:314e:84a5:8585:73f2:944a:dce9', 'Abusive conduct and profanity against developer', Date.now());
  } catch {}

  // Which build a crash came from. Added after a release where confirming a fix meant reading
  // crash timestamps against deploy times — which cannot distinguish "fixed" from "that rider is
  // still on the cached old bundle". Migration, not an edit to the CREATE: this table predates it.
  addColumn('client_errors', 'app_version', "TEXT NOT NULL DEFAULT ''");

  addColumn('sessions', 'first_search', "TEXT NOT NULL DEFAULT ''");
  addColumn('sessions', 'first_action', "TEXT NOT NULL DEFAULT ''");
  addColumn('sessions', 'city', "TEXT NOT NULL DEFAULT ''");
  addColumn('feedback', 'screenshot', "TEXT NOT NULL DEFAULT ''");
  // Moderation, not editing. A hidden row keeps its own words and its own rating exactly as
  // they were sent; it simply stops being published. Abuse aimed at a person is not rider
  // feedback about the buses, so it does not belong in the public average — but deleting it
  // outright would leave no record that it ever arrived, which is the wrong trade for the one
  // table in this app that holds a sentence someone typed.
  addColumn('feedback', 'hidden', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('alerts', 'alert_type', "TEXT NOT NULL DEFAULT 'approaching'");
  addColumn('alerts', 'was_near', "INTEGER NOT NULL DEFAULT 0");
  // See pnrLookups.record(): this table's original columns described a response GetPnrDetails
  // does not return. These two hold what it actually gives back.
  addColumn('pnr_lookups', 'route', "TEXT NOT NULL DEFAULT ''");
  addColumn('pnr_lookups', 'vehicle', "TEXT NOT NULL DEFAULT ''");
  addColumn('pnr_lookups', 'mobile', "TEXT NOT NULL DEFAULT ''");
  // Every row written before that was understood carries a fabricated status ('Found', or a
  // literal 'N/A' passed straight through) and empty station columns. The pnr and timestamp on
  // those rows are real and worth keeping — "someone looked this up, then" is genuine signal —
  // so the junk fields are blanked rather than the rows deleted.
  try {
    db.exec(`UPDATE pnr_lookups SET status = '', from_station = '', to_station = '',
             journey_date = '', passengers = ''
             WHERE status IN ('Found', 'N/A') OR passengers = '[]'`);
  } catch { /* a fresh database has nothing to clean */ }

  // `arrivals` shipped with `delay_min NOT NULL`, before it was understood that the operator
  // rewrites ETA to the actual arrival time — which makes a delay against that schedule
  // meaningless, and the observed clock time the only thing worth storing. The column was
  // renamed in code, but CREATE TABLE IF NOT EXISTS never alters an existing table, so every
  // live database kept the old shape and every insert failed on the missing column.
  //
  // Nothing surfaced because `record()` returns false instead of throwing: on-time history had
  // been collecting *nothing at all* since the day it shipped, while reporting no error.
  //
  // Rebuilt rather than ALTERed: the old NOT NULL column would reject new inserts too, and a
  // delay cannot be converted back into an arrival time, so there is nothing to carry across.
  if (!hasColumn('arrivals', 'arrived_min')) {
    const lost = db.prepare('SELECT COUNT(*) AS n FROM arrivals').get().n;
    db.exec('DROP TABLE arrivals');
    db.exec(`
      CREATE TABLE arrivals (
        id            INTEGER PRIMARY KEY,
        plate         TEXT NOT NULL,
        route         TEXT NOT NULL DEFAULT '',
        stop_name     TEXT NOT NULL,
        service_day   TEXT NOT NULL,
        arrived_min   INTEGER NOT NULL,
        observed_at   INTEGER NOT NULL
      );
      CREATE INDEX arrivals_lookup ON arrivals (route, stop_name);
      CREATE UNIQUE INDEX arrivals_once ON arrivals (plate, service_day, stop_name);
    `);
    if (lost) console.warn(`arrivals: rebuilt schema, discarded ${lost} unusable delay rows`);
  }

  // Which *service* an observation belongs to, as minutes since midnight of its scheduled
  // departure. Without it every service on a route was pooled into one median, and the median of
  // eight buses leaving between 07:15 and 21:42 is 10:11 — a time no bus ever arrives. Rows
  // recorded before this keep -1 and are simply never matched; they age out of the 60-day window.
  // Where each bus stand actually is. Every trip response names its stops *and* gives their
  // coordinates; only the names were being kept, so the app knew 19,000 stand names and could
  // not put one on a map. Learned from traffic already happening — no extra upstream request.
  addColumn('stations', 'lat', 'REAL');
  addColumn('stations', 'lng', 'REAL');
  // Marks a geocoded station the route explorer has already used as an anchor. An OFFSET cursor
  // cannot do this job: `learn()` refreshes `seen_at` every time a station is re-seen, so the
  // list it was counting into reshuffled under it, revisiting some and skipping others.
  addColumn('stations', 'explored_at', 'INTEGER');
  // Where a coordinate came from. Kept because the sources have different licences: the
  // operator's own trip feed is ours to keep, Google's is not, and if that data ever has to go
  // it must be one delete rather than a forensic exercise.
  addColumn('stations', 'source', "TEXT NOT NULL DEFAULT 'operator'");
  // When the geocoder last tried this station, whether or not it found anything. Without it a
  // name the geocoder cannot resolve is asked about again on every run, for ever — which for a
  // billed API is not a bug that stays small.
  addColumn('stations', 'geocode_tried_at', 'INTEGER');

  addColumn('arrivals', 'sched_min', 'INTEGER NOT NULL DEFAULT -1');
  // After the column exists, never in the CREATE block: on a database that predates it, an index
  // naming sched_min fails outright and takes the whole migration — and therefore boot — with it.
  db.exec(`CREATE INDEX IF NOT EXISTS arrivals_service
           ON arrivals (route, sched_min, stop_name);`);
  db.exec(`CREATE INDEX IF NOT EXISTS arrivals_punctuality
           ON arrivals (sched_min, route, stop_name, arrived_min);`);

  /*
   * A bus is not a service, and the write side had not caught up with that.
   *
   * `reputation()` was re-keyed onto `sched_min` so the 06:40 and the 21:10 stop being averaged
   * together — but the unique index underneath it was still `(plate, service_day, stop_name)`.
   * One bus shuttling Morbi->Rajkot->Morbi passes Tankara three times a day, and rows two and
   * three were refused as duplicates of row one. So the storage layer could hold at most a
   * single observation per bus per stop per day no matter how many services that bus ran, which
   * is the other half of why nothing ever reached `reputation()`'s five.
   *
   * The old index is strictly tighter than the new one, so every existing row still satisfies
   * it and the swap needs no data rewrite. Dropped and recreated rather than left alongside:
   * leaving it would keep enforcing exactly the constraint being removed.
   */
  db.exec('DROP INDEX IF EXISTS arrivals_once;');
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS arrivals_once_v2
           ON arrivals (plate, service_day, stop_name, sched_min);`);

  // Bring rows already stored onto the same spelling new writes use, or the normalisation would
  // simply create a third variant and strand the history behind it. Runs over the distinct route
  // names only — a few thousand — and updates nothing once they are all tidy, so it costs a
  // single scan on the boots after this one.
  for (const { route } of db.prepare('SELECT DISTINCT route FROM arrivals').all()) {
    const tidy = tidyRoute(route);
    if (tidy !== route) {
      db.prepare('UPDATE arrivals SET route = ? WHERE route = ?').run(tidy, route);
    }
  }

  /*
   * One-off data repairs from the 2026-09-29 production audit. Each runs once, guarded by a key in
   * `state`, so a boot never rescans a table that has already been fixed.
   */
  const once = (key, fn) => {
    const done = db.prepare('SELECT 1 FROM state WHERE key = ?').get(key);
    if (done) return;
    fn();
    db.prepare('INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, new Date().toISOString());
  };
  // Duplicate arrivals: the same physical arrival stored under several sched_min values.
  once('migr.arrivals_dedupe_v1', () => {
    db.exec(`DELETE FROM arrivals WHERE id NOT IN (
               SELECT MIN(id) FROM arrivals GROUP BY plate, service_day, stop_name, arrived_min)`);
  });
  // Phone numbers were stored next to PNR lookups although the privacy page says none is held.
  once('migr.pnr_mobile_purge_v1', () => {
    db.exec("UPDATE pnr_lookups SET mobile = '' WHERE mobile != ''");
  });
  // Aliases pointing at stations that no longer exist can only produce a dead pick.
  once('migr.orphan_aliases_v1', () => {
    db.exec('DELETE FROM station_aliases WHERE station_id NOT IN (SELECT id FROM stations)');
  });

  addColumn('reports', 'level', 'INTEGER');
  addColumn('reports', 'headcount', 'INTEGER');
  addColumn('reports', 'detail', "TEXT NOT NULL DEFAULT ''");

  // Lets the owner mark a crash trace as looked at or fixed from the admin dashboard, instead
  // of every crash staying "new" forever with no way to tell a triaged one from a fresh one.
  addColumn('client_errors', 'status', "TEXT NOT NULL DEFAULT 'new'");

  // Reports collected under the old four-kind scheme. Without this they keep level = NULL and
  // are read as *status* reports, so a bus someone called full would quietly count as neither
  // full nor anything else. 'full' and 'seats' map onto the new scale; 'no_show' is the same
  // claim 'cancelled' now makes; 'departed' kept its name and needs nothing.
  db.exec(`UPDATE reports SET level = ${OCCUPANCY.full}  WHERE kind = 'full'  AND level IS NULL`);
  db.exec(`UPDATE reports SET level = ${OCCUPANCY.seats} WHERE kind = 'seats' AND level IS NULL`);
  db.exec("UPDATE reports SET kind = 'cancelled' WHERE kind = 'no_show'");

  // Seed lifetime GSRTC request counter if not yet set
  try {
    const existing = db.prepare("SELECT value FROM state WHERE key = 'gsrtc_requests_lifetime'").get();
    if (!existing) {
      const pastUpstream = db.prepare("SELECT COUNT(*) AS c FROM api_logs WHERE type LIKE 'upstream%'").get()?.c || 0;
      db.prepare("INSERT INTO state (key, value) VALUES ('gsrtc_requests_lifetime', ?)").run(String(pastUpstream));
    }
  } catch {}

  seedColloquialAliases();
  backfillSavedItems(db);
}

function backfillSavedItems(d) {
  try {
    // 1. Backfill events.detail for act:commute-add if empty
    const unbackfilled = d.prepare(
      "SELECT id, session, at FROM events WHERE name = 'act:commute-add' AND (detail IS NULL OR detail = '')"
    ).all();
    if (unbackfilled.length) {
      const findPreceding = d.prepare(
        "SELECT detail FROM events WHERE session = ? AND name IN ('act:search-route', 'first-search:route') AND detail != '' AND at <= ? ORDER BY at DESC LIMIT 1"
      );
      const updateEvt = d.prepare("UPDATE events SET detail = ? WHERE id = ?");
      for (const ev of unbackfilled) {
        const match = findPreceding.get(ev.session, ev.at);
        if (match?.detail) {
          updateEvt.run(match.detail, ev.id);
        }
      }
    }

    // 2. Seed user_saved_buses from historical events if empty
    const busCount = d.prepare('SELECT COUNT(*) AS c FROM user_saved_buses').get()?.c || 0;
    if (busCount === 0) {
      d.exec(`
        INSERT OR IGNORE INTO user_saved_buses (device, plate, saved_at)
        SELECT device, detail, MAX(at)
        FROM events
        WHERE name = 'act:save' AND detail != ''
        GROUP BY device, detail
      `);
    }

    // 3. Seed user_saved_commutes from historical events if empty
    const commuteCount = d.prepare('SELECT COUNT(*) AS c FROM user_saved_commutes').get()?.c || 0;
    if (commuteCount === 0) {
      const rows = d.prepare(
        "SELECT device, detail, MAX(at) as saved_at FROM events WHERE name = 'act:commute-add' AND detail != '' GROUP BY device, detail"
      ).all();
      const insert = d.prepare(
        "INSERT OR IGNORE INTO user_saved_commutes (device, route, from_id, to_id, saved_at) VALUES (?, ?, ?, ?, ?)"
      );
      for (const r of rows) {
        const parts = r.detail.split('>');
        const fromId = parts[0] || '';
        const toId = parts[1] || '';
        insert.run(r.device, r.detail, fromId, toId, r.saved_at);
      }
    }

    // 4. Backfill metrics for gsrtc_api from api_logs if metrics table lacks historical GSRTC calls
    const hasGsrtcMetrics = d.prepare("SELECT COUNT(*) AS c FROM metrics WHERE kind = 'gsrtc_api'").get()?.c || 0;
    if (hasGsrtcMetrics === 0) {
      d.exec(`
        INSERT OR IGNORE INTO metrics (day, kind, key, n)
        SELECT day, 'gsrtc_api', endpoint, COUNT(*)
        FROM api_logs
        WHERE type LIKE 'upstream_%' AND endpoint != ''
        GROUP BY day, endpoint
      `);
      d.exec(`
        INSERT OR IGNORE INTO metrics (day, kind, key, n)
        SELECT day, 'gsrtc_status', CAST(status AS TEXT), COUNT(*)
        FROM api_logs
        WHERE type LIKE 'upstream_%' AND status IS NOT NULL
        GROUP BY day, status
      `);
    }

    // 5. Seed active_plate_trips from recent searches if empty
    const plateCount = d.prepare('SELECT COUNT(*) AS c FROM active_plate_trips').get()?.c || 0;
    if (plateCount === 0) {
      activePlateTrips.seedFromRecentSearches(1000);
    }
  } catch {}
}

const SEED_COLLOQUIAL_ALIASES = [
  { name: 'Amdavad', nameGu: 'અમદાવાદ', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Amdawad', nameGu: 'અમદાવાદ', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Ahemdabad', nameGu: 'અમદાવાદ', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Ahmadabad', nameGu: 'અમદાવાદ', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Karnavati', nameGu: 'કર્ણાવતી', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Gita Mandir', nameGu: 'ગીતા મંદિર (અમદાવાદ)', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Geeta Mandir', nameGu: 'ગીતા મંદિર (અમદાવાદ)', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Gita Mandir Bus Stand', nameGu: 'ગીતા મંદિર બસ સ્ટેન્ડ', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Ranip', nameGu: 'રાણીપ (અમદાવાદ)', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Ranip Bus Port', nameGu: 'રાણીપ બસ પોર્ટ', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Ranip ST Stand', nameGu: 'રાણીપ એસ.ટી. સ્ટેન્ડ', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Nehrunagar', nameGu: 'નેહરુનગર', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Nehru Nagar', nameGu: 'નેહરુનગર', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Krishnanagar', nameGu: 'કૃષ્ણનગર (નરોડા)', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Krishna Nagar', nameGu: 'કૃષ્ણનગર (નરોડા)', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Jasoda Chokdi', nameGu: 'જશોદા ચોકડી', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Jasoda Chowkdi', nameGu: 'જશોદા ચોકડી', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Jasodanagar', nameGu: 'જશોદાનગર', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'CTM Express', nameGu: 'સીટીએમ એક્સપ્રેસ', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'C.T.M.', nameGu: 'સી.ટી.એમ.', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Bapunagar', nameGu: 'બાપુનગર (અમદાવાદ)', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Naroda', nameGu: 'નરોડા (અમદાવાદ)', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Iskcon', nameGu: 'ઇસ્કોન (એસ.જી. હાઇવે)', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Iskcon Cross Road', nameGu: 'ઇસ્કોન ક્રોસ રોડ', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Vaishnodevi Circle', nameGu: 'વૈષ્ણોદેવી સર્કલ', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Ujala Chokdi', nameGu: 'ઉજાલા ચોકડી', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Sanand Chokdi', nameGu: 'સાણંદ ચોકડી', stationId: '464', cityName: 'Ahmedabad' },
  { name: 'Baroda', nameGu: 'વડોદરા', stationId: '502', cityName: 'Vadodara' },
  { name: 'Baroda Central', nameGu: 'વડોદરા સેન્ટ્રલ બસ ડેપો', stationId: '502', cityName: 'Vadodara' },
  { name: 'Vadodara Bus Port', nameGu: 'વડોદરા બસ પોર્ટ', stationId: '502', cityName: 'Vadodara' },
  { name: 'Vadodara Central', nameGu: 'વડોદરા સેન્ટ્રલ', stationId: '502', cityName: 'Vadodara' },
  { name: 'Amit Nagar', nameGu: 'અમિત નગર (વડોદરા)', stationId: '502', cityName: 'Vadodara' },
  { name: 'Golden Chokdi', nameGu: 'ગોલ્ડન ચોકડી (વડોદરા)', stationId: '502', cityName: 'Vadodara' },
  { name: 'Jambuva Chokdi', nameGu: 'જાંબુવા ચોકડી (વડોદરા)', stationId: '502', cityName: 'Vadodara' },
  { name: 'Waghodia Chokdi', nameGu: 'વાઘોડિયા ચોકડી (વડોદરા)', stationId: '502', cityName: 'Vadodara' },
  { name: 'Surat Central', nameGu: 'સુરત સેન્ટ્રલ બસ સ્ટેન્ડ', stationId: '505', cityName: 'Surat' },
  { name: 'Surat Railway Station', nameGu: 'સુરત રેલવે સ્ટેશન', stationId: '505', cityName: 'Surat' },
  { name: 'Kamrej', nameGu: 'કામરેજ (સુરત)', stationId: '505', cityName: 'Surat' },
  { name: 'Kamrej Char Rasta', nameGu: 'કામરેજ ચાર રસ્તા', stationId: '505', cityName: 'Surat' },
  { name: 'Varachha', nameGu: 'વરાછા (સુરત)', stationId: '505', cityName: 'Surat' },
  { name: 'Kadodara', nameGu: 'કડોદરા ચાર રસ્તા', stationId: '505', cityName: 'Surat' },
  { name: 'Rajkot Bus Port', nameGu: 'રાજકોટ બસ પોર્ટ (શાસ્ત્રી મેદાન)', stationId: '470', cityName: 'Rajkot' },
  { name: 'Rajkot Central', nameGu: 'રાજકોટ સેન્ટ્રલ', stationId: '470', cityName: 'Rajkot' },
  { name: 'Madhapar Chokdi', nameGu: 'માધાપર ચોકડી (રાજકોટ)', stationId: '470', cityName: 'Rajkot' },
  { name: 'Greenland Chokdi', nameGu: 'ગ્રીનલેન્ડ ચોકડી (રાજકોટ)', stationId: '470', cityName: 'Rajkot' },
  { name: 'Gondal Chokdi', nameGu: 'ગોંડલ ચોકડી (રાજકોટ)', stationId: '470', cityName: 'Rajkot' },
  { name: 'Shapar', nameGu: 'શાપર વેરાવળ', stationId: '2862', cityName: 'Rajkot' },
  { name: 'Metoda', nameGu: 'મેટોડા જીઆઈડીસી', stationId: '470', cityName: 'Rajkot' },
  { name: 'Morvi', nameGu: 'મોરબી', stationId: '462', cityName: 'Morbi' },
  { name: 'Morbi Bus Stand', nameGu: 'મોરબી બસ સ્ટેન્ડ', stationId: '462', cityName: 'Morbi' },
  { name: 'Gandidham', nameGu: 'ગાંધીધામ', stationId: '650', cityName: 'Gandhidham' },
  { name: 'Bulsar', nameGu: 'વલસાડ', stationId: '543', cityName: 'Valsad' },
  { name: 'Dwarika', nameGu: 'દ્વારિકા', stationId: '471', cityName: 'Dwarka' },
  { name: 'Somanath', nameGu: 'સોમનાથ', stationId: '799', cityName: 'Somnath' },
  { name: 'Veraval Somnath', nameGu: 'વેરાવળ સોમનાથ', stationId: '1084', cityName: 'Veraval' },
  { name: 'Bhavngar', nameGu: 'ભાવનગર', stationId: '595', cityName: 'Bhavnagar' },
  { name: 'Junagarh', nameGu: 'જુનાગઢ', stationId: '1052', cityName: 'Junagadh' },
  { name: 'Surendranagr', nameGu: 'સુરેન્દ્રનગર', stationId: '705', cityName: 'Surendranagar' },
  { name: 'Himatnagar', nameGu: 'હિંમતનગર', stationId: '606', cityName: 'Himmatnagar' },
  { name: 'Himmat Nagar', nameGu: 'હિંમતનગર', stationId: '606', cityName: 'Himmatnagar' },
  { name: 'Mahesana', nameGu: 'મહેસાણા', stationId: '711', cityName: 'Mehsana' },
  { name: 'Navasari', nameGu: 'નવસારી', stationId: '510', cityName: 'Navsari' },
  { name: 'Anklesvar', nameGu: 'અંકલેશ્વર', stationId: '519', cityName: 'Ankleshwar' },
  { name: 'Godhara', nameGu: 'ગોધરા', stationId: '529', cityName: 'Godhra' },
  { name: 'Dohad', nameGu: 'દાહોદ', stationId: '428', cityName: 'Dahod' },
  { name: 'Chhota Udepur', nameGu: 'છોટાઉદેપુર', stationId: '626', cityName: 'Chhotaudepur' },
  { name: 'Chhota Udaipur', nameGu: 'છોટાઉદેપુર', stationId: '626', cityName: 'Chhotaudepur' },
  { name: 'Porbander', nameGu: 'પોરબંદર', stationId: '1208', cityName: 'Porbandar' },
  { name: 'Modasa Bus Stand', nameGu: 'મોડાસા બસ સ્ટેન્ડ', stationId: '642', cityName: 'Modasa' },
  { name: 'Ambaji Temple', nameGu: 'અંબાજી મંદિર', stationId: '603', cityName: 'Ambaji' }
];

function seedColloquialAliases() {
  try {
    const write = db.prepare(`INSERT OR REPLACE INTO station_aliases (name, name_gu, station_id, city_name)
                              VALUES (?, ?, ?, ?)`);
    for (const a of SEED_COLLOQUIAL_ALIASES) {
      write.run(a.name, a.nameGu, a.stationId, a.cityName);
    }
  } catch { /* ignore if already created */ }
}

function hasColumn(table, name) {
  return db.prepare('SELECT COUNT(*) AS n FROM pragma_table_info(?) WHERE name = ?')
    .get(table, name).n > 0;
}

function addColumn(table, name, decl) {
  const present = db.prepare(
    'SELECT COUNT(*) AS n FROM pragma_table_info(?) WHERE name = ?',
  ).get(table, name).n;
  if (!present) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${decl}`);
}

const stmt = (sql) => open().prepare(sql);

/**
 * A coordinate, or null.
 *
 * The operator sends "0", "" and "N/A" for stops it has no position for, and a literal 0,0 would
 * put a bus stand in the Atlantic. Bounds are Gujarat's, generously drawn — a stop outside them
 * is bad data rather than a stand this app will ever show.
 */
function validCoord(value, max, min) {
  const n = parseFloat(value);
  if (!Number.isFinite(n) || n === 0) return null;
  return n >= min && n <= max ? n : null;
}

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
  all: () => stmt('SELECT id AS sub_id, endpoint, p256dh, auth, created_at, last_ok_at FROM subscriptions').all(),
};

/* ------------------------------------------------------------ owner devices */
/**
 * Where an operational alert goes.
 *
 * The same shape as a rider subscription and deliberately a different table — see the schema.
 * The failure rule is looser too: a rider's dead subscription is worth dropping quickly because
 * there are thousands of them, while the owner's phone being unreachable over a weekend is not
 * a reason to stop being able to tell them the site is down.
 */
export const ownerSubs = {
  upsert({ endpoint, p256dh, auth, label = '' }) {
    stmt(`INSERT INTO owner_subs (endpoint, p256dh, auth, label, created_at)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth,
                                              label = excluded.label, failures = 0`)
      .run(endpoint, p256dh, auth, String(label).slice(0, 60), Date.now());
    return stmt('SELECT id FROM owner_subs WHERE endpoint = ?').get(endpoint).id;
  },
  remove(endpoint) {
    stmt('DELETE FROM owner_subs WHERE endpoint = ?').run(endpoint);
  },
  all: () => stmt('SELECT id AS sub_id, endpoint, p256dh, auth, label, last_ok_at FROM owner_subs').all(),
  has: (endpoint) => stmt('SELECT 1 FROM owner_subs WHERE endpoint = ?').get(endpoint) !== undefined,
  markOk(id) {
    stmt('UPDATE owner_subs SET last_ok_at = ?, failures = 0 WHERE id = ?').run(Date.now(), id);
  },
  markFailure(id) {
    stmt('UPDATE owner_subs SET failures = failures + 1 WHERE id = ?').run(id);
    // Twenty, not five: losing the alert channel silently is the failure mode that matters here.
    stmt('DELETE FROM owner_subs WHERE id = ? AND failures >= 20').run(id);
  },
  count: () => stmt('SELECT COUNT(*) AS n FROM owner_subs').get().n,
};

/**
 * How many client-side exceptions arrived in a window, and the loudest message in it.
 *
 * This is what a bad deploy looks like from the server: the operator's API stays green while
 * riders' browsers throw. Reading it is how an alert can notice a fault the upstream probe
 * cannot see, because the fault is in what we shipped.
 */
export function clientErrorBurst(sinceMs, untilMs = Date.now()) {
  const row = stmt('SELECT COUNT(*) AS n, COUNT(DISTINCT device) AS devices FROM client_errors WHERE at >= ? AND at < ?')
    .get(sinceMs, untilMs) || {};
  const top = stmt(`SELECT message, COUNT(*) AS n FROM client_errors WHERE at >= ? AND at < ?
                    GROUP BY message ORDER BY n DESC LIMIT 1`).get(sinceMs, untilMs) || null;
  return { count: row.n || 0, devices: row.devices || 0, top: top?.message || '', topCount: top?.n || 0 };
}

/* ------------------------------------------------------------------ alerts */
const ALERT_TTL_MS = 6 * 60 * 60 * 1000;   // nobody waits for a bus longer than this

export const alerts = {
  add({ subId, plate, label, lat, lng, radiusKm, alertType = 'approaching', wasNear = 0 }) {
    const raw = String(plate || '').trim().toUpperCase();
    // One live alert per bus per subscriber; asking again replaces the old one.
    stmt('DELETE FROM alerts WHERE sub_id = ? AND (plate = ? OR UPPER(plate) = ?) AND fired_at IS NULL').run(subId, plate, raw);
    stmt(`INSERT INTO alerts (sub_id, plate, label, lat, lng, radius_km, alert_type, was_near, created_at, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(subId, raw, label || '', lat, lng, radiusKm || 1, alertType || 'approaching', wasNear ? 1 : 0, Date.now(), Date.now() + ALERT_TTL_MS);
  },
  markNear(id) {
    stmt('UPDATE alerts SET was_near = 1 WHERE id = ?').run(id);
  },
  markFar(id) {
    stmt('UPDATE alerts SET was_near = 0 WHERE id = ?').run(id);
  },
  removeFor(subId, plate) {
    const raw = String(plate || '').trim().toUpperCase();
    stmt('DELETE FROM alerts WHERE sub_id = ? AND (plate = ? OR UPPER(plate) = ?)').run(subId, plate, raw);
  },
  /** Every plate with at least one alert waiting — this is what the tracker must watch. */
  pendingPlates() {
    return stmt(`SELECT DISTINCT plate FROM alerts
                 WHERE fired_at IS NULL AND expires_at > ?`).all(Date.now()).map((r) => r.plate);
  },
  pendingFor(plate) {
    const raw = String(plate || '').trim().toUpperCase();
    const clean = raw.replace(/[^A-Z0-9]/g, '');
    return stmt(`SELECT a.*, s.endpoint, s.p256dh, s.auth
                 FROM alerts a JOIN subscriptions s ON s.id = a.sub_id
                 WHERE (
                   a.plate = ?
                   OR UPPER(a.plate) = ?
                   OR REPLACE(REPLACE(UPPER(a.plate), '-', ''), ' ', '') = ?
                   OR (? LIKE '%' || REPLACE(REPLACE(UPPER(a.plate), '-', ''), ' ', '') AND LENGTH(REPLACE(REPLACE(UPPER(a.plate), '-', ''), ' ', '')) >= 3)
                   OR (REPLACE(REPLACE(UPPER(a.plate), '-', ''), ' ', '') LIKE '%' || ? AND LENGTH(?) >= 3)
                 )
                 AND a.fired_at IS NULL AND a.expires_at > ?`)
      .all(plate, raw, clean, clean, clean, clean, Date.now());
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

/**
 * How one bus's one service of the day is named, for "have I already read this?".
 *
 * Deliberately not the plate alone. A bus runs several services a day — on the pinned corridor
 * the same vehicle shuttles back and forth — and skipping a plate because *some* trip of its
 * was recorded meant every later trip that bus made was never fetched at all. Arrivals on the
 * corridor fell from ~25 a day to nought that way, silently, because a skip looks exactly like
 * having nothing left to do.
 */
export const tripKey = (plate, schedMin) =>
  `${String(plate || '').trim()}|${Number.isFinite(schedMin) ? Math.round(schedMin) : -1}`;

/**
 * The operator's route names are typed, not generated, and the same service comes back spelled
 * two ways — "Bhuj to Rajkot (Volvo)" and "Bhuj to Rajkot(volvo)", "Adajan to Morbi" and
 * "Adajan To Morbi". Each spelling became its own key, so one service's observations were split
 * across two buckets and neither reached the threshold to say anything.
 *
 * Spacing is normalised on the way in; case is left alone so the dashboard still shows the name
 * as the operator writes it, and the lookups below compare COLLATE NOCASE instead.
 */
export const tidyRoute = (route) => String(route || '')
  .replace(/\s*\(\s*/g, ' (')
  .replace(/\s*\)/g, ')')
  .replace(/\s+/g, ' ')
  .trim();

export const arrivals = {
  /** Ignores a repeat for the same bus, day, stop and service — trips are fetched many times a day. */
  record({ plate, route, stopName, serviceDay, arrivedMin, schedMin = -1 }) {
    if (!Number.isFinite(arrivedMin)) return false;
    try {
      // One physical arrival is one row. `sched_min` is the scheduled time at whichever boarding
      // station the rider's timetable row was for, so the same trip fetched from different rows
      // arrives under several `sched_min` values and slips past the unique index below: in
      // production one 07:08 arrival at Dehgam was stored eight times (2,594 rows in all). A bus
      // cannot be at one stop at the same minute twice in a day, so this is safe to refuse.
      const seen = stmt(`SELECT 1 FROM arrivals
                         WHERE plate = ? AND service_day = ? AND stop_name = ? AND arrived_min = ?
                         LIMIT 1`).get(plate, serviceDay, stopName, Math.round(arrivedMin));
      if (seen) return false;
      stmt(`INSERT INTO arrivals
              (plate, route, stop_name, service_day, arrived_min, sched_min, observed_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(plate, tidyRoute(route), stopName, serviceDay, Math.round(arrivedMin),
          Number.isFinite(schedMin) ? Math.round(schedMin) : -1, Date.now());
      return true;
    } catch (e) {
      // A duplicate is the expected case — a trip is fetched many times a day and the unique
      // index is what makes that idempotent. Anything else is a real fault, and swallowing it
      // silently is precisely how a broken schema went unnoticed for a whole day of traffic.
      if (!/UNIQUE|constraint/i.test(e.message || '')) {
        console.error(JSON.stringify({
          at: new Date().toISOString(), level: 'error',
          msg: 'arrivals insert failed', error: e.message,
        }));
      }
      return false;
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
  /**
   * Which of these buses already have observations recorded for a day.
   *
   * The harvester re-reads the same recently-departed services every couple of minutes, and the
   * unique index refuses the duplicate rows — but only *after* a trip has been fetched. Asking
   * first turns that into no request at all, which is the difference between re-reading fifteen
   * services forever and moving on to cover the rest of the day.
   */
  harvested(plates, serviceDay) {
    const wanted = [...new Set((plates || []).map(String).filter(Boolean))];
    if (!wanted.length) return new Set();
    const rows = stmt(`SELECT DISTINCT plate, sched_min FROM arrivals
                       WHERE service_day = ?
                         AND plate IN (SELECT value FROM json_each(?))`)
      .all(serviceDay, JSON.stringify(wanted));
    return new Set(rows.map((r) => tripKey(r.plate, r.sched_min)));
  },

  /**
   * When one particular service usually reaches one stop.
   *
   * Keyed on the scheduled departure as well as the route, because a route is not a bus. The
   * 06:40 and the 21:10 are different services that reach the same stop fifteen hours apart, and
   * pooling them produced a "typical arrival" in the middle of the day that matched neither.
   */
  reputation(route, stopName, schedMin, { minSamples = 5, days = 60 } = {}) {
    if (!Number.isFinite(schedMin) || schedMin < 0) return null;
    const roundedSched = Math.round(schedMin);
    const rows = stmt(`SELECT arrived_min FROM arrivals
                       WHERE route = ? COLLATE NOCASE AND stop_name = ?
                         AND sched_min = ? AND observed_at > ?`)
      .all(tidyRoute(route), stopName, roundedSched, Date.now() - days * 86400000);
    if (rows.length < minSamples) return null;

    // Continuous circular minute relative to schedMin, preserving midnight crossings:
    // e.g. 23:55 sched (1435) and 00:05 arr (5) -> diff +10 -> 1445 continuous min
    const circularDiff = (arr, sch) => ((((arr - sch + 720) % 1440) + 1440) % 1440) - 720;
    const contValues = rows.map((r) => roundedSched + circularDiff(r.arrived_min, roundedSched)).sort((a, b) => a - b);
    const at = (q) => contValues[Math.min(contValues.length - 1, Math.floor(q * contValues.length))];
    const normClock = (m) => (((Math.round(m) % 1440) + 1440) % 1440);

    return {
      samples: contValues.length,
      typicalArrivalMin: normClock(at(0.5)),
      earliestMin: normClock(contValues[0]),
      latestMin: normClock(contValues[contValues.length - 1]),
      // How tightly the service clusters. A wide spread means the timetable is a suggestion.
      spreadMin: Math.max(0, Math.round(at(0.9) - at(0.1))),
    };
  },
  /** Every stop on a route we have enough observations for, in one query. */
  reputationForRoute(route, schedMin, { minSamples = 5, days = 60 } = {}) {
    if (!Number.isFinite(schedMin) || schedMin < 0) return {};
    const roundedSched = Math.round(schedMin);
    const rows = stmt(`SELECT stop_name, arrived_min FROM arrivals
                       WHERE route = ? COLLATE NOCASE AND sched_min = ? AND observed_at > ?`)
      .all(tidyRoute(route), roundedSched, Date.now() - days * 86400000);

    const circularDiff = (arr, sch) => ((((arr - sch + 720) % 1440) + 1440) % 1440) - 720;
    const normClock = (m) => (((Math.round(m) % 1440) + 1440) % 1440);

    const byStop = new Map();
    for (const row of rows) {
      if (!byStop.has(row.stop_name)) byStop.set(row.stop_name, []);
      byStop.get(row.stop_name).push(roundedSched + circularDiff(row.arrived_min, roundedSched));
    }

    const out = {};
    for (const [stop, values] of byStop) {
      if (values.length < minSamples) continue;
      values.sort((a, b) => a - b);
      const at = (q) => values[Math.min(values.length - 1, Math.floor(q * values.length))];
      out[stop] = {
        samples: values.length,
        typicalArrivalMin: normClock(at(0.5)),
        spreadMin: Math.max(0, Math.round(at(0.9) - at(0.1))),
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
export const STATUS_KINDS = [
  'wrong_location',   // the dot is not where the bus is — GPS on these vehicles is unreliable
  'cancelled', 'replaced', 'departed', 'restored',
];

/** How long a rider may take a report back. The client counts down against the same number. */
export const UNDO_MS = 30000;

/**
 * Today's service day, in IST. Reports are scoped to it rather than to wall-clock hours so a
 * claim about today's trip cannot leak into tomorrow's, and a server in another timezone
 * cannot roll the day over in the middle of a Gujarat evening.
 */
const IST_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
});
export const today = () => IST_DAY.format(new Date());

/** Minutes since midnight from a "h:mm AM/PM" (or 24h "HH:mm") string; 1e9 sinks unparseable. */
function timeToMin(str) {
  const s = String(str || '').trim();
  const m = s.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!m) return 1e9;
  let h = Number(m[1]);
  const meridiem = (m[3] || '').toUpperCase();
  if (meridiem) {
    h = (h % 12) + (meridiem === 'PM' ? 12 : 0);
  }
  return h * 60 + Number(m[2]);
}

export const REPORT_KINDS = [...Object.keys(OCCUPANCY), ...STATUS_KINDS];

/**
 * One signed number for how full a bus is: negative means seats going spare, positive means
 * people standing, zero means every seat taken and nobody up yet.
 *
 * A single axis rather than two fields because it *is* one quantity — a bus does not have empty
 * seats and standing passengers at the same time — and because one slider can be dragged
 * through the whole range without the rider first deciding which question they are answering.
 */
export const SEATS_FREE_MAX = 40;
export const STANDING_MAX = 30;

/**
 * Buckets a headcount onto the coarse scale everything else already speaks.
 *
 * The scale is kept because the exact number is not always what you want: a median of raw
 * counts is the honest readout for one bus right now, while the five rungs are what colour,
 * summaries and two years of stored reports are expressed in.
 */
export function levelForHeadcount(count) {
  if (count <= -10) return OCCUPANCY.empty;
  if (count < 0) return OCCUPANCY.seats;
  if (count === 0) return OCCUPANCY.standing;
  if (count < 15) return OCCUPANCY.crowded;
  return OCCUPANCY.full;
}

/** Reverses OCCUPANCY so a stored level can be named again. */
export const occupancyName = (level) =>
  Object.keys(OCCUPANCY).find((k) => OCCUPANCY[k] === level) || null;

export const reports = {
  add({ plate, kind, level = null, headcount = null, detail = '', route, serviceDay, reporter }) {
    stmt(`INSERT INTO reports
            (plate, kind, level, headcount, detail, route, service_day, created_at, reporter)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(plate, kind, level, headcount, detail || '', route || '', serviceDay, Date.now(), reporter);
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
  /**
   * What people are saying about this bus, on both axes.
   *
   * The two axes are read over different spans on purpose. **Occupancy** is a rolling window:
   * how full a bus was ninety minutes ago says nothing about how full it is now. **Status** is
   * scoped to the service day, because "a different bus ran this trip" is a fact about today's
   * trip and stays true until the day ends — on a rolling window it evaporated mid-journey,
   * while the replacement was still driving the route.
   *
   * Occupancy is a median, as with arrival times: one person boarding at the single packed
   * moment should not permanently mark an empty bus as full.
   */
  /**
   * What riders have said about many buses at once.
   *
   * A timetable page lists eighty services, and `recentFor` costs four queries a bus — so the
   * only way crowd reports reach the list people actually choose from is to ask once. Returns
   * only what a list row can show: how full, and whether it is running at all.
   *
   * Absent plates are absent rather than empty, so the caller can tell "nobody has said
   * anything" from "somebody said it is empty" — those mean opposite things to a rider.
   */
  summaryFor(plates, { withinMs = 90 * 60 * 1000, serviceDay = today() } = {}) {
    const wanted = [...new Set((plates || []).map(String).filter(Boolean))];
    if (!wanted.length) return {};
    const since = Date.now() - withinMs;
    const list = JSON.stringify(wanted);

    const out = {};
    const bucket = (plate) => (out[plate] ||= {});

    const levels = new Map();
    for (const r of stmt(`SELECT plate, level FROM reports
                          WHERE plate IN (SELECT value FROM json_each(?))
                            AND created_at > ? AND level IS NOT NULL
                          ORDER BY plate, level`).all(list, since)) {
      if (!levels.has(r.plate)) levels.set(r.plate, []);
      levels.get(r.plate).push(r.level);
    }
    for (const [plate, values] of levels) {
      // The median, for the same reason a single bus's report is a median: one person counting
      // the worst moment of a journey must not become the number everyone else plans around.
      bucket(plate).level = values[Math.floor(values.length / 2)];
      bucket(plate).reports = values.length;
    }

    for (const r of stmt(`SELECT plate, kind, COUNT(*) AS n FROM reports
                          WHERE plate IN (SELECT value FROM json_each(?))
                            AND service_day = ? AND level IS NULL
                          GROUP BY plate, kind`).all(list, serviceDay)) {
      const b = bucket(r.plate);
      b.status = { ...(b.status || {}), [r.kind]: r.n };
    }

    // A replacement claim only stands while more riders assert it than deny it.
    for (const [plate, b] of Object.entries(out)) {
      const k = b.status || {};
      if ((k.replaced || 0) <= (k.restored || 0)) delete k.replaced;
      if (!Object.keys(k).length) delete b.status;
      if (!Object.keys(b).length) delete out[plate];
    }
    return out;
  },

  recentFor(plate, { withinMs = 90 * 60 * 1000, serviceDay = today() } = {}) {
    const since = Date.now() - withinMs;

    const levels = stmt(`SELECT level FROM reports
                         WHERE plate = ? AND created_at > ? AND level IS NOT NULL
                         ORDER BY level`).all(plate, since).map((r) => r.level);

    // Reported as a median for the same reason the level is: one person counting the single
    // worst moment should not become the number everyone else plans around.
    const counts = stmt(`SELECT headcount FROM reports
                         WHERE plate = ? AND created_at > ? AND headcount IS NOT NULL
                         ORDER BY headcount`).all(plate, since).map((r) => r.headcount);

    const status = stmt(`SELECT kind, COUNT(*) AS n, MAX(created_at) AS latest
                         FROM reports
                         WHERE plate = ? AND service_day = ? AND level IS NULL
                         GROUP BY kind ORDER BY n DESC`).all(plate, serviceDay);

    const byKind = Object.fromEntries(status.map((r) => [r.kind, r.n]));

    // Which bus people say took over — but only while the crowd still agrees it did.
    // `restored` is how a wrong report gets cleared: riders who see the original bus running
    // say so, and once they outnumber the replacement reports the claim stops being shown.
    // Without that the only correction was the reporter's own 30-second undo, which is no help
    // at all to the fifty people who read a mistake afterwards.
    let replacement = null;
    if ((byKind.replaced || 0) > (byKind.restored || 0)) {
      replacement = stmt(`SELECT detail AS plate, COUNT(*) AS n
                          FROM reports
                          WHERE plate = ? AND service_day = ?
                            AND kind = 'replaced' AND detail <> ''
                          GROUP BY detail ORDER BY n DESC LIMIT 1`).get(plate, serviceDay) || null;
    }

    const occupancy = levels.length
      ? {
        level: levels[Math.floor(levels.length / 2)],
        samples: levels.length,
        headcount: counts.length ? counts[Math.floor(counts.length / 2)] : null,
        counted: counts.length,
      }
      : null;

    return {
      total: levels.length + status.reduce((sum, r) => sum + r.n, 0),
      occupancy,
      status,
      replacement,
      disputed: Boolean(byKind.restored),
    };
  },

  /**
   * The reverse link: which bus, if any, this one is standing in for today.
   *
   * Someone handed the replacement's plate by a friend — or by this app — arrives knowing only
   * a number. Without this they see an ordinary bus on an unexpected route and have no way to
   * tell it is the one they were sent to. Netted against `restored` for the same reason as
   * above, so a withdrawn claim disappears from both ends rather than only the one.
   */
  replacementFor(plate, serviceDay = today()) {
    const row = stmt(`SELECT plate AS original, COUNT(*) AS n
                      FROM reports
                      WHERE detail = ? AND service_day = ? AND kind = 'replaced'
                      GROUP BY plate ORDER BY n DESC LIMIT 1`).get(plate, serviceDay);
    if (!row) return null;

    const restored = stmt(`SELECT COUNT(*) AS n FROM reports
                           WHERE plate = ? AND service_day = ? AND kind = 'restored'`)
      .get(row.original, serviceDay).n;
    return row.n > restored ? row : null;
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
  resolve(plate, kind = 'all', reporter, serviceDay = today()) {
    if (!plate) return false;
    if (kind === 'all') {
      const myReports = stmt(`SELECT id FROM reports WHERE plate = ? AND reporter = ? AND service_day = ? AND level IS NULL`).all(plate, reporter, serviceDay);
      if (myReports.length) {
        for (const r of myReports) stmt('DELETE FROM reports WHERE id = ?').run(r.id);
        return true;
      }
      stmt(`DELETE FROM reports WHERE plate = ? AND service_day = ? AND level IS NULL`).run(plate, serviceDay);
      return true;
    }

    const myReport = stmt(`SELECT id FROM reports WHERE plate = ? AND reporter = ? AND kind = ? AND service_day = ? ORDER BY created_at DESC LIMIT 1`)
      .get(plate, reporter, kind, serviceDay);
    if (myReport) {
      stmt('DELETE FROM reports WHERE id = ?').run(myReport.id);
      return true;
    }

    stmt(`DELETE FROM reports WHERE plate = ? AND kind = ? AND service_day = ?`).run(plate, kind, serviceDay);
    return true;
  },
  clearForPlate(plate) {
    if (!plate) return false;
    stmt('DELETE FROM reports WHERE plate = ?').run(plate);
    return true;
  },
  sweep() {
    stmt('DELETE FROM reports WHERE created_at < ?').run(Date.now() - 30 * 86400000);
  },
  count: () => stmt('SELECT COUNT(*) AS n FROM reports').get().n,
};

/**
 * Aggregate usage counters.
 *
 * Deliberately shaped so it *cannot* become per-user tracking: the key is the thing asked for
 * (a plate, a route, an endpoint), never who asked. There is no identifier to join on, so the
 * worst this can answer is "how popular was this bus today" — which is the whole question, and
 * the only one the app has ever promised its users it would ask.
 */
export const metrics = {
  bump(kind, key, day = today()) {
    if (!key) return;
    stmt(`INSERT INTO metrics (day, kind, key, n) VALUES (?, ?, ?, 1)
          ON CONFLICT(day, kind, key) DO UPDATE SET n = n + 1`)
      .run(day, kind, String(key).slice(0, 120));
  },
  top(kind, { day = today(), limit = 12 } = {}) {
    return stmt('SELECT key, n FROM metrics WHERE day = ? AND kind = ? ORDER BY n DESC LIMIT ?')
      .all(day, kind, limit);
  },
  /**
   * Top keys summed across a range of days, not one day's snapshot.
   *
   * `top()` alone resets to empty every midnight, so anything selected from it goes quiet for
   * the first riders of the morning — exactly when a corridor needs to already be warm. Summed
   * over a trailing window, a route that is searched most days keeps ranking even before today
   * has any searches of its own yet.
   */
  topOverRange(kind, { from, to, limit = 12 } = {}) {
    return stmt(`SELECT key, SUM(n) AS n FROM metrics WHERE day BETWEEN ? AND ? AND kind = ?
                 GROUP BY key ORDER BY n DESC LIMIT ?`).all(from, to, kind, limit);
  },
  totalFor(kind, day = today()) {
    return stmt('SELECT COALESCE(SUM(n), 0) AS n FROM metrics WHERE day = ? AND kind = ?')
      .get(day, kind).n;
  },
  totalRange(kind, from, to) {
    if (!from || !to) {
      return stmt('SELECT COALESCE(SUM(n), 0) AS n FROM metrics WHERE kind = ?').get(kind).n;
    }
    return stmt('SELECT COALESCE(SUM(n), 0) AS n FROM metrics WHERE day BETWEEN ? AND ? AND kind = ?')
      .get(from, to, kind).n;
  },
  /** Daily totals for a kind, oldest first — enough to draw a trend without storing sessions. */
  daily(kind, days = 14) {
    return stmt(`SELECT day, SUM(n) AS n FROM metrics WHERE kind = ?
                 GROUP BY day ORDER BY day DESC LIMIT ?`).all(kind, days).reverse();
  },
  sweep(keepDays = 60) {
    const cutoff = new Date(Date.now() - keepDays * 86400000).toISOString().slice(0, 10);
    stmt('DELETE FROM metrics WHERE day < ?').run(cutoff);
  },
};

/**
 * How full this route usually is around this hour, from what riders have reported.
 *
 * Keyed on route and hour rather than on a bus: a commuter choosing between the 08:00 and the
 * 08:40 wants to know about the *service at that time*, and any given plate runs a different
 * turn each day. Reported as a median for the same reason arrival times are — one person
 * boarding at the single worst moment should not define the hour.
 *
 * Stays silent below `minSamples`. "Usually packed" from two sightings is a guess wearing a
 * fact's coat, and being wrong here sends someone to a bus they did not need to avoid.
 */
export function crowdingFor(route, hour, { minSamples = 4, days = 30 } = {}) {
  if (!route) return null;
  const counts = stmt(`SELECT headcount FROM reports
                       WHERE route = ? AND headcount IS NOT NULL
                         AND created_at > ?
                         AND CAST(strftime('%H', datetime(created_at/1000, 'unixepoch',
                             '+5 hours', '+30 minutes')) AS INTEGER) = ?
                       ORDER BY headcount`)
    .all(route, Date.now() - days * 86400000, Number(hour)).map((r) => r.headcount);
  if (counts.length < minSamples) return null;
  return {
    samples: counts.length,
    headcount: counts[Math.floor(counts.length / 2)],
    hour: Number(hour),
  };
}

/** Occupancy reported across the whole fleet, as a distribution rather than per bus. */
export function occupancyToday(from = today(), to = null) {
  const start = from;
  const end = to || from;
  return stmt(`SELECT level, COUNT(*) AS n FROM reports
               WHERE service_day BETWEEN ? AND ? AND level IS NOT NULL
               GROUP BY level ORDER BY level`).all(start, end);
}

/** Distribution of crowd reports by category (wrong location, full, cancelled, etc.) */
export function reportKindsToday(from = null, to = null) {
  try {
    if (from && to) {
      return stmt(`SELECT kind AS key, COUNT(*) AS n FROM reports WHERE service_day BETWEEN ? AND ? GROUP BY kind ORDER BY n DESC`).all(from, to);
    }
    if (from) {
      return stmt(`SELECT kind AS key, COUNT(*) AS n FROM reports WHERE service_day = ? GROUP BY kind ORDER BY n DESC`).all(from);
    }
    return stmt(`SELECT kind AS key, COUNT(*) AS n FROM reports GROUP BY kind ORDER BY n DESC`).all();
  } catch {
    return [];
  }
}

/**
 * Durable scratch space for work that outlives a single boot.
 *
 * The stand-coordinate sweep is nearly an hour long, and every deploy restarts the process.
 * Without somewhere to write "I got this far" it began again from the first cell each time and
 * never reached the end — which is exactly what happened.
 */
export const state = {
  get(key, fallback = null) {
    const row = stmt('SELECT value FROM state WHERE key = ?').get(key);
    return row ? row.value : fallback;
  },
  set(key, value) {
    stmt(`INSERT INTO state (key, value) VALUES (?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, String(value));
  },
  increment(key, delta = 1) {
    stmt(`INSERT INTO state (key, value) VALUES (?, ?)
          ON CONFLICT(key) DO UPDATE SET value = PRINTF('%d', CAST(COALESCE(value, '0') AS INTEGER) + ?)`).run(key, String(delta), delta);
  },
};

/* ------------------------------------------------------------------ sponsors */

/** Only an http(s) absolute URL is allowed to reach the page — for the image src and the link. */
function safeUrl(u) {
  try { const x = new URL(String(u)); return (x.protocol === 'http:' || x.protocol === 'https:') ? x.href : ''; }
  catch { return ''; }
}
/** The click-through also permits mailto:/tel:/whatsapp for the house "advertise here" contact. */
function safeContact(u) {
  const s2 = String(u || '').trim();
  if (/^(mailto:|tel:|https:\/\/wa\.me\/|https:\/\/|http:\/\/)/i.test(s2)) return s2;
  return '';
}

export const sponsors = {
  list() {
    return stmt('SELECT * FROM sponsors ORDER BY active DESC, created_at DESC').all();
  },
  get(id) {
    return stmt('SELECT * FROM sponsors WHERE id = ?').get(Number(id)) || null;
  },
  create({ name, image, link, placement = 'all', weight = 1, active = 1, startsAt = 0, endsAt = 0, price = 0, note = '' }) {
    return stmt(`INSERT INTO sponsors (name, image, link, placement, weight, active, starts_at, ends_at, price, note, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(String(name || '').slice(0, 80), safeUrl(image), safeUrl(link),
        String(placement || 'all').slice(0, 20), Math.max(1, Number(weight) || 1), active ? 1 : 0,
        Number(startsAt) || 0, Number(endsAt) || 0, Number(price) || 0, String(note || '').slice(0, 200),
        Date.now()).lastInsertRowid;
  },
  update(id, f) {
    const cur = this.get(id);
    if (!cur) return false;
    stmt(`UPDATE sponsors SET name=?, image=?, link=?, placement=?, weight=?, active=?, starts_at=?, ends_at=?, price=?, note=? WHERE id=?`)
      .run(
        (f.name ?? cur.name).slice(0, 80),
        f.image !== undefined ? safeUrl(f.image) : cur.image,
        f.link !== undefined ? safeUrl(f.link) : cur.link,
        String(f.placement ?? cur.placement).slice(0, 20),
        Math.max(1, Number(f.weight ?? cur.weight) || 1),
        (f.active ?? cur.active) ? 1 : 0,
        Number(f.startsAt ?? cur.starts_at) || 0,
        Number(f.endsAt ?? cur.ends_at) || 0,
        Number(f.price ?? cur.price) || 0,
        String(f.note ?? cur.note).slice(0, 200),
        Number(id));
    return true;
  },
  remove(id) { stmt('DELETE FROM sponsors WHERE id = ?').run(Number(id)); stmt('DELETE FROM sponsor_stats WHERE sponsor_id = ?').run(Number(id)); },
  setActive(id, active) { stmt('UPDATE sponsors SET active = ? WHERE id = ?').run(active ? 1 : 0, Number(id)); },

  /**
   * The banner to show on a screen right now, or null.
   *
   * Only rows that are active, inside their date window, carry an image and a link, and target
   * this screen (or every screen). Among those, a weighted random pick so a sponsor who paid for
   * a bigger share gets it without starving the others — decided per request, so two sponsors
   * genuinely rotate rather than one always winning.
   */
  pick(screen = 'all') {
    const now = Date.now();
    const rows = stmt(`SELECT * FROM sponsors
                       WHERE active = 1 AND image <> '' AND link <> ''
                         AND (placement = 'all' OR placement = ?)
                         AND (starts_at = 0 OR starts_at <= ?)
                         AND (ends_at = 0 OR ends_at >= ?)`).all(String(screen), now, now);
    if (!rows.length) return null;
    const total = rows.reduce((a, r) => a + Math.max(1, r.weight), 0);
    let n = Math.random() * total;
    for (const r of rows) { n -= Math.max(1, r.weight); if (n <= 0) return r; }
    return rows[rows.length - 1];
  },

  recordImpression(id) { this._bump(id, 'impressions'); },
  recordClick(id) { this._bump(id, 'clicks'); },
  _bump(id, col) {
    const n = Number(id);
    if (!this.get(n)) return;
    stmt(`UPDATE sponsors SET ${col} = ${col} + 1 WHERE id = ?`).run(n);
    stmt(`INSERT INTO sponsor_stats (sponsor_id, day, ${col}) VALUES (?, ?, 1)
          ON CONFLICT(sponsor_id, day) DO UPDATE SET ${col} = ${col} + 1`).run(n, today());
  },

  /** Totals for the dashboard: what is sold, what it is earning attention-wise, revenue booked. */
  summary() {
    const now = Date.now();
    const t = stmt('SELECT COUNT(*) AS total, SUM(impressions) AS imp, SUM(clicks) AS clk FROM sponsors').get() || {};
    const live = stmt(`SELECT COUNT(*) AS n, COALESCE(SUM(price),0) AS revenue FROM sponsors
                       WHERE active = 1 AND (starts_at = 0 OR starts_at <= ?) AND (ends_at = 0 OR ends_at >= ?)`).get(now, now) || {};
    return {
      total: t.total || 0,
      impressions: t.imp || 0,
      clicks: t.clk || 0,
      liveSlots: live.n || 0,
      revenueBooked: live.revenue || 0,
    };
  },
  daily(sponsorId, days = 14) {
    return stmt(`SELECT day, impressions, clicks FROM sponsor_stats WHERE sponsor_id = ? ORDER BY day DESC LIMIT ?`)
      .all(Number(sponsorId), days);
  },
  contact() {
    return { url: safeContact(state.get('sponsor_contact_url', '')), label: state.get('sponsor_contact_label', '') };
  },
  setContact(url, label) {
    state.set('sponsor_contact_url', safeContact(url));
    state.set('sponsor_contact_label', String(label || '').slice(0, 60));
  },
};

/** Every replacement claimed, for the admin view. Plates only — no reporters. */
export function replacementsToday(from = today(), to = null) {
  const start = from;
  const end = to || from;
  return stmt(`SELECT plate, detail AS replacement, COUNT(*) AS n
               FROM reports
               WHERE service_day BETWEEN ? AND ? AND kind = 'replaced' AND detail <> ''
               GROUP BY plate, detail ORDER BY n DESC LIMIT 40`).all(start, end);
}

/**
 * Per-device analytics: sessions, the events inside them, and what that adds up to.
 *
 * Everything here hangs off a random device id the app generates and can reset. There are no
 * accounts to attach it to, so it is pseudonymous rather than anonymous — which is a real
 * difference, and the reason the privacy policy says so in those words rather than calling it
 * anonymous and hoping nobody checks.
 */

/* ------------------------------------------------------------------ feedback */

export const FEEDBACK_KINDS = ['suggestion', 'bug', 'feature', 'praise', 'other'];
/** Below this, an average is noise and must not be published as a rating. */
export const RATING_MIN_SAMPLE = 5;

export const feedback = {
  add({ kind, rating, message, appVersion, screen, device, reporter, screenshot }) {
    return stmt(`INSERT INTO feedback
      (kind, rating, message, app_version, screen, device, reporter, screenshot, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(kind, rating ?? null, message || '', versionish(appVersion), screen || '',
        device || '', reporter || '', screenshot || '', Date.now()).lastInsertRowid;
  },

  /** One submission per reporter per window, so a stuck button cannot fill the table. */
  recently(reporter, withinMs = 60_000) {
    if (!reporter) return false;
    return stmt('SELECT 1 FROM feedback WHERE reporter = ? AND created_at > ? LIMIT 1')
      .get(reporter, Date.now() - withinMs) !== undefined;
  },

  /**
   * The public aggregate.
   *
   * Returns null below RATING_MIN_SAMPLE. That threshold is not politeness: this figure is
   * published as schema.org AggregateRating, and marking up a 5.0 from one rating is the kind
   * of thing Google issues manual actions for. No ratings means no markup, not a default.
   */
  summary() {
    const r = stmt(`SELECT COUNT(*) AS n, AVG(rating) AS avg
                    FROM feedback WHERE rating IS NOT NULL AND hidden = 0`).get();
    if (!r || !r.n || r.n < RATING_MIN_SAMPLE) return null;
    return { count: r.n, average: Math.round(r.avg * 10) / 10 };
  },

  list({ limit = 200, offset = 0 } = {}) {
    return stmt(`SELECT id, kind, rating, message, app_version, screen, device,
                        screenshot, created_at, handled, hidden
                 FROM feedback ORDER BY created_at DESC LIMIT ? OFFSET ?`)
      .all(Math.min(1000, limit), offset);
  },

  stats() {
    const row = stmt(`SELECT COUNT(*) AS total,
                             SUM(CASE WHEN rating IS NOT NULL THEN 1 ELSE 0 END) AS rated,
                             AVG(rating) AS avg,
                             SUM(CASE WHEN handled = 0 THEN 1 ELSE 0 END) AS open
                      FROM feedback WHERE hidden = 0`).get() || {};
    const byKind = stmt('SELECT kind, COUNT(*) AS n FROM feedback WHERE hidden = 0 GROUP BY kind').all();
    const byRating = stmt(`SELECT rating, COUNT(*) AS n FROM feedback
                           WHERE rating IS NOT NULL AND hidden = 0
                           GROUP BY rating ORDER BY rating DESC`).all();
    // Counted, never folded into the figures above: the dashboard should say out loud how much
    // has been withheld, so moderation stays something you can audit rather than a silent gap.
    const hidden = stmt('SELECT COUNT(*) AS n FROM feedback WHERE hidden = 1').get().n || 0;
    return {
      total: row.total || 0,
      rated: row.rated || 0,
      open: row.open || 0,
      average: row.avg ? Math.round(row.avg * 10) / 10 : null,
      byKind,
      byRating,
      hidden,
    };
  },

  setHandled(id, handled) {
    stmt('UPDATE feedback SET handled = ? WHERE id = ?').run(handled ? 1 : 0, Number(id));
  },

  /**
   * Withhold a submission from everything public, or put it back.
   *
   * This is the only moderation lever, and it is deliberately the whole of it: there is no way
   * here to change what someone wrote or what they scored, because a suggestion box that edits
   * its submissions is not collecting feedback, and the average it feeds is marked up as
   * schema.org AggregateRating where an invented number is Google's problem to punish. Hide
   * abuse; leave criticism alone.
   */
  setHidden(id, hidden) {
    stmt('UPDATE feedback SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, Number(id));
  },
};

/**
 * Station names, learned rather than fetched.
 *
 * Every autocomplete result and every timetable row already carries an id alongside its name,
 * so the mapping arrives for free on traffic that was happening anyway — no extra upstream
 * request, which matters on an API this app reuses without an agreement.
 */
const operatorIdCache = new Map();

export const stations = {
  learn(pairs, source = 'operator') {
    if (!pairs?.length) return 0;
    const write = stmt(`INSERT INTO stations (id, name, name_gu, lat, lng, seen_at, source)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(id) DO UPDATE SET
                          name = excluded.name,
                          name_gu = CASE WHEN excluded.name_gu <> '' THEN excluded.name_gu
                                         ELSE stations.name_gu END,
                          -- A source that carries no coordinates must not erase one we have.
                          lat = COALESCE(excluded.lat, stations.lat),
                          lng = COALESCE(excluded.lng, stations.lng),
                          -- Only claim a new source when this call actually supplied a position.
                          source = CASE WHEN excluded.lat IS NOT NULL THEN excluded.source
                                        ELSE stations.source END,
                          seen_at = excluded.seen_at`);
    let n = 0;
    for (const [id, name, nameGu, lat, lng] of pairs) {
      const key = String(id ?? '').trim();
      const label = String(name ?? '').trim();
      if (!key || !label || label === 'N/A') continue;
      write.run(key, label.slice(0, 80), String(nameGu ?? '').trim().slice(0, 80),
        validCoord(lat, 24.8, 20.0), validCoord(lng, 74.6, 68.1), Date.now(), source);
      n += 1;
    }
    return n;
  },

  /**
   * Full-text search across English and Gujarati station names, including booking aliases.
   * Prefix matches rank above mid-word matches; primary stations rank above aliases;
   * shorter names rank above longer ones so main stations always beat sub-stops.
   */
  search(query, limit = 25) {
    if (!query) return [];
    const q = String(query).trim().toLowerCase();
    if (!q) return [];
    const pattern = `%${q}%`;
    const prefix = `${q}%`;

    // `source` decides how useful a hit is. Only *operator* stations carry ids the timetable API
    // understands; gazetteer rows exist to give places coordinates, and searching from one returns
    // "no buses" every time. "Vadodara" (a gazetteer row) used to outrank the real station and
    // alone caused 554 dead searches in two weeks, so tiers come before every other ordering:
    //   0 operator station with coordinates, 1 operator station without, 2 gazetteer-only.
    const tierSql = `CASE WHEN s.source = 'gazetteer' THEN 2 WHEN s.lat IS NULL THEN 1 ELSE 0 END`;
    // How many alternative names riders give this station. The main bus station of a city is the one
    // with dozens ("Baroda" has 40+), a village stop with the city's name in it has none, so among
    // equally good matches the hub goes first: "Vadodara" should offer Vadodara Central before
    // Vadodara(Dehgam).
    const hubSql = '(SELECT COUNT(*) FROM station_aliases h WHERE h.station_id = s.id)';

    const primary = stmt(`
      SELECT s.id, s.name, s.name_gu AS nameGu, '' AS cityName, s.lat, s.lng, 0 AS isAlias,
             ${tierSql} AS tier, ${hubSql} AS hub
      FROM   stations s
      WHERE  lower(s.name) LIKE ? OR lower(s.name_gu) LIKE ?
      ORDER BY
        ${tierSql},
        CASE WHEN lower(s.name) LIKE ? THEN 0 ELSE 1 END,
        length(s.name)
      LIMIT  ?`)
      .all(pattern, pattern, prefix, limit);

    let aliasRows = [];
    try {
      // The join also drops aliases whose station no longer exists: 58 pointed at ids that are not
      // in `stations`, which could only ever produce a dead pick.
      aliasRows = stmt(`
        SELECT a.station_id AS id, a.name, a.name_gu AS nameGu, a.city_name AS cityName,
               NULL AS lat, NULL AS lng, 1 AS isAlias, ${tierSql} AS tier, ${hubSql} AS hub
        FROM   station_aliases a
        JOIN   stations s ON s.id = a.station_id
        WHERE  lower(a.name) LIKE ? OR lower(a.name_gu) LIKE ?
        ORDER BY
          ${tierSql},
          CASE WHEN lower(a.name) LIKE ? THEN 0 ELSE 1 END,
          length(a.name)
        LIMIT  ?`)
        .all(pattern, pattern, prefix, limit);
    } catch {}

    const combined = [...primary, ...aliasRows].sort((a, b) => {
      if (a.tier !== b.tier) return a.tier - b.tier;
      const aLower = a.name.toLowerCase();
      const bLower = b.name.toLowerCase();
      const aPrefix = aLower.startsWith(q) ? 0 : 1;
      const bPrefix = bLower.startsWith(q) ? 0 : 1;
      if (aPrefix !== bPrefix) return aPrefix - bPrefix;
      if (a.hub !== b.hub) return b.hub - a.hub;
      if (a.isAlias !== b.isAlias) return a.isAlias - b.isAlias;
      return a.name.length - b.name.length;
    });

    return combined.slice(0, limit);
  },


  /**
   * The id the timetable API will actually understand for a station.
   *
   * Gazetteer rows give places coordinates but are not operator stations: a search from one always
   * answers "no buses". "Vadodara" (id 15004) was the top autocomplete hit for a long stretch and
   * caused 554 dead searches in two weeks, and links made from it (`/?from=15004&to=505`) are still
   * indexed by Google and saved on riders' devices. So a gazetteer id is translated to the operator
   * station that really is that place: among operator stations with coordinates within 8 km, the
   * one with the most aliases (the main bus station is the one riders give many names to; for
   * Vadodara that is `Baroda`, id 502), and failing that the nearest. Anything else, including an
   * id we have never seen, is returned unchanged.
   */
  operatorIdFor(id) {
    const key = String(id ?? '').trim();
    if (!key) return key;
    if (operatorIdCache.has(key)) return operatorIdCache.get(key);
    let out = key;
    try {
      const st = stmt('SELECT source, lat, lng FROM stations WHERE id = ?').get(key);
      if (st && st.source === 'gazetteer' && st.lat != null && st.lng != null) {
        const d = 0.08;   // ~8 km of latitude
        const near = stmt(`
          SELECT s.id, s.lat, s.lng,
                 (SELECT COUNT(*) FROM station_aliases a WHERE a.station_id = s.id) AS aliases
          FROM   stations s
          WHERE  s.source = 'operator' AND s.lat IS NOT NULL
            AND  s.lat BETWEEN ? AND ? AND s.lng BETWEEN ? AND ?`)
          .all(st.lat - d, st.lat + d, st.lng - d, st.lng + d);
        const dist = (r) => (r.lat - st.lat) ** 2 + (r.lng - st.lng) ** 2;
        near.sort((a, b) => (b.aliases - a.aliases) || (dist(a) - dist(b)));
        if (near.length) out = String(near[0].id);
      }
    } catch { /* an unreadable station table must never break a search: use the id as given */ }
    if (operatorIdCache.size > 5000) operatorIdCache.clear();
    operatorIdCache.set(key, out);
    return out;
  },

  /** Look up a station record by its ID. */
  byId(id) {
    if (!id) return null;
    return stmt(`SELECT id, name, name_gu AS nameGu, lat, lng FROM stations WHERE id = ?`).get(String(id).trim()) || null;
  },

  /** Finds nearest stations by GPS coordinates using local SQLite database gazetteer. */
  nearest(lat, lng, limit = 10) {
    if (!lat || !lng) return [];
    const degDelta = 0.6;
    const candidates = stmt(`
      SELECT id AS StationId, name AS StationName, name_gu AS StationNameGuj, lat AS Center_Lat, lng AS Center_Lon
      FROM stations
      WHERE lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?
    `).all(lat - degDelta, lat + degDelta, lng - degDelta, lng + degDelta);

    const R = 6371;
    const toRad = (v) => v * Math.PI / 180;
    const dist = (s) => {
      const d1 = toRad(Number(s.Center_Lat) - lat);
      const d2 = toRad(Number(s.Center_Lon) - lng);
      const x = Math.sin(d1 / 2) ** 2 + Math.cos(toRad(lat)) * Math.cos(toRad(Number(s.Center_Lat))) * Math.sin(d2 / 2) ** 2;
      return 2 * R * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
    };

    return candidates
      .map((s) => ({ ...s, Distance: dist(s).toFixed(2) }))
      .sort((a, b) => Number(a.Distance) - Number(b.Distance))
      .slice(0, limit);
  },

  /** Discovers if a station is a sub-stop (e.g. GIDC, X, Linear) and finds its parent primary station. */
  parentOf(stationOrName) {
    const raw = typeof stationOrName === 'string' ? stationOrName : stationOrName?.name;
    if (!raw) return null;
    const cleaned = raw.replace(/\b(GIDC|X|CROSS ROAD|LINEAR|STAND|DEPOT|NAKA|CHOKDI|CIRCLE|BYPASS|HIGHWAY|OCTROINAKA|OCTROI|OPP|NEAR|CHAR RASTA|RASTA)\b.*/i, '').trim();
    if (cleaned && cleaned.toLowerCase() !== raw.toLowerCase()) {
      const parent = stmt(`SELECT id, name, name_gu AS nameGu, lat, lng FROM stations WHERE lower(name) = ? LIMIT 1`).get(cleaned.toLowerCase());
      if (parent && String(parent.id) !== String(stationOrName?.id)) return parent;
    }
    return null;
  },

  /**
   * Finds the nearest major GSRTC district depot or taluka hub to a given station using Haversine distance.
   * Returns null if the station has no geocoded coordinates.
   * Excludes any IDs passed in `excludeIds` (e.g. the other search endpoint).
   */
  nearestHub(stationId, excludeIds = []) {
    if (!stationId) return null;
    const st = stmt(`SELECT id, lat, lng FROM stations WHERE id = ?`).get(String(stationId).trim());
    if (!st?.lat || !st?.lng) return null;

    // Major GSRTC depots and taluka headquarters with known coords
    const HUBS = [
      { id: '464',   name: 'Ahmedabad',     nameGu: 'અમદાવાદ',       lat: 23.01379, lng: 72.59263 },
      { id: '470',   name: 'Rajkot',        nameGu: 'રાજકોટ',         lat: 22.29098, lng: 70.80225 },
      { id: '15004', name: 'Vadodara',      nameGu: 'વડોદરા',         lat: 22.29941, lng: 73.20812 },
      { id: '505',   name: 'Surat',         nameGu: 'સુરત',           lat: 21.20349, lng: 72.84198 },
      { id: '595',   name: 'Bhavnagar',     nameGu: 'ભાવનગર',         lat: 21.77009, lng: 72.13669 },
      { id: '497',   name: 'Jamnagar',      nameGu: 'જામનગર',         lat: 22.46931, lng: 70.06133 },
      { id: '462',   name: 'Morbi',         nameGu: 'મોરબી',          lat: 22.80814, lng: 70.82290 },
      { id: '705',   name: 'Surendranagar', nameGu: 'સુરેન્દ્રનગર',  lat: 22.72062, lng: 71.64808 },
      { id: '594',   name: 'Bhuj',          nameGu: 'ભુજ',            lat: 23.25017, lng: 69.67070 },
      { id: '650',   name: 'Gandhidham',    nameGu: 'ગાંધીધામ',       lat: 23.07155, lng: 70.14615 },
      { id: '438',   name: 'Gandhinagar',   nameGu: 'ગાંધીનગર',       lat: 23.21620, lng: 72.64310 },
      { id: '1052',  name: 'Junagadh',      nameGu: 'જૂનાગઢ',         lat: 21.52273, lng: 70.45536 },
      { id: '525',   name: 'Nadiad',        nameGu: 'નડિયાદ',         lat: 22.69345, lng: 72.85894 },
      { id: '517',   name: 'Anand',         nameGu: 'આણંદ',           lat: 22.55771, lng: 72.95496 },
      { id: '532',   name: 'Mehsana',       nameGu: 'મહેસાણા',        lat: 23.60096, lng: 72.39525 },
      { id: '491',   name: 'Palanpur',      nameGu: 'પાલનપુર',        lat: 24.17387, lng: 72.43735 },
      { id: '1053',  name: 'Amreli',        nameGu: 'અમરેલી',         lat: 21.60215, lng: 71.21814 },
      { id: '488',   name: 'Porbandar',     nameGu: 'પોરબંદર',        lat: 21.63986, lng: 69.60886 },
      { id: '1088',  name: 'Botad',         nameGu: 'બોટાદ',          lat: 22.16880, lng: 71.66740 },
      { id: '543',   name: 'Navsari',       nameGu: 'નવસારી',         lat: 20.95054, lng: 72.92228 },
      { id: '707',   name: 'Wankaner',      nameGu: 'વાંકાનેર',       lat: 22.60415, lng: 70.94342 },
      { id: '1702',  name: 'Tankara',       nameGu: 'ટંકારા',         lat: 22.65498, lng: 70.74613 },
      { id: '463',   name: 'Halvad',        nameGu: 'હળવદ',           lat: 23.01380, lng: 71.18495 },
      { id: '657',   name: 'Chotila',       nameGu: 'ચોટિલા',         lat: 22.42283, lng: 71.19227 },
      { id: '640',   name: 'Limbdi',        nameGu: 'લીંબડી',         lat: 22.57046, lng: 71.80842 },
      { id: '1057',  name: 'Gondal',        nameGu: 'ગોંડલ',          lat: 21.96029, lng: 70.79310 },
      { id: '1077',  name: 'Jetpur',        nameGu: 'જેતપુર',         lat: 21.75529, lng: 70.61933 },
      { id: '536',   name: 'Viramgam',      nameGu: 'વિરમગામ',        lat: 23.12676, lng: 72.05107 },
    ];

    const excludes = new Set(excludeIds.map(String));
    excludes.add(String(st.id));

    const toRad = (d) => d * Math.PI / 180;
    const haversine = (lat1, lng1, lat2, lng2) => {
      const R = 6371; // Earth radius km
      const dLat = toRad(lat2 - lat1);
      const dLng = toRad(lng2 - lng1);
      const a = Math.sin(dLat / 2) ** 2
        + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };

    let best = null;
    let bestDist = Infinity;
    for (const hub of HUBS) {
      if (excludes.has(String(hub.id))) continue;
      const dist = haversine(st.lat, st.lng, hub.lat, hub.lng);
      if (dist < bestDist) { bestDist = dist; best = hub; }
    }
    if (!best) return null;
    return { ...best, distanceKm: Math.round(bestDist) };
  },

  /** id -> name for the ids given. Unknown ids are simply absent; callers fall back to the id. */
  names(ids = []) {
    const wanted = [...new Set(ids.map(String).filter(Boolean))];
    if (!wanted.length) return {};
    // json_each rather than a generated `?, ?, ?`: one statement whatever the list length, and
    // no bind parameter per id to run into SQLite's 32,766 ceiling.
    const rows = stmt(`SELECT id, name FROM stations
                       WHERE id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(wanted));
    return Object.fromEntries(rows.map((r) => [r.id, r.name]));
  },

  /** Where these particular stations are, for the ones we have learned. Absent ids are absent,
   *  so a caller can tell "not known yet" from "at 0,0". */
  positions(ids = []) {
    const wanted = [...new Set(ids.map(String).filter(Boolean))].slice(0, 50);
    if (!wanted.length) return [];
    return stmt(`SELECT id, name, name_gu AS nameGu, lat, lng FROM stations
                 WHERE lat IS NOT NULL AND id IN (SELECT value FROM json_each(?))`)
      .all(JSON.stringify(wanted));
  },

  /** Bus stands inside a viewport, for drawing on a map. Capped so a zoomed-out map cannot ask
   *  for the whole state. */
  inBox({ south, west, north, east }, limit = 300) {
    return stmt(`SELECT id, name, name_gu AS nameGu, lat, lng FROM stations
                 WHERE lat IS NOT NULL AND lng IS NOT NULL
                   AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?
                 ORDER BY seen_at DESC LIMIT ?`)
      .all(south, north, west, east, limit);
  },

  /**
   * The next few geocoded stations to explore routes from, in geographic order.
   *
   * Ordered by position rather than by discovery time, so neighbours in the list are neighbours
   * on the ground — which is what makes a timetable query between two of them likely to find a
   * service, whose trip then places every village in between.
   *
   * Claimed as they are handed out. Marking them is what makes the walk resumable and
   * exhaustive; counting into a list that is still growing is neither.
   */
  toExplore(limit) {
    // 1. Try unexplored stations first
    let rows = stmt(`SELECT id, name, lat, lng FROM stations
                     WHERE lat IS NOT NULL AND explored_at IS NULL
                     ORDER BY lat ASC, lng ASC LIMIT ?`).all(limit);
    // 2. If all current stations have been explored, roll over to least-recently explored so discovery never stalls
    if (!rows.length) {
      rows = stmt(`SELECT id, name, lat, lng FROM stations
                   WHERE lat IS NOT NULL
                   ORDER BY explored_at ASC, lat ASC LIMIT ?`).all(limit);
    }
    if (rows.length) {
      const mark = stmt('UPDATE stations SET explored_at = ? WHERE id = ?');
      for (const r of rows) mark.run(Date.now(), r.id);
    }
    return rows;
  },

  /** How much of the geocoded set the explorer has worked through. */
  exploreProgress: () => stmt(`SELECT
      COUNT(*) AS located,
      SUM(CASE WHEN explored_at IS NOT NULL THEN 1 ELSE 0 END) AS explored
    FROM stations WHERE lat IS NOT NULL`).get(),

  /**
   * Stations still missing a position and not yet tried, for the geocoder to work through.
   *
   * Plain names first — the operator writes minor stops as "Kothariya (Wankaner)", so an
   * unbracketed name is usually the town itself, which is both likelier to resolve and likelier
   * to be the one a rider searched for.
   */
  unplaced(limit = 50, { retryAfterMs = 30 * 86400000 } = {}) {
    return stmt(`SELECT id, name FROM stations
                 WHERE lat IS NULL
                   AND (geocode_tried_at IS NULL OR geocode_tried_at < ?)
                 ORDER BY (name LIKE '%(%') ASC, LENGTH(name) ASC, id ASC LIMIT ?`)
      .all(Date.now() - retryAfterMs, limit);
  },

  /** Records an attempt, so a name that cannot be resolved is not paid for twice. */
  markGeocodeTried(id) {
    stmt('UPDATE stations SET geocode_tried_at = ? WHERE id = ?').run(Date.now(), id);
  },

  /** How many positions came from each source. */
  bySource: () => stmt(`SELECT source, COUNT(*) AS n FROM stations
                        WHERE lat IS NOT NULL GROUP BY source`).all(),

  /** Removes every position from one source. The escape hatch for licensed data. */
  forgetSource(source) {
    return stmt(`UPDATE stations SET lat = NULL, lng = NULL, source = 'operator'
                 WHERE source = ?`).run(source).changes;
  },

  unlocatedAll() {
    return stmt(`SELECT id, name, name_gu AS nameGu FROM stations WHERE lat IS NULL`).all();
  },

  count: () => stmt('SELECT COUNT(*) AS n FROM stations').get().n,
  located: () => stmt('SELECT COUNT(*) AS n FROM stations WHERE lat IS NOT NULL').get().n,
  /** Total station alias mappings — how many name variants we know about. */
  aliasCount: () => { try { return stmt('SELECT COUNT(*) AS n FROM station_aliases').get()?.n || 0; } catch { return 0; } },
};

export const stationAliases = {
  learn(list = []) {
    if (!list?.length) return 0;
    const write = stmt(`INSERT OR REPLACE INTO station_aliases (name, name_gu, station_id, city_name)
                        VALUES (?, ?, ?, ?)`);
    let n = 0;
    for (const item of list) {
      const name = String(item.name || '').trim();
      const nameGu = String(item.nameGu || '').trim();
      const stationId = String(item.stationId || '').trim();
      const cityName = String(item.cityName || '').trim();
      if (!name || !stationId) continue;
      write.run(name, nameGu, stationId, cityName);
      n++;
    }
    return n;
  },
  count: () => stmt('SELECT COUNT(*) AS n FROM station_aliases').get()?.n || 0,

  /** Paginated/searched list, for the admin Alias Manager — bound parameters throughout. */
  list({ page = 1, limit = 50, search = '' } = {}) {
    const lim = Math.max(1, Math.min(5000, Number(limit) || 50));
    const off = Math.max(0, (Math.max(1, Number(page) || 1) - 1) * lim);
    const where = search ? `WHERE sa.name LIKE ? OR sa.city_name LIKE ? OR sa.station_id LIKE ?` : '';
    const args = search ? [`%${search}%`, `%${search}%`, `%${search}%`] : [];
    const total = stmt(`SELECT COUNT(*) AS n FROM station_aliases sa ${where}`).get(...args)?.n || 0;
    const rows = stmt(`SELECT sa.name, sa.name_gu, sa.station_id, sa.city_name, s.name AS target_name
                       FROM station_aliases sa LEFT JOIN stations s ON s.id = sa.station_id
                       ${where} ORDER BY sa.name LIMIT ? OFFSET ?`).all(...args, lim, off);
    return { total, page: Math.max(1, Number(page) || 1), limit: lim, rows };
  },

  /** Single add/edit — a real target station id is required so a typo can't silently misroute. */
  upsert({ name, nameGu = '', stationId, cityName = '' }) {
    const n = String(name || '').trim();
    const sid = String(stationId || '').trim();
    if (!n || !sid) throw new Error('name and stationId are required');
    const target = stmt('SELECT id FROM stations WHERE id = ?').get(sid);
    if (!target) throw new Error(`no station with id ${sid}`);
    stmt(`INSERT OR REPLACE INTO station_aliases (name, name_gu, station_id, city_name)
          VALUES (?, ?, ?, ?)`).run(n, String(nameGu || '').trim(), sid, String(cityName || '').trim());
    return { name: n, nameGu, stationId: sid, cityName };
  },

  remove(name) {
    return stmt('DELETE FROM station_aliases WHERE name = ?').run(String(name || '')).changes;
  },

  /**
   * Flags aliases that likely point at the wrong station — the class of bug found live in
   * SEED_COLLOQUIAL_ALIASES (e.g. "Godhara" resolving to a station in Nashik, Maharashtra
   * instead of Godhra). Heuristic: an alias's own city_name should share at least one
   * meaningful word with either its alias name or the name of the station it resolves to;
   * if it shares none, it is very likely aimed at the wrong target. Cheap enough to run on
   * every admin dashboard load — station_aliases is a couple of thousand rows, not millions.
   */
  flaggedMismatches(limit = 100) {
    const words = (s) => new Set(String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')
      .split(' ').filter((w) => w.length >= 4));
    const rows = stmt(`SELECT sa.name AS alias_name, sa.city_name, sa.station_id,
                              s.name AS target_name, s.lat AS target_lat, s.lng AS target_lng
                       FROM station_aliases sa LEFT JOIN stations s ON s.id = sa.station_id
                       WHERE sa.city_name != ''`).all();

    /*
     * Where the city itself is, when the gazetteer knows.
     *
     * Words were never really the question — distance was. "Shapar" resolving to "Shapar
     * Veraval" under the city label "Rajkot" shares no word with either and was flagged as a
     * likely mistake, but Shapar-Veraval is an industrial town 15 km from Rajkot and squarely
     * inside its district: the alias was right and the check was wrong. A town does not have to
     * be named after its district. What a genuine mistake does have is distance — "Godhara"
     * resolving to Nashik put a rider 600 km away — and distance is something this database can
     * measure rather than infer from spelling.
     */
    const cityPos = new Map();
    for (const c of stmt(`SELECT name, lat, lng FROM stations
                          WHERE lat IS NOT NULL AND lng IS NOT NULL`).all()) {
      const key = String(c.name || '').trim().toLowerCase();
      if (key && !cityPos.has(key)) cityPos.set(key, c);
    }
    const km = (a, b) => {
      const R = 6371, rad = (d) => (d * Math.PI) / 180;
      const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
      const h = Math.sin(dLat / 2) ** 2
        + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
      return 2 * R * Math.asin(Math.sqrt(h));
    };
    // Generous on purpose: Gujarat's larger districts run well over 100 km end to end, and a
    // stop legitimately labelled with its district town can sit a long way from it. Wide enough
    // to clear every real pairing, nowhere near a wrong-state mistake.
    const NEAR_KM = 80;

    // A city_name/station_id pairing that several different aliases agree on (e.g. six separate
    // Vadodara-area aliases all naming station 502, whose own record is titled "Baroda") is very
    // unlikely to be a data-entry mistake — real mistakes were isolated, inconsistent one-offs
    // (the SEED_COLLOQUIAL_ALIASES bug never had two aliases agreeing on the same wrong target).
    // Repeated historical/local names (Baroda for Vadodara) legitimately don't share a word with
    // the station's own name, so word-overlap alone over-flags them; group agreement is the
    // signal that tells those apart without hand-maintaining a synonym list.
    const groupCounts = new Map();
    for (const r of rows) {
      const key = r.city_name.toLowerCase() + '\u0000' + r.station_id;
      groupCounts.set(key, (groupCounts.get(key) || 0) + 1);
    }

    const flagged = [];
    for (const r of rows) {
      const cityW = words(r.city_name);
      if (!cityW.size) continue;

      // Geography outranks spelling, and it is checked first because it is the better evidence:
      // close by corroborates the pairing whatever the names look like, and far apart condemns it
      // even where a coincidental shared word would have satisfied the word check below.
      const city = cityPos.get(String(r.city_name).trim().toLowerCase());
      if (city && Number.isFinite(r.target_lat) && Number.isFinite(r.target_lng)) {
        const distance = km(city, { lat: r.target_lat, lng: r.target_lng });
        if (distance > NEAR_KM) {
          flagged.push({ ...r, distance_km: Math.round(distance) });
          if (flagged.length >= limit) break;
        }
        continue;
      }

      // No coordinates for one side or the other: fall back to the name heuristics.
      const targetW = words(r.target_name);
      const aliasW = words(r.alias_name);
      if ([...cityW].some((w) => targetW.has(w) || aliasW.has(w))) continue;
      const key = r.city_name.toLowerCase() + '\u0000' + r.station_id;
      if (groupCounts.get(key) >= 3) continue;
      flagged.push(r);
      if (flagged.length >= limit) break;
    }
    return flagged;
  },
};

let _cachedCohorts = null;

export const analytics = {
  /**
   * Everything below accepts a day *range* rather than a single day.
   *
   * A dashboard that can only show today cannot answer the questions worth asking — whether
   * last week was better, whether a change helped, whether Tuesdays are different. The range
   * is inclusive at both ends and defaults to today, so existing callers are unaffected.
   */
  range(days = 1) {
    const to = today();
    if (days === 0 || days === 'all' || days === '0' || Number(days) === 0) {
      const firstRow = stmt('SELECT MIN(day) AS minDay FROM sessions').get();
      const from = firstRow?.minDay || '2020-01-01';
      return { from, to, days: 0, isAll: true };
    }
    const [y, m, d] = to.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d - (Number(days) - 1), 12, 0, 0));
    const from = dt.toISOString().slice(0, 10);
    return { from, to, days: Number(days), isAll: false };
  },

  overviewRange(from, to) {
    const s = stmt(`SELECT COUNT(*) AS sessions, COUNT(DISTINCT device) AS devices,
                           COALESCE(SUM(events), 0) AS events,
                           COALESCE(AVG(MIN(MAX(last_at - started_at, 0), 7200000)), 0) AS avgMs,
                           SUM(CASE WHEN first_action = '' THEN 1 ELSE 0 END) AS bounced
                    FROM sessions WHERE day BETWEEN ? AND ?`).get(from, to) || {};
    return {
      sessions: s.sessions || 0,
      devices: s.devices || 0,
      events: s.events || 0,
      avgSessionSec: Math.round((s.avgMs || 0) / 1000),
      bouncedPct: s.sessions ? Math.min(100, Math.max(0, Math.round(((s.bounced || 0) / s.sessions) * 100))) : 0,
    };
  },

  countsRange(from, to) {
    const row = stmt(`SELECT COUNT(*) AS sessions, COUNT(DISTINCT device) AS devices
                      FROM sessions WHERE day BETWEEN ? AND ?`).get(from, to);
    return { sessions: row?.sessions || 0, devices: row?.devices || 0 };
  },

  eventsRange(from, to, limit = 200) {
    return stmt(`SELECT name AS key, COUNT(*) AS n, COUNT(DISTINCT device) AS devices
                 FROM events WHERE day BETWEEN ? AND ?
                 GROUP BY name ORDER BY n DESC LIMIT ?`).all(from, to, limit);
  },

  hoursRange(from, to) {
    try {
      const rows = stmt(`SELECT CAST(key AS INTEGER) AS hour, SUM(n) AS n, 0 AS devices
                         FROM metrics WHERE day BETWEEN ? AND ? AND kind = 'hour'
                         GROUP BY hour ORDER BY hour`).all(from, to);
      if (rows && rows.length > 0) return rows;
    } catch {}
    return stmt(`SELECT CAST(strftime('%H', datetime(at/1000, 'unixepoch',
                          '+5 hours', '+30 minutes')) AS INTEGER) AS hour,
                        COUNT(*) AS n, COUNT(DISTINCT device) AS devices
                 FROM events WHERE day BETWEEN ? AND ?
                 GROUP BY hour ORDER BY hour`).all(from, to);
  },

  platformsRange(from, to) {
    return stmt(`SELECT platform AS key, COUNT(*) AS n, COUNT(DISTINCT device) AS devices
                 FROM sessions WHERE day BETWEEN ? AND ? AND platform <> ''
                 GROUP BY platform ORDER BY n DESC`).all(from, to);
  },

  entriesRange(from, to) {
    return stmt(`SELECT entry AS key, COUNT(*) AS n FROM sessions
                 WHERE day BETWEEN ? AND ? AND entry <> ''
                 GROUP BY entry ORDER BY n DESC`).all(from, to);
  },

  funnelRange(steps, from, to) {
    return steps.map(([label, name]) => ({
      label,
      devices: stmt(`SELECT COUNT(DISTINCT device) AS n FROM events
                     WHERE day BETWEEN ? AND ? AND name = ?`).get(from, to, name).n,
    }));
  },

  /** Retention by cohort day: of the devices first seen on day D, how many came back later. */
  cohorts(days = 14) {
    const now = Date.now();
    if (_cachedCohorts && (now - _cachedCohorts.ts < 300000) && _cachedCohorts.days === days) {
      return _cachedCohorts.data;
    }
    const rows = stmt(`SELECT device, MIN(day) AS firstDay, MAX(day) AS lastDay FROM sessions GROUP BY device`).all();
    const byDay = new Map();
    for (const r of rows) {
      let bucket = byDay.get(r.firstDay);
      if (!bucket) {
        bucket = { day: r.firstDay, devices: 0, returned: 0 };
        byDay.set(r.firstDay, bucket);
      }
      bucket.devices += 1;
      if (r.lastDay > r.firstDay) {
        bucket.returned += 1;
      }
    }
    const data = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)).slice(-days);
    _cachedCohorts = { ts: now, days, data };
    return data;
  },

  /** Opens or refreshes a session. Called on every batch, so a long visit stays one session. */
  touch({ session, device, platform = '', standalone = false, lang = '', entry = '', firstSearch = '', firstAction = '', city = '' }) {
    const now = Date.now();
    stmt(`INSERT INTO sessions (id, device, started_at, last_at, day, platform, standalone, lang, entry, first_search, first_action, city)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            last_at = excluded.last_at,
            first_search = CASE WHEN sessions.first_search = '' AND excluded.first_search <> '' THEN excluded.first_search ELSE sessions.first_search END,
            first_action = CASE WHEN sessions.first_action = '' AND excluded.first_action <> '' THEN excluded.first_action ELSE sessions.first_action END,
            city = CASE WHEN sessions.city = '' AND excluded.city <> '' THEN excluded.city ELSE sessions.city END`)
      .run(session, device, now, now, today(), platform, standalone ? 1 : 0, lang, entry, String(firstSearch || '').slice(0, 100), String(firstAction || '').slice(0, 100), String(city || '').slice(0, 100));
  },

  record(session, device, name, detail = '') {
    const now = Date.now();
    stmt('INSERT INTO events (session, device, name, detail, at, day) VALUES (?, ?, ?, ?, ?, ?)')
      .run(session, device, name, String(detail).slice(0, 150), now, today());
    stmt('UPDATE sessions SET events = events + 1, last_at = ? WHERE id = ?').run(now, session);
  },

  /** Headline counts for a day: people, visits, and how long they stayed. */
  overview(day = today()) {
    const s = stmt(`SELECT COUNT(*) AS sessions, COUNT(DISTINCT device) AS devices,
                           COALESCE(SUM(events), 0) AS events,
                           COALESCE(AVG(MIN(MAX(last_at - started_at, 0), 7200000)), 0) AS avgMs
                    FROM sessions WHERE day = ?`).get(day);
    // A bounce is a visit that did nothing, and "nothing" is not zero events: every session
    // opens with a burst of five or six describing the device and its settings. Counting raw
    // events made the floor five and the bounce rate a permanent, meaningless 0%. Only events
    // that represent a rider doing something count.
    //
    // The exclusion list has to be the whole automatic set, not most of it. `screen:` was the
    // one missing, and it is emitted on arrival for every session without exception — so every
    // visit had `acted >= 1` and the rate stayed pinned at 0% anyway, which is the same bug in
    // a new place. These are exactly the prefixes stats.js already treats as "not an action"
    // when it decides a session's firstAction; the two lists mean the same thing and should
    // not drift.
    const bounced = stmt(`SELECT COUNT(*) AS n FROM (
                            SELECT s.id, SUM(CASE
                              WHEN e.name IS NULL THEN 0
                              WHEN e.name LIKE 'app:%' OR e.name LIKE 'entry:%' OR e.name LIKE 'set:%'
                                OR e.name LIKE 'perf:%' OR e.name LIKE 'net:%' OR e.name LIKE 'screen:%'
                              THEN 0 ELSE 1 END) AS acted
                            FROM sessions s LEFT JOIN events e ON e.session = s.id
                            WHERE s.day = ? GROUP BY s.id
                          ) WHERE acted = 0`).get(day).n;
    return {
      sessions: s.sessions,
      devices: s.devices,
      events: s.events,
      avgSessionSec: Math.round(s.avgMs / 1000),
      bouncedPct: s.sessions ? Math.min(100, Math.max(0, Math.round((bounced / s.sessions) * 100))) : 0,
    };
  },

  /**
   * Returning devices, which is the only measure that says whether the app is actually useful.
   * A device counts as returning when it was seen on an earlier day, not merely earlier today.
   */
  retention(from = today(), to = null) {
    const start = from;
    const end = to || from;
    const isSingleDay = start === end;
    const total = isSingleDay
      ? (stmt('SELECT COUNT(DISTINCT device) AS n FROM sessions WHERE day = ?').get(start)?.n || 0)
      : (stmt('SELECT COUNT(DISTINCT device) AS n FROM sessions WHERE day BETWEEN ? AND ?').get(start, end)?.n || 0);
    if (!total) return { total: 0, returning: 0, new: 0, returningPct: 0 };
    const returning = isSingleDay
      ? (stmt(`SELECT COUNT(DISTINCT s1.device) AS n FROM sessions s1
               WHERE s1.day = ? AND EXISTS (
                 SELECT 1 FROM sessions s2 WHERE s2.device = s1.device AND s2.day < ?
               )`).get(start, start)?.n || 0)
      : (stmt(`SELECT COUNT(DISTINCT s1.device) AS n FROM sessions s1
               WHERE s1.day BETWEEN ? AND ? AND EXISTS (
                 SELECT 1 FROM sessions s2 WHERE s2.device = s1.device AND s2.day < ?
               )`).get(start, end, start)?.n || 0);
    return {
      total,
      returning,
      new: Math.max(0, total - returning),
      returningPct: Math.min(100, Math.max(0, Math.round((returning / total) * 100))),
    };
  },

  /** Distinct devices per day, oldest first — the growth curve. */
  daily(days = 21) {
    return stmt(`SELECT day, COUNT(DISTINCT device) AS devices, COUNT(*) AS sessions
                 FROM sessions GROUP BY day ORDER BY day DESC LIMIT ?`).all(days).reverse();
  },

  eventCounts(day = today(), limit = 50) {
    return stmt(`SELECT name AS key, COUNT(*) AS n, COUNT(DISTINCT device) AS devices
                 FROM events WHERE day = ? GROUP BY name ORDER BY n DESC LIMIT ?`)
      .all(day, limit);
  },

  /**
   * How many devices reached each step of a funnel, in order.
   *
   * Counted per device rather than per event: the question a funnel answers is "how many people
   * got this far", and someone who taps install twice is still one person who did not install.
   */
  funnel(steps, day = today()) {
    return steps.map(([label, name]) => ({
      label,
      devices: stmt('SELECT COUNT(DISTINCT device) AS n FROM events WHERE day = ? AND name = ?')
        .get(day, name).n,
    }));
  },

  /** The most recent sessions, each with the path taken through the app. */
  recentSessions(limit = 12) {
    const rows = stmt(`SELECT id, device, started_at, last_at, platform, standalone, lang, entry, events
                       FROM sessions ORDER BY last_at DESC LIMIT ?`).all(limit);
    return rows.map((r) => ({
      ...r,
      // Truncated: enough to tell two visits apart in the list, too little to be a handle on
      // anyone. The full id stays in the database where the reset button can clear it.
      device: r.device.slice(0, 6),
      durationSec: Math.round((r.last_at - r.started_at) / 1000),
      // Also by id: within a batch the timestamps are identical, so ordering by them would
      // shuffle the path into whatever order SQLite happened to return.
      path: stmt('SELECT name, detail, at FROM events WHERE session = ? ORDER BY id LIMIT 40')
        .all(r.id),
    }));
  },

  /**
   * The full session record plus its event path, for the admin journey drawer. Bound-parameter
   * lookup by session id — the admin UI used to build this by string-concatenating the id into
   * the free-SQL endpoint's query text (mitigated only by regex-stripping the id first), which
   * this replaced outright rather than tightening the regex around it. That endpoint and its
   * SQL Studio view are gone entirely as of v1.63.5; this is how the drawer has worked since.
   */
  sessionDetail(sessionId, limit = 200) {
    const session = stmt(`SELECT id, device, started_at, last_at, day, platform, standalone,
                                  lang, entry, events, first_search, first_action, city
                           FROM sessions WHERE id = ?`).get(sessionId);
    if (!session) return null;
    const path = stmt('SELECT name, detail, at FROM events WHERE session = ? ORDER BY id LIMIT ?')
      .all(sessionId, limit);
    return { ...session, path };
  },

  /** Which screen people go to first, and which they leave from. */
  firstScreens(from = today(), to = null) {
    const start = from;
    const end = to || from;
    if (start === end) {
      return stmt(`SELECT name AS key, COUNT(*) AS n FROM (
                     SELECT name, MIN(id) FROM events
                     WHERE day = ? AND name LIKE 'screen:%'
                     GROUP BY session
                   ) GROUP BY name ORDER BY n DESC`).all(start);
    }
    return stmt(`SELECT name AS key, COUNT(*) AS n FROM (
                   SELECT name, MIN(id) FROM events
                   WHERE day BETWEEN ? AND ? AND name LIKE 'screen:%'
                   GROUP BY session
                 ) GROUP BY name ORDER BY n DESC`).all(start, end);
  },

  /** Which buses a device looks up, and how often — the per-device history. */
  busHistory(from, to, limit = 60) {
    return stmt(`SELECT detail AS plate, COUNT(*) AS lookups,
                        COUNT(DISTINCT device) AS devices, COUNT(DISTINCT session) AS sessions
                 FROM events
                 WHERE day BETWEEN ? AND ? AND name = 'act:track' AND detail <> ''
                 GROUP BY detail ORDER BY lookups DESC LIMIT ?`).all(from, to, limit);
  },

  /** Devices that keep returning to the same bus — the app's actual regulars. */
  regulars(from, to, limit = 40) {
    return stmt(`SELECT substr(device, 1, 6) AS device, detail AS plate, COUNT(*) AS n,
                        COUNT(DISTINCT day) AS days
                 FROM events
                 WHERE day BETWEEN ? AND ? AND name = 'act:track' AND detail <> ''
                 GROUP BY device, detail HAVING n >= 2
                 ORDER BY days DESC, n DESC LIMIT ?`).all(from, to, limit);
  },

  /** Every session, for the raw explorer — not just the most recent handful. */
  sessionList(from, to, limit = 300) {
    return stmt(`SELECT id, substr(device, 1, 6) AS device, started_at, last_at,
                        platform, standalone, lang, entry, events, day
                 FROM sessions WHERE day BETWEEN ? AND ?
                 ORDER BY last_at DESC LIMIT ?`).all(from, to, limit);
  },

  /** Everything a device ever sent. Powers the "forget this device" button. */
  forget(device) {
    const events = stmt('DELETE FROM events WHERE device = ?').run(device).changes;
    const sessions = stmt('DELETE FROM sessions WHERE device = ?').run(device).changes;
    // Locations live in their own table (server/db.mjs userLocations), added after this
    // function was written — without this line the privacy page's "everything ever recorded"
    // promise was false the moment location started being kept.
    const locations = userLocations.forget(device);
    return { events, sessions, locations };
  },

  sweep(keepDays = 90) {
    const cutoff = new Date(Date.now() - keepDays * 86400000).toISOString().slice(0, 10);
    stmt('DELETE FROM events WHERE day < ?').run(cutoff);
    stmt('DELETE FROM sessions WHERE day < ?').run(cutoff);
  },

  /** Top cities users are visiting from, for the Audience panel city breakdown chart. */
  cityBreakdown(from, to, limit = 20) {
    try {
      return stmt(`
        SELECT city, COUNT(DISTINCT device) AS devices, COUNT(*) AS sessions
        FROM sessions
        WHERE city IS NOT NULL AND city != '' AND day BETWEEN ? AND ?
        GROUP BY city ORDER BY devices DESC LIMIT ?
      `).all(from, to, limit);
    } catch {
      return [];
    }
  },

  /*
   * What a rider did first, and what they looked up first.
   *
   * `sessions.first_search` and `first_action` have been written on every session since the
   * columns were added and read by nothing — thousands of rows of the one question analytics is
   * actually for ("what did they come here to do?") with no way to see the answer. These two are
   * the readout.
   *
   * The no-action bucket is counted here rather than left to the caller: a session that did
   * nothing is the single most interesting bar on the chart, and it is invisible if you only
   * group the rows that have a value.
   */
  firstActions(from, to) {
    try {
      const rows = stmt(`
        SELECT first_action AS key, COUNT(*) AS n
        FROM sessions
        WHERE first_action != '' AND day BETWEEN ? AND ?
        GROUP BY first_action ORDER BY n DESC
      `).all(from, to);
      const idle = stmt(`
        SELECT COUNT(*) AS n FROM sessions WHERE first_action = '' AND day BETWEEN ? AND ?
      `).get(from, to)?.n || 0;
      return idle ? rows.concat([{ key: '(no action taken)', n: idle }]).sort((a, b) => b.n - a.n) : rows;
    } catch {
      return [];
    }
  },

  /**
   * The first thing searched, split by what kind of thing it was. Values are stored prefixed
   * ("plate:GJ-18-ZT-1028", "route:Rajkot to Morbi"), so the prefix both selects the kind and
   * comes off the label — a chart of raw values would read as a column dump.
   */
  firstSearches(kind, from, to, limit = 12) {
    try {
      const prefix = String(kind || 'plate') + ':';
      return stmt(`
        SELECT SUBSTR(first_search, ?) AS key, COUNT(*) AS n
        FROM sessions
        WHERE first_search LIKE ? AND day BETWEEN ? AND ?
        GROUP BY key ORDER BY n DESC LIMIT ?
      `).all(prefix.length + 1, prefix + '%', from, to, limit);
    } catch {
      return [];
    }
  },

  /** Top routes with the most observed arrival times — shows empirical typical arrivals & consistency. */
  arrivalsTopRoutes(limit = 15) {
    try {
      const rows = stmt(`
        SELECT route, stop_name,
               COUNT(*) AS observations,
               ROUND(AVG(arrived_min)) AS avg_arrived_min,
               MIN(arrived_min) AS min_arr,
               MAX(arrived_min) AS max_arr
        FROM arrivals
        WHERE sched_min >= 0
        GROUP BY route, stop_name, sched_min
        ORDER BY observations DESC LIMIT ?
      `).all(limit);

      const fmtClock = (min) => {
        const m = (((Math.round(min) % 1440) + 1440) % 1440);
        const h = Math.floor(m / 60);
        const mins = m % 60;
        const ampm = h >= 12 ? 'PM' : 'AM';
        const displayH = h % 12 || 12;
        return `${displayH}:${mins.toString().padStart(2, '0')} ${ampm}`;
      };

      return rows.map((r) => {
        const spread = Math.max(0, Math.round((r.max_arr - r.min_arr) / 2));
        return {
          route: r.route,
          stop_name: r.stop_name,
          observations: r.observations,
          typical_arrival: fmtClock(r.avg_arrived_min),
          spread_min: spread,
          window: `±${spread}m`,
          avg_delay_min: spread,
        };
      });
    } catch {
      return [];
    }
  },

  /** Aggregate fleet schedule consistency and arrival predictability based on real repeated sightings */
  punctualityStats() {
    try {
      const groups = stmt(`
        SELECT COUNT(*) AS obs,
               MIN(arrived_min) AS min_arr,
               MAX(arrived_min) AS max_arr
        FROM arrivals
        WHERE sched_min >= 0
        GROUP BY route, stop_name, sched_min
        HAVING obs >= 2
      `).all();

      const totalArrivals = stmt('SELECT COUNT(*) AS total FROM arrivals WHERE sched_min >= 0').get()?.total || 0;
      if (!totalArrivals) return null;

      let consistent = 0, moderate = 0, variable = 0;
      let totalSpread = 0;
      for (const g of groups) {
        const spread = Math.max(0, g.max_arr - g.min_arr);
        totalSpread += spread;
        if (spread <= 15) consistent++;
        else if (spread <= 30) moderate++;
        else variable++;
      }

      const totalGroups = groups.length || 1;
      const avgWindow = Math.round(totalSpread / totalGroups);

      return {
        total: totalArrivals,
        groupsAnalyzed: totalGroups,
        onTimePct: Math.round((consistent / totalGroups) * 100),
        delayedShortPct: Math.round((moderate / totalGroups) * 100),
        delayedLongPct: Math.round((variable / totalGroups) * 100),
        avgWindow,
        avgDelay: avgWindow,
      };
    } catch {
      return null;
    }
  },
};

// High-performance write batching for apiLogs.
// Commits buffered records in a single transaction every 1500ms or when the buffer reaches 50 items.
const logBuffer = [];
let logFlushTimer = null;

export function flushLogs() {
  if (logFlushTimer) {
    clearTimeout(logFlushTimer);
    logFlushTimer = null;
  }
  if (!logBuffer.length) return;
  const batch = logBuffer.splice(0, logBuffer.length);
  try {
    const d = open();
    const insert = stmt(`INSERT INTO api_logs (type, method, endpoint, status, duration_ms, ip, user_agent, req_body, res_body, at, day)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    d.exec('BEGIN TRANSACTION');
    for (const item of batch) {
      insert.run(...item);
    }
    d.exec('COMMIT');
  } catch {
    try { open().exec('ROLLBACK'); } catch {}
  }
}

export const apiLogs = {
  flush: flushLogs,

  record({ type = 'client', method = 'GET', endpoint = '', status = 200, durationMs = 0, ip = '', userAgent = '', reqBody = '', resBody = '' }) {
    try {
      const now = Date.now();
      const day = today();
      const reqSnippet = typeof reqBody === 'string' ? reqBody.slice(0, 1000) : JSON.stringify(reqBody || '').slice(0, 1000);
      const resSnippet = typeof resBody === 'string' ? resBody.slice(0, 1500) : JSON.stringify(resBody || '').slice(0, 1500);
      logBuffer.push([
        type.slice(0, 20),
        method.slice(0, 10),
        endpoint.slice(0, 120),
        Number(status) || 200,
        Number(durationMs) || 0,
        String(ip).slice(0, 45),
        String(userAgent).slice(0, 200),
        reqSnippet,
        resSnippet,
        now,
        day,
      ]);
      if (logBuffer.length >= 50) {
        flushLogs();
      } else if (!logFlushTimer) {
        logFlushTimer = setTimeout(flushLogs, 1500);
        logFlushTimer.unref?.();
      }
    } catch {
      // logging must never crash requests
    }
  },

  recent(limit = 100, { status = null, endpoint = '', search = '' } = {}) {
    flushLogs();
    try {
      let sql = 'SELECT * FROM api_logs WHERE 1=1';
      const binds = [];
      if (status) {
        sql += ' AND status = ?';
        binds.push(Number(status));
      }
      if (endpoint) {
        sql += ' AND endpoint LIKE ?';
        binds.push(`%${endpoint}%`);
      }
      if (search) {
        sql += ' AND (endpoint LIKE ? OR req_body LIKE ? OR res_body LIKE ? OR ip LIKE ?)';
        binds.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
      }
      sql += ' ORDER BY id DESC LIMIT ?';
      binds.push(Math.min(500, Math.max(1, limit)));
      return stmt(sql).all(...binds);
    } catch {
      return [];
    }
  },

  stats(from = null, to = null) {
    flushLogs();
    try {
      let whereClause = '';
      const binds = [];
      if (from && to && from === to) {
        whereClause = ' WHERE day = ?';
        binds.push(from);
      } else if (from && to) {
        whereClause = ' WHERE day BETWEEN ? AND ?';
        binds.push(from, to);
      } else if (from) {
        whereClause = ' WHERE day = ?';
        binds.push(from);
      }

      const rows = stmt(`
        SELECT type, status, COUNT(*) AS cnt, SUM(duration_ms) AS sum_ms
        FROM api_logs ${whereClause}
        GROUP BY type, status
      `).all(...binds);

      let total = 0, errors = 0, totalMs = 0;
      let clientTotal = 0, clientErrors = 0, clientMs = 0;
      let upstreamTotal = 0, upstreamErrors = 0, upstreamMs = 0;
      const statusMap = new Map();

      for (const r of rows) {
        const cnt = Number(r.cnt) || 0;
        const dur = Number(r.sum_ms) || 0;
        const st = Number(r.status) || 0;
        const isErr = st >= 400;

        total += cnt;
        totalMs += dur;
        if (isErr) errors += cnt;

        statusMap.set(st, (statusMap.get(st) || 0) + cnt);

        if (r.type === 'client_api') {
          clientTotal += cnt;
          clientMs += dur;
          if (isErr) clientErrors += cnt;
        } else if (typeof r.type === 'string' && r.type.startsWith('upstream_')) {
          upstreamTotal += cnt;
          upstreamMs += dur;
          if (isErr) upstreamErrors += cnt;
        }
      }

      const byStatus = Array.from(statusMap.entries())
        .map(([status, n]) => ({ status, n }))
        .sort((a, b) => b.n - a.n);

      return {
        total,
        errors,
        avgMs: total ? Math.round(totalMs / total) : 0,
        byStatus,
        client: {
          total: clientTotal,
          errors: clientErrors,
          avgMs: clientTotal ? Math.round(clientMs / clientTotal) : 0,
          errorPct: clientTotal ? Math.round((clientErrors / clientTotal) * 1000) / 10 : 0,
        },
        upstream: {
          total: upstreamTotal,
          errors: upstreamErrors,
          avgMs: upstreamTotal ? Math.round(upstreamMs / upstreamTotal) : 0,
          errorPct: upstreamTotal ? Math.round((upstreamErrors / upstreamTotal) * 1000) / 10 : 0,
        },
      };
    } catch {
      return {
        total: 0, errors: 0, avgMs: 0, byStatus: [],
        client: { total: 0, errors: 0, avgMs: 0, errorPct: 0 },
        upstream: { total: 0, errors: 0, avgMs: 0, errorPct: 0 },
      };
    }
  },

  sweep(keepDays = 14) {
    flushLogs();
    try {
      const cutoff = new Date(Date.now() - keepDays * 86400000).toISOString().slice(0, 10);
      stmt('DELETE FROM api_logs WHERE day < ?').run(cutoff);
    } catch {}
  },
};

/**
 * Dedicated telemetry for outbound API calls made directly to GSRTC servers.
 *
 * Keeps internal commuter requests (served by our proxy) strictly separate from
 * the actual volume of requests dispatched to GSRTC's backend services.
 */
export const gsrtcCalls = {
  record(method, status = 200, day = today()) {
    try {
      const cleanMethod = String(method || 'unknown').slice(0, 120);
      metrics.bump('gsrtc_api', cleanMethod, day);
      if (status) {
        metrics.bump('gsrtc_status', String(status), day);
      }
      state.increment('gsrtc_requests_lifetime', 1);
    } catch {}
  },

  stats(from = null, to = null, isAll = false) {
    try {
      const day = today();
      const isRange = !(from === to && from === day);
      let rangeCalls = 0;
      if (isAll) {
        rangeCalls = metrics.totalRange('gsrtc_api');
      } else if (isRange && from && to) {
        rangeCalls = metrics.totalRange('gsrtc_api', from, to);
      } else {
        rangeCalls = metrics.totalFor('gsrtc_api', day);
      }

      const storedLifetime = Number(state.get('gsrtc_requests_lifetime', 0)) || 0;
      const allTimeFromMetrics = metrics.totalRange('gsrtc_api');
      const lifetime = Math.max(storedLifetime, allTimeFromMetrics);

      let byMethod = [];
      let byStatus = [];
      if (isAll) {
        byMethod = stmt("SELECT key, SUM(n) AS n FROM metrics WHERE kind = 'gsrtc_api' GROUP BY key ORDER BY n DESC LIMIT 30").all();
        byStatus = stmt("SELECT key, SUM(n) AS n FROM metrics WHERE kind = 'gsrtc_status' GROUP BY key ORDER BY n DESC LIMIT 10").all();
      } else if (isRange && from && to) {
        byMethod = metrics.topOverRange('gsrtc_api', { from, to, limit: 30 });
        byStatus = metrics.topOverRange('gsrtc_status', { from, to, limit: 10 });
      } else {
        byMethod = metrics.top('gsrtc_api', { day, limit: 30 });
        byStatus = metrics.top('gsrtc_status', { day, limit: 10 });
      }

      const daily = metrics.daily('gsrtc_api', isAll ? 365 : 30);

      return {
        total: rangeCalls,
        lifetime,
        byMethod,
        byStatus,
        daily,
      };
    } catch {
      return { total: 0, lifetime: 0, byMethod: [], byStatus: [], daily: [] };
    }
  },
};

export const busPositions = {
  record({ plate, lat, lng, speed = 0, heading = 0, nextStop = '', at = Date.now() }) {
    if (!plate || !lat || !lng) return;
    try {
      stmt(`INSERT INTO bus_positions (plate, lat, lng, speed, heading, next_stop, at, day)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(String(plate).toUpperCase().trim(), Number(lat), Number(lng), Number(speed) || 0, Number(heading) || 0, String(nextStop || '').slice(0, 100), at, today());
    } catch {}
  },
  history(plate, limit = 100) {
    try {
      return stmt('SELECT * FROM bus_positions WHERE plate = ? ORDER BY at DESC LIMIT ?')
        .all(String(plate).toUpperCase().trim(), limit);
    } catch {
      return [];
    }
  },
  /**
   * Dash-insensitive lookup for the admin GPS trail search box, where a plate is often typed
   * without dashes. Still a single bound parameter — the wildcarding happens in the value, not
   * by concatenating the query text.
   */
  historyFuzzy(plateQuery, limit = 100) {
    try {
      const exact = this.history(plateQuery, limit);
      if (exact.length) return exact;
      const normalized = String(plateQuery).toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!normalized) return [];
      return stmt(`SELECT * FROM bus_positions WHERE REPLACE(REPLACE(UPPER(plate), '-', ''), ' ', '') LIKE ?
                   ORDER BY at DESC LIMIT ?`).all(`%${normalized}%`, limit);
    } catch {
      return [];
    }
  },
  /**
   * The newest fix per plate inside a box, no older than `sinceMs`.
   *
   * Reads only the tail of the table (by primary key) rather than filtering the whole thing: positions
   * arrive a few dozen a minute, so a few thousand rows is hours of them, and a table scan here would
   * run on the request thread.
   */
  latestNear({ south, north, west, east, sinceMs = 10 * 60 * 1000, tail = 6000 } = {}) {
    try {
      const rows = stmt(`
        SELECT plate, lat, lng, speed, heading, next_stop, at FROM bus_positions
        WHERE id > (SELECT COALESCE(MAX(id), 0) - ? FROM bus_positions)
          AND at >= ? AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?
        ORDER BY at DESC`).all(tail, Date.now() - sinceMs, south, north, west, east);
      const seen = new Set();
      return rows.filter((r) => (seen.has(r.plate) ? false : (seen.add(r.plate), true)));
    } catch {
      return [];
    }
  },
  recent(limit = 100) {
    try {
      return stmt('SELECT * FROM bus_positions ORDER BY id DESC LIMIT ?').all(limit);
    } catch {
      return [];
    }
  },
  count() {
    try {
      return stmt('SELECT COUNT(*) AS c FROM bus_positions').get()?.c || 0;
    } catch {
      return 0;
    }
  },
  /**
   * Positions are the highest-volume thing this app writes — 126,741 rows in the first five
   * days — and unlike the others there was no sweep at all, so nothing ever removed them.
   * A fortnight is far longer than anything reads: the tracker serves from memory and the
   * dashboard only ever shows the most recent few hundred.
   */
  sweep(keepDays = 14) {
    try {
      const cutoff = new Date(Date.now() - keepDays * 86400000).toISOString().slice(0, 10);
      stmt('DELETE FROM bus_positions WHERE day < ?').run(cutoff);
    } catch {}
  },
};

export const timetableSearches = {
  record({ fromId, toId, date = today(), totalBuses = 0, resultsJson = '', device = '', ip = '', at = Date.now() }) {
    try {
      stmt(`INSERT INTO timetable_searches (from_id, to_id, date, total_buses, results_json, device, ip, at, day)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(String(fromId || ''), String(toId || ''), String(date || ''), Number(totalBuses) || 0, String(resultsJson || ''), String(device || ''), String(ip || ''), at, today());

      if (resultsJson && resultsJson !== '[]') {
        try {
          const list = JSON.parse(resultsJson);
          if (Array.isArray(list) && list.length > 0) {
            const d = open();
            d.exec('SAVEPOINT tt_upserts');
            try {
              for (const b of list) {
                if (b?.BusNo && b?.TripId) {
                  activePlateTrips.upsert({
                    plate: b.BusNo,
                    tripId: b.TripId,
                    start: b.ArrivalTimeAtBoarding || b.ArrivalTime || '',
                    route: b.RouteName || '',
                    status: b.BusRunningStatus || '',
                    busNo: b.BusNo,
                    date: String(date || ''),
                    at,
                  });
                }
              }
              d.exec('RELEASE tt_upserts');
            } catch (e) {
              try { d.exec('ROLLBACK TO tt_upserts; RELEASE tt_upserts'); } catch {}
              throw e;
            }
          }
        } catch {}
      }
    } catch {}
  },
  recent(limit = 50) {
    try {
      return stmt('SELECT * FROM timetable_searches ORDER BY id DESC LIMIT ?').all(limit);
    } catch {
      return [];
    }
  },
  /** Returns the most recent successful timetable results for a given route pair. */
  findLatest(fromId, toId) {
    try {
      const rows = stmt(`
        SELECT results_json, total_buses, date
        FROM timetable_searches
        WHERE from_id = ? AND to_id = ? AND total_buses > 0 AND results_json != '' AND results_json != '[]'
        ORDER BY id DESC LIMIT 5
      `).all(String(fromId || ''), String(toId || ''));
      for (const row of rows) {
        if (!row?.results_json) continue;
        try {
          const parsed = JSON.parse(row.results_json);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return { rows: parsed, date: row.date };
          }
        } catch {}
      }
      return null;
    } catch {
      return null;
    }
  },
  /**
   * Returns historically verified unique services for a route pair aggregated across
   * recent search snapshots so no regular corridor bus is omitted.
   */
  findCorridorHistory(fromId, toId, maxSnapshots = 10) {
    try {
      const rows = stmt(`
        SELECT results_json, date
        FROM timetable_searches
        WHERE from_id = ? AND to_id = ? AND total_buses > 0 AND results_json != '' AND results_json != '[]'
        ORDER BY id DESC LIMIT ?
      `).all(String(fromId || ''), String(toId || ''), maxSnapshots);
      const uniqueServices = new Map();
      for (const row of rows) {
        if (!row?.results_json) continue;
        try {
          const list = JSON.parse(row.results_json);
          if (!Array.isArray(list)) continue;
          for (const bus of list) {
            const code = String(bus.TripCode || '').trim();
            const time = String(bus.ArrivalTime || '').trim().toLowerCase();
            const route = String(bus.RouteName || '').trim().toLowerCase().replace(/\s+/g, ' ');
            const stype = String(bus.ServiceType || bus.BusServiceType || '').trim().toLowerCase();
            const key = code ? `code:${code.toLowerCase()}` : `sig:${time}|${route}|${stype}`;
            if (!uniqueServices.has(key)) {
              uniqueServices.set(key, { ...bus, seenDate: row.date });
            }
          }
        } catch {}
      }
      return Array.from(uniqueServices.values());
    } catch {
      return [];
    }
  },
  /**
   * Search recent active trips assigned to a specific bus plate.
   * Instant O(1) indexed lookup on active_plate_trips.
   */
  findBusTrip(plate, day = '') {
    try {
      const norm = String(plate || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
      if (!norm) return null;
      const row = activePlateTrips.get(norm);
      if (row && (!day || !row.date || row.date === day)) {
        return row;
      }
      return null;
    } catch {
      return null;
    }
  },
  /**
   * A departures board for one station, rebuilt entirely from banked timetable searches.
   *
   * The live board (Page_GetDepotWiseBusList) died when GSRTC gated the tracking API behind
   * app attestation on 2026-09-19. But every timetable search we ever answered for a corridor
   * starting here was stored whole, so the union of those — one row per unique service, across
   * all destinations this station departs to — reconstructs the scheduled board from records.
   * Deduped by TripId (falling back to a time+route+destination signature), newest snapshot
   * wins, sorted by departure time.
   */
  departuresFrom(fromId, { maxSnapshots = 15 } = {}) {
    try {
      const rows = stmt(`
        SELECT results_json, date
        FROM timetable_searches
        WHERE from_id = ? AND total_buses > 0 AND results_json != '' AND results_json != '[]'
        ORDER BY id DESC LIMIT ?
      `).all(String(fromId || ''), maxSnapshots);
      const services = new Map();
      for (const row of rows) {
        let list;
        try { list = JSON.parse(row.results_json); } catch { continue; }
        if (!Array.isArray(list)) continue;
        for (const bus of list) {
          const trip = String(bus.TripId || bus.TripCode || '').trim();
          const time = String(bus.ArrivalTime || '').trim().toLowerCase();
          const route = String(bus.RouteName || '').trim().toLowerCase().replace(/\s+/g, ' ');
          const dest = String(bus.ToStID || bus.ToStationName || '').trim().toLowerCase();
          const key = trip ? `trip:${trip}` : `sig:${time}|${route}|${dest}`;
          // Newest snapshot already came first (ORDER BY id DESC), so only take the first.
          if (!services.has(key)) services.set(key, { ...bus, seenDate: row.date });
        }
      }
      return Array.from(services.values())
        .sort((a, b) => timeToMin(a.ArrivalTime) - timeToMin(b.ArrivalTime));
    } catch {
      return [];
    }
  },
  /**
   * Paged timetable searches, keeping the station-name joins so cities stay readable.
   *
   * Same shape as stationAliases.list(): { total, page, limit, rows }. The dashboard's
   * tables page through this instead of reading a slice bundled into /admin/stats, so how
   * far back the owner can look is no longer capped by what fits in a payload refetched
   * every 20s. Every filter is a bound parameter; nothing from the query string reaches
   * SQL as an identifier.
   */
  page({ page = 1, limit = 50, search = '' } = {}) {
    try {
      const clause = search ? 'WHERE (s1.name LIKE ? OR s2.name LIKE ?)' : '';
      const q = `%${search}%`;
      const args = search ? [q, q] : [];
      const lim = Math.min(5000, Math.max(1, Number(limit) || 50));
      const pg = Math.max(1, Number(page) || 1);
      const total = search
        ? (stmt(`SELECT COUNT(*) AS n FROM timetable_searches ts
            LEFT JOIN stations s1 ON s1.id = ts.from_id
            LEFT JOIN stations s2 ON s2.id = ts.to_id ${clause}`).get(...args)?.n || 0)
        : (stmt('SELECT COUNT(*) AS n FROM timetable_searches').get()?.n || 0);
      const rows = stmt(`SELECT ts.id, ts.from_id, ts.to_id, ts.date, ts.total_buses, ts.device, ts.ip, ts.at, ts.day, s1.name AS from_name, s2.name AS to_name
        FROM timetable_searches ts
        LEFT JOIN stations s1 ON s1.id = ts.from_id
        LEFT JOIN stations s2 ON s2.id = ts.to_id
        ${clause} ORDER BY ts.id DESC LIMIT ? OFFSET ?`).all(...args, lim, (pg - 1) * lim);
      return { total, page: pg, limit: lim, rows };
    } catch {
      return { total: 0, page: 1, limit: 50, rows: [] };
    }
  },
  /** Like recent() but joins station names so the admin shows readable city names instead of raw IDs. */
  recentWithNames(limit = 50) {
    try {
      return stmt(`
        SELECT ts.id, ts.from_id, ts.to_id, ts.date, ts.total_buses, ts.device, ts.ip, ts.at, ts.day, s1.name AS from_name, s2.name AS to_name
        FROM timetable_searches ts
        LEFT JOIN stations s1 ON s1.id = ts.from_id
        LEFT JOIN stations s2 ON s2.id = ts.to_id
        ORDER BY ts.id DESC LIMIT ?
      `).all(limit);
    } catch {
      return this.recent(limit);
    }
  },
  count() {
    try {
      return stmt('SELECT COUNT(*) AS c FROM timetable_searches').get()?.c || 0;
    } catch {
      return 0;
    }
  },
};

export const activePlateTrips = {
  upsert({ plate, tripId, start = '', route = '', status = '', busNo = '', date = '', at = Date.now() }) {
    const norm = String(plate || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
    if (!norm || !tripId) return;
    try {
      stmt(`INSERT INTO active_plate_trips (plate, trip_id, start_time, route_name, status, bus_no, date, at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(plate) DO UPDATE SET
              trip_id = excluded.trip_id,
              start_time = COALESCE(NULLIF(excluded.start_time, ''), start_time),
              -- The depot list carries no route, status or date. Letting it overwrite a richer
              -- timetable row with '' left 2,000 live rows with an empty route name.
              route_name = CASE WHEN excluded.route_name != '' THEN excluded.route_name
                                WHEN excluded.trip_id = trip_id THEN route_name ELSE '' END,
              status = CASE WHEN excluded.status != '' THEN excluded.status
                            WHEN excluded.trip_id = trip_id THEN status ELSE '' END,
              bus_no = excluded.bus_no,
              date = CASE WHEN excluded.date != '' THEN excluded.date
                          WHEN excluded.trip_id = trip_id THEN date ELSE '' END,
              at = excluded.at`)
        .run(norm, String(tripId), String(start || ''), String(route || ''), String(status || ''), String(busNo || norm), String(date || ''), at);
    } catch {}
  },
    get(plate, maxAgeMs = 6 * 3600 * 1000) {
    const norm = String(plate || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
    if (!norm) return null;
    try {
      const cutoff = Date.now() - maxAgeMs;
      let row = stmt('SELECT * FROM active_plate_trips WHERE plate = ? AND at >= ?').get(norm, cutoff);
      if (!row && /^\d{3,4}$/.test(norm)) {
        row = stmt('SELECT * FROM active_plate_trips WHERE plate LIKE ? AND at >= ? ORDER BY at DESC LIMIT 1').get(`%${norm}`, cutoff);
      }
      if (!row) return null;
      return {
        tripId: row.trip_id,
        start: row.start_time,
        route: row.route_name,
        status: row.status,
        busNo: row.bus_no,
        date: row.date,
        at: row.at,
      };
    } catch {
      return null;
    }
  },
  getLatest(plate) {
    const norm = String(plate || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
    if (!norm) return null;
    const rawPlate = String(plate || '').trim().toUpperCase();
    try {
      let row = stmt('SELECT * FROM active_plate_trips WHERE plate = ? OR plate = ? OR REPLACE(plate, \'-\', \'\') = ? ORDER BY at DESC LIMIT 1')
        .get(norm, rawPlate, norm);
      if (!row && /^\d{3,4}$/.test(norm)) {
        row = stmt('SELECT * FROM active_plate_trips WHERE plate LIKE ? ORDER BY at DESC LIMIT 1')
          .get(`%${norm}`);
      }
      if (!row) return null;
      return {
        tripId: row.trip_id,
        start: row.start_time,
        route: row.route_name,
        status: row.status,
        busNo: row.bus_no,
        date: row.date,
        at: row.at,
      };
    } catch {
      return null;
    }
  },
  allPlates() {
    try {
      return stmt(`
        SELECT DISTINCT bus_no AS VehicleRegisteredNo, route_name AS RouteName FROM active_plate_trips WHERE bus_no != ''
        UNION
        SELECT DISTINCT plate_fmt AS VehicleRegisteredNo, (start_place || ' to ' || end_place) AS RouteName FROM live_dispatches WHERE plate_fmt != ''
        UNION
        SELECT DISTINCT plate AS VehicleRegisteredNo, route AS RouteName FROM arrivals WHERE plate != ''
        LIMIT 5000
      `).all();
    } catch {
      return [];
    }
  },
  findDepotForPlate(plate) {
    const depots = this.findDepotsForPlate(plate);
    return depots.length ? depots[0] : null;
  },
  findDepotsForPlate(plate) {
    const norm = String(plate || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
    if (!norm) return [];
    const isSuffix = /^\d{3,4}$/.test(norm);
    const rawPlate = String(plate || '').trim().toUpperCase();
    const candidates = new Set();
    try {
      const fromDispatch = isSuffix
        ? stmt('SELECT depot, start_place, end_place FROM live_dispatches WHERE plate LIKE ? OR plate_fmt LIKE ? LIMIT 3').all(`%${norm}`, `%${norm}`)
        : stmt('SELECT depot, start_place, end_place FROM live_dispatches WHERE plate = ? OR plate = ? OR plate_fmt = ? OR REPLACE(plate, \'-\', \'\') = ? LIMIT 3').all(norm, rawPlate, rawPlate, norm);
      for (const r of fromDispatch) {
        if (r.depot) candidates.add(r.depot);
        if (r.start_place) candidates.add(r.start_place);
        if (r.end_place) candidates.add(r.end_place);
      }

      const fromActive = isSuffix
        ? stmt('SELECT route_name FROM active_plate_trips WHERE plate LIKE ? ORDER BY at DESC LIMIT 5').all(`%${norm}`)
        : stmt('SELECT route_name FROM active_plate_trips WHERE plate = ? OR plate = ? OR REPLACE(plate, \'-\', \'\') = ? ORDER BY at DESC LIMIT 5').all(norm, rawPlate, norm);
      for (const r of fromActive) {
        if (r.route_name) {
          const parts = r.route_name.split(/\s+(?:to|via|vai|-)\s+/i).map((s) => s.trim()).filter(Boolean);
          for (const p of parts) candidates.add(p);
        }
      }

      const fromArrivals = isSuffix
        ? stmt('SELECT stop_name, route FROM arrivals WHERE plate LIKE ? ORDER BY observed_at DESC LIMIT 5').all(`%${norm}`)
        : stmt('SELECT stop_name, route FROM arrivals WHERE plate = ? OR plate = ? OR REPLACE(plate, \'-\', \'\') = ? ORDER BY observed_at DESC LIMIT 5').all(norm, rawPlate, norm);
      for (const r of fromArrivals) {
        if (r.stop_name) candidates.add(r.stop_name);
        if (r.route) {
          const parts = r.route.split(/\s+(?:to|via|vai|-)\s+/i).map((s) => s.trim()).filter(Boolean);
          for (const p of parts) candidates.add(p);
        }
      }

      const lastPos = isSuffix
        ? stmt('SELECT lat, lng FROM bus_positions WHERE plate LIKE ? ORDER BY at DESC LIMIT 1').get(`%${norm}`)
        : stmt('SELECT lat, lng FROM bus_positions WHERE plate = ? OR plate = ? OR REPLACE(plate, \'-\', \'\') = ? ORDER BY at DESC LIMIT 1').get(norm, rawPlate, norm);
      if (lastPos?.lat && lastPos?.lng) {
        const nearest = stmt('SELECT name, ((lat - ?) * (lat - ?) + (lng - ?) * (lng - ?)) AS dist FROM stations WHERE lat IS NOT NULL ORDER BY dist ASC LIMIT 1')
          .get(lastPos.lat, lastPos.lat, lastPos.lng, lastPos.lng);
        if (nearest?.name) candidates.add(nearest.name);
      }
    } catch {}
    return Array.from(candidates).filter(Boolean);
  },
  findLastKnownStatus(plate) {
    const norm = String(plate || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
    if (!norm) return null;
    const isSuffix = /^\d{3,4}$/.test(norm);
    const rawPlate = String(plate || '').trim().toUpperCase();
    try {
      const active = isSuffix
        ? stmt('SELECT * FROM active_plate_trips WHERE plate LIKE ? ORDER BY at DESC LIMIT 1').get(`%${norm}`)
        : stmt('SELECT * FROM active_plate_trips WHERE plate = ? OR plate = ? OR REPLACE(plate, \'-\', \'\') = ? ORDER BY at DESC LIMIT 1').get(norm, rawPlate, norm);
      const dispatch = isSuffix
        ? stmt('SELECT * FROM live_dispatches WHERE plate LIKE ? OR plate_fmt LIKE ? ORDER BY at DESC LIMIT 1').get(`%${norm}`, `%${norm}`)
        : stmt('SELECT * FROM live_dispatches WHERE plate = ? OR plate = ? OR plate_fmt = ? OR REPLACE(plate, \'-\', \'\') = ? ORDER BY at DESC LIMIT 1').get(norm, rawPlate, rawPlate, norm);
      const arrival = isSuffix
        ? stmt('SELECT * FROM arrivals WHERE plate LIKE ? ORDER BY observed_at DESC LIMIT 1').get(`%${norm}`)
        : stmt('SELECT * FROM arrivals WHERE plate = ? OR plate = ? OR REPLACE(plate, \'-\', \'\') = ? ORDER BY observed_at DESC LIMIT 1').get(norm, rawPlate, norm);
      const pos = isSuffix
        ? stmt('SELECT * FROM bus_positions WHERE plate LIKE ? ORDER BY at DESC LIMIT 1').get(`%${norm}`)
        : stmt('SELECT * FROM bus_positions WHERE plate = ? OR plate = ? OR REPLACE(plate, \'-\', \'\') = ? ORDER BY at DESC LIMIT 1').get(norm, rawPlate, norm);

      if (!active && !dispatch && !arrival && !pos) return null;

      const busNo = active?.bus_no || dispatch?.plate_fmt || arrival?.plate || pos?.plate || rawPlate || norm;
      const routeName = active?.route_name || (dispatch ? `${dispatch.start_place} to ${dispatch.end_place}` : '') || arrival?.route || '';
      const lastStop = arrival?.stop_name || dispatch?.start_place || '';
      const depot = dispatch?.depot || '';

      return {
        VehicleNo: busNo,
        Status: 'Idle (Not on Active Trip)',
        RouteName: routeName || 'GSRTC Service Route',
        LastBusStation: lastStop || depot || '',
        NextLocation: 'N/A',
        DepotName: depot,
        DepartureDateTime: active?.start_time || '',
        Latitude: pos?.lat ? String(pos.lat) : '',
        Longitude: pos?.lng ? String(pos.lng) : '',
        CurrentLocationName: lastStop || depot || '',
        TripId: active?.trip_id || '',
        isIdleFallback: true,
        gpsPaused: true,
      };
    } catch {
      return null;
    }
  },
  prune(maxAgeMs = 24 * 60 * 60 * 1000) {
    try {
      const cutoff = Date.now() - maxAgeMs;
      return stmt('DELETE FROM active_plate_trips WHERE at < ?').run(cutoff).changes;
    } catch {
      return 0;
    }
  },
  seedFromRecentSearches(limit = 1000) {
    try {
      const cutoff = Date.now() - 12 * 3600 * 1000;
      const rows = stmt('SELECT results_json, date, at FROM timetable_searches WHERE at >= ? ORDER BY id DESC LIMIT ?').all(cutoff, limit);
      for (const row of rows) {
        if (!row?.results_json) continue;
        try {
          const list = JSON.parse(row.results_json);
          if (Array.isArray(list)) {
            for (const b of list) {
              if (b?.BusNo && b?.TripId) {
                this.upsert({
                  plate: b.BusNo,
                  tripId: b.TripId,
                  start: b.ArrivalTimeAtBoarding || b.ArrivalTime || '',
                  route: b.RouteName || '',
                  status: b.BusRunningStatus || '',
                  busNo: b.BusNo,
                  date: row.date || '',
                  at: row.at || Date.now(),
                });
              }
            }
          }
        } catch {}
      }
    } catch {}
  },
};

export const pnrLookups = {
  /**
   * `route` and `vehicle` exist because the columns this table shipped with described a response
   * shape `GetPnrDetails` does not have. It returns RounteName/VehicleNo/Status — never a
   * from/to station or a passenger list — so from_station, to_station and passengers were
   * written empty on all 62 rows recorded before this was noticed, and would have stayed empty
   * for ever. They are kept (a future endpoint may fill them) but no longer pretended at.
   */
  record({ pnr, mobile = '', status = '', route = '', vehicle = '', fromStation = '', toStation = '', journeyDate = '', passengers = '', device = '', ip = '', at = Date.now() }) {
    try {
      stmt(`INSERT INTO pnr_lookups (pnr, mobile, status, route, vehicle, from_station, to_station, journey_date, passengers, device, ip, at, day)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(String(pnr || ''), String(mobile || ''), String(status || ''), String(route || ''), String(vehicle || ''), String(fromStation || ''), String(toStation || ''), String(journeyDate || ''), String(passengers || ''), String(device || ''), String(ip || ''), at, today());
    } catch {}
  },
  recent(limit = 50) {
    try {
      return stmt('SELECT * FROM pnr_lookups ORDER BY id DESC LIMIT ?').all(limit);
    } catch {
      return [];
    }
  },
  /**
   * Paged PNR lookups.
   *
   * Same shape as stationAliases.list(): { total, page, limit, rows }. The dashboard's
   * tables page through this instead of reading a slice bundled into /admin/stats, so how
   * far back the owner can look is no longer capped by what fits in a payload refetched
   * every 20s. Every filter is a bound parameter; nothing from the query string reaches
   * SQL as an identifier.
   */
  page({ page = 1, limit = 50, search = '' } = {}) {
    try {
      const clause = search ? 'WHERE (pnr LIKE ? OR route LIKE ? OR status LIKE ?)' : '';
      const q = `%${search}%`;
      const args = search ? [q, q, q] : [];
      const lim = Math.min(5000, Math.max(1, Number(limit) || 50));
      const pg = Math.max(1, Number(page) || 1);
      const total = stmt(`SELECT COUNT(*) AS n FROM pnr_lookups ${clause}`).get(...args)?.n || 0;
      const rows = stmt(`SELECT * FROM pnr_lookups ${clause} ORDER BY id DESC LIMIT ? OFFSET ?`)
        .all(...args, lim, (pg - 1) * lim);
      return { total, page: pg, limit: lim, rows };
    } catch {
      return { total: 0, page: 1, limit: 50, rows: [] };
    }
  },
  count() {
    try {
      return stmt('SELECT COUNT(*) AS c FROM pnr_lookups').get()?.c || 0;
    } catch {
      return 0;
    }
  },
  topRoutes(limit = 10) {
    try {
      return stmt(`
        SELECT from_station, to_station, COUNT(*) AS count
        FROM pnr_lookups
        WHERE from_station != '' AND to_station != ''
        GROUP BY from_station, to_station
        ORDER BY count DESC
        LIMIT ?
      `).all(limit).map(r => ({
        key: `${r.from_station} → ${r.to_station}`,
        n: r.count
      }));
    } catch {
      return [];
    }
  },
  classBreakdown() {
    try {
      const rows = stmt('SELECT passengers FROM pnr_lookups WHERE passengers != ""').all();
      const counts = {};
      for (const r of rows) {
        const m = r.passengers.match(/Class:\s*([A-Z\s]+?)(?:,|$)/i);
        if (m) {
          const cls = m[1].trim();
          counts[cls] = (counts[cls] || 0) + 1;
        }
      }
      return Object.entries(counts).map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n);
    } catch {
      return [];
    }
  },
  stats() {
    try {
      const total = stmt('SELECT COUNT(*) AS c FROM pnr_lookups').get()?.c || 0;
      const uniquePnrs = stmt('SELECT COUNT(DISTINCT pnr) AS c FROM pnr_lookups').get()?.c || 0;
      const withStatus = stmt('SELECT COUNT(*) AS c FROM pnr_lookups WHERE status != ""').get()?.c || 0;
      return { total, uniquePnrs, withStatus };
    } catch {
      return { total: 0, uniquePnrs: 0, withStatus: 0 };
    }
  },
};

export const liveDispatches = {
  upsert(r) {
    if (!r?.plate) return;
    try {
      stmt(`INSERT INTO live_dispatches (plate, plate_fmt, phone, depot, division, class, start_place, end_place, trip_code, at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(plate) DO UPDATE SET
              plate_fmt = excluded.plate_fmt,
              phone = excluded.phone,
              depot = excluded.depot,
              division = excluded.division,
              class = excluded.class,
              start_place = excluded.start_place,
              end_place = excluded.end_place,
              trip_code = excluded.trip_code,
              at = excluded.at`).run(
        r.plate,
        r.plateFormatted || '',
        r.conductorMobile || '',
        r.depot || '',
        r.division || '',
        r.serviceClass || '',
        r.startPlace || '',
        r.endPlace || '',
        r.tripCode || '',
        r.updatedAt || Date.now()
      );
    } catch {}
  },

  get(plate) {
    if (!plate) return null;
    try {
      const norm = String(plate).replace(/[^A-Z0-9]/gi, '').toUpperCase();
      let row = stmt('SELECT * FROM live_dispatches WHERE plate = ?').get(norm);
      if (!row && /^\d{3,4}$/.test(norm)) {
        row = stmt('SELECT * FROM live_dispatches WHERE plate LIKE ? ORDER BY at DESC LIMIT 1').get(`%${norm}`);
      }
      if (!row) return null;
      return {
        plate: row.plate,
        plateFormatted: row.plate_fmt,
        conductorMobile: row.phone,
        depot: row.depot,
        division: row.division,
        serviceClass: row.class,
        startPlace: row.start_place,
        endPlace: row.end_place,
        tripCode: row.trip_code,
        updatedAt: row.at,
        source: 'live_dispatch_db',
      };
    } catch {
      return null;
    }
  },

  searchRoute(from, to) {
    try {
      const fromPattern = `%${from || ''}%`;
      const toPattern = `%${to || ''}%`;
      return stmt('SELECT * FROM live_dispatches WHERE start_place LIKE ? AND end_place LIKE ? ORDER BY at DESC LIMIT 20')
        .all(fromPattern, toPattern)
        .map((row) => ({
          plate: row.plate,
          plateFormatted: row.plate_fmt,
          conductorMobile: row.phone,
          depot: row.depot,
          division: row.division,
          serviceClass: row.class,
          startPlace: row.start_place,
          endPlace: row.end_place,
          tripCode: row.trip_code,
          updatedAt: row.at,
        }));
    } catch {
      return [];
    }
  },

  allPlates() {
    try {
      return stmt('SELECT plate_fmt AS VehicleRegisteredNo, depot AS DepotName, division AS DivisionName FROM live_dispatches').all();
    } catch {
      return [];
    }
  },

  prune(maxAgeMs = 12 * 60 * 60 * 1000) {
    try {
      const cutoff = Date.now() - maxAgeMs;
      return stmt('DELETE FROM live_dispatches WHERE at < ?').run(cutoff).changes;
    } catch {
      return 0;
    }
  },

  count() {
    try {
      return stmt('SELECT COUNT(*) AS c FROM live_dispatches').get()?.c || 0;
    } catch {
      return 0;
    }
  },

  stats() {
    try {
      const total = stmt('SELECT COUNT(*) AS c FROM live_dispatches').get()?.c || 0;
      const phones = stmt('SELECT COUNT(DISTINCT phone) AS c FROM live_dispatches WHERE phone != ""').get()?.c || 0;
      const depots = stmt('SELECT COUNT(DISTINCT depot) AS c FROM live_dispatches WHERE depot != ""').get()?.c || 0;
      const topDepots = stmt('SELECT depot AS key, COUNT(*) AS n FROM live_dispatches WHERE depot != "" GROUP BY depot ORDER BY n DESC LIMIT 10').all();
      const topDivisions = stmt('SELECT division AS key, COUNT(*) AS n FROM live_dispatches WHERE division != "" GROUP BY division ORDER BY n DESC LIMIT 10').all();
      return { total, phones, depots, topDepots, topDivisions };
    } catch {
      return { total: 0, phones: 0, depots: 0, topDepots: [], topDivisions: [] };
    }
  },

  recent(limit = 50) {
    try {
      return stmt('SELECT * FROM live_dispatches ORDER BY at DESC LIMIT ?').all(limit);
    } catch {
      return [];
    }
  },

  page({ page = 1, limit = 50, search = '' } = {}) {
    try {
      const clause = search ? 'WHERE (plate_fmt LIKE ? OR phone LIKE ? OR depot LIKE ? OR division LIKE ? OR start_place LIKE ? OR end_place LIKE ?)' : '';
      const q = `%${search}%`;
      const args = search ? [q, q, q, q, q, q] : [];
      const lim = Math.min(5000, Math.max(1, Number(limit) || 50));
      const pg = Math.max(1, Number(page) || 1);
      const total = stmt(`SELECT COUNT(*) AS n FROM live_dispatches ${clause}`).get(...args)?.n || 0;
      const rows = stmt(`SELECT * FROM live_dispatches ${clause} ORDER BY at DESC LIMIT ? OFFSET ?`)
        .all(...args, lim, (pg - 1) * lim);
      return { total, page: pg, limit: lim, rows };
    } catch {
      return { total: 0, page: 1, limit: 50, rows: [] };
    }
  },
};

export const userLocations = {
  record({ lat, lng, accuracy = 0, source = 'nearby', city = '', device = '', ip = '', at = Date.now() }) {
    if (!lat || !lng) return;
    try {
      stmt(`INSERT INTO user_locations (lat, lng, accuracy, source, city, device, ip, at, day)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(Number(lat), Number(lng), Number(accuracy) || 0, String(source || 'nearby'), String(city || '').slice(0, 100), String(device || ''), String(ip || ''), at, today());
    } catch {}
  },
  recent(limit = 100) {
    try {
      return stmt('SELECT * FROM user_locations ORDER BY id DESC LIMIT ?').all(limit);
    } catch {
      return [];
    }
  },
  /** Erases one install's location history. The privacy page promises "everything ever
   *  recorded" on Reset my analytics ID — this table has to be part of that promise, not a
   *  second place a rider's history quietly survives it. */
  forget(device) {
    try {
      return stmt('DELETE FROM user_locations WHERE device = ?').run(device).changes;
    } catch {
      return 0;
    }
  },
  heatmap(days = 30) {
    try {
      return stmt(`SELECT ROUND(AVG(lat), 5) AS lat, ROUND(AVG(lng), 5) AS lng, COUNT(*) AS count,
                          COALESCE(NULLIF(city, ''), 'Gujarat') AS city
                   FROM user_locations
                   WHERE at >= ?
                   GROUP BY COALESCE(NULLIF(city, ''), 'unknown'), ROUND(lat, 3), ROUND(lng, 3)
                   ORDER BY count DESC LIMIT 300`).all(Date.now() - days * 86400000);
    } catch {
      return [];
    }
  },
  count() {
    try {
      return stmt('SELECT COUNT(*) AS c FROM user_locations').get()?.c || 0;
    } catch {
      return 0;
    }
  },
};

export const pickupPoints = {
  learn(stationId, points = []) {
    if (!stationId || !Array.isArray(points)) return;
    const now = Date.now();
    for (const p of points) {
      if (!p.PickupPointID) continue;
      try {
        stmt(`INSERT INTO pickup_points (station_id, point_id, name, name_gu, lat, lng, seen_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(station_id, point_id) DO UPDATE SET
                name = excluded.name,
                name_gu = COALESCE(excluded.name_gu, pickup_points.name_gu),
                lat = COALESCE(excluded.lat, pickup_points.lat),
                lng = COALESCE(excluded.lng, pickup_points.lng),
                seen_at = excluded.seen_at`)
          .run(String(stationId), String(p.PickupPointID), String(p.PickupPointName || ''), String(p.PickupPointName_Gujarati || ''), Number(p.Latitude) || null, Number(p.Longitude) || null, now);
      } catch {}
    }
  },
  forStation(stationId) {
    try {
      return stmt('SELECT * FROM pickup_points WHERE station_id = ? ORDER BY name').all(String(stationId));
    } catch {
      return [];
    }
  },
  count() {
    try {
      return stmt('SELECT COUNT(*) AS c FROM pickup_points').get()?.c || 0;
    } catch {
      return 0;
    }
  },
};

export function resolveSearchQuery(q) {
  if (!q) return '';
  if (q.includes('>')) {
    const parts = q.split('>');
    if (parts.length === 2) {
      try {
        const s1 = stmt('SELECT name, name_gu FROM stations WHERE id = ?').get(parts[0]);
        const s2 = stmt('SELECT name, name_gu FROM stations WHERE id = ?').get(parts[1]);
        if (s1 || s2) {
          const from = s1 ? (s1.name_gu ? `${s1.name} (${s1.name_gu})` : s1.name) : parts[0];
          const to = s2 ? (s2.name_gu ? `${s2.name} (${s2.name_gu})` : s2.name) : parts[1];
          return `${from} → ${to}`;
        }
      } catch {}
    }
  } else if (/^\d+$/.test(q)) {
    try {
      const s = stmt('SELECT name, name_gu FROM stations WHERE id = ?').get(q);
      if (s) return s.name_gu ? `${s.name} (${s.name_gu}) [${q}]` : `${s.name} [${q}]`;
    } catch {}
  }
  return q;
}

export const missedSearches = {
  record({ kind = 'plate', query = '', device = '', ip = '', at = Date.now() }) {
    if (!query) return;
    try {
      stmt(`INSERT INTO missed_searches (kind, query, device, ip, at, day)
            VALUES (?, ?, ?, ?, ?, ?)`)
        .run(String(kind || 'plate'), String(query).slice(0, 150), String(device || ''), String(ip || ''), at, today());
    } catch {}
  },
  top(kind = null, limit = 50) {
    try {
      const rows = kind
        ? stmt('SELECT query, kind, COUNT(*) AS count, MAX(at) AS last_seen FROM missed_searches WHERE kind = ? GROUP BY query ORDER BY count DESC LIMIT ?')
          .all(kind, limit)
        : stmt('SELECT query, kind, COUNT(*) AS count, MAX(at) AS last_seen FROM missed_searches GROUP BY query, kind ORDER BY count DESC LIMIT ?')
          .all(limit);
      return rows.map((r) => ({
        ...r,
        raw_query: r.query,
        query: resolveSearchQuery(r.query),
      }));
    } catch {
      return [];
    }
  },
  recent(limit = 50) {
    try {
      return stmt('SELECT * FROM missed_searches ORDER BY id DESC LIMIT ?').all(limit);
    } catch {
      return [];
    }
  },
  /**
   * Paged zero-result searches, aggregated worst-first like top().
   *
   * Same shape as stationAliases.list(): { total, page, limit, rows }. The dashboard's
   * tables page through this instead of reading a slice bundled into /admin/stats, so how
   * far back the owner can look is no longer capped by what fits in a payload refetched
   * every 20s. Every filter is a bound parameter; nothing from the query string reaches
   * SQL as an identifier.
   */
  page({ page = 1, limit = 50, search = '' } = {}) {
    try {
      const clause = search ? 'WHERE query LIKE ?' : '';
      const args = search ? [`%${search}%`] : [];
      const lim = Math.min(5000, Math.max(1, Number(limit) || 50));
      const pg = Math.max(1, Number(page) || 1);
      const total = stmt(`SELECT COUNT(*) AS n FROM
        (SELECT query FROM missed_searches ${clause} GROUP BY query, kind)`).get(...args)?.n || 0;
      const rows = stmt(`SELECT query, kind, COUNT(*) AS count, MAX(at) AS last_seen
        FROM missed_searches ${clause} GROUP BY query, kind
        ORDER BY count DESC LIMIT ? OFFSET ?`).all(...args, lim, (pg - 1) * lim)
        .map((r) => ({
          ...r,
          raw_query: r.query,
          query: resolveSearchQuery(r.query),
        }));
      return { total, page: pg, limit: lim, rows };
    } catch {
      return { total: 0, page: 1, limit: 50, rows: [] };
    }
  },
  count() {
    try {
      return stmt('SELECT COUNT(*) AS c FROM missed_searches').get()?.c || 0;
    } catch {
      return 0;
    }
  },
  /** Daily count of missed searches for the past N days — for trending the zero-result rate. */
  daily(days = 14) {
    try {
      return stmt(`
        SELECT day, COUNT(*) AS n
        FROM missed_searches
        WHERE at >= ?
        GROUP BY day ORDER BY day ASC
      `).all(Date.now() - days * 86400000);
    } catch {
      return [];
    }
  },
};

/**
 * A version string, or nothing.
 *
 * The client sends this, so it is free text until proven otherwise, and free text is the one
 * thing this database does not accept from a rider — the same rule that makes `detail` on an
 * analytics event prove it is a number plate first. A crash report is not a place to store a
 * sentence about somebody.
 */
const versionish = (v) => (/^\d{1,3}(\.\d{1,5}){0,3}$/.test(String(v || '')) ? String(v) : '');

export const clientErrors = {
  record({ message = '', stack = '', url = '', line = 0, col = 0, userAgent = '', device = '', appVersion = '', at = Date.now() }) {
    if (!message) return;
    try {
      stmt(`INSERT INTO client_errors (message, stack, url, line, col, user_agent, device, app_version, at, day)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(String(message).slice(0, 500), String(stack || '').slice(0, 2000), String(url || '').slice(0, 250), Number(line) || 0, Number(col) || 0, String(userAgent || '').slice(0, 250), String(device || ''), versionish(appVersion), at, today());
    } catch {}
  },
  recent(limit = 50) {
    try {
      return stmt('SELECT * FROM client_errors ORDER BY id DESC LIMIT ?').all(limit);
    } catch {
      return [];
    }
  },
  /**
   * Paged crash log - the whole retained window, filterable by triage status.
   *
   * Same shape as stationAliases.list(): { total, page, limit, rows }. The dashboard's
   * tables page through this instead of reading a slice bundled into /admin/stats, so how
   * far back the owner can look is no longer capped by what fits in a payload refetched
   * every 20s. Every filter is a bound parameter; nothing from the query string reaches
   * SQL as an identifier.
   */
  page({ page = 1, limit = 50, search = '', status = '' } = {}) {
    try {
      const where = [];
      const args = [];
      if (status) { where.push('status = ?'); args.push(String(status)); }
      if (search) { const q = `%${search}%`; where.push('(message LIKE ? OR url LIKE ?)'); args.push(q, q); }
      const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const lim = Math.min(5000, Math.max(1, Number(limit) || 50));
      const pg = Math.max(1, Number(page) || 1);
      const total = stmt(`SELECT COUNT(*) AS n FROM client_errors ${clause}`).get(...args)?.n || 0;
      const rows = stmt(`SELECT * FROM client_errors ${clause} ORDER BY id DESC LIMIT ? OFFSET ?`)
        .all(...args, lim, (pg - 1) * lim);
      return { total, page: pg, limit: lim, rows };
    } catch {
      return { total: 0, page: 1, limit: 50, rows: [] };
    }
  },
  top(limit = 30) {
    try {
      return stmt(`SELECT message, COUNT(*) AS count, MAX(at) AS last_seen,
                          SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END) AS unresolved
                   FROM client_errors GROUP BY message ORDER BY count DESC LIMIT ?`)
        .all(limit);
    } catch {
      return [];
    }
  },
  /** Owner triage from the admin dashboard: new -> viewed -> fixed (or back). */
  updateStatus(id, status) {
    if (!['new', 'viewed', 'fixed'].includes(status)) return false;
    return stmt('UPDATE client_errors SET status = ? WHERE id = ?').run(status, Number(id)).changes > 0;
  },
  updateStatusByMessage(message, status) {
    if (!['new', 'viewed', 'fixed'].includes(status) || !message) return false;
    return stmt('UPDATE client_errors SET status = ? WHERE message = ?').run(status, String(message)).changes > 0;
  },
  markAllFixed() {
    return stmt("UPDATE client_errors SET status = 'fixed' WHERE status = 'new'").run().changes;
  },
  count() {
    try {
      return stmt('SELECT COUNT(*) AS c FROM client_errors').get()?.c || 0;
    } catch {
      return 0;
    }
  },
};

/* ------------------------------------------------------------------ blocklist */
const blockedDevices = new Map();
const blockedIps = new Map();
const blockedSubnets = new Map();

function refreshBlocklistMemory() {
  blockedDevices.clear();
  blockedIps.clear();
  blockedSubnets.clear();
  try {
    const rows = stmt('SELECT kind, target, reason FROM blocklist').all();
    for (const r of rows) {
      if (r.kind === 'device') blockedDevices.set(r.target, r.reason);
      else if (r.kind === 'ip') blockedIps.set(r.target, r.reason);
      else if (r.kind === 'subnet') blockedSubnets.set(r.target, r.reason);
    }
  } catch {}
}

export const blocklist = {
  refresh() {
    refreshBlocklistMemory();
  },

  add({ kind, target, reason = '' }) {
    if (!target || !['device', 'ip', 'subnet'].includes(kind)) return false;
    stmt(`INSERT INTO blocklist (kind, target, reason, created_at)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(target) DO UPDATE SET reason = excluded.reason`).run(kind, target, reason, Date.now());
    refreshBlocklistMemory();
    return true;
  },

  remove(target) {
    if (!target) return false;
    stmt('DELETE FROM blocklist WHERE target = ?').run(target);
    refreshBlocklistMemory();
    return true;
  },

  list() {
    return stmt('SELECT id, kind, target, reason, created_at FROM blocklist ORDER BY created_at DESC').all();
  },

  isBlocked({ ip = '', device = '' } = {}) {
    if (blockedDevices.size === 0 && blockedIps.size === 0 && blockedSubnets.size === 0) {
      refreshBlocklistMemory();
    }
    if (device && blockedDevices.has(device)) {
      return { blocked: true, reason: blockedDevices.get(device), kind: 'device' };
    }
    if (ip) {
      if (blockedIps.has(ip)) {
        return { blocked: true, reason: blockedIps.get(ip), kind: 'ip' };
      }
      for (const [sub, reason] of blockedSubnets.entries()) {
        if (ip.startsWith(sub)) {
          return { blocked: true, reason, kind: 'subnet' };
        }
      }
    }
    return null;
  }
};

const GJ_PLATE_RE = /^GJ-?\d{1,2}-?[A-Z]{1,3}-?\d{1,4}$/;

export const savedItems = {
  saveBus(device, plate, at = Date.now()) {
    if (!device || !plate) return;
    try {
      stmt('INSERT OR REPLACE INTO user_saved_buses (device, plate, saved_at) VALUES (?, ?, ?)').run(device, plate, at);
    } catch {}
  },

  unsaveBus(device, plate) {
    if (!device || !plate) return;
    try {
      stmt('DELETE FROM user_saved_buses WHERE device = ? AND plate = ?').run(device, plate);
    } catch {}
  },

  saveCommute(device, route, fromId = '', toId = '', fromName = '', toName = '', at = Date.now()) {
    if (!device || !route) return;
    try {
      let fid = fromId, tid = toId;
      if ((!fid || !tid) && route.includes('>')) {
        const parts = route.split('>');
        fid = parts[0] || '';
        tid = parts[1] || '';
      }
      stmt(`INSERT OR REPLACE INTO user_saved_commutes (device, route, from_id, to_id, from_name, to_name, saved_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)`).run(device, route, fid, tid, fromName, toName, at);
    } catch {}
  },

  removeCommute(device, route) {
    if (!device || !route) return;
    try {
      stmt('DELETE FROM user_saved_commutes WHERE device = ? AND route = ?').run(device, route);
    } catch {}
  },

  forget(device) {
    if (!device) return;
    try {
      stmt('DELETE FROM user_saved_buses WHERE device = ?').run(device);
      stmt('DELETE FROM user_saved_commutes WHERE device = ?').run(device);
    } catch {}
  },

  sync(device, buses = [], commutes = [], at = Date.now()) {
    if (!device) return;
    try {
      if (Array.isArray(buses)) {
        const validPlates = [];
        for (const raw of buses) {
          const plate = String(raw || '').trim().toUpperCase();
          if (plate && (GJ_PLATE_RE.test(plate) || /^[A-Z0-9-]{6,15}$/.test(plate))) {
            validPlates.push(plate);
            this.saveBus(device, plate, at);
          }
        }
        if (validPlates.length > 0) {
          const placeholders = validPlates.map(() => '?').join(',');
          stmt(`DELETE FROM user_saved_buses WHERE device = ? AND plate NOT IN (${placeholders})`).run(device, ...validPlates);
        } else {
          stmt('DELETE FROM user_saved_buses WHERE device = ?').run(device);
        }
      }
      if (Array.isArray(commutes)) {
        const validRoutes = [];
        for (const item of commutes) {
          const route = typeof item === 'string' ? item : item?.route;
          const fromId = item?.fromId || '';
          const toId = item?.toId || '';
          const fromName = item?.fromName || '';
          const toName = item?.toName || '';
          if (route && (route.includes('>') || route.includes(' to '))) {
            validRoutes.push(route);
            this.saveCommute(device, route, fromId, toId, fromName, toName, at);
          }
        }
        if (validRoutes.length > 0) {
          const placeholders = validRoutes.map(() => '?').join(',');
          stmt(`DELETE FROM user_saved_commutes WHERE device = ? AND route NOT IN (${placeholders})`).run(device, ...validRoutes);
        } else {
          stmt('DELETE FROM user_saved_commutes WHERE device = ?').run(device);
        }
      }
    } catch {}
  },

  topBuses(limit = 50) {
    try {
      return stmt(`
        SELECT 
          b.plate,
          COUNT(DISTINCT b.device) AS riders,
          COUNT(*) AS total_saves,
          MAX(b.saved_at) AS last_saved,
          COALESCE(d.depot, '') AS depot,
          COALESCE(d.division, '') AS division
        FROM user_saved_buses b
        LEFT JOIN live_dispatches d ON d.plate = b.plate
        GROUP BY b.plate
        ORDER BY riders DESC, total_saves DESC, last_saved DESC
        LIMIT ?
      `).all(limit);
    } catch {
      return [];
    }
  },

  topCommutes(limit = 50) {
    try {
      const rows = stmt(`
        SELECT 
          c.route,
          c.from_id,
          c.to_id,
          c.from_name,
          c.to_name,
          COUNT(DISTINCT c.device) AS riders,
          COUNT(*) AS total_saves,
          MAX(c.saved_at) AS last_saved
        FROM user_saved_commutes c
        GROUP BY c.route
        ORDER BY riders DESC, total_saves DESC, last_saved DESC
        LIMIT ?
      `).all(limit);
      return rows.map((r) => {
        const label = (r.from_name && r.to_name) ? `${r.from_name} → ${r.to_name}` : resolveSearchQuery(r.route);
        return { ...r, resolved_route: label };
      });
    } catch {
      return [];
    }
  },

  stats() {
    try {
      const busRow = stmt('SELECT COUNT(DISTINCT plate) AS distinct_buses, COUNT(*) AS total_saves, COUNT(DISTINCT device) AS riders FROM user_saved_buses').get() || {};
      const commuteRow = stmt('SELECT COUNT(DISTINCT route) AS distinct_routes, COUNT(*) AS total_saves, COUNT(DISTINCT device) AS riders FROM user_saved_commutes').get() || {};
      const saverRow = stmt(`
        SELECT COUNT(DISTINCT device) AS total_savers FROM (
          SELECT device FROM user_saved_buses
          UNION
          SELECT device FROM user_saved_commutes
        )
      `).get() || {};
      return {
        totalStarredBuses: busRow.distinct_buses || 0,
        totalBusStars: busRow.total_saves || 0,
        busSavers: busRow.riders || 0,
        totalSavedCommutes: commuteRow.distinct_routes || 0,
        totalCommuteSaves: commuteRow.total_saves || 0,
        commuteSavers: commuteRow.riders || 0,
        totalSavers: saverRow.total_savers || 0,
        topBuses: this.topBuses(10),
        topCommutes: this.topCommutes(10),
        recent: this.recent(15),
      };
    } catch {
      return {
        totalStarredBuses: 0,
        totalBusStars: 0,
        busSavers: 0,
        totalSavedCommutes: 0,
        totalCommuteSaves: 0,
        commuteSavers: 0,
        totalSavers: 0,
        topBuses: [],
        topCommutes: [],
        recent: [],
      };
    }
  },

  recent(limit = 50) {
    try {
      const rows = stmt(`
        SELECT id, name, detail, device, at
        FROM events
        WHERE name IN ('act:save', 'act:unsave', 'act:commute-add', 'act:commute-remove')
        ORDER BY at DESC
        LIMIT ?
      `).all(limit);
      return rows.map((r) => {
        let action = 'Star Bus';
        if (r.name === 'act:unsave') action = 'Unstar Bus';
        else if (r.name === 'act:commute-add') action = 'Save Commute';
        else if (r.name === 'act:commute-remove') action = 'Remove Commute';

        let target = r.detail;
        if (r.name.includes('commute')) {
          target = resolveSearchQuery(r.detail);
        }
        return {
          id: r.id,
          name: r.name,
          action,
          target: target || r.detail || '-',
          detail: r.detail,
          device: r.device,
          at: r.at,
        };
      });
    } catch {
      return [];
    }
  },

  pageBuses({ page = 1, limit = 50, search = '' } = {}) {
    try {
      const clause = search ? 'WHERE (b.plate LIKE ? OR d.depot LIKE ? OR d.division LIKE ?)' : '';
      const q = `%${search}%`;
      const args = search ? [q, q, q] : [];
      const lim = Math.min(5000, Math.max(1, Number(limit) || 50));
      const pg = Math.max(1, Number(page) || 1);
      const total = stmt(`
        SELECT COUNT(DISTINCT b.plate) AS n 
        FROM user_saved_buses b
        LEFT JOIN live_dispatches d ON d.plate = b.plate
        ${clause}
      `).get(...args)?.n || 0;
      const rows = stmt(`
        SELECT 
          b.plate,
          COUNT(DISTINCT b.device) AS riders,
          COUNT(*) AS total_saves,
          MAX(b.saved_at) AS last_saved,
          COALESCE(d.depot, '') AS depot,
          COALESCE(d.division, '') AS division
        FROM user_saved_buses b
        LEFT JOIN live_dispatches d ON d.plate = b.plate
        ${clause}
        GROUP BY b.plate
        ORDER BY riders DESC, total_saves DESC, last_saved DESC
        LIMIT ? OFFSET ?
      `).all(...args, lim, (pg - 1) * lim);
      return { total, page: pg, limit: lim, rows };
    } catch {
      return { total: 0, page: 1, limit: 50, rows: [] };
    }
  },

  pageCommutes({ page = 1, limit = 50, search = '' } = {}) {
    try {
      const clause = search ? 'WHERE (route LIKE ? OR from_name LIKE ? OR to_name LIKE ?)' : '';
      const q = `%${search}%`;
      const args = search ? [q, q, q] : [];
      const lim = Math.min(5000, Math.max(1, Number(limit) || 50));
      const pg = Math.max(1, Number(page) || 1);
      const total = stmt(`SELECT COUNT(DISTINCT route) AS n FROM user_saved_commutes ${clause}`).get(...args)?.n || 0;
      const rows = stmt(`
        SELECT 
          route,
          from_id,
          to_id,
          from_name,
          to_name,
          COUNT(DISTINCT device) AS riders,
          COUNT(*) AS total_saves,
          MAX(saved_at) AS last_saved
        FROM user_saved_commutes
        ${clause}
        GROUP BY route
        ORDER BY riders DESC, total_saves DESC, last_saved DESC
        LIMIT ? OFFSET ?
      `).all(...args, lim, (pg - 1) * lim);
      const mapped = rows.map((r) => ({
        ...r,
        resolved_route: (r.from_name && r.to_name) ? `${r.from_name} → ${r.to_name}` : resolveSearchQuery(r.route),
      }));
      return { total, page: pg, limit: lim, rows: mapped };
    } catch {
      return { total: 0, page: 1, limit: 50, rows: [] };
    }
  },
};

const ALLOWED_TABLES = [
  'api_logs',
  'sessions',
  'events',
  'bus_positions',
  'timetable_searches',
  'pnr_lookups',
  'user_locations',
  'pickup_points',
  'missed_searches',
  'client_errors',
  'stations',
  'arrivals',
  'reports',
  'metrics',
  'alerts',
  'subscriptions',
  'state',
  'station_aliases',
  'feedback',
  'live_dispatches',
  'user_saved_buses',
  'user_saved_commutes',
  'active_plate_trips',
];

const _cachedTableColumns = new Map();
let _cachedDbInfo = null;
let _cachedDbInfoAt = 0;
const DB_INFO_CACHE_TTL_MS = 1800000; // 30 minutes

export function databaseInfo({ force = false, countTables = true } = {}) {
  open();
  let fileSizeKb = 0;
  let dbStat = { size: 0 };
  let walStat = { size: 0 };
  try {
    if (fs.existsSync(FILE)) dbStat = fs.statSync(FILE);
    fileSizeKb = Math.round(dbStat.size / 1024);
    const walFile = `${FILE}-wal`;
    if (fs.existsSync(walFile)) walStat = fs.statSync(walFile);
  } catch {}

  const now = Date.now();
  if (!force && _cachedDbInfo && (now - _cachedDbInfoAt < DB_INFO_CACHE_TTL_MS)) {
    return {
      file: FILE,
      sizeKb: fileSizeKb,
      dbSizeBytes: dbStat.size,
      dbSizeMb: (dbStat.size / (1024 * 1024)).toFixed(1),
      walSizeMb: (walStat.size / (1024 * 1024)).toFixed(1),
      totalRows: _cachedDbInfo.totalRows,
      counts: _cachedDbInfo.counts,
      tables: _cachedDbInfo.tables,
    };
  }

  // A retention sweep refreshes the file sizes but must never pay for a full-table COUNT on the
  // hot path: on a multi-GB database that scan blocks the single event loop for many seconds,
  // backing up every queued request until the heap spikes and the process is OOM-killed.
  // countTables:false returns fresh sizes with the last known row counts, which the dashboard
  // itself refreshes the next time it is opened.
  if (!countTables) {
    return {
      file: FILE,
      sizeKb: fileSizeKb,
      dbSizeBytes: dbStat.size,
      dbSizeMb: (dbStat.size / (1024 * 1024)).toFixed(1),
      walSizeMb: (walStat.size / (1024 * 1024)).toFixed(1),
      totalRows: _cachedDbInfo?.totalRows ?? null,
      counts: _cachedDbInfo?.counts ?? {},
      tables: _cachedDbInfo?.tables ?? [],
    };
  }

  const counts = {};
  let totalRows = 0;
  const tables = ALLOWED_TABLES.map((name) => {
    let count = 0;
    let columns = _cachedTableColumns.get(name);
    try {
      count = stmt(`SELECT COUNT(*) AS c FROM ${name}`).get()?.c || 0;
      if (!columns) {
        columns = stmt(`PRAGMA table_info(${name})`).all().map((c) => ({
          name: c.name,
          type: c.type,
          pk: Boolean(c.pk),
        }));
        _cachedTableColumns.set(name, columns);
      }
      counts[name] = count;
      totalRows += count;
    } catch {}
    return { name, count, columns: columns || [] };
  });

  _cachedDbInfo = { totalRows, counts, tables };
  _cachedDbInfoAt = now;

  return {
    file: FILE,
    sizeKb: fileSizeKb,
    dbSizeBytes: dbStat.size,
    dbSizeMb: (dbStat.size / (1024 * 1024)).toFixed(1),
    walSizeMb: (walStat.size / (1024 * 1024)).toFixed(1),
    totalRows,
    counts,
    tables,
  };
}

export function queryTable(name, { page = 1, limit = 50, search = '', sortBy = '', sortOrder = 'DESC' } = {}) {
  open();
  if (name === 'api_logs') flushLogs();
  if (!ALLOWED_TABLES.includes(name)) {
    return { error: 'table not found', table: name, total: 0, rows: [], columns: [] };
  }

  const columns = stmt(`PRAGMA table_info(${name})`).all().map((c) => c.name);
  const defaultSort = columns.includes('id') ? 'id'
    : (columns.includes('last_at') ? 'last_at'
      : (columns.includes('at') ? 'at'
        : (columns.includes('seen_at') ? 'seen_at'
          : (columns.includes('created_at') ? 'created_at' : columns[0]))));
  const safeSort = columns.includes(sortBy) ? sortBy : defaultSort;
  const safeOrder = sortOrder.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  const safeLimit = Math.min(5000, Math.max(1, limit));
  const safePage = Math.max(1, page);
  const offset = (safePage - 1) * safeLimit;

  let total = 0;
  let rows = [];

  if (search) {
    const searchParam = `%${search}%`;
    const searchClauses = columns.map((col) => `CAST(${col} AS TEXT) LIKE ?`).join(' OR ');
    const countSql = `SELECT COUNT(*) AS c FROM ${name} WHERE ${searchClauses}`;
    const searchBinds = Array(columns.length).fill(searchParam);
    total = stmt(countSql).get(...searchBinds)?.c || 0;

    const dataSql = `SELECT * FROM ${name} WHERE ${searchClauses} ORDER BY ${safeSort} ${safeOrder} LIMIT ? OFFSET ?`;
    rows = stmt(dataSql).all(...searchBinds, safeLimit, offset);
  } else {
    total = stmt(`SELECT COUNT(*) AS c FROM ${name}`).get()?.c || 0;
    const dataSql = `SELECT * FROM ${name} ORDER BY ${safeSort} ${safeOrder} LIMIT ? OFFSET ?`;
    rows = stmt(dataSql).all(safeLimit, offset);
  }

  return {
    table: name,
    total,
    page: safePage,
    limit: safeLimit,
    pages: Math.ceil(total / safeLimit),
    columns,
    rows,
  };
}

export function executeSql(rawSql, maxRows = 200) {
  open();
  const trimmed = String(rawSql || '').trim().replace(/;+$/, '');
  if (!trimmed) {
    return { success: false, error: 'Empty SQL query.' };
  }
  const firstWord = trimmed.split(/\s+/)[0].toUpperCase();
  if (!['SELECT', 'EXPLAIN', 'WITH', 'PRAGMA'].includes(firstWord)) {
    return { success: false, error: 'Only read-only queries (SELECT, WITH, EXPLAIN, PRAGMA) are allowed in SQL studio.' };
  }
  if (/(\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|ATTACH|DETACH|VACUUM|REINDEX|TRUNCATE)\b|\bREPLACE\s+INTO\b)/i.test(trimmed)) {
    return { success: false, error: 'Write operations are strictly prohibited.' };
  }

  const start = process.hrtime.bigint();
  try {
    const safeLimit = Math.min(500, Math.max(1, Number(maxRows) || 200));
    // Capped by consuming the row iterator rather than by `.all()` then `.slice()`. `.all()`
    // pulls every matching row into memory before a cap on the array ever applies — on a 1GB
    // box, `SELECT * FROM events` with no WHERE is a plain crash waiting on someone typing it,
    // now that this table is meant to grow without bound. A `SELECT * FROM (…) LIMIT ?` wrapper
    // was tried first and rejected: SQLite refuses PRAGMA and EXPLAIN as a subquery, and both
    // are on the allowed list this function itself enforces above. Iterating stops the engine
    // from producing rows past the cap for every statement shape, PRAGMA and EXPLAIN included.
    const rows = [];
    let truncated = false;
    for (const row of stmt(trimmed).iterate()) {
      if (rows.length >= safeLimit) { truncated = true; break; }
      rows.push(row);
    }
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
    return {
      success: true,
      columns,
      rows,
      total: rows.length,
      ms: Math.round(durationMs * 100) / 100,
      truncated,
    };
  } catch (err) {
    return {
      success: false,
      error: err.message,
      ms: Number(process.hrtime.bigint() - start) / 1e6,
    };
  }
}

function retentionPlan(opts = {}) {
  const {
    apiKeepDays = 2,
    busKeepDays = 3,
    eventKeepDays = 60,
    locationKeepDays = 0,
    searchKeepDays = 60,
    errorKeepDays = 90,
    pnrKeepDays = 60,
    feedbackKeepDays = 365,
  } = opts;
  const now = Date.now();
  const dayCut = (days) => new Date(now - days * 86400000).toISOString().slice(0, 10);
  const msCut = (days) => now - days * 86400000;
  return {
    feedbackKeepDays,
    feedbackCut: msCut(feedbackKeepDays),
    specs: [
      { key: 'api_logs', table: 'api_logs', where: 'day < ?', arg: dayCut(apiKeepDays), rowid: false },
      { key: 'bus_positions', table: 'bus_positions', where: 'day < ?', arg: dayCut(busKeepDays), rowid: false },
      { key: 'events', table: 'events', where: 'day < ?', arg: dayCut(eventKeepDays), rowid: false },
      { key: 'sessions', table: 'sessions', where: 'day < ?', arg: dayCut(eventKeepDays), rowid: true },
      ...(locationKeepDays > 0
        ? [{ key: 'user_locations', table: 'user_locations', where: 'at < ?', arg: msCut(locationKeepDays), rowid: false }]
        : []),
      { key: 'timetable_searches', table: 'timetable_searches', where: 'at < ?', arg: msCut(searchKeepDays), rowid: false },
      // missed_searches, client_errors and pnr_lookups index `at`, not leading `day`.
      { key: 'missed_searches', table: 'missed_searches', where: 'at < ?', arg: msCut(errorKeepDays), rowid: false },
      { key: 'client_errors', table: 'client_errors', where: 'at < ?', arg: msCut(errorKeepDays), rowid: false },
      { key: 'pnr_lookups', table: 'pnr_lookups', where: 'at < ?', arg: msCut(pnrKeepDays), rowid: false },
    ],
  };
}

function purgeOldFeedbackScreenshots(cutFeedback) {
  try {
    const oldScreenshots = stmt('SELECT screenshot FROM feedback WHERE created_at < ? AND screenshot != ""').all(cutFeedback);
    for (const row of oldScreenshots) {
      if (row.screenshot && !row.screenshot.includes('..') && !row.screenshot.includes('/') && !row.screenshot.includes('\\')) {
        const fpath = path.join(PROJECT_ROOT, '.data', 'feedback-screenshots', row.screenshot);
        fs.unlink(fpath, () => {});
      }
    }
  } catch {}
}

/**
 * Automated rolling retention cleanup: sweeps expired telemetry records to prevent
 * SQLite database files from expanding to gigabytes, then runs a WAL checkpoint.
 */
export function maintain(opts = {}) {
  open();
  flushLogs();
  const deleted = { user_locations: 0, feedback: 0 };
  try {
    const plan = retentionPlan(opts);
    for (const s of plan.specs) {
      deleted[s.key] = stmt(`DELETE FROM ${s.table} WHERE ${s.where}`).run(s.arg).changes;
    }
    deleted.active_plate_trips = activePlateTrips.prune(24 * 60 * 60 * 1000);
    if (plan.feedbackKeepDays > 0) {
      purgeOldFeedbackScreenshots(plan.feedbackCut);
      deleted.feedback = stmt('DELETE FROM feedback WHERE created_at < ?').run(plan.feedbackCut).changes;
    }
    try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch {}
    _cachedDbInfo = null;
    return { ok: true, deleted, info: databaseInfo({ force: true }) };
  } catch (err) {
    _cachedDbInfo = null;
    return { ok: false, error: err.message, deleted, info: databaseInfo({ force: true }) };
  }
}

/**
 * Non-blocking retention sweep used by live housekeeping/admin triggers: deletes in small
 * indexed batches and yields between slices so the single Node event loop never freezes.
 */
export async function maintainAsync(opts = {}) {
  open();
  flushLogs();
  const BATCH = Number(opts.batchSize) || 500;
  const yieldLoop = () => new Promise((r) => setTimeout(r, 15));
  const deleted = { user_locations: 0, feedback: 0 };
  try {
    const plan = retentionPlan(opts);
    for (const s of plan.specs) {
      const pk = s.rowid ? 'rowid' : 'id';
      const delStmt = stmt(`DELETE FROM ${s.table} WHERE ${pk} IN (SELECT ${pk} FROM ${s.table} WHERE ${s.where} LIMIT ?)`);
      let total = 0;
      for (;;) {
        const n = delStmt.run(s.arg, BATCH).changes;
        total += n;
        if (n < BATCH) break;
        await yieldLoop();
      }
      deleted[s.key] = total;
    }
    deleted.active_plate_trips = activePlateTrips.prune(24 * 60 * 60 * 1000);
    if (plan.feedbackKeepDays > 0) {
      purgeOldFeedbackScreenshots(plan.feedbackCut);
      deleted.feedback = stmt('DELETE FROM feedback WHERE created_at < ?').run(plan.feedbackCut).changes;
    }
    try { db.exec('PRAGMA wal_checkpoint(PASSIVE)'); } catch {}
    // The scheduled sweep passes skipInfoCount so it never triggers a full-table COUNT scan on
    // the single event loop; the manual "Run retention sweep now" button leaves it off and still
    // gets live counts back. See databaseInfo(countTables:false).
    if (!opts.skipInfoCount) _cachedDbInfo = null;
    return { ok: true, deleted, info: databaseInfo({ countTables: !opts.skipInfoCount }) };
  } catch (err) {
    if (!opts.skipInfoCount) _cachedDbInfo = null;
    return { ok: false, error: err.message, deleted, info: databaseInfo({ countTables: !opts.skipInfoCount }) };
  }
}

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

