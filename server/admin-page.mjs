/**
 * The dashboard's markup.
 *
 * Kept as a self-contained page rather than a screen inside the PWA: it is the owner's tool,
 * not a rider's, and it has no business being precached by the service worker, translated, or
 * shipped to eight thousand phones that will never open it.
 *
 * Everything it renders is an aggregate. There is deliberately no "users" panel — the app
 * stores nothing per person, so there is no such table to read, and the point of building it
 * this way is that adding one would be a visible decision rather than a quiet drift.
 */

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SHELL_CSS = `
  :root {
    --bg: #0e1626; --card: #16203247; --line: #24334d; --ink: #e8eef9; --ink-2: #93a3bf;
    --brand: #5b8def; --good: #34c98a; --warn: #f0a340; --bad: #ef6a5e;
    color-scheme: dark;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; background: var(--bg); color: var(--ink); padding: 22px 18px 60px;
    font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  }
  .wrap { max-width: 1080px; margin: 0 auto; }
  header { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; margin-bottom: 20px; }
  h1 { font-size: 19px; margin: 0; letter-spacing: -.2px; }
  .muted { color: var(--ink-2); font-size: 13px; }
  .grid { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(270px, 1fr)); }
  .card {
    background: #162032; border: 1px solid var(--line); border-radius: 14px; padding: 16px;
  }
  .card h2 {
    font-size: 11.5px; text-transform: uppercase; letter-spacing: .8px;
    color: var(--ink-2); margin: 0 0 12px;
  }
  .kv { display: flex; justify-content: space-between; gap: 12px; padding: 5px 0; font-size: 14px; }
  .kv + .kv { border-top: 1px solid #1e2a40; }
  .kv b { font-weight: 650; font-variant-numeric: tabular-nums; }
  .big { font-size: 30px; font-weight: 700; letter-spacing: -.6px; font-variant-numeric: tabular-nums; }
  .row { display: flex; align-items: center; gap: 10px; padding: 5px 0; font-size: 13.5px; }
  .row .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bar { height: 6px; border-radius: 3px; background: var(--brand); min-width: 3px; }
  .n { color: var(--ink-2); font-variant-numeric: tabular-nums; min-width: 34px; text-align: right; }
  .empty { color: var(--ink-2); font-size: 13px; padding: 6px 0; }
  .pill { padding: 2px 9px; border-radius: 999px; font-size: 12px; font-weight: 650; }
  .pill.good { background: #143a2b; color: var(--good); }
  .pill.bad { background: #3a1a17; color: var(--bad); }
  button {
    font: inherit; padding: 9px 15px; border-radius: 10px; cursor: pointer;
    border: 1px solid var(--line); background: #1c2841; color: var(--ink);
  }
  .note {
    margin-top: 22px; padding: 13px 15px; border-radius: 12px;
    background: #131d2e; border: 1px solid var(--line); color: var(--ink-2); font-size: 13px;
  }
  .spark { display: flex; align-items: flex-end; gap: 3px; height: 44px; margin-top: 4px; }
  .spark i { flex: 1; background: var(--brand); border-radius: 2px; opacity: .85; min-height: 2px; }
  .hours { display: flex; align-items: flex-end; gap: 2px; height: 46px; }
  .hours i { flex: 1; background: #33477010; border-radius: 2px; background: #2f4470; min-height: 2px; }
  .hours i.peak { background: var(--brand); }
  .hours-axis {
    display: flex; justify-content: space-between; margin-top: 5px;
    font-size: 10.5px; color: var(--ink-2);
  }
`;

const LOGIN_CSS = `
  body { display: grid; place-items: center; min-height: 100vh; padding: 20px; }
  form { width: min(340px, 100%); }
  input {
    width: 100%; font: inherit; padding: 12px 14px; margin: 14px 0 10px;
    border-radius: 10px; border: 1px solid var(--line); background: #0f1828; color: var(--ink);
  }
  button { width: 100%; background: var(--brand); border-color: var(--brand); color: #08111f; font-weight: 650; }
  .err { color: var(--bad); font-size: 13px; min-height: 18px; }
`;

