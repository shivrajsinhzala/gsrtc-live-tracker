#!/usr/bin/env node
/**
 * Broadcast an announcement push notification to all ST Tracker subscribers.
 *
 * Usage:
 *   node scripts/broadcast-push.mjs [--dry-run] [--title "..."] [--body "..."] [--url "..."]
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(path.join(PROJECT_ROOT, '.env')); } catch {}

const db = await import('../server/db.mjs');
const push = await import('../server/push.mjs');

const args = process.argv.slice(2);
const isDryRun = args.includes('--dry-run');

function getArg(name, def) {
  const idx = args.indexOf(name);
  if (idx !== -1 && idx + 1 < args.length) return args[idx + 1];
  return def;
}

const title = getArg('--title', 'ST Tracker is Back Online! / બસ ટ્રેકિંગ ફરી શરૂ થયું');
const body = getArg('--body', 'Live bus tracking and timetables are fully operational. Tap to track your bus.');
const url = getArg('--url', './');
const tag = getArg('--tag', 'st-back-online');

const count = db.subscriptions.count();
console.log(`[push-broadcast] Found ${count} registered push subscriptions in database.`);
console.log(`[push-broadcast] Notification payload:`);
console.log(`  Title: ${title}`);
console.log(`  Body:  ${body}`);
console.log(`  URL:   ${url}`);
console.log(`  Tag:   ${tag}`);

if (!push.enabled) {
  console.error('[push-broadcast] Error: VAPID keys not configured in environment. Push is disabled.');
  process.exit(1);
}

if (isDryRun) {
  console.log('[push-broadcast] Dry run mode — no notifications were sent.');
  process.exit(0);
}

console.log('[push-broadcast] Broadcasting to all subscribers...');
const startTime = Date.now();

const result = await push.broadcastRiders(
  { title, body, tag, url },
  ({ total, current, sent, failed }) => {
    process.stdout.write(`\r[push-broadcast] Progress: ${current}/${total} (sent: ${sent}, failed/expired: ${failed})`);
  },
);

console.log('');
const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);
console.log(`[push-broadcast] Completed in ${durationSec}s:`);
console.log(`  Total:     ${result.total}`);
console.log(`  Delivered: ${result.sent}`);
console.log(`  Failed:    ${result.failed}`);
process.exit(0);
