import { WebSocket } from 'ws';
import fs from 'fs';
import { spawn } from 'child_process';

(async () => {
  const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const chrome = spawn(CHROME_PATH, [
    '--headless=new',
    '--remote-debugging-port=9335',
    '--no-first-run',
    '--no-default-browser-check',
    '--user-data-dir=/tmp/chrome-audit-ui',
  ]);

  await new Promise(r => setTimeout(r, 1500));

  try {
    const listRes = await fetch('http://localhost:9335/json');
    const list = await listRes.json();
    const pageTarget = list.find(t => t.type === 'page') || list[0];
    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);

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

    await new Promise(r => ws.on('open', r));
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 3,
      mobile: true,
    });

    try {
      await send('Browser.grantPermissions', {
        origin: 'https://tracker.shivrajsinh.in',
        permissions: ['geolocation'],
      });
    } catch {}

    // Morbi coordinates
    await send('Emulation.setGeolocationOverride', { latitude: 22.8173, longitude: 70.837, accuracy: 15 });

    // 1. Audit Stations View
    await send('Page.navigate', { url: 'https://tracker.shivrajsinh.in#nearby' });
    await new Promise(r => setTimeout(r, 2500));
    await send('Runtime.evaluate', {
      expression: `
        document.querySelector('.tabbar button[data-screen="nearby"]')?.click();
        const allowBtn = document.querySelector('#sheet button.btn') || Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes('Allow') || b.textContent?.includes('Not now'));
        if (allowBtn) allowBtn.click();
        document.querySelector('#locate')?.click();
      `
    });
    await new Promise(r => setTimeout(r, 3000));

    const ssStations = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync('/Users/shivrajsinh/.gemini/antigravity/brain/9aef0883-e590-4a77-9560-3fa87cb3040c/audit-stations.png', Buffer.from(ssStations.data, 'base64'));
    console.log('✓ Captured audit-stations.png');

    // 2. Audit Depot Departures Sheet
    await send('Runtime.evaluate', {
      expression: `document.querySelector('.tile-station button[data-act="board"]')?.click();`
    });
    await new Promise(r => setTimeout(r, 3000));
    const ssDepot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync('/Users/shivrajsinh/.gemini/antigravity/brain/9aef0883-e590-4a77-9560-3fa87cb3040c/audit-depot-departures.png', Buffer.from(ssDepot.data, 'base64'));
    console.log('✓ Captured audit-depot-departures.png');

    // Close sheet
    await send('Runtime.evaluate', {
      expression: `document.querySelector('#sheet-close')?.click();`
    });
    await new Promise(r => setTimeout(r, 800));

    // 3. Audit Live Radar View
    await send('Runtime.evaluate', {
      expression: `document.querySelector('#nearby-mode-buses')?.click();`
    });
    await new Promise(r => setTimeout(r, 4000));
    const ssRadar = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync('/Users/shivrajsinh/.gemini/antigravity/brain/9aef0883-e590-4a77-9560-3fa87cb3040c/audit-radar.png', Buffer.from(ssRadar.data, 'base64'));
    console.log('✓ Captured audit-radar.png');

    ws.close();
  } finally {
    chrome.kill();
  }
})();
