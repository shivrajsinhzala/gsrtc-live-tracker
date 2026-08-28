import { spawn } from 'node:child_process';
import fs from 'node:fs';

async function runBrowserTest(url) {
  const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const port = 9334;
  const userDataDir = `/tmp/chrome_test_${Date.now()}`;
  fs.mkdirSync(userDataDir, { recursive: true });

  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    url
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

    const consoleLogs = [];
    const jsExceptions = [];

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

    // Wait 3 seconds for initial load
    await new Promise(r => setTimeout(r, 3000));

    // Test direct track on plate with known live conductor
    const directTrackTest = await send('Runtime.evaluate', {
      expression: `
        (async () => {
          try {
            document.querySelector('.tabbar button[data-screen="track"]').click();
            await new Promise(r => setTimeout(r, 200));

            const input = document.querySelector('#plate');
            input.value = 'GJ-18-ZT-2586';
            document.querySelector('#track-go').click();

            await new Promise(r => setTimeout(r, 2500));

            const card = document.querySelector('.conductor-card');
            return {
              screen: document.querySelector('.screen.on')?.id,
              plateVal: input.value,
              statusHead: document.querySelector('.status-head')?.textContent?.replace(/\\s+/g, ' ')?.trim(),
              conductorCardPresent: Boolean(card),
              conductorText: card?.textContent?.replace(/\\s+/g, ' ')?.trim() || null,
              callHref: card?.querySelector('a.conductor-call-btn')?.getAttribute('href') || null,
            };
          } catch (e) {
            return { error: e.message, stack: e.stack };
          }
        })()
      `,
      awaitPromise: true,
      returnByValue: true
    });

    console.log('\n=== DIRECT TRACK & CONDUCTOR CARD TEST ===');
    console.log(JSON.stringify(directTrackTest?.result?.value, null, 2));

    console.log('\n=== ALL JS EXCEPTIONS DURING RUN ===');
    console.log(jsExceptions);

    ws.close();
    chrome.kill();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  } finally {
    try { chrome.kill(); } catch {}
  }
}

runBrowserTest(process.argv[2] || 'http://127.0.0.1:8089').catch(console.error);
