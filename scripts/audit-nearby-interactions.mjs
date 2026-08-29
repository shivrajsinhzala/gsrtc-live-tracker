import { spawn } from 'node:child_process';
import fs from 'node:fs';

const MORBI = { lat: 22.8173, lng: 70.8370 };

async function auditNearbyInteractions() {
  const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const port = 9349;
  const userDataDir = `/tmp/chrome_audit_${Date.now()}`;
  fs.mkdirSync(userDataDir, { recursive: true });

  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    'https://tracker.shivrajsinh.in/#nearby'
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

    const consoleLogs = [];
    const jsExceptions = [];
    ws.addEventListener('message', (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.method === 'Runtime.consoleAPICalled') {
        const args = (msg.params.args || []).map(a => a.value || a.description).join(' ');
        consoleLogs.push(`[${msg.params.type}] ${args}`);
        if (msg.params.type === 'error') jsExceptions.push(`Console.error: ${args}`);
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        const desc = msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text;
        jsExceptions.push(`Exception: ${desc}`);
      }
    });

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

    await send('Emulation.setGeolocationOverride', {
      latitude: MORBI.lat,
      longitude: MORBI.lng,
      accuracy: 15,
    });

    await new Promise(r => setTimeout(r, 2000));

    // 1. Go to Nearby & switch to Live Radar
    await send('Runtime.evaluate', {
      expression: `
        document.querySelector('.tabbar button[data-screen="nearby"]')?.click();
        document.querySelector('#locate')?.click();
      `
    });
    await new Promise(r => setTimeout(r, 3000));

    await send('Runtime.evaluate', {
      expression: `
        document.querySelector('#nearby-mode-buses')?.click();
      `
    });
    await new Promise(r => setTimeout(r, 3000));

    // Interaction 1: Click on the first bus card to see if it pans and selects the marker
    const cardClickResult = await send('Runtime.evaluate', {
      expression: `
        (() => {
          const firstCard = document.querySelector('.radar-bus-card');
          const plate = firstCard?.dataset.plate;
          firstCard?.click();
          return {
            clickedPlate: plate,
            cardHasActiveClass: firstCard?.classList.contains('active'),
          };
        })()
      `,
      returnByValue: true,
    });
    console.log('\n--- INTERACTION 1: Click Bus Card ---');
    console.log(cardClickResult?.result?.value);
    await new Promise(r => setTimeout(r, 800));

    const ssCardClick = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync('/Users/shivrajsinh/.gemini/antigravity/brain/9aef0883-e590-4a77-9560-3fa87cb3040c/audit-card-click.png', Buffer.from(ssCardClick.data, 'base64'));

    // Interaction 2: Click on a marker on the map to see if it selects and opens popup
    const markerClickResult = await send('Runtime.evaluate', {
      expression: `
        (() => {
          const markers = Array.from(document.querySelectorAll('.radar-pill-marker'));
          if (markers.length > 1) {
            markers[1].click();
            return {
              clickedMarkerPlate: markers[1].dataset.plate,
              markerHasSelected: markers[1].classList.contains('selected'),
            };
          }
          return { noMarkers: true };
        })()
      `,
      returnByValue: true,
    });
    console.log('\n--- INTERACTION 2: Click Map Marker ---');
    console.log(markerClickResult?.result?.value);
    await new Promise(r => setTimeout(r, 800));

    const ssMarkerClick = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync('/Users/shivrajsinh/.gemini/antigravity/brain/9aef0883-e590-4a77-9560-3fa87cb3040c/audit-marker-click.png', Buffer.from(ssMarkerClick.data, 'base64'));

    // Interaction 3: Click recenter FAB
    const fabRecenterResult = await send('Runtime.evaluate', {
      expression: `
        (() => {
          const fab = document.querySelector('[data-act="recentre-radar"]');
          fab?.click();
          return { fabPresent: Boolean(fab) };
        })()
      `,
      returnByValue: true,
    });
    console.log('\n--- INTERACTION 3: Recenter FAB ---');
    console.log(fabRecenterResult?.result?.value);

    // Interaction 4: Click refresh FAB
    const fabRefreshResult = await send('Runtime.evaluate', {
      expression: `
        (() => {
          const fab = document.querySelector('[data-act="refresh-radar"]');
          fab?.click();
          return { refreshFabPresent: Boolean(fab) };
        })()
      `,
      returnByValue: true,
    });
    console.log('\n--- INTERACTION 4: Refresh FAB ---');
    console.log(fabRefreshResult?.result?.value);
    await new Promise(r => setTimeout(r, 2500));

    // Interaction 5: Click "Track Live" button on a card
    const trackClickResult = await send('Runtime.evaluate', {
      expression: `
        (async () => {
          const trackBtn = document.querySelector('.radar-bus-card [data-act="track-plate"]');
          const plate = trackBtn?.dataset.plate;
          trackBtn?.click();
          await new Promise(r => setTimeout(r, 2000));
          return {
            clickedPlate: plate,
            activeScreen: document.querySelector('.screen.on')?.id,
            trackInputVal: document.querySelector('#plate')?.value,
            trackHeading: document.querySelector('.status-head')?.textContent?.trim(),
          };
        })()
      `,
      awaitPromise: true,
      returnByValue: true,
    });
    console.log('\n--- INTERACTION 5: Track Live Button Navigation ---');
    console.log(trackClickResult?.result?.value);

    const ssTrackLive = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync('/Users/shivrajsinh/.gemini/antigravity/brain/9aef0883-e590-4a77-9560-3fa87cb3040c/audit-track-navigation.png', Buffer.from(ssTrackLive.data, 'base64'));

    console.log('\n=== JS EXCEPTIONS ===');
    console.log(jsExceptions.length ? jsExceptions : 'None (0 exceptions)');

    ws.close();
    chrome.kill();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  } catch (err) {
    console.error(err);
    chrome.kill();
  }
}

auditNearbyInteractions().catch(console.error);
