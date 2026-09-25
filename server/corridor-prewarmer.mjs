/**
 * Predictive Corridor Pre-warmer
 *
 * Keeps timetables for Gujarat's highest-volume commuter corridors fresh in memory and
 * persisted in SQLite so commuters get instant (<20ms) responses instead of 3-5s upstream waits.
 *
 * Runs gently during active commuter hours (05:00 - 23:30 IST) with a 15-20s spacing between
 * corridor queries, yielding completely to real user queries whenever the phone proxy or tracker
 * experiences load.
 */

import { ymd } from './upstream.mjs';
import * as phoneProxy from './phone-proxy.mjs';

const env = process.env;

export const TOP_CORRIDORS = [
  { from: '464', to: '470', name: 'Ahmedabad → Rajkot' },
  { from: '470', to: '464', name: 'Rajkot → Ahmedabad' },
  { from: '464', to: '1141', name: 'Ahmedabad → Surat' },
  { from: '1141', to: '464', name: 'Surat → Ahmedabad' },
  { from: '464', to: '644', name: 'Ahmedabad → Vadodara' },
  { from: '644', to: '464', name: 'Vadodara → Ahmedabad' },
  { from: '464', to: '636', name: 'Ahmedabad → Bhavnagar' },
  { from: '464', to: '438', name: 'Ahmedabad → Gandhinagar' },
  { from: '470', to: '487', name: 'Rajkot → Junagadh' },
  { from: '470', to: '484', name: 'Rajkot → Jamnagar' },
  { from: '1141', to: '1048', name: 'Surat → Navsari' },
  { from: '1141', to: '736', name: 'Surat → Bharuch' },
];

export const config = {
  enabled: env.PREWARM_CORRIDORS !== '0',
  cycleIntervalMs: Math.max(10 * 60 * 1000, Number(env.PREWARM_INTERVAL_MS || 20 * 60 * 1000)),
  spacingMs: Math.max(2000, Number(env.PREWARM_SPACING_MS || 15000)),
  startHourIst: 5,
  endHourIst: 23,
};

const stats = {
  runs: 0,
  warmed: 0,
  skipped: 0,
  errors: 0,
  lastRunAt: 0,
  lastCorridor: null,
};

let timer = null;
let running = false;
let warmerFn = null;

export function isCommuterHours() {
  try {
    const now = new Date();
    const istStr = now.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour12: false, hour: 'numeric' });
    const hour = parseInt(istStr, 10);
    return hour >= config.startHourIst && hour <= config.endHourIst;
  } catch {
    return true;
  }
}

export function init(fn) {
  warmerFn = fn;
}

export async function warmCorridor(corridor) {
  if (!warmerFn) return false;

  // Never compete with active commuter queries
  if (phoneProxy.isEnabled()) {
    if (!phoneProxy.isPhoneAlive()) {
      stats.skipped++;
      return false;
    }
    const pStatus = phoneProxy.getStatus();
    if (pStatus.pending > 0) {
      stats.skipped++;
      return false;
    }
  }

  try {
    const ok = await warmerFn(corridor.from, corridor.to, ymd());
    if (ok) {
      stats.warmed++;
      stats.lastCorridor = corridor.name;
    } else {
      stats.skipped++;
    }
    return Boolean(ok);
  } catch {
    stats.errors++;
    return false;
  }
}

export async function runCycle() {
  if (!config.enabled || running || !isCommuterHours()) return;
  running = true;
  stats.runs++;
  stats.lastRunAt = Date.now();

  try {
    for (const corridor of TOP_CORRIDORS) {
      if (!running || !isCommuterHours()) break;
      await warmCorridor(corridor);
      await new Promise((r) => setTimeout(r, config.spacingMs));
    }
  } finally {
    running = false;
  }
}

export function start(fn) {
  if (fn) init(fn);
  if (!config.enabled) return;
  if (timer) clearInterval(timer);

  // Settle window after boot (30s) before first cycle
  const initialDelay = Math.min(30000, config.spacingMs);
  setTimeout(() => runCycle().catch(() => {}), initialDelay).unref();

  timer = setInterval(() => runCycle().catch(() => {}), config.cycleIntervalMs);
  timer.unref();
}

export function stop() {
  running = false;
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

export function getStatus() {
  return {
    enabled: config.enabled,
    running,
    inCommuterHours: isCommuterHours(),
    corridors: TOP_CORRIDORS.length,
    ...stats,
  };
}
