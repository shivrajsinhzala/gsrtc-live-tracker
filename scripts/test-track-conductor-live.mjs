import { spawn } from 'node:child_process';
import fs from 'node:fs';

async function verifyConductorPill() {
  const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const port = 9345;
  const userDataDir = `/tmp/chrome_cond_${Date.now()}`;
  fs.mkdirSync(userDataDir, { recursive: true });

  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    'https://tracker.shivrajsinh.in/#track'
  ]);

  try {
    let wsUrl = '';
    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, 200));
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/list`);
        if (res.ok) {
          const list = await res.json();
          const p = list.find(t => t.type === 'page');
          if (p && p.webSocketDebuggerUrl) {
            wsUrl = p.webSocketDebuggerUrl;
            break;
          }
        }
      } catch {}
    }

    const ws = new globalThis.WebSocket(wsUrl);
    await new Promise((res, rej) => {
      ws.onopen = res;
      ws.onerror = rej;
    });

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
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 3,
      mobile: true,
    });

    await new Promise(r => setTimeout(r, 2000));

    // Track active bus
    await send('Runtime.evaluate', {
      expression: `
        (async () => {
          const input = document.querySelector('#plate');
          input.value = 'GJ-18-Z-5986';
          document.querySelector('#track-go')?.click();
          await new Promise(r => setTimeout(r, 2000));
        })()
      `,
      awaitPromise: true,
    });
    await new Promise(r => setTimeout(r, 2500));

    // Capture resting track state (conductor hidden from top)
    const ss1 = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync('/Users/shivrajsinh/.gemini/antigravity/brain/9aef0883-e590-4a77-9560-3fa87cb3040c/conductor-hidden-test.png', Buffer.from(ss1.data, 'base64'));

    // Check DOM before opening
    const beforeState = await send('Runtime.evaluate', {
      expression: `
        (() => ({
          hasTopConductor: Boolean(document.querySelector('.conductor-row')),
          hasConductorChip: Boolean(document.querySelector('.conductor-toggle-chip')),
          chips: Array.from(document.querySelectorAll('.chips button')).map(b => b.textContent.trim()),
        }))()
      `,
      returnByValue: true,
    });
    console.log('\n=== BEFORE CLICKING CONDUCTOR PILL ===');
    console.log(JSON.stringify(beforeState?.result?.value, null, 2));

    // Click Conductor toggle chip
    await send('Runtime.evaluate', {
      expression: `
        document.querySelector('.conductor-toggle-chip')?.click();
      `
    });
    await new Promise(r => setTimeout(r, 500));

    // Capture expanded conductor card
    const ss2 = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync('/Users/shivrajsinh/.gemini/antigravity/brain/9aef0883-e590-4a77-9560-3fa87cb3040c/conductor-revealed-test.png', Buffer.from(ss2.data, 'base64'));

    const afterState = await send('Runtime.evaluate', {
      expression: `
        (() => ({
          hasConductorRow: Boolean(document.querySelector('.conductor-row')),
          conductorText: document.querySelector('.conductor-row')?.textContent?.replace(/\\s+/g, ' ')?.trim(),
        }))()
      `,
      returnByValue: true,
    });
    console.log('\n=== AFTER CLICKING CONDUCTOR PILL ===');
    console.log(JSON.stringify(afterState?.result?.value, null, 2));

    ws.close();
    chrome.kill();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  } catch (e) {
    console.error(e);
    chrome.kill();
  }
}

verifyConductorPill().catch(console.error);
