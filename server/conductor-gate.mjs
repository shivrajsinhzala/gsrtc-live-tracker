/**
 * Verification & rate-limiting gate for conductor phone reveals.
 *
 * Raw conductor numbers are never returned on initial vehicle or conductor queries. A caller must:
 *   1. Request a single-use HMAC-signed challenge bound to plate + IP hash (`issueChallenge`),
 *   2. Wait at least MIN_WAIT_MS (4s) before submitting (`too_fast` otherwise),
 *   3. Solve a randomized arithmetic verification prompt (wrong answer burns the token),
 *   4. Attach a lightweight SHA-256 proof-of-work nonce matching `powPrefix`,
 *   5. Stay within per-IP 15-minute and 24-hour reveal caps.
 */

import crypto from 'node:crypto';

const DEFAULT_MIN_WAIT_MS = 4000;
const CHALLENGE_TTL_MS = 120 * 1000;
const CHALLENGE_WINDOW_MS = 15 * 60 * 1000;
const REVEAL_WINDOW_MS = 15 * 60 * 1000;
const REVEAL_DAILY_MS = 24 * 60 * 60 * 1000;

const MAX_CHALLENGES_15M = Number(process.env.CONDUCTOR_CHALLENGE_LIMIT_15M || 10);
const MAX_REVEALS_15M = Number(process.env.CONDUCTOR_REVEAL_LIMIT_15M || 4);
const MAX_REVEALS_24H = Number(process.env.CONDUCTOR_REVEAL_LIMIT_24H || 10);
const POW_PREFIX = process.env.CONDUCTOR_POW_PREFIX || '000';

const fallbackSecret = crypto.randomBytes(32).toString('hex');
function gateSecret() {
  return process.env.CONDUCTOR_GATE_SECRET
    || process.env.IP_HASH_SALT
    || process.env.ADMIN_PASSWORD
    || fallbackSecret;
}

const usedJtis = new Map();          // jti -> exp ms
const challengeHits = new Map();     // ipHash -> [ts]
const revealHits = new Map();        // ipHash -> [ts]

setInterval(() => {
  const now = Date.now();
  for (const [jti, exp] of usedJtis) if (exp < now) usedJtis.delete(jti);
  for (const [k, arr] of challengeHits) {
    const kept = arr.filter((t) => now - t < CHALLENGE_WINDOW_MS);
    if (kept.length) challengeHits.set(k, kept); else challengeHits.delete(k);
  }
  for (const [k, arr] of revealHits) {
    const kept = arr.filter((t) => now - t < REVEAL_DAILY_MS);
    if (kept.length) revealHits.set(k, kept); else revealHits.delete(k);
  }
}, 5 * 60 * 1000).unref();

export function maskPhone(mobile) {
  const digits = String(mobile || '').replace(/\D/g, '');
  if (digits.length < 6) return null;
  return `${'•'.repeat(Math.max(6, digits.length - 2))}${digits.slice(-2)}`;
}

function hashIp(ipKey) {
  return crypto.createHmac('sha256', gateSecret()).update(String(ipKey || 'unknown')).digest('hex').slice(0, 24);
}

function hashAnswer(jti, answer) {
  return crypto.createHmac('sha256', gateSecret()).update(`${jti}:${String(answer).trim()}`).digest('hex').slice(0, 24);
}

function signPayload(payloadB64) {
  return crypto.createHmac('sha256', gateSecret()).update(payloadB64).digest('base64url');
}

function pruneAndRead(map, key, windowMs, now) {
  const arr = (map.get(key) || []).filter((t) => now - t < windowMs);
  if (arr.length) map.set(key, arr); else map.delete(key);
  return arr;
}

