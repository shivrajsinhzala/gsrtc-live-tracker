#!/usr/bin/env node
/**
 * Test Live Production Nearby & Live Radar with Fake Morbi Location (22.8173, 70.8370)
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const MORBI = {
  lat: 22.8173,
  lng: 70.8370,
};

async function testMorbiLive() {
  console.log(`\n======================================================`);
  console.log(`🧪 Testing Live Production Nearby with Fake Morbi Location`);
  console.log(`   Target: https://tracker.shivrajsinh.in`);
  console.log(`   Coordinates: ${MORBI.lat}, ${MORBI.lng} (Morbi, Gujarat)`);
  console.log(`======================================================\n`);

  // --- Step 1: Direct API Validation ---
  console.log(`[API 1/2] Fetching Nearby Stations from live production...`);
  const stationsRes = await fetch(`https://tracker.shivrajsinh.in/api/nearby?lat=${MORBI.lat}&lng=${MORBI.lng}`);
  const stations = await stationsRes.json();
  console.log(`   HTTP ${stationsRes.status}: Found ${stations.length} stations near Morbi`);
  if (stations.length > 0) {
    console.log(`   Nearest: ${stations[0].StationName} (${stations[0].Distance} km)`);
    console.log(`   Second:  ${stations[1]?.StationName} (${stations[1]?.Distance} km)`);
  }

  console.log(`\n[API 2/2] Fetching Live Buses Radar (20 km radius) from live production...`);
  const busesRes = await fetch(`https://tracker.shivrajsinh.in/api/nearby/buses?lat=${MORBI.lat}&lng=${MORBI.lng}&radius=20`);
  const buses = await busesRes.json();
  console.log(`   HTTP ${busesRes.status}: Found ${Array.isArray(buses) ? buses.length : 0} active buses near Morbi`);
  if (Array.isArray(buses) && buses.length > 0) {
    console.log(`   Sample Bus: ${buses[0].plate} | ${buses[0].routeName || 'Running'} | Speed: ${buses[0].speedKmh} km/h | Dist: ${buses[0].distanceKm} km`);
  }

  // --- Step 2: Full Headless Chrome Browser Verification with Geolocation Emulation ---
  console.log(`\n[Browser] Launching Headless Chrome with Fake Geolocation...`);
  const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const port = 9338;
  const userDataDir = `/tmp/chrome_morbi_${Date.now()}`;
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

    if (!wsUrl) throw new Error('Could not connect to Chrome debugging target');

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

    // Grant geolocation permissions
    try {
      await send('Browser.grantPermissions', {
        origin: 'https://tracker.shivrajsinh.in',
        permissions: ['geolocation'],
      });
    } catch {}

    // Override Geolocation to Morbi, Gujarat
    await send('Emulation.setGeolocationOverride', {
      latitude: MORBI.lat,
      longitude: MORBI.lng,
      accuracy: 15,
    });

    // Wait for page to load
    await new Promise(r => setTimeout(r, 2500));

    // Ensure we are on Nearby tab
    await send('Runtime.evaluate', {
      expression: `
        document.querySelector('.tabbar button[data-screen="nearby"]')?.click();
      `
    });
    await new Promise(r => setTimeout(r, 500));

    // Trigger location search
    await send('Runtime.evaluate', {
      expression: `
        document.querySelector('#locate')?.click();
      `
    });
    await new Promise(r => setTimeout(r, 4000));

    // Check Stations view state
    const stationsDom = await send('Runtime.evaluate', {
      expression: `
        (() => {
          const title = document.querySelector('#nearby-title')?.textContent;
          const tiles = Array.from(document.querySelectorAll('.tile-station')).map(t => ({
            name: t.querySelector('.t1')?.textContent,
            dist: t.querySelector('.t2')?.textContent,
          }));
          const mapPresent = Boolean(document.querySelector('#nearby-map .leaflet-pane'));
          const markersCount = document.querySelectorAll('#nearby-map .leaflet-marker-icon').length;
          return { title, tilesCount: tiles.length, topTiles: tiles.slice(0, 3), mapPresent, markersCount };
        })()
      `,
      returnByValue: true,
    });

    console.log(`\n=== STATIONS VIEW (MORBI) ===`);
    console.log(JSON.stringify(stationsDom?.result?.value, null, 2));

    // Take screenshot of Stations view
    const ss1 = await send('Page.captureScreenshot', { format: 'png' });
    const ss1Path = '/Users/shivrajsinh/.gemini/antigravity/brain/9aef0883-e590-4a77-9560-3fa87cb3040c/morbi-stations-test.png';
    fs.writeFileSync(ss1Path, Buffer.from(ss1.data, 'base64'));
    console.log(`   ✓ Saved screenshot to: ${ss1Path}`);

    // Switch to Live Radar Tab
    console.log(`\n[UI] Switching to Live Radar tab...`);
    await send('Runtime.evaluate', {
      expression: `
        document.querySelector('#nearby-mode-buses')?.click();
      `
    });
    await new Promise(r => setTimeout(r, 3000));

    const radarDom = await send('Runtime.evaluate', {
      expression: `
        (() => {
          const title = document.querySelector('#nearby-title')?.textContent;
          const cards = Array.from(document.querySelectorAll('.radar-card')).map(c => ({
            plate: c.querySelector('.radar-badge-plate')?.textContent,
            route: c.querySelector('.radar-route-text')?.textContent,
            dist: c.querySelector('.radar-dist-tag')?.textContent,
            speed: c.querySelector('.radar-status-chip')?.textContent?.trim(),
            nextStop: c.querySelector('.radar-next-name')?.textContent?.trim(),
          }));
          const pillMarkers = Array.from(document.querySelectorAll('.radar-pill-marker')).map(m => m.textContent?.trim());
          const mapPresent = Boolean(document.querySelector('#nearby-map .leaflet-pane'));
          return { title, cardsCount: cards.length, topCards: cards.slice(0, 4), pillMarkersCount: pillMarkers.length, pillMarkers: pillMarkers.slice(0, 5), mapPresent };
        })()
      `,
      returnByValue: true,
    });

    console.log(`\n=== LIVE RADAR VIEW (MORBI) ===`);
    console.log(JSON.stringify(radarDom?.result?.value, null, 2));

    // Take screenshot of Live Radar view
    const ss2 = await send('Page.captureScreenshot', { format: 'png' });
    const ss2Path = '/Users/shivrajsinh/.gemini/antigravity/brain/9aef0883-e590-4a77-9560-3fa87cb3040c/morbi-radar-test.png';
    fs.writeFileSync(ss2Path, Buffer.from(ss2.data, 'base64'));
    console.log(`   ✓ Saved screenshot to: ${ss2Path}`);

    console.log(`\n=== ALL JS EXCEPTIONS DURING TEST ===`);
    console.log(jsExceptions.length ? jsExceptions : 'None (0 exceptions)');

    ws.close();
    chrome.kill();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
    console.log(`\n🎉 Live verification complete!`);
  } catch (err) {
    console.error(err);
    chrome.kill();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

testMorbiLive().catch(console.error);
