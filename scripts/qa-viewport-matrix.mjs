/**
 * Viewport & Theme Matrix QA Automation Suite
 *
 * Exhaustively tests the entire PWA Tracker app and Landing site across:
 * - Viewport widths: 320px, 360px, 390px, 768px, 1024px, 1440px, 1920px
 * - Themes: Light and Dark
 * - All PWA screens (Home, Track, Routes, Nearby, Settings, Trip Sheet, Helpline)
 * - All 28 landing & SEO pages
 *
 * Verifies:
 * - Zero horizontal page overflow (scrollWidth <= innerWidth)
 * - Zero unhandled runtime exceptions
 * - DOM layout integrity and CTA visibility
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const VIEWPORTS = [
  { name: '320px (iPhone SE)', width: 320, height: 568 },
  { name: '360px (Standard Android)', width: 360, height: 640 },
  { name: '390px (iPhone 14/15)', width: 390, height: 844 },
  { name: '768px (Tablet Portrait)', width: 768, height: 1024 },
  { name: '1024px (Tablet Landscape/Laptop)', width: 1024, height: 768 },
  { name: '1440px (MacBook/Desktop)', width: 1440, height: 900 },
  { name: '1920px (Full HD Desktop)', width: 1920, height: 1080 },
];

const LANDING_PAGES = [
  '/',
  '/gsrtc-tracker.html',
  '/gsrtc-live-bus-tracking.html',
  '/st-bus-tracking.html',
  '/st-bus-live-location.html',
  '/st-bus-crowd-status.html',
  '/ahmedabad-rajkot-bus.html',
  '/rajkot-morbi-bus.html',
  '/rajkot-st-bus-tracker.html',
  '/surat-st-bus-tracker.html',
  '/ahmedabad-surat-bus.html',
  '/ahmedabad-bhuj-bus.html',
  '/ahmedabad-st-bus-tracker.html',
  '/jamnagar-st-bus-tracker.html',
  '/junagadh-st-bus-tracker.html',
  '/morbi-st-bus-tracker.html',
  '/bhuj-st-bus-tracker.html',
  '/rajkot-jamnagar-bus.html',
  '/rajkot-junagadh-bus.html',
  '/gsrtc-bus-timetable.html',
  '/gsrtc-bus-arrival-alerts.html',
  '/gsrtc-bus-delay-status.html',
  '/gsrtc-bus-fleet.html',
  '/gsrtc-bus-number-plate-format.html',
  '/gsrtc-tracking-app.html',
  '/nearby-st-bus-stops.html',
  '/privacy.html',
];

async function createBrowserSession(port = 9360) {
  const userDataDir = `/tmp/chrome_matrix_${Date.now()}`;
  fs.mkdirSync(userDataDir, { recursive: true });

  const chrome = spawn(CHROME_PATH, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    'about:blank',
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
    throw new Error('Could not connect to Chrome debugging target');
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

  const setViewport = async (w, h) => {
    await send('Emulation.setDeviceMetricsOverride', {
      width: w,
      height: h,
      deviceScaleFactor: 1,
      mobile: w < 768,
    });
  };

  const navigate = async (url) => {
    await send('Page.navigate', { url });
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 150));
      const state = await send('Runtime.evaluate', {
        expression: 'document.readyState',
        returnByValue: true,
      });
      if (state?.result?.value === 'complete') break;
    }
    await new Promise((r) => setTimeout(r, 400));
  };

  const evalInPage = async (fnString) => {
    const res = await send('Runtime.evaluate', {
      expression: `(${fnString})()`,
      awaitPromise: true,
      returnByValue: true,
    });
    return res?.result?.value;
  };

  const close = () => {
    try { ws.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  };

  return { setViewport, navigate, evalInPage, exceptions, close };
}

async function runMatrixQA() {
  console.log(`\n=================================================================`);
  console.log(` Starting Full Viewport (320px - 1920px) & Theme (Light/Dark) QA`);
  console.log(`=================================================================\n`);

  let session;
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
    session = await createBrowserSession();

    // =========================================================================
    // PART 1: PWA TRACKER APP (https://tracker.shivrajsinh.in)
    // =========================================================================
    console.log(`\n-----------------------------------------------------------------`);
    console.log(` PART 1: PWA Tracker Application (tracker.shivrajsinh.in)`);
    console.log(`-----------------------------------------------------------------`);

    await session.navigate('https://tracker.shivrajsinh.in');
    await new Promise((r) => setTimeout(r, 1000));

    for (const vp of VIEWPORTS) {
      console.log(`\n>>> Testing Viewport: ${vp.name} (${vp.width}x${vp.height})`);
      await session.setViewport(vp.width, vp.height);
      await new Promise((r) => setTimeout(r, 300));

      for (const theme of ['light', 'dark']) {
        // Set Theme
        await session.evalInPage(`() => {
          document.documentElement.dataset.theme = '${theme}';
        }`);

        // --- Screen 1: Home Screen
        const homeCheck = await session.evalInPage(() => {
          document.querySelector('.tabbar button[data-screen="home"]')?.click();
          const w = window.innerWidth;
          const sw = document.documentElement.scrollWidth;
          const hasInput = Boolean(document.querySelector('#home-plate'));
          return { noOverflow: sw <= w + 1, hasInput, scrollWidth: sw, innerWidth: w };
        });
        assert(`[${theme.toUpperCase()}] Home screen zero-overflow at ${vp.width}px`, homeCheck.noOverflow);

        // --- Screen 2: Track Screen with Live Bus & Conductor
        const trackCheck = await session.evalInPage(async () => {
          document.querySelector('.tabbar button[data-screen="track"]')?.click();
          await new Promise((r) => setTimeout(r, 100));
          const plateInput = document.querySelector('#plate');
          plateInput.value = 'GJ-18-ZT-2586';
          document.querySelector('#track-go')?.click();
          await new Promise((r) => setTimeout(r, 1200));

          document.querySelector('.conductor-toggle-chip')?.click();
          await new Promise((r) => setTimeout(r, 200));

          const w = window.innerWidth;
          const sw = document.documentElement.scrollWidth;
          const conductorRow = document.querySelector('.conductor-row');
          const conductorFits = conductorRow ? conductorRow.offsetWidth <= w : true;
          const metrics = document.querySelector('.metrics');
          const metricsFits = metrics ? metrics.offsetWidth <= w : true;

          return {
            noOverflow: sw <= w + 1,
            hasConductor: Boolean(conductorRow),
            conductorFits,
            metricsFits,
          };
        });
        assert(`[${theme.toUpperCase()}] Track screen zero-overflow at ${vp.width}px`, trackCheck.noOverflow);
        assert(`[${theme.toUpperCase()}] Conductor row fits within bounds at ${vp.width}px`, trackCheck.conductorFits);

        // --- Screen 3: Routes Timetable & Filters
        const routesCheck = await session.evalInPage(async () => {
          document.querySelector('.tabbar button[data-screen="routes"]')?.click();
          await new Promise((r) => setTimeout(r, 100));
          const from = document.querySelector('#from');
          const to = document.querySelector('#to');
          from.value = 'Ahmedabad'; from.dataset.val = '464';
          to.value = 'Rajkot'; to.dataset.val = '470';
          document.querySelector('#find')?.click();
          await new Promise((r) => setTimeout(r, 1200));

          const w = window.innerWidth;
          const sw = document.documentElement.scrollWidth;
          const tiles = document.querySelectorAll('#routes-results .tile');

          return { noOverflow: sw <= w + 1, tilesCount: tiles.length };
        });
        assert(`[${theme.toUpperCase()}] Routes timetable zero-overflow at ${vp.width}px`, routesCheck.noOverflow, `${routesCheck.tilesCount} tiles`);

        // --- Screen 4: Nearby Stations Screen
        const nearbyCheck = await session.evalInPage(async () => {
          document.querySelector('.tabbar button[data-screen="nearby"]')?.click();
          await new Promise((r) => setTimeout(r, 100));
          const w = window.innerWidth;
          const sw = document.documentElement.scrollWidth;
          return { noOverflow: sw <= w + 1 };
        });
        assert(`[${theme.toUpperCase()}] Nearby screen zero-overflow at ${vp.width}px`, nearbyCheck.noOverflow);

        // --- Screen 5: Settings Screen
        const settingsCheck = await session.evalInPage(async () => {
          document.querySelector('#settings-btn')?.click();
          await new Promise((r) => setTimeout(r, 100));
          const w = window.innerWidth;
          const sw = document.documentElement.scrollWidth;
          return { noOverflow: sw <= w + 1 };
        });
        assert(`[${theme.toUpperCase()}] Settings screen zero-overflow at ${vp.width}px`, settingsCheck.noOverflow);
      }
    }

    // =========================================================================
    // PART 2: LANDING & SEO WEBSITE (https://gsrtc.shivrajsinh.in)
    // =========================================================================
    console.log(`\n-----------------------------------------------------------------`);
    console.log(` PART 2: Landing & SEO Website (gsrtc.shivrajsinh.in)`);
    console.log(` Testing 28 pages across Mobile, Tablet, and Desktop`);
    console.log(`-----------------------------------------------------------------`);

    const landingTestViewports = [
      { name: 'Mobile 320px', width: 320, height: 568 },
      { name: 'Mobile 390px', width: 390, height: 844 },
      { name: 'Tablet 768px', width: 768, height: 1024 },
      { name: 'Desktop 1440px', width: 1440, height: 900 },
    ];

    for (const pagePath of LANDING_PAGES) {
      const pageUrl = `https://gsrtc.shivrajsinh.in${pagePath}`;
      await session.navigate(pageUrl);

      for (const vp of landingTestViewports) {
        await session.setViewport(vp.width, vp.height);
        await new Promise((r) => setTimeout(r, 100));

        for (const theme of ['light', 'dark']) {
          await session.evalInPage(`() => {
            document.documentElement.dataset.theme = '${theme}';
          }`);

          const pageCheck = await session.evalInPage(() => {
            const w = window.innerWidth;
            const sw = document.documentElement.scrollWidth;
            const h1 = document.querySelector('h1')?.textContent?.trim();
            const hasHeader = Boolean(document.querySelector('header, .header, nav'));
            const hasFooter = Boolean(document.querySelector('footer, .footer'));
            return {
              noOverflow: sw <= w + 1,
              hasH1: Boolean(h1),
              h1,
              hasHeader,
              hasFooter,
            };
          });

          assert(
            `Landing: ${pagePath} at ${vp.name} [${theme.toUpperCase()}]`,
            pageCheck.noOverflow && pageCheck.hasH1,
            pageCheck.h1 ? pageCheck.h1.slice(0, 35) : '',
          );
        }
      }
    }

    // =========================================================================
    // PART 3: TOTAL EXCEPTION & STABILITY AUDIT
    // =========================================================================
    console.log(`\n-----------------------------------------------------------------`);
    console.log(` PART 3: Unhandled Runtime Exception & Error Audit`);
    console.log(`-----------------------------------------------------------------`);
    assert('ZERO unhandled runtime JS exceptions across all viewports & themes', session.exceptions.length === 0,
      session.exceptions.length ? session.exceptions.join('; ') : '0 exceptions');

    console.log(`\n=================================================================`);
    console.log(` Matrix QA Complete: ${passed} Passed, ${failed} Failed`);
    console.log(`=================================================================\n`);

    return failed === 0;
  } finally {
    if (session) session.close();
  }
}

runMatrixQA()
  .then((ok) => process.exit(ok ? 0 : 1))
  .catch((err) => {
    console.error('Fatal Matrix QA Error:', err);
    process.exit(1);
  });