function checkRevealQuota(ipHash, now) {
  const daily = pruneAndRead(revealHits, ipHash, REVEAL_DAILY_MS, now);
  if (daily.length >= MAX_REVEALS_24H) {
    const retryAfterSec = Math.max(60, Math.ceil((daily[0] + REVEAL_DAILY_MS - now) / 1000));
    return { allowed: false, code: 'rate_limited', retryAfterSec };
  }
  const recent = daily.filter((t) => now - t < REVEAL_WINDOW_MS);
  if (recent.length >= MAX_REVEALS_15M) {
    const retryAfterSec = Math.max(30, Math.ceil((recent[0] + REVEAL_WINDOW_MS - now) / 1000));
    return { allowed: false, code: 'rate_limited', retryAfterSec };
  }
  return { allowed: true, remaining15m: MAX_REVEALS_15M - recent.length };
}

function makePrompt(now) {
  const a = 11 + crypto.randomInt(0, 19); // 11..29
  const b = 3 + crypto.randomInt(0, 16);  // 3..18
  const useSub = crypto.randomInt(0, 2) === 1 && a > b;
  const answer = useSub ? a - b : a + b;
  const variants = useSub
    ? [`${a} minus ${b}`, `Subtract ${b} from ${a}`, `${a} - ${b}`]
    : [`Add ${a} and ${b}`, `${a} plus ${b}`, `${a} + ${b}`];
  const prompt = variants[crypto.randomInt(0, variants.length)];
  return { prompt, answer: String(answer), minWaitMs: Number(process.env.CONDUCTOR_WAIT_MS ?? DEFAULT_MIN_WAIT_MS), now };
}

