import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as loopLag from '../server/loop-lag.mjs';

test('a synchronous stall is detected and counted', async () => {
  const seen = [];
  loopLag.start((ms) => seen.push(ms));
  await new Promise((r) => setTimeout(r, 300));
  const end = Date.now() + 1200;
  while (Date.now() < end) { /* hold the loop */ }
  await new Promise((r) => setTimeout(r, 600));
  const s = loopLag.stats();
  assert.ok(s.stalls >= 1, 'stall should be counted');
  assert.ok(s.worstStallMs >= 800, `worst stall ${s.worstStallMs}ms should reflect the 1.2s hold`);
  assert.ok(seen.length >= 1);
});
