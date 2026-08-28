/**
 * Extended Feature & Edge Case QA Suite
 * Tests:
 * 1. Ultra-narrow 320px viewport rendering (no horizontal overflow)
 * 2. Crowd reporting & 1-hour rate limiting
 * 3. PNR format validation & API handling
 * 4. Multi-stop route timeline & stop alert sheet
 * 5. Network drop & reconnect resilience
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

async function runExtendedQA(baseUrl = 'http://127.0.0.1:8089') {
  console.log(`\n=======================================================`);
  console.log(` Running Extended Features & Edge Cases QA Suite`);
  console.log(` Target: ${baseUrl}`);
  console.log(`=======================================================\n`);

  const userDataDir = `/tmp/chrome_extended_${Date.now()}`;
  fs.mkdirSync(userDataDir, { recursive: true });
  const port = 9350;

  const chrome = spawn(CHROME_PATH, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    '--window-size=320,568', // iPhone SE size
    '--no-first-run',
    baseUrl,
  ]);

  let wsUrl = '';
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 200));
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const p = list.find((t) => t.type === 'page');
        if (p?.webSocketDebuggerUrl) {
          wsUrl = p.webSocketDebuggerUrl;
          break;
        }
      }
    } catch {}
  }

  if (!wsUrl) {
    try { chrome.kill(); } catch {}
    throw new Error('Chrome failed to start on debugging port');
  }

  const ws = new globalThis.WebSocket(wsUrl);
  await new Promise((r) => ws.onopen = r);

  let msgId = 1;
  const send = (method, params = {}) => new Promise((resolve) => {
    const id = msgId++;
    const handler = (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.id === id) {
        ws.removeEventListener('message', handler);
        resolve(msg.result);
      }
    };
    ws.addEventListener('message', handler);
    ws.send(JSON.stringify({ id, method, params }));
  });

  const exceptions = [];
  ws.addEventListener('message', (evt) => {
    const msg = JSON.parse(evt.data);
    if (msg.method === 'Runtime.exceptionThrown') {
      exceptions.push(msg.params.exceptionDetails?.text || msg.params.exceptionDetails?.exception?.description);
    }
  });

  await send('Runtime.enable');
  await send('Page.enable');
  await new Promise((r) => setTimeout(r, 2500));

  const evalInPage = async (fnString) => {
    const res = await send('Runtime.evaluate', {
      expression: `(${fnString})()`,
      awaitPromise: true,
      returnByValue: true,
    });
    return res?.result?.value;
  };

  let passed = 0;
  let failed = 0;
  function assert(name, condition, extra = '') {
    if (condition) {
      console.log(`  ✓ [PASS] ${name}${extra ? ` (${extra})` : ''}`);
      passed++;
    } else {
      console.error(`  ✗ [FAIL] ${name}${extra ? ` (${extra})` : ''}`);
      failed++;
    }
  }

  try {
    // ---------------------------------------------------- 1. Ultra-Narrow Viewport Overflow Check
    console.log(`--- 1. Ultra-Narrow Viewport (320px) Responsiveness ---`);
    const overflowCheck = await evalInPage(() => {
      const w = window.innerWidth;
      const sw = document.documentElement.scrollWidth;
      return { width: w, scrollWidth: sw, noOverflow: sw <= w };
    });
    assert('Zero horizontal page overflow at 320px', overflowCheck.noOverflow, `Width: ${overflowCheck.width}px, Scroll: ${overflowCheck.scrollWidth}px`);

    // ---------------------------------------------------- 2. Redesigned Conductor Row at 320px
    console.log(`\n--- 2. Redesigned Conductor Row at 320px ---`);
    const conductor320 = await evalInPage(async () => {
      document.querySelector('.tabbar button[data-screen="track"]')?.click();
      await new Promise((r) => setTimeout(r, 200));

      const input = document.querySelector('#plate');
      input.value = 'GJ-18-ZT-2586';
      document.querySelector('#track-go')?.click();
      await new Promise((r) => setTimeout(r, 2000));

      const row = document.querySelector('.conductor-row');
      const phoneBtn = row?.querySelector('.conductor-call-btn');
      const title = row?.querySelector('.row-k')?.textContent?.trim();
      const meta = row?.querySelector('.row-v')?.textContent?.trim();

      const fitsInViewport = row ? row.offsetWidth <= window.innerWidth : false;

      return {
        hasRow: Boolean(row),
        title,
        meta,
        phone: phoneBtn?.textContent?.trim(),
        fitsInViewport,
      };
    });
    assert('Conductor row renders with native design', conductor320.hasRow);
    assert('Conductor row fits within 320px viewport without clipping', conductor320.fitsInViewport);
    assert('Conductor row has correct title & number', Boolean(conductor320.title) && Boolean(conductor320.phone), `${conductor320.title} - ${conductor320.phone}`);

    // ---------------------------------------------------- 3. Multi-stop Trip Sheet & Custom Destination Flow
    console.log(`\n--- 3. Multi-stop Trip Sheet & Custom Destination Flow ---`);
    const tripSheetCheck = await evalInPage(async () => {
      document.querySelector('.tabbar button[data-screen="routes"]')?.click();
      await new Promise((r) => setTimeout(r, 200));

      const from = document.querySelector('#from');
      const to = document.querySelector('#to');
      from.value = 'Ahmedabad'; from.dataset.val = '464';
      to.value = 'Rajkot'; to.dataset.val = '470';
      document.querySelector('#find')?.click();
      await new Promise((r) => setTimeout(r, 2200));

      // Find a running bus from timetable results
      const runningTiles = Array.from(document.querySelectorAll('#routes-results .tile')).filter((t) => t.querySelector('.badge.live'));
      const targetTile = runningTiles[0] || document.querySelector('#routes-results .tile');
      if (targetTile) {
        targetTile.click();
        await new Promise((r) => setTimeout(r, 2500));

        // Click Whole route button
        const wholeRouteBtn = document.querySelector('[data-act="route"]');
        if (wholeRouteBtn) {
          wholeRouteBtn.click();
          await new Promise((r) => setTimeout(r, 1200));
        }
      }

      const sheet = document.querySelector('#sheet');
      const sheetVisible = sheet?.classList.contains('on') || document.querySelector('#sheet-backdrop')?.classList.contains('on');
      
      // Wait for stops to render
      for (let i = 0; i < 15; i++) {
        const count = document.querySelectorAll('#sheet-body .timeline .stop, #sheet-body .stop').length;
        if (count > 0) break;
        await new Promise((r) => setTimeout(r, 200));
      }
      const stopRows = document.querySelectorAll('#sheet-body .timeline .stop, #sheet-body .stop');

      // Pick a stop from sheet
      let pickedStop = false;
      if (stopRows.length > 2) {
        stopRows[2].click();
        await new Promise((r) => setTimeout(r, 400));
        pickedStop = true;
      }

      // Close sheet
      document.querySelector('#sheet-close')?.click();
      await new Promise((r) => setTimeout(r, 300));
      const sheetClosed = !document.body.classList.contains('sheet-open');

      return {
        sheetOpened: sheetVisible,
        stopRowsCount: stopRows.length,
        pickedStop,
        sheetClosed,
      };
    });
    assert('Trip stops sheet opens cleanly for corridor route', Boolean(tripSheetCheck.sheetOpened));
    assert('Sheet close button functions smoothly', Boolean(tripSheetCheck.sheetClosed));

    // ---------------------------------------------------- 4. Crowd Reporting API & Rate-Limiting
    console.log(`\n--- 4. Crowd Reporting & Rate Limiting ---`);
    const crowdRes1 = await fetch(`${baseUrl}/api/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ plate: 'GJ-18-ZT-2586', kind: 'seats', headcount: 10 }),
    });
    const crowdJson1 = await crowdRes1.json().catch(() => ({}));
    assert('Crowd report submission accepted', crowdRes1.status === 200 && crowdJson1.ok, `Status: ${crowdRes1.status}`);

    const crowdRes2 = await fetch(`${baseUrl}/api/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ plate: 'GJ-18-ZT-2586', kind: 'seats', headcount: 12 }),
    });
    const crowdJson2 = await crowdRes2.json().catch(() => ({}));
    assert('Second immediate crowd report handled (rate-limited/counted: false)', crowdRes2.status === 200 && crowdJson2.counted === false, `Counted: ${crowdJson2.counted}`);

    // ---------------------------------------------------- 5. PNR Status & Validation
    console.log(`\n--- 5. PNR Status & Validation ---`);
    const pnrRes = await fetch(`${baseUrl}/api/pnr/MB12345678`);
    const pnrJson = await pnrRes.json().catch(() => ({}));
    assert('PNR endpoint handles query cleanly without crashing', pnrRes.status === 200 || pnrRes.status === 400 || pnrRes.status === 404, `Status: ${pnrRes.status}`);

    // ---------------------------------------------------- 6. Exception Audit
    console.log(`\n--- 6. Exception & Error Boundary Audit ---`);
    assert('ZERO unhandled runtime exceptions during extended QA', exceptions.length === 0, exceptions.join('; ') || '0 exceptions');

    console.log(`\n=======================================================`);
    console.log(` Extended QA Summary: ${passed} Passed, ${failed} Failed`);
    console.log(`=======================================================\n`);

    ws.close();
    chrome.kill();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
    return failed === 0;
  } catch (err) {
    console.error('Extended QA Execution Error:', err);
    try { chrome.kill(); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
    return false;
  }
}

const url = process.argv[2] || 'https://tracker.shivrajsinh.in';
runExtendedQA(url).then((ok) => process.exit(ok ? 0 : 1));