export function issueChallenge({ plate, ipKey = 'unknown', now = Date.now() }) {
  const normPlate = String(plate || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
  if (!normPlate) return { ok: false, status: 400, code: 'invalid_plate', message: 'Invalid bus number' };

  const ipHash = hashIp(ipKey);
  const quota = checkRevealQuota(ipHash, now);
  if (!quota.allowed) {
    return {
      ok: false,
      status: 429,
      code: quota.code,
      retryAfterSec: quota.retryAfterSec,
      message: 'Daily or 15-minute conductor lookup limit reached. Please use the Depot Helpline or try again later.',
    };
  }

  const chHits = pruneAndRead(challengeHits, ipHash, CHALLENGE_WINDOW_MS, now);
  if (chHits.length >= MAX_CHALLENGES_15M) {
    const retryAfterSec = Math.max(30, Math.ceil((chHits[0] + CHALLENGE_WINDOW_MS - now) / 1000));
    return {
      ok: false,
      status: 429,
      code: 'rate_limited',
      retryAfterSec,
      message: 'Too many verification attempts. Please wait a few minutes.',
    };
  }
  chHits.push(now);
  challengeHits.set(ipHash, chHits);

  const jti = crypto.randomBytes(12).toString('hex');
  const { prompt, answer, minWaitMs } = makePrompt(now);
  const exp = now + CHALLENGE_TTL_MS;
  const payload = {
    jti,
    plate: normPlate,
    ipHash,
    issuedAt: now,
    minWaitMs,
    exp,
    ansHash: hashAnswer(jti, answer),
    powPrefix: POW_PREFIX,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const token = `${payloadB64}.${signPayload(payloadB64)}`;

  return {
    ok: true,
    challenge: {
      token,
      prompt,
      minWaitMs,
      expiresInSec: Math.round(CHALLENGE_TTL_MS / 1000),
      powPrefix: POW_PREFIX,
    },
  };
}

export function verifyReveal({ token, plate, ipKey = 'unknown', answer, powNonce, now = Date.now() }) {
  const rawToken = String(token || '').trim();
  const dot = rawToken.indexOf('.');
  if (dot <= 0) {
    return { ok: false, status: 400, code: 'invalid_token', message: 'Invalid verification token.' };
  }
  const payloadB64 = rawToken.slice(0, dot);
  const givenSig = rawToken.slice(dot + 1);
  const expectedSig = signPayload(payloadB64);
  const aBuf = Buffer.from(givenSig, 'utf8');
  const bBuf = Buffer.from(expectedSig, 'utf8');
  if (aBuf.length !== bBuf.length || !crypto.timingSafeEqual(aBuf, bBuf)) {
    return { ok: false, status: 403, code: 'invalid_token', message: 'Verification signature mismatch.' };
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, status: 400, code: 'invalid_token', message: 'Malformed verification token.' };
  }

  if (!payload?.jti || !payload.issuedAt || !payload.exp) {
    return { ok: false, status: 400, code: 'invalid_token', message: 'Malformed verification payload.' };
  }
  if (now > payload.exp) {
    return { ok: false, status: 400, code: 'expired', message: 'Verification expired. Please request a fresh check.' };
  }
  if (usedJtis.has(payload.jti)) {
    return { ok: false, status: 403, code: 'replayed', message: 'Verification already used or invalidated. Request a new check.' };
  }

  const normPlate = String(plate || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
  if (!normPlate || normPlate !== payload.plate) {
    return { ok: false, status: 403, code: 'plate_mismatch', message: 'Verification does not match this bus plate.' };
  }

  const ipHash = hashIp(ipKey);
  if (ipHash !== payload.ipHash) {
    return { ok: false, status: 403, code: 'ip_mismatch', message: 'Verification session mismatch. Request a fresh check.' };
  }

  const quota = checkRevealQuota(ipHash, now);
  if (!quota.allowed) {
    return {
      ok: false,
      status: 429,
      code: quota.code,
      retryAfterSec: quota.retryAfterSec,
      message: 'Conductor lookup limit reached. Please use the Depot Helpline or try again later.',
    };
  }

  const requiredWait = Number(payload.minWaitMs ?? DEFAULT_MIN_WAIT_MS);
  const elapsed = now - payload.issuedAt;
  if (elapsed + 150 < requiredWait) {
    const retryAfterSec = Math.max(1, Math.ceil((requiredWait - elapsed) / 1000));
    return {
      ok: false,
      status: 429,
      code: 'too_fast',
      retryAfterSec,
      message: `Please wait ${retryAfterSec}s before revealing the number.`,
    };
  }

  const prefix = String(payload.powPrefix || POW_PREFIX);
  if (prefix) {
    const nonceStr = String(powNonce ?? '').trim();
    const digest = crypto.createHash('sha256').update(`${rawToken}:${nonceStr}`).digest('hex');
    if (!nonceStr || !digest.startsWith(prefix)) {
      usedJtis.set(payload.jti, payload.exp);
      return { ok: false, status: 403, code: 'bad_pow', message: 'Browser security check failed. Please request a new check.' };
    }
  }

  const cleanAns = String(answer ?? '').trim();
  if (!/^\d{1,3}$/.test(cleanAns)) {
    usedJtis.set(payload.jti, payload.exp);
    return { ok: false, status: 403, code: 'wrong_answer', message: 'Incorrect verification answer. Request a new check.' };
  }
  const givenAnsHash = hashAnswer(payload.jti, cleanAns);
  const ansA = Buffer.from(givenAnsHash, 'utf8');
  const ansB = Buffer.from(String(payload.ansHash || ''), 'utf8');
  if (ansA.length !== ansB.length || !crypto.timingSafeEqual(ansA, ansB)) {
    usedJtis.set(payload.jti, payload.exp);
    return { ok: false, status: 403, code: 'wrong_answer', message: 'Incorrect verification answer. Request a new check.' };
  }

  // Success: burn challenge single-use & record IP reveal quota
  usedJtis.set(payload.jti, payload.exp);
  const daily = pruneAndRead(revealHits, ipHash, REVEAL_DAILY_MS, now);
  daily.push(now);
  revealHits.set(ipHash, daily);

  return { ok: true };
}

export function resetGateForTest() {
  usedJtis.clear();
  challengeHits.clear();
  revealHits.clear();
}
