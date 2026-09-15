#!/usr/bin/env node

/**
 * Broadcast push notification to all subscribed users.
 *
 * Designed with strict idempotency:
 * - Records each delivery in `broadcast_log` so it NEVER sends twice to the same device.
 * - Concurrency capped at 6 to prevent connection thrashing.
 * - Automatically purges dead subscriptions (404/410).
 *
 * Usage:
 *   node --env-file=.env scripts/broadcast-push.mjs [--dry-run]
 */

import webpush from 'web-push';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

const isDryRun = process.argv.includes('--dry-run');
const BROADCAST_ID = 'api-restored-2026-09-15';

const DB_PATH = process.env.DB_FILE || path.resolve('.data/st-tracker.db');
const db = new DatabaseSync(DB_PATH);

// Setup broadcast log and subscriptions table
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

  CREATE TABLE IF NOT EXISTS broadcast_log (
    broadcast_id TEXT NOT NULL,
    sub_id       INTEGER NOT NULL,
    endpoint     TEXT NOT NULL,
    status       TEXT NOT NULL,
    error        TEXT,
    created_at   INTEGER NOT NULL,
    PRIMARY KEY (broadcast_id, sub_id)
  );
  CREATE INDEX IF NOT EXISTS broadcast_log_lookup ON broadcast_log (broadcast_id, sub_id);
`);

const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY;
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY;
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:noreply@tracker.shivrajsinh.in';

if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
  console.error('Error: VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY is missing in environment.');
  process.exit(1);
}

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

const NOTIFICATION_PAYLOAD = JSON.stringify({
  title: 'ST Tracker — Live Tracking Restored',
  body: 'Live bus tracking & timetables are working again.\nલાઇવ બસ ટ્રેકિંગ અને સમયપત્રક ફરી શરૂ થઈ ગયું છે.',
  url: './',
  tag: 'st-announcement',
});

// Fetch all subscriptions
const allSubs = db.prepare('SELECT id, endpoint, p256dh, auth, failures FROM subscriptions ORDER BY id ASC').all();
const alreadySent = new Set(
  db.prepare("SELECT sub_id FROM broadcast_log WHERE broadcast_id = ? AND status = 'sent'")
    .all(BROADCAST_ID)
    .map((r) => r.sub_id)
);

const pendingSubs = allSubs.filter((s) => !alreadySent.has(s.id));

console.log(`[Broadcast ${BROADCAST_ID}]`);
console.log(`Total subscriptions in DB: ${allSubs.length}`);
console.log(`Already sent: ${alreadySent.size}`);
console.log(`Pending to send: ${pendingSubs.length}`);
if (isDryRun) {
  console.log('DRY RUN mode: No push notifications will actually be sent.');
}

const stats = { sent: 0, expired: 0, failed: 0, skipped: alreadySent.size };
const CONCURRENCY = 6;

async function sendToOne(sub, idx, total) {
  const host = (() => {
    try { return new URL(sub.endpoint).host; } catch { return 'unknown'; }
  })();

  if (isDryRun) {
    stats.sent += 1;
    console.log(`[${idx}/${total}] [DRY-RUN] Would send to sub #${sub.id} (${host})`);
    return;
  }

  try {
    await webpush.sendNotification(
      {
        endpoint: sub.endpoint,
        keys: { p256dh: sub.p256dh, auth: sub.auth },
      },
      NOTIFICATION_PAYLOAD,
      {
        TTL: 86400,          // 24 hour TTL so devices that wake later receive it
        urgency: 'high',
      },
    );

    // Record success
    db.prepare(`
      INSERT INTO broadcast_log (broadcast_id, sub_id, endpoint, status, created_at)
      VALUES (?, ?, ?, 'sent', ?)
      ON CONFLICT(broadcast_id, sub_id) DO UPDATE SET status = 'sent', error = NULL
    `).run(BROADCAST_ID, sub.id, sub.endpoint, Date.now());

    // Update subscription last_ok_at
    db.prepare('UPDATE subscriptions SET last_ok_at = ?, failures = 0 WHERE id = ?').run(Date.now(), sub.id);

    stats.sent += 1;
    console.log(`[${idx}/${total}] ✓ Sent to sub #${sub.id} (${host})`);
  } catch (err) {
    const statusCode = err.statusCode || err.status || null;

    if (statusCode === 404 || statusCode === 410) {
      // Endpoint unregistered or expired by browser
      db.prepare(`
        INSERT INTO broadcast_log (broadcast_id, sub_id, endpoint, status, error, created_at)
        VALUES (?, ?, ?, 'expired', ?, ?)
        ON CONFLICT(broadcast_id, sub_id) DO UPDATE SET status = 'expired', error = excluded.error
      `).run(BROADCAST_ID, sub.id, sub.endpoint, `HTTP ${statusCode}`, Date.now());

      db.prepare('DELETE FROM subscriptions WHERE id = ?').run(sub.id);
      stats.expired += 1;
      console.log(`[${idx}/${total}] ✗ Expired sub #${sub.id} (${host} HTTP ${statusCode}) -> removed from DB`);
    } else {
      // Other error (network, rate limit, etc.)
      const errorMsg = err.body || err.message || String(err);
      db.prepare(`
        INSERT INTO broadcast_log (broadcast_id, sub_id, endpoint, status, error, created_at)
        VALUES (?, ?, ?, 'failed', ?, ?)
        ON CONFLICT(broadcast_id, sub_id) DO UPDATE SET status = 'failed', error = excluded.error
      `).run(BROADCAST_ID, sub.id, sub.endpoint, `${statusCode || ''}: ${errorMsg}`.slice(0, 250), Date.now());

      db.prepare('UPDATE subscriptions SET failures = failures + 1 WHERE id = ?').run(sub.id);
      stats.failed += 1;
      console.error(`[${idx}/${total}] ✗ Failed sub #${sub.id} (${host}): ${errorMsg}`);
    }
  }
}

// Concurrency queue processor
async function run() {
  const queue = [...pendingSubs];
  let inFlight = 0;
  let processed = 0;
  const total = pendingSubs.length;

  return new Promise((resolve) => {
    if (total === 0) return resolve();

    function next() {
      while (inFlight < CONCURRENCY && queue.length > 0) {
        const item = queue.shift();
        processed += 1;
        const currentIdx = processed;
        inFlight += 1;

        sendToOne(item, currentIdx, total)
          .catch((err) => console.error('Unexpected task error:', err))
          .finally(() => {
            inFlight -= 1;
            if (queue.length > 0) {
              next();
            } else if (inFlight === 0) {
              resolve();
            }
          });
      }
    }

    next();
  });
}

await run();

console.log('\n--- Broadcast Summary ---');
console.log(`Broadcast ID: ${BROADCAST_ID}`);
console.log(`Successfully sent: ${stats.sent}`);
console.log(`Expired / Cleaned: ${stats.expired}`);
console.log(`Failed:           ${stats.failed}`);
console.log(`Previously sent:  ${stats.skipped}`);
console.log('-------------------------\n');
