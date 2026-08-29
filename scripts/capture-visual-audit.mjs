import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT_DIR = '/Users/shivrajsinh/.gemini/antigravity/brain/4ec39b45-fb49-40ad-ba7f-e5f0d9440eb5/screenshots';

fs.mkdirSync(OUT_DIR, { recursive: true });

async function createBrowserSession(port = 9370) {
  const userDataDir = `/tmp/chrome_visual_${Date.now()}`;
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

  await send('Runtime.enable');
  await send('Page.enable');

  const setViewport = async (w, h) => {
    await send('Emulation.setDeviceMetricsOverride', {
      width: w,
      height: h,
      deviceScaleFactor: 2, // Retina 2x for sharp screenshots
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
    await new Promise((r) => setTimeout(r, 600));
  };

  const evalInPage = async (fnString) => {
    const res = await send('Runtime.evaluate', {
      expression: `(${fnString})()`,
      awaitPromise: true,
      returnByValue: true,
    });
    return res?.result?.value;
  };

  const screenshot = async (filename, fullPage = false) => {
    const shot = await send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: fullPage,
    });
    const filePath = path.join(OUT_DIR, filename);
    fs.writeFileSync(filePath, Buffer.from(shot.data, 'base64'));
    console.log(`Saved screenshot: ${filename}`);
    return filePath;
  };

  const close = () => {
    try { ws.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  };

  return { setViewport, navigate, evalInPage, screenshot, close };
}

async function captureAll() {
  const session = await createBrowserSession();

  try {
    // -------------------------------------------------------------
    // 1. PWA TRACKER APP
    // -------------------------------------------------------------
    await session.navigate('https://tracker.shivrajsinh.in');
    await new Promise((r) => setTimeout(r, 1500));

    // A. Track Screen (Redesigned Conductor UI) at 320px (Light & Dark)
    await session.setViewport(320, 680);
    await session.evalInPage(async () => {
      document.documentElement.dataset.theme = 'light';
      document.querySelector('.tabbar button[data-screen="track"]')?.click();
      await new Promise((r) => setTimeout(r, 100));
      const plateInput = document.querySelector('#plate');
      plateInput.value = 'GJ-18-ZT-2586';
      document.querySelector('#track-go')?.click();
      await new Promise((r) => setTimeout(r, 1500));
    });
    await session.screenshot('track_320px_light.png');

    await session.evalInPage(async () => {
      document.documentElement.dataset.theme = 'dark';
      await new Promise((r) => setTimeout(r, 300));
    });
    await session.screenshot('track_320px_dark.png');

    // B. Track Screen at 390px (iPhone 14/15)
    await session.setViewport(390, 844);
    await session.evalInPage(async () => {
      document.documentElement.dataset.theme = 'light';
      await new Promise((r) => setTimeout(r, 300));
    });
    await session.screenshot('track_390px_light.png');

    await session.evalInPage(async () => {
      document.documentElement.dataset.theme = 'dark';
      await new Promise((r) => setTimeout(r, 300));
    });
    await session.screenshot('track_390px_dark.png');

    // C. Home Screen at 390px (Light & Dark)
    await session.evalInPage(async () => {
      document.documentElement.dataset.theme = 'light';
      document.querySelector('.tabbar button[data-screen="home"]')?.click();
      await new Promise((r) => setTimeout(r, 400));
    });
    await session.screenshot('home_390px_light.png');

    await session.evalInPage(async () => {
      document.documentElement.dataset.theme = 'dark';
      await new Promise((r) => setTimeout(r, 300));
    });
    await session.screenshot('home_390px_dark.png');

    // D. Routes Screen with Timetable Results at 390px (Light & Dark)
    await session.evalInPage(async () => {
      document.documentElement.dataset.theme = 'light';
      document.querySelector('.tabbar button[data-screen="routes"]')?.click();
      await new Promise((r) => setTimeout(r, 200));
      const from = document.querySelector('#from');
      const to = document.querySelector('#to');
      from.value = 'Ahmedabad'; from.dataset.val = '464';
      to.value = 'Rajkot'; to.dataset.val = '470';
      document.querySelector('#find')?.click();
      await new Promise((r) => setTimeout(r, 2000));
    });
    await session.screenshot('routes_390px_light.png');

    await session.evalInPage(async () => {
      document.documentElement.dataset.theme = 'dark';
      await new Promise((r) => setTimeout(r, 300));
    });
    await session.screenshot('routes_390px_dark.png');

    // E. Desktop Track & Routes at 1440px
    await session.setViewport(1440, 900);
    await session.evalInPage(async () => {
      document.documentElement.dataset.theme = 'light';
      document.querySelector('.tabbar button[data-screen="track"]')?.click();
      await new Promise((r) => setTimeout(r, 400));
    });
    await session.screenshot('track_desktop_1440px_light.png');

    // -------------------------------------------------------------
    // 2. LANDING SITE (https://gsrtc.shivrajsinh.in)
    // -------------------------------------------------------------
    await session.setViewport(390, 844);
    await session.navigate('https://gsrtc.shivrajsinh.in');
    await new Promise((r) => setTimeout(r, 1000));
    await session.screenshot('landing_home_390px_light.png');

    await session.evalInPage(async () => {
      document.documentElement.dataset.theme = 'dark';
      await new Promise((r) => setTimeout(r, 300));
    });
    await session.screenshot('landing_home_390px_dark.png');

    // Corridor page
    await session.navigate('https://gsrtc.shivrajsinh.in/ahmedabad-rajkot-bus.html');
    await new Promise((r) => setTimeout(r, 1000));
    await session.screenshot('landing_corridor_390px_light.png');

    // Desktop Landing
    await session.setViewport(1440, 900);
    await session.navigate('https://gsrtc.shivrajsinh.in');
    await new Promise((r) => setTimeout(r, 1000));
    await session.screenshot('landing_home_desktop_1440px.png');

    console.log('\nAll visual audit screenshots captured successfully!');
  } finally {
    session.close();
  }
}

captureAll().catch(console.error);
