// CAUTION: Never run headless Chrome against live domains (tracker.shivrajsinh.in or gsrtc.shivrajsinh.in)
// with real AdSense tags enabled. AdSense bot filters detect headless Chrome user-agents and flag the
// account for invalid automated traffic.
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

async function testAdSense() {
  const userDataDir = `/tmp/chrome_ads_${Date.now()}`;
  fs.mkdirSync(userDataDir, { recursive: true });

  const chrome = spawn(CHROME_PATH, [
    '--headless=new',
    '--remote-debugging-port=9389',
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    'about:blank',
  ]);

  let wsUrl = '';
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 200));
    try {
      const res = await fetch(`http://127.0.0.1:9389/json/list`);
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

  if (!wsUrl) throw new Error('Cannot connect');

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve) => ws.onopen = resolve);

  let idCounter = 1;
  const pending = new Map();

  ws.onmessage = (event) => {
    const data = JSON.parse(event.data);
    if (data.method === 'Console.messageAdded') {
      console.log('[BROWSER CONSOLE]', data.params.message.text);
    }
    if (data.method === 'Network.requestWillBeSent') {
      const url = data.params.request.url;
      if (url.includes('google') || url.includes('ads') || url.includes('pagead')) {
        console.log('[AD NETWORK REQ]', url.substring(0, 100));
      }
    }
    if (data.method === 'Network.responseReceived') {
      const url = data.params.response.url;
      if (url.includes('google') || url.includes('ads') || url.includes('pagead')) {
        console.log('[AD NETWORK RES]', data.params.response.status, url.substring(0, 100));
      }
    }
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
  await send('Console.enable');
  await send('Network.enable');

  await send('Page.navigate', { url: 'https://gsrtc.shivrajsinh.in' });
  await new Promise((r) => setTimeout(r, 6000));

  const result = await send('Runtime.evaluate', {
    expression: `({
      hasMeta: !!document.querySelector('meta[name="google-adsense-account"]'),
      metaContent: document.querySelector('meta[name="google-adsense-account"]')?.content,
      hasScript: !!document.querySelector('script[src*="pagead2.googlesyndication.com"]'),
      adContainers: document.querySelectorAll('ins.adsbygoogle, iframe[id*="google_ads"], div[id*="google_ads"]').length,
      adsbygoogleArray: typeof window.adsbygoogle !== 'undefined' ? window.adsbygoogle.length : 'undefined',
    })`,
    returnByValue: true,
  });

  console.log('AdSense DOM Evaluation:', result.result.value);

  ws.close();
  chrome.kill();
}

testAdSense().catch(console.error);
