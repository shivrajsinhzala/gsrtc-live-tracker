import { WebSocket } from 'ws';
import fs from 'fs';
import { spawn } from 'child_process';

(async () => {
  const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const chrome = spawn(CHROME_PATH, [
    '--headless=new',
    '--remote-debugging-port=9334',
    '--no-first-run',
    '--no-default-browser-check',
    '--user-data-dir=/tmp/chrome-test-depot',
  ]);

  await new Promise(r => setTimeout(r, 1500));

  try {
    const listRes = await fetch('http://localhost:9334/json');
    const list = await listRes.json();
    const pageTarget = list.find(t => t.type === 'page') || list[0];
    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);

    let idSeq = 1;
    const send = (method, params = {}) => new Promise((resolve) => {
      const id = idSeq++;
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

    await new Promise(r => ws.on('open', r));
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });

    // Grant geolocation permissions
    try {
      await send('Browser.grantPermissions', {
        origin: 'https://tracker.shivrajsinh.in',
        permissions: ['geolocation'],
      });
    } catch {}

    // Set location to Morbi
    await send('Emulation.setGeolocationOverride', { latitude: 22.8173, longitude: 70.837, accuracy: 15 });

    await send('Page.navigate', { url: 'https://tracker.shivrajsinh.in#nearby' });
    await new Promise(r => setTimeout(r, 2500));

    // Dismiss permission sheet if present and click locate
    await send('Runtime.evaluate', {
      expression: `
        document.querySelector('.tabbar button[data-screen="nearby"]')?.click();
        const allowBtn = document.querySelector('#sheet button.btn') || Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes('Allow') || b.textContent?.includes('Not now'));
        if (allowBtn) allowBtn.click();
        document.querySelector('#locate')?.click();
      `
    });
    await new Promise(r => setTimeout(r, 3000));

    // Click the first station's departures button [data-act="board"]
    await send('Runtime.evaluate', {
      expression: `
        document.querySelector('.tile-station button[data-act="board"]')?.click();
      `
    });
    await new Promise(r => setTimeout(r, 3000));

    const sheetState = await send('Runtime.evaluate', {
      expression: `
        (() => {
          const title = document.querySelector('#sheet-title')?.textContent;
          const tiles = Array.from(document.querySelectorAll('.tile-depot-bus')).map(t => t.textContent?.trim());
          const empty = document.querySelector('#sheet-body .empty')?.textContent?.trim();
          return { title, tilesCount: tiles.length, topTiles: tiles.slice(0, 3), empty };
        })()
      `
    });

    console.log('Depot Sheet State:', JSON.stringify(sheetState?.result?.value, null, 2));

    const ss = await send('Page.captureScreenshot', { format: 'png' });
    const ssPath = '/Users/shivrajsinh/.gemini/antigravity/brain/9aef0883-e590-4a77-9560-3fa87cb3040c/morbi-depot-departures-test.png';
    fs.writeFileSync(ssPath, Buffer.from(ss.data, 'base64'));
    console.log('Saved screenshot to:', ssPath);

    ws.close();
  } finally {
    chrome.kill();
  }
})();
