import { WebSocket } from 'ws';
import fs from 'fs';
import { spawn } from 'child_process';

(async () => {
  const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const chrome = spawn(CHROME_PATH, [
    '--headless=new',
    '--remote-debugging-port=9336',
    '--no-first-run',
    '--no-default-browser-check',
    '--user-data-dir=/tmp/chrome-audit-both-themes',
  ]);

  await new Promise(r => setTimeout(r, 1500));

  try {
    const listRes = await fetch('http://localhost:9336/json');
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

    await send('Emulation.setGeolocationOverride', { latitude: 22.8173, longitude: 70.837, accuracy: 15 });

    const captureTheme = async (themeName) => {
      await send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-color-scheme', value: themeName }],
      });
      await send('Page.navigate', { url: 'https://tracker.shivrajsinh.in#nearby' });
      await new Promise(r => setTimeout(r, 2000));

      await send('Runtime.evaluate', {
        expression: `
          localStorage.setItem('st_settings', JSON.stringify({ theme: '${themeName}', lang: 'en', text: 'normal' }));
          document.documentElement.dataset.theme = '${themeName}';
          document.documentElement.setAttribute('data-theme', '${themeName}');
          document.querySelector('.tabbar button[data-screen="nearby"]')?.click();
          const allowBtn = document.querySelector('#sheet button.btn') || Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes('Allow') || b.textContent?.includes('Not now'));
          if (allowBtn) allowBtn.click();
          document.querySelector('#locate')?.click();
        `
      });
      await new Promise(r => setTimeout(r, 3000));

      // 1. Stations view
      await send('Runtime.evaluate', {
        expression: `document.querySelector('#nearby-mode-stations')?.click();`
      });
      await new Promise(r => setTimeout(r, 1500));
      const ss1 = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(`/Users/shivrajsinh/.gemini/antigravity/brain/9aef0883-e590-4a77-9560-3fa87cb3040c/audit-stations-${themeName}.png`, Buffer.from(ss1.data, 'base64'));

      // 2. Departures sheet
      await send('Runtime.evaluate', {
        expression: `
          const boardBtn = document.querySelector('.tile-station button[data-act="board"]') || document.querySelector('.tile-station');
          if (boardBtn) boardBtn.click();
        `
      });
      await new Promise(r => setTimeout(r, 2500));
      const ss2 = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(`/Users/shivrajsinh/.gemini/antigravity/brain/9aef0883-e590-4a77-9560-3fa87cb3040c/audit-depot-${themeName}.png`, Buffer.from(ss2.data, 'base64'));

      // Close sheet
      await send('Runtime.evaluate', {
        expression: `
          document.querySelector('#sheet-close')?.click();
          document.querySelector('#sheet-backdrop')?.click();
        `
      });
      await new Promise(r => setTimeout(r, 800));

      // 3. Radar view
      await send('Runtime.evaluate', {
        expression: `document.querySelector('#nearby-mode-buses')?.click();`
      });
      await new Promise(r => setTimeout(r, 4000));
      const ss3 = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(`/Users/shivrajsinh/.gemini/antigravity/brain/9aef0883-e590-4a77-9560-3fa87cb3040c/audit-radar-${themeName}.png`, Buffer.from(ss3.data, 'base64'));
      console.log(`✓ Completed screenshots for ${themeName} mode`);
    };

    await captureTheme('dark');
    await captureTheme('light');

    ws.close();
  } finally {
    chrome.kill();
  }
})();