export function adminLogin(nonce, error = '') {
  return `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>ST Tracker — admin</title>
<style nonce="${nonce}">${SHELL_CSS}${LOGIN_CSS}</style></head><body>
<form id="f" autocomplete="off">
  <h1>ST Tracker</h1>
  <div class="muted">Owner dashboard</div>
  <input id="p" type="password" placeholder="Password" autocomplete="current-password" required autofocus>
  <div class="err" id="e">${esc(error)}</div>
  <button type="submit">Sign in</button>
</form>
<script nonce="${nonce}">
  const form = document.getElementById('f');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const res = await fetch('/admin/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: document.getElementById('p').value }),
    });
    if (res.ok) return location.replace('/admin');
    // The server answers a failure with the whole login page, error and all.
    document.documentElement.innerHTML = await res.text();
  });
</script>
</body></html>`;
}

export function adminPage(nonce) {
  return `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>ST Tracker — admin</title>
<style nonce="${nonce}">${SHELL_CSS}</style></head><body>
<div class="wrap">
  <header>
    <h1>ST Tracker</h1>
    <span class="muted" id="stamp">loading…</span>
    <span style="flex:1"></span>
    <button id="out">Sign out</button>
  </header>
  <div class="grid" id="grid"></div>
  <div class="note">
    Every figure here is an aggregate — counts of buses looked up, routes searched and reports
    filed. The app stores nothing per person and sends nothing off the device, so there is no
    user list to show and none was built. This is for understanding how the app is used, not who
    is using it.
  </div>
</div>
<script nonce="${nonce}">
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const OCCUPANCY = { 1: 'Many seats', 2: 'Some seats', 3: 'Standing', 4: 'Crowded', 5: 'Cannot board' };

const card = (title, inner) => '<div class="card"><h2>' + esc(title) + '</h2>' + inner + '</div>';
const kv = (k, v) => '<div class="kv"><span>' + esc(k) + '</span><b>' + esc(v) + '</b></div>';

function bars(rows, label = (r) => r.key) {
  if (!rows || !rows.length) return '<div class="empty">Nothing yet today.</div>';
  const max = Math.max(...rows.map((r) => r.n));
  return rows.map((r) =>
    '<div class="row"><span class="name">' + esc(label(r)) + '</span>'
    + '<span class="bar" style="width:' + Math.round((r.n / max) * 96) + 'px"></span>'
    + '<span class="n">' + r.n + '</span></div>').join('');
}

function spark(rows) {
  if (!rows || !rows.length) return '';
  const max = Math.max(...rows.map((r) => r.n), 1);
  return '<div class="spark">' + rows.map((r) =>
    '<i style="height:' + Math.max(2, Math.round((r.n / max) * 44)) + 'px" title="'
    + esc(r.day + ': ' + r.n) + '"></i>').join('') + '</div>';
}

/** A 24-hour profile. Bars stay in clock order, with the busiest hour called out. */
function hours(rows) {
  if (!rows || !rows.length) return '<div class="empty">Nothing yet today.</div>';
  const byHour = Object.fromEntries(rows.map((r) => [r.key, r.n]));
  const max = Math.max(...rows.map((r) => r.n), 1);
  const peak = rows.reduce((a, b) => (b.n > a.n ? b : a));
  let out = '<div class="hours">';
  for (let h = 0; h < 24; h += 1) {
    const key = String(h).padStart(2, '0');
    const n = byHour[key] || 0;
    out += '<i style="height:' + Math.max(2, Math.round((n / max) * 46)) + 'px" title="'
      + esc(key + ':00 — ' + n) + '"' + (n === max && n > 0 ? ' class="peak"' : '') + '></i>';
  }
  out += '</div><div class="hours-axis"><span>00</span><span>06</span><span>12</span>'
    + '<span>18</span><span>23</span></div>'
    + '<div class="muted">busiest ' + esc(peak.key) + ':00</div>';
  return out;
}

async function load() {
  const res = await fetch('/admin/stats');
  if (res.status === 401) return location.replace('/admin');
  const d = await res.json();

  document.getElementById('stamp').textContent =
    d.day + ' · up ' + Math.floor(d.server.uptimeSec / 3600) + 'h · v' + d.server.version;

  const cards = [];

  cards.push(card('Today', '<div class="big">' + d.traffic.requests + '</div>'
    + '<div class="muted">API requests</div>' + spark(d.traffic.dailyRequests)));

  cards.push(card('Buses looked up',
    '<div class="big">' + d.buses.lookupsToday + '</div>'
    + '<div class="muted">' + d.buses.watchedNow + ' being tracked right now</div>'));

  cards.push(card('Most tracked buses', bars(d.buses.topPlates)));
  cards.push(card('Most searched routes', bars(d.routes.topRoutes)));
  cards.push(card('Busiest endpoints', bars(d.traffic.byEndpoint)));

  cards.push(card('How full riders say buses are',
    bars((d.community.occupancy || []).map((r) => ({ key: OCCUPANCY[r.level] || r.level, n: r.n })))));

  cards.push(card('Replacements reported today',
    (d.community.replacements || []).length
      ? d.community.replacements.map((r) =>
        '<div class="row"><span class="name">' + esc(r.plate) + ' → ' + esc(r.replacement)
        + '</span><span class="n">' + r.n + '</span></div>').join('')
      : '<div class="empty">None reported.</div>'));

  cards.push(card('Alerts', kv('Subscriptions', d.community.subscriptions)
    + kv('Waiting to fire', d.community.pendingAlerts)
    + kv('Sent', d.push.sent) + kv('Failed', d.push.failed) + kv('Expired', d.push.expired)));

  cards.push(card('Tracker', kv('Watching', d.tracker.watching)
    + kv('With a live fix', d.tracker.withFixes)
    + kv('Polls/sec', d.tracker.pollsPerSecond)
    + kv('Upstream errors', d.tracker.errors)
    + '<div class="kv"><span>Backing off</span><span class="pill '
    + (d.tracker.backingOff ? 'bad">yes' : 'good">no') + '</span></div>'));

  // Grouped by prefix so the dashboard reads as sections rather than forty raw counter names.
  const events = d.usage && d.usage.events || [];
  const group = (prefix, strip) => events
    .filter((e) => e.key.indexOf(prefix) === 0)
    .map((e) => ({ key: e.key.slice(strip).replace(/-/g, ' '), n: e.n }));

  cards.push(card('When the app is used (IST)', hours((d.usage && d.usage.byHour) || [])));
  cards.push(card('Devices', bars((d.usage && d.usage.platforms) || [])));
  cards.push(card('Screens opened', bars(group('screen:', 7))));
  cards.push(card('What people do', bars(group('act:', 4))));
  cards.push(card('Onboarding', bars(group('onboard:', 9))));
  cards.push(card('Settings people choose', bars(group('set:', 4))));

  cards.push(card('Server', kv('Memory', d.server.memoryMb + ' MB')
    + kv('Cached entries', d.server.cacheEntries)
    + kv('Road geometry cached', (d.geometry && d.geometry.cached) || 0)
    + kv('Reports stored', d.community.reports)
    + kv('Arrivals observed', d.community.arrivals)));

  document.getElementById('grid').innerHTML = cards.join('');
}

document.getElementById('out').addEventListener('click', async () => {
  await fetch('/admin/logout', { method: 'POST' });
  location.replace('/admin');
});

load();
setInterval(load, 20000);
</script>
</body></html>`;
}
