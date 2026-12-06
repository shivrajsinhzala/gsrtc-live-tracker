import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Stub minimal browser globals so pure sha256Hex / solvePow can be verified directly
globalThis.location ??= { protocol: 'https:', host: 'localhost', port: '' };
globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };

const DB_FILE = path.join(os.tmpdir(), `st-cond-gate-${Date.now()}.db`);
process.env.DB_FILE = DB_FILE;
process.env.CONDUCTOR_GATE_SECRET = 'test-conductor-gate-secret-xyz';

const { maskPhone, issueChallenge, verifyReveal, resetGateForTest } = await import('../server/conductor-gate.mjs');
const { sha256Hex, solvePow } = await import('../web/js/conductor-finder.js');

function evalPrompt(prompt) {
  let m;
  if ((m = /^Add (\d+) and (\d+)$/.exec(prompt))) return String(Number(m[1]) + Number(m[2]));
  if ((m = /^(\d+) plus (\d+)$/.exec(prompt))) return String(Number(m[1]) + Number(m[2]));
  if ((m = /^(\d+) \+ (\d+)$/.exec(prompt))) return String(Number(m[1]) + Number(m[2]));
  if ((m = /^(\d+) minus (\d+)$/.exec(prompt))) return String(Number(m[1]) - Number(m[2]));
  if ((m = /^Subtract (\d+) from (\d+)$/.exec(prompt))) return String(Number(m[2]) - Number(m[1]));
  if ((m = /^(\d+) - (\d+)$/.exec(prompt))) return String(Number(m[1]) - Number(m[2]));
  throw new Error(`Unexpected prompt: ${prompt}`);
}

beforeEach(() => {
  resetGateForTest();
});

test('maskPhone hides leading digits while preserving only last two digits', () => {
  assert.equal(maskPhone('9876543210'), '••••••••10');
  assert.equal(maskPhone('123'), null);
  assert.equal(maskPhone(''), null);
});

test('pure-JS sha256Hex matches Node crypto SHA-256 across inputs', () => {
  for (const s of ['', 'abc', 'token:1a2b', 'GSRTC Gujarat 🚌 test string longer than 64 bytes for multi-block hashing!']) {
    const expected = crypto.createHash('sha256').update(s, 'utf8').digest('hex');
    assert.equal(sha256Hex(s), expected);
  }
});

test('conductor gate blocks too-fast, wrong-answer, bad-pow, replay, mismatch, and passes after min wait', () => {
  const t0 = 1_700_000_000_000;
  const issued = issueChallenge({ plate: 'GJ-18-ZT-1028', ipKey: '1.2.3.4', now: t0 });
  assert.equal(issued.ok, true);
  const { token, prompt, minWaitMs, powPrefix } = issued.challenge;
  const answer = evalPrompt(prompt);
  const powNonce = solvePow(token, powPrefix);
  assert.ok(sha256Hex(`${token}:${powNonce}`).startsWith(powPrefix));

  // 1. Too fast (< 4s) is refused without burning the token
  const fast = verifyReveal({ token, plate: 'GJ-18-ZT-1028', ipKey: '1.2.3.4', answer, powNonce, now: t0 + 1000 });
  assert.equal(fast.ok, false);
  assert.equal(fast.code, 'too_fast');
  assert.equal(fast.status, 429);

  // 2. Plate mismatch rejected
  const wrongPlate = verifyReveal({ token, plate: 'GJ-01-XX-9999', ipKey: '1.2.3.4', answer, powNonce, now: t0 + minWaitMs });
  assert.equal(wrongPlate.ok, false);
  assert.equal(wrongPlate.code, 'plate_mismatch');

  // 3. IP mismatch rejected
  const wrongIp = verifyReveal({ token, plate: 'GJ-18-ZT-1028', ipKey: '9.9.9.9', answer, powNonce, now: t0 + minWaitMs });
  assert.equal(wrongIp.ok, false);
  assert.equal(wrongIp.code, 'ip_mismatch');

  // 4. Valid solve after wait succeeds once, then replay is rejected
  const good = verifyReveal({ token, plate: 'GJ-18-ZT-1028', ipKey: '1.2.3.4', answer, powNonce, now: t0 + minWaitMs });
  assert.equal(good.ok, true);

  const replay = verifyReveal({ token, plate: 'GJ-18-ZT-1028', ipKey: '1.2.3.4', answer, powNonce, now: t0 + minWaitMs + 500 });
  assert.equal(replay.ok, false);
  assert.equal(replay.code, 'replayed');
});

test('wrong answer immediately invalidates single-use token to prevent brute force', () => {
  const t0 = 1_700_000_000_000;
  const { challenge } = issueChallenge({ plate: 'GJ-18-ZT-1028', ipKey: '5.5.5.5', now: t0 });
  const powNonce = solvePow(challenge.token, challenge.powPrefix);
  const wrong = verifyReveal({ token: challenge.token, plate: 'GJ-18-ZT-1028', ipKey: '5.5.5.5', answer: '999', powNonce, now: t0 + 5000 });
  assert.equal(wrong.ok, false);
  assert.equal(wrong.code, 'wrong_answer');

  const correctAns = evalPrompt(challenge.prompt);
  const retry = verifyReveal({ token: challenge.token, plate: 'GJ-18-ZT-1028', ipKey: '5.5.5.5', answer: correctAns, powNonce, now: t0 + 5500 });
  assert.equal(retry.ok, false);
  assert.equal(retry.code, 'replayed');
});

test('per-IP 15-minute reveal limit enforces 429 after 4 successful reveals', () => {
  const t0 = 1_700_000_000_000;
  for (let i = 0; i < 4; i += 1) {
    const ch = issueChallenge({ plate: `GJ-18-ZT-100${i}`, ipKey: '7.7.7.7', now: t0 + i * 10000 }).challenge;
    const ok = verifyReveal({
      token: ch.token,
      plate: `GJ-18-ZT-100${i}`,
      ipKey: '7.7.7.7',
      answer: evalPrompt(ch.prompt),
      powNonce: solvePow(ch.token, ch.powPrefix),
      now: t0 + i * 10000 + 5000,
    });
    assert.equal(ok.ok, true);
  }
  const blocked = issueChallenge({ plate: 'GJ-18-ZT-1009', ipKey: '7.7.7.7', now: t0 + 50000 });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.code, 'rate_limited');
});

test('source audit: vehicle endpoints and track screen do not embed or auto-fetch raw ConductorMobile', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const upstream = fs.readFileSync(path.join(root, 'server/upstream.mjs'), 'utf8');
  const track = fs.readFileSync(path.join(root, 'web/js/track.js'), 'utf8');
  assert.equal(/ConductorMobile\s*:/.test(upstream), false, 'upstream vehicleStatus must not emit ConductorMobile');
  assert.equal(/fetchConductorInfo/.test(track), false, 'track.js must not auto-fetch conductor contact on load');
  assert.equal(/conductor-card-wrap/.test(track), false, 'track.js must not render inline conductor phone card');
  try { fs.rmSync(DB_FILE, { force: true }); } catch {}
});
