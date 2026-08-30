import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LANDING_DIR = path.join(ROOT, 'landing');
const OUT_DIR = '/Users/shivrajsinh/.gemini/antigravity/brain/b59c904f-1e43-45ba-8a9b-f2f48a51e17e/screenshots';
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

fs.mkdirSync(OUT_DIR, { recursive: true });

// 1. Simple static HTTP server
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const server = http.createServer((req, res) => {
  let file = req.url.split('?')[0];
  if (file === '/' || file === '') file = '/index.html';
  const filePath = path.join(LANDING_DIR, file);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'text/plain' });
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
  }
});

await new Promise((resolve) => server.listen(8999, '127.0.0.1', resolve));
console.log('Local landing server on http://127.0.0.1:8999');

async function createBrowserSession(port = 9388) {
  const userDataDir = `/tmp/chrome_landing_${Date.now()}`;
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
    throw new Error('Could not connect to Chrome');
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

  return {
    async navigate(url) {
      await send('Page.navigate', { url });
      await new Promise((r) => setTimeout(r, 600));
    },
    async setViewport(width, height) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 2,
        mobile: width < 600,
      });
    },
    async evalInPage(fn) {
      const expression = `(${fn.toString()})()`;
      return await send('Runtime.evaluate', { expression, awaitPromise: true });
    },
    async screenshot(name, captureBeyondViewport = false) {
      const res = await send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport,
      });
      const buffer = Buffer.from(res.data, 'base64');
      const outPath = path.join(OUT_DIR, name);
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

try {
  const session = await createBrowserSession();

  // Helper to scroll full page so all lazy elements trigger
  async function scrollAndTrigger(session) {
    await session.evalInPage(async () => {
      const scrollHeight = document.body.scrollHeight;
      for (let y = 0; y < scrollHeight; y += 400) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 40));
      }
      window.scrollTo(0, 0);
      document.querySelectorAll('.reveal').forEach((el) => el.classList.add('in'));
      const imgs = Array.from(document.querySelectorAll('img'));
      await Promise.all(imgs.map(async (img) => {
        try {
          if (!img.complete) await new Promise((r) => { img.onload = r; img.onerror = r; });
          if (img.decode) await img.decode();
        } catch {}
      }));
    });
    await new Promise((r) => setTimeout(r, 500));
  }

  // Desktop 1440px - Full page dark
  await session.setViewport(1440, 900);
  await session.navigate('http://127.0.0.1:8999');
  await session.evalInPage(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await scrollAndTrigger(session);
  await session.screenshot('landing_desktop_dark_full.png', true);

  // Desktop 1440px - Full page light
  await session.evalInPage(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await scrollAndTrigger(session);
  await session.screenshot('landing_desktop_light_full.png', true);

  // Mobile 390px - Full page dark
  await session.setViewport(390, 844);
  await session.navigate('http://127.0.0.1:8999');
  await session.evalInPage(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await scrollAndTrigger(session);
  await session.screenshot('landing_mobile_dark_full.png', true);

  // Mobile 390px - Above fold dark
  await session.evalInPage(() => {
    window.scrollTo(0, 0);
  });
  await new Promise((r) => setTimeout(r, 200));
  await session.screenshot('landing_mobile_dark_above_fold.png', false);

  await session.close();
} finally {
  server.close();
}

