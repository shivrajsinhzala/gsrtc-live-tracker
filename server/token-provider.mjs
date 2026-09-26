/**
 * GSRTC Play Integrity Attestation Token Provider.
 *
 * Upstream GSRTC API endpoints require a valid Google Play Integrity session JWT
 * in the "Authorization: Bearer <token>" header.
 *
 * This module manages the active token:
 * 1. Checks memory cache and persisted file (.data/integrity-token.json).
 * 2. Checks environment variable (GSRTC_INTEGRITY_TOKEN).
 * 3. If a rooted Android device is connected via ADB, automatically extracts and
 *    decrypts the token from the official app's SharedPreferences (GSRTC.xml).
 * 4. Automatically triggers token refresh via ADB before expiration (< 15 mins)
 *    or on upstream HTTP 401.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN_FILE = path.join(PROJECT_ROOT, '.data', 'integrity-token.json');

// Decryption parameters reverse-engineered from com.infiniumsolutionzgsrtc.myapplication
const GSRTC_KEY_STR = 'GSRTCKey';
const GSRTC_IV_STR = 'fldsjfodasjifudslfjdsaofshaufihadsf';
const GSRTC_TOKEN_KEY_B64 = 'C+DTwooa4b+0iU3wv4CV3g=='; // Encrypted AES-ECB name of "GINTEGRETYTOKEN"
const APP_PACKAGE = 'com.infiniumsolutionzgsrtc.myapplication';
const PREFS_XML = `/data/data/${APP_PACKAGE}/shared_prefs/GSRTC.xml`;

const aesKey = crypto.createHash('sha256').update(GSRTC_KEY_STR, 'utf8').digest();
const aesIv = Buffer.from(GSRTC_IV_STR, 'utf8').subarray(0, 16);

export function decryptPreferenceValue(b64Ciphertext) {
  try {
    const cipher = crypto.createDecipheriv('aes-256-cbc', aesKey, aesIv);
    return Buffer.concat([cipher.update(Buffer.from(b64Ciphertext, 'base64')), cipher.final()]).toString('utf8');
  } catch (err) {
    return null;
  }
}

function parseJwt(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const json = Buffer.from(parts[1], 'base64').toString('utf8');
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function isTokenValid(token, bufferSeconds = 60) {
  const payload = parseJwt(token);
  if (!payload || !payload.exp) return false;
  const expMs = payload.exp * 1000;
  return Date.now() + bufferSeconds * 1000 < expMs;
}

let activeToken = null;
// Epoch ms of the last token the phone actually POSTed to us. This is the reference the
// server-side dead-man's switch (server/watch.mjs) reads: if it goes stale, the phone has
// stopped delivering — the one failure the phone itself can never report.
let lastPushAt = 0;

// Load persisted token on startup if available
function loadPersistedToken() {
  if (process.env.GSRTC_INTEGRITY_TOKEN && isTokenValid(process.env.GSRTC_INTEGRITY_TOKEN)) {
    return process.env.GSRTC_INTEGRITY_TOKEN;
  }
  try {
    if (fs.existsSync(TOKEN_FILE)) {
      const data = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'));
      if (data?.token && isTokenValid(data.token)) {
        return data.token;
      }
    }
  } catch {
    // Ignore read errors
  }
  return null;
}

function persistToken(token) {
  try {
    fs.mkdirSync(path.dirname(TOKEN_FILE), { recursive: true });
    const payload = parseJwt(token);
    fs.writeFileSync(TOKEN_FILE, JSON.stringify({
      token,
      exp: payload?.exp,
      expDate: payload?.exp ? new Date(payload.exp * 1000).toISOString() : null,
      savedAt: new Date().toISOString(),
      lastPushAt: lastPushAt || null,
    }, null, 2), 'utf8');
  } catch (err) {
    console.error('[token-provider] Failed to persist token:', err.message);
  }
}

function getAdbPrefix() {
  if (process.env.ADB_SERIAL) return `adb -s ${process.env.ADB_SERIAL}`;
  try {
    const out = execSync('adb devices', { timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    const lines = out.split('\n').filter((l) => l.trim() && !l.startsWith('List of devices'));
    const ipDev = lines.find((l) => l.includes('\tdevice') && /^\d+\.\d+\.\d+\.\d+:\d+/.test(l));
    if (ipDev) {
      return `adb -s ${ipDev.split('\t')[0].trim()}`;
    }
    const anyDev = lines.find((l) => l.includes('\tdevice'));
    if (anyDev) {
      return `adb -s ${anyDev.split('\t')[0].trim()}`;
    }
  } catch {}
  return 'adb';
}

/** Check whether an ADB device is connected and reachable. */
export function hasAdbDevice() {
  try {
    const out = execSync('adb devices', { timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    const lines = out.split('\n').filter((l) => l.trim() && !l.startsWith('List of devices'));
    return lines.some((l) => l.includes('\tdevice'));
  } catch {
    return false;
  }
}

/** Read and decrypt GINTEGRETYTOKEN directly from the connected rooted Android device. */
export function extractTokenFromDevice() {
  try {
    const adb = getAdbPrefix();
    const xml = execSync(`${adb} shell "su -c 'cat ${PREFS_XML}'"`, {
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).toString();

    const safeKey = GSRTC_TOKEN_KEY_B64.replace(/\+/g, '\\+').replace(/\=/g, '\\=');
    const regex = new RegExp(`<string name="${safeKey}">([^<]+)<\\/string>`);
    const match = xml.match(regex);
    if (!match || !match[1]) return null;

    const token = decryptPreferenceValue(match[1]);
    if (token && isTokenValid(token)) {
      return token.trim();
    }
  } catch (err) {
    // Ignore adb failure
  }
  return null;
}

/** Trigger fresh Play Integrity token generation on connected device via SplashActivity. */
export async function refreshDeviceToken(timeoutMs = 35000) {
  if (!hasAdbDevice()) return null;
  const adb = getAdbPrefix();
  try {
    // 1. If KernelSU sync script is installed on device, invoke it directly
    try {
      execSync(`${adb} shell "su -c 'sh /data/adb/modules/st-token-bridge/sync.sh'"`, {
        timeout: Math.max(timeoutMs, 25000),
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const token = extractTokenFromDevice();
      if (token && isTokenValid(token, 300)) {
        return token;
      }
    } catch {
      // Continue to manual splash trigger fallback
    }

    // 2. Fallback: Force stop and restart SplashActivity with su
    execSync(`${adb} shell "su -c 'am force-stop ${APP_PACKAGE}'"`, { timeout: 3000, stdio: 'ignore' });
    execSync(`${adb} shell "su -c 'sed -i /${GSRTC_TOKEN_KEY_B64.replace(/\+/g, '\\+')}/d ${PREFS_XML}'"`, { timeout: 3000, stdio: 'ignore' });
    execSync(`${adb} shell "su -c 'am start -n ${APP_PACKAGE}/.activites.SplashActivity'"`, { timeout: 3000, stdio: 'ignore' });

    // 3. Poll until the token is minted
    const started = Date.now();
    while (Date.now() - started < 15000) {
      await new Promise((r) => setTimeout(r, 800));
      const token = extractTokenFromDevice();
      if (token && isTokenValid(token, 300)) {
        return token;
      }
    }

    // 4. Automated Integrity Recovery: trigger Integrity Box fingerprint refresh
    console.log('[token-provider] Token not minted within timeout. Triggering Integrity Box fingerprint auto-recovery...');
    return await recoverDeviceIntegrity();
  } catch (err) {
    console.error('[token-provider] Error refreshing device token:', err.message);
  }
  return null;
}

/** Trigger Integrity Box automated fingerprint refresh and retry token minting. */
export async function recoverDeviceIntegrity() {
  if (!hasAdbDevice()) return null;
  const adb = getAdbPrefix();
  try {
    console.log('[token-provider] Requesting Integrity Box fingerprint rotation on device...');
    execSync(`${adb} shell "su -c 'sh /data/adb/modules/st-token-bridge/sync.sh --recover'"`, {
      timeout: 45000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const token = extractTokenFromDevice();
    if (token && isTokenValid(token, 300)) {
      console.log('[token-provider] ✓ Device integrity auto-recovery successful!');
      return token;
    }
  } catch (err) {
    console.error('[token-provider] Error during device integrity recovery:', err.message);
  }
  return null;
}

/**
 * Get active token.
 * If valid token in memory / file, returns it.
 * If expiring within 15 minutes and ADB is connected, auto-refreshes.
 */
export async function getToken({ forceRefresh = false } = {}) {
  if (!activeToken) {
    activeToken = loadPersistedToken();
  }

  // Token is valid and fresh enough
  if (!forceRefresh && activeToken && isTokenValid(activeToken, 900)) {
    return activeToken;
  }

  // Try extracting from device if connected
  if (hasAdbDevice()) {
    if (forceRefresh || !activeToken || !isTokenValid(activeToken, 300)) {
      console.log('[token-provider] Token expired or refresh requested, triggering device token minting...');
      const newToken = await refreshDeviceToken();
      if (newToken) {
        activeToken = newToken;
        persistToken(newToken);
        return activeToken;
      }
    } else {
      const deviceToken = extractTokenFromDevice();
      if (deviceToken && isTokenValid(deviceToken, 300)) {
        activeToken = deviceToken;
        persistToken(deviceToken);
        return activeToken;
      }
    }
  }

  // If token is still within absolute validity buffer (even if expiring soon)
  if (activeToken && isTokenValid(activeToken, 10)) {
    return activeToken;
  }

  return activeToken;
}

let tokenRequested = false;

/** Notify provider that upstream answered 401 or requested fresh token. */
export function markTokenRequested() {
  tokenRequested = true;
}

/** Check if server needs a fresh token (for phone polling). */
export function isTokenNeeded() {
  const status = getStatus();
  if (tokenRequested) {
    return { needed: true, reason: 'server_requested', remainingMinutes: status.remainingMinutes };
  }
  if (!status.valid) {
    return { needed: true, reason: 'expired', remainingMinutes: 0 };
  }
  if (status.remainingMinutes <= 5) {
    return { needed: true, reason: 'expiring_soon', remainingMinutes: status.remainingMinutes };
  }
  return { needed: false, reason: 'fresh', remainingMinutes: status.remainingMinutes };
}

/** Explicitly set or sync token (e.g. from /api/internal/token endpoint). Supports raw JWT or AES ciphertext. */
export function setToken(tokenOrEncrypted, { isEncrypted = false } = {}) {
  let token = tokenOrEncrypted;
  if (isEncrypted) {
    token = decryptPreferenceValue(tokenOrEncrypted);
    if (!token) throw new Error('Failed to decrypt encryptedToken ciphertext');
  }
  if (!token || !isTokenValid(token)) {
    throw new Error('Invalid or expired JWT token');
  }
  activeToken = token.trim();
  tokenRequested = false;
  lastPushAt = Date.now();
  persistToken(activeToken);
  return getStatus();
}

/** Get current token status for diagnostics. */
export function getStatus() {
  const payload = activeToken ? parseJwt(activeToken) : null;
  const now = Math.floor(Date.now() / 1000);
  const remaining = payload?.exp ? Math.max(0, payload.exp - now) : 0;
  return {
    hasToken: Boolean(activeToken),
    valid: Boolean(activeToken && isTokenValid(activeToken)),
    exp: payload?.exp || null,
    expDate: payload?.exp ? new Date(payload.exp * 1000).toISOString() : null,
    remainingSeconds: remaining,
    remainingMinutes: Math.round(remaining / 60),
    hasAdb: hasAdbDevice(),
    tokenRequested,
    lastPushAt: lastPushAt || null,
    lastPushAgoSeconds: lastPushAt ? Math.round((Date.now() - lastPushAt) / 1000) : null,
  };
}

// Initialise active token and the dead-man's-switch reference from the persisted file.
activeToken = loadPersistedToken();
try {
  if (fs.existsSync(TOKEN_FILE)) {
    const data = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'));
    lastPushAt = Number(data?.lastPushAt) || 0;
  }
} catch {
  // Ignore read errors — lastPushAt stays 0 and the grace window below covers startup.
}
// Booted with a valid token but no recorded push time (first run after this change, or a token
// seeded via env/ADB)? Treat "now" as the reference so a restart never false-alarms before the
// phone's next 3-minute push lands and sets the real time.
if (!lastPushAt && activeToken && isTokenValid(activeToken, 10)) {
  lastPushAt = Date.now();
}
