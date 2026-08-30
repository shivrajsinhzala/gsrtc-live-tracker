import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCREENS_DIR = path.join(ROOT, 'landing', 'screens');
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

fs.mkdirSync(SCREENS_DIR, { recursive: true });

async function createBrowserSession(port = 9399) {
  const userDataDir = `/tmp/chrome_screens_${Date.now()}`;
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

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve) => ws.onopen = resolve);

  let idCounter = 1;
  const pending = new Map();

  ws.onmessage = (event) => {
    const data = JSON.parse(event.data);
    if (data.id && pending.has(data.id)) {
      const { resolve, reject } = pending.get(data.id);
      pending.delete(data.id);
      if (data.error) reject(new Error(data.error.message));
      else resolve(data.result);
    }
  };

  const send = (method, params = {}) => {
    const id = idCounter++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  };

  await send('Page.enable');
  await send('DOM.enable');

  // Grant geolocation permission
  try {
    await send('Browser.grantPermissions', {
      permissions: ['geolocation'],
      origin: 'https://tracker.shivrajsinh.in'
    });
  } catch {}

  // Set geolocation near Rajkot Central Bus Station
  await send('Emulation.setGeolocationOverride', {
    latitude: 22.3039,
    longitude: 70.8022,
    accuracy: 10,
  });

  return {
    async navigate(url) {
      await send('Page.navigate', { url });
      await new Promise((r) => setTimeout(r, 1500));
    },
    async setViewport(width, height) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 2,
        mobile: true,
      });
    },
    async evalInPage(fn, ...args) {
      const expression = `(${fn.toString()})(${args.map((a) => JSON.stringify(a)).join(',')})`;
      return await send('Runtime.evaluate', { expression, awaitPromise: true });
    },
    async screenshot(name) {
      const res = await send('Page.captureScreenshot', {
        format: 'webp',
        quality: 92,
      });
      const buffer = Buffer.from(res.data, 'base64');
      const outPath = path.join(SCREENS_DIR, name);
      fs.writeFileSync(outPath, buffer);
      console.log(`Saved screenshot: ${name}`);
      return outPath;
    },
    async close() {
      try { ws.close(); } catch {}
      try { chrome.kill(); } catch {}
    }
  };
}

async function captureRealScreens() {
  const session = await createBrowserSession();
  try {
    await session.setViewport(390, 844);

    // 1. TRACK SCREEN (Light & Dark)
    console.log('Capturing Track screen...');
    await session.navigate('https://tracker.shivrajsinh.in/?plate=GJ-18-ZT-2586');
    await new Promise((r) => setTimeout(r, 3000));

    // Light Track
    await session.evalInPage(() => {
      document.documentElement.dataset.theme = 'light';
    });
    await new Promise((r) => setTimeout(r, 800));
    await session.screenshot('track-light.webp');

    // Dark Track
    await session.evalInPage(() => {
      document.documentElement.dataset.theme = 'dark';
    });
    await new Promise((r) => setTimeout(r, 800));
    await session.screenshot('track-dark.webp');

    // 2. ROUTES / TIMETABLE SCREEN (Light & Dark)
    console.log('Capturing Routes screen...');
    await session.navigate('https://tracker.shivrajsinh.in/?from=464&to=470&fromName=Ahmedabad&toName=Rajkot');
    await new Promise((r) => setTimeout(r, 3000));
    await session.evalInPage(() => {
      document.querySelector('.tabbar button[data-screen="routes"]')?.click();
    });
    await new Promise((r) => setTimeout(r, 2000));

    // Light Routes
    await session.evalInPage(() => {
      document.documentElement.dataset.theme = 'light';
    });
    await new Promise((r) => setTimeout(r, 800));
    await session.screenshot('routes-light.webp');

    // Dark Routes
    await session.evalInPage(() => {
      document.documentElement.dataset.theme = 'dark';
    });
    await new Promise((r) => setTimeout(r, 800));
    await session.screenshot('routes-dark.webp');

    // 3. NEARBY SCREEN (Light & Dark)
    console.log('Capturing Nearby screen...');
    await session.evalInPage(async () => {
      document.querySelectorAll('pwa-install, .sheet, .backdrop, #install-banner, [data-sheet], .toast').forEach((el) => el.remove());
      document.querySelector('.tabbar button[data-screen="nearby"]')?.click();
      await new Promise((r) => setTimeout(r, 500));
      document.querySelector('#locate')?.click();
    });
    await new Promise((r) => setTimeout(r, 3500));

    // Light Nearby
    await session.evalInPage(() => {
      document.documentElement.dataset.theme = 'light';
      document.querySelectorAll('pwa-install, .sheet, .backdrop, #install-banner, [data-sheet], .toast').forEach((el) => el.remove());
    });
    await new Promise((r) => setTimeout(r, 800));
    await session.screenshot('nearby-light.webp');

    // Dark Nearby
    await session.evalInPage(() => {
      document.documentElement.dataset.theme = 'dark';
      document.querySelectorAll('pwa-install, .sheet, .backdrop, #install-banner, [data-sheet], .toast').forEach((el) => el.remove());
    });
    await new Promise((r) => setTimeout(r, 800));
    await session.screenshot('nearby-dark.webp');

    console.log('\nAll real screenshots captured successfully!');
  } finally {
    await session.close();
  }
}

captureRealScreens().catch(console.error);
