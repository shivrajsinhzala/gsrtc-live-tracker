#!/usr/bin/env node
/**
 * GSRTC Token Bridge Daemon
 *
 * Runs on the host connected via USB/ADB to the rooted Android device.
 * 1. Automatically checks Play Integrity token freshness.
 * 2. Mints a new token via the rooted device before it expires (< 30m).
 * 3. Syncs the token to local and production ST Tracker servers.
 *
 * Usage:
 *   node scripts/token-bridge.mjs          # Run as background daemon (checks every 10m)
 *   node scripts/token-bridge.mjs --once   # Sync once and exit
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as tokenProvider from '../server/token-provider.mjs';

const PROJECT_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(path.join(PROJECT_ROOT, '.env')); } catch { /* ignore */ }

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const REMOTE_URL = process.env.PROD_URL || 'https://tracker.shivrajsinh.in';
const LOCAL_URL = process.env.LOCAL_URL || 'http://localhost:8787';

const TARGETS = [
  { name: 'Local', url: `${LOCAL_URL}/api/internal/token` },
  { name: 'Production', url: `${REMOTE_URL}/api/internal/token` },
];

async function pushToken(target, token) {
  try {
    const res = await fetch(target.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-admin-password': ADMIN_PASSWORD,
        Authorization: `Bearer ${ADMIN_PASSWORD}`,
      },
      body: JSON.stringify({ token }),
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const data = await res.json();
      console.log(`  ✓ Synced to ${target.name} (${target.url}) — remaining: ${data.remainingMinutes || '?'}m`);
      return true;
    }
    console.warn(`  ✗ Failed to sync to ${target.name} (${target.url}): HTTP ${res.status}`);
  } catch (err) {
    // If local server is not running, that is expected and non-fatal
    if (target.name === 'Local' && (err.cause?.code === 'ECONNREFUSED' || err.code === 'ECONNREFUSED')) {
      return false;
    }
    console.warn(`  ✗ Error syncing to ${target.name}: ${err.message}`);
  }
  return false;
}

export async function syncOnce({ force = false, recover = false } = {}) {
  console.log(`\n[${new Date().toLocaleTimeString('en-IN')}] Checking Play Integrity token status...`);
  
  if (!tokenProvider.hasAdbDevice()) {
    console.log('  ! No ADB device detected. Checking local token status...');
    const st = tokenProvider.getStatus();
    console.log(`  Token present: ${st.hasToken}, valid: ${st.valid}, remaining: ${st.remainingMinutes}m`);
    return false;
  }

  const statusBefore = tokenProvider.getStatus();
  const shouldRefresh = recover || force || !statusBefore.valid || statusBefore.remainingMinutes < 30;

  let token;
  if (recover) {
    console.log('  → Explicit integrity recovery requested. Rotating Integrity Box fingerprint...');
    token = await tokenProvider.recoverDeviceIntegrity();
  } else if (shouldRefresh) {
    console.log(`  → Token requires refresh (remaining: ${statusBefore.remainingMinutes}m). Triggering phone minting...`);
    token = await tokenProvider.getToken({ forceRefresh: true });
  } else {
    token = await tokenProvider.getToken();
  }

  if (!token) {
    console.log('  ! Standard minting failed. Triggering automated Integrity Box fingerprint recovery...');
    token = await tokenProvider.recoverDeviceIntegrity();
  }

  if (!token) {
    console.error('  ✗ Could not obtain token from device or storage even after integrity recovery.');
    return false;
  }

  const status = tokenProvider.getStatus();
  console.log(`  ✓ Active token valid until ${status.expDate} (~${status.remainingMinutes}m remaining)`);

  for (const target of TARGETS) {
    await pushToken(target, token);
  }
  return true;
}

async function main() {
  const isOnce = process.argv.includes('--once');
  const isForce = process.argv.includes('--force');
  const isRecover = process.argv.includes('--recover') || process.argv.includes('--force-fingerprint');

  console.log('====================================================');
  console.log('   ST Tracker — Play Integrity Token Bridge');
  console.log('====================================================');

  await syncOnce({ force: isForce, recover: isRecover });

  if (isOnce) {
    process.exit(0);
  }

  console.log('\nToken Bridge is running in daemon mode. Polling every 10 minutes...');
  const INTERVAL_MS = 10 * 60 * 1000;
  setInterval(async () => {
    try {
      await syncOnce();
    } catch (err) {
      console.error('Unexpected error in sync loop:', err);
    }
  }, INTERVAL_MS);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('Fatal bridge error:', err);
    process.exit(1);
  });
}
