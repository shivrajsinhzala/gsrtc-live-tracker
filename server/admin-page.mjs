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
  .card.wide { margin-top: 14px; }
  h2.sec {
    font-size: 12px; text-transform: uppercase; letter-spacing: 1px; color: var(--ink-2);
    margin: 26px 0 10px; padding-bottom: 7px; border-bottom: 1px solid var(--line);
  }
  h2.sec:first-child { margin-top: 4px; }
  .step { margin-bottom: 11px; }
  .step-top { display: flex; justify-content: space-between; font-size: 13.5px; }
  .step-top b { font-variant-numeric: tabular-nums; }
  .step-bar { height: 7px; border-radius: 4px; background: #1e2a40; margin-top: 4px; overflow: hidden; }
  .step-bar i { display: block; height: 100%; background: var(--brand); border-radius: 4px; }
  .step-drop { font-size: 11px; color: var(--bad); margin-top: 3px; }
  .jrn { padding: 11px 0; border-top: 1px solid #1e2a40; }
  .jrn:first-of-type { border-top: 0; }
  .jrn-head { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; margin-bottom: 6px; }
  .tag {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px;
    background: #1c2841; padding: 2px 7px; border-radius: 6px; color: var(--ink-2);
  }
  .hops { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
  .hop {
    font-size: 12px; background: #16233a; border: 1px solid var(--line);
    padding: 2px 8px; border-radius: 999px; color: var(--ink-2); white-space: nowrap;
  }
  .arr { color: var(--ink-2); opacity: .5; }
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
  <div id="sections"></div>
  <div class="card wide" id="journeys"></div>
  <div class="note">
    Visits are grouped by a random ID the app generates on each install — enough to see that
    someone came back and which path they took, never who they are. There are no accounts, no
    names, and no location: where a person physically is over time identifies them even without
    a name, so it is not collected at all. Riders can erase everything recorded for their install
    from Settings, and can switch the recording off entirely. Bus popularity is counted as a
    plain daily total with no ID attached. All of this is stated in the privacy policy.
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

/** A funnel: how many devices reached each step, and what fell away between them. */
function funnel(steps) {
  if (!steps || !steps.length) return '<div class="empty">Nothing yet today.</div>';
  const top = steps[0].devices || 1;
  return steps.map((s, i) => {
    const pct = Math.round((s.devices / top) * 100);
    const prev = i ? steps[i - 1].devices : s.devices;
    const drop = prev && i ? prev - s.devices : 0;
    return '<div class="step"><div class="step-top"><span>' + esc(s.label) + '</span>'
      + '<b>' + s.devices + '</b></div>'
      + '<div class="step-bar"><i style="width:' + pct + '%"></i></div>'
      + (drop > 0 ? '<div class="step-drop">-' + drop + ' here</div>' : '')
      + '</div>';
  }).join('');
}

/** Distinct devices per day — the only growth curve that means anything. */
function growth(rows) {
  if (!rows || !rows.length) return '<div class="empty">Nothing yet.</div>';
  const max = Math.max(...rows.map((r) => r.devices), 1);
  return '<div class="spark">' + rows.map((r) =>
    '<i style="height:' + Math.max(2, Math.round((r.devices / max) * 44)) + 'px" title="'
    + esc(r.day + ': ' + r.devices + ' devices, ' + r.sessions + ' visits') + '"></i>').join('')
    + '</div><div class="muted">' + esc(rows[0].day) + ' to ' + esc(rows[rows.length - 1].day)
    + '</div>';
}

const SHORT = {
  'screen:': '', 'act:': '', 'onboard:': '', 'set:': '', 'app:': '', 'entry:': '', 'err:': '',
};
const pretty = (name) => {
  for (const p of Object.keys(SHORT)) if (name.indexOf(p) === 0) return name.slice(p.length).replace(/-/g, ' ');
  return name;
};

/** One visit, as the path actually taken through the app. */
function journeys(rows) {
  if (!rows || !rows.length) return '<div class="empty">No visits recorded yet.</div>';
  return rows.map((s) => {
    const when = new Date(s.last_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const path = (s.path || []).map((e) =>
      '<span class="hop">' + esc(pretty(e.name)) + (e.detail ? ' ' + esc(e.detail) : '') + '</span>')
      .join('<span class="arr">&rsaquo;</span>');
    return '<div class="jrn"><div class="jrn-head">'
      + '<span class="tag">' + esc(s.device) + '</span>'
      + '<span class="muted">' + esc(when) + ' · ' + s.durationSec + 's · '
      + esc(s.platform || '?') + (s.standalone ? ' · installed' : '') + '</span></div>'
      + '<div class="hops">' + (path || '<span class="muted">no steps</span>') + '</div></div>';
  }).join('');
}

async function load() {
  const res = await fetch('/admin/stats');
  if (res.status === 401) return location.replace('/admin');
  const d = await res.json();

  document.getElementById('stamp').textContent =
    d.day + ' · up ' + Math.floor(d.server.uptimeSec / 3600) + 'h · v' + d.server.version;

  const cards = {};

  cards.today = card('Today', '<div class="big">' + d.traffic.requests + '</div>'
    + '<div class="muted">API requests</div>' + spark(d.traffic.dailyRequests));

  cards.lookups = card('Buses looked up',
    '<div class="big">' + d.buses.lookupsToday + '</div>'
    + '<div class="muted">' + d.buses.watchedNow + ' being tracked right now</div>');

  cards.plates = card('Most tracked buses', bars(d.buses.topPlates));
  cards.routes = card('Most searched routes', bars(d.routes.topRoutes));
  cards.endpoints = card('Busiest endpoints', bars(d.traffic.byEndpoint));

  cards.occupancy = card('How full riders say buses are',
    bars((d.community.occupancy || []).map((r) => ({ key: OCCUPANCY[r.level] || r.level, n: r.n }))));

  cards.replacements = card('Replacements reported today',
    (d.community.replacements || []).length
      ? d.community.replacements.map((r) =>
        '<div class="row"><span class="name">' + esc(r.plate) + ' → ' + esc(r.replacement)
        + '</span><span class="n">' + r.n + '</span></div>').join('')
      : '<div class="empty">None reported.</div>');

  cards.alerts = card('Alerts', kv('Subscriptions', d.community.subscriptions)
    + kv('Waiting to fire', d.community.pendingAlerts)
    + kv('Sent', d.push.sent) + kv('Failed', d.push.failed) + kv('Expired', d.push.expired));

  cards.tracker = card('Tracker', kv('Watching', d.tracker.watching)
    + kv('With a live fix', d.tracker.withFixes)
    + kv('Polls/sec', d.tracker.pollsPerSecond)
    + kv('Upstream errors', d.tracker.errors)
    + '<div class="kv"><span>Backing off</span><span class="pill '
    + (d.tracker.backingOff ? 'bad">yes' : 'good">no') + '</span></div>');

  // Grouped by prefix so the dashboard reads as sections rather than forty raw counter names.
  const events = d.usage && d.usage.events || [];
  // Length taken from the prefix itself. Passing it separately meant 'onboard:' was trimmed by
  // nine characters instead of eight, and the card cheerfully listed "our done".
  const group = (prefix) => events
    .filter((e) => e.key.indexOf(prefix) === 0)
    .map((e) => ({ key: e.key.slice(prefix.length).replace(/-/g, ' '), n: e.n }));

  const p = d.people || {};
  const ret = p.retention || {};

  cards.people = card('People today',
    '<div class="big">' + (p.devices || 0) + '</div>'
    + '<div class="muted">' + (p.sessions || 0) + ' visits · '
    + (p.avgSessionSec || 0) + 's average · ' + (p.bouncedPct || 0) + '% left straight away</div>');

  cards.returning = card('Coming back',
    '<div class="big">' + (ret.returningPct || 0) + '%</div>'
    + '<div class="muted">' + (ret.returning || 0) + ' of ' + (ret.total || 0)
    + ' had used it before</div>');

  cards.growth = card('Devices per day', growth(p.daily));
  cards.onboardFunnel = card('Onboarding funnel', funnel(p.funnels && p.funnels.onboarding));
  cards.alertFunnel = card('Getting to an alert', funnel(p.funnels && p.funnels.alerts));
  cards.firstScreen = card('Where people start', bars((p.firstScreens || []).map(
    (r) => ({ key: pretty(r.key), n: r.n }))));

  cards.hours = card('When the app is used (IST)', hours((d.usage && d.usage.byHour) || []));
  cards.devices = card('Devices', bars((d.usage && d.usage.platforms) || []));
  cards.screens = card('Screens opened', bars(group('screen:')));
  cards.actions = card('What people do', bars(group('act:')));
  cards.onboarding = card('Onboarding', bars(group('onboard:')));
  cards.settings = card('Settings people choose', bars(group('set:')));

  cards.uptime = card('GSRTC API health', (d.uptime || []).length
    ? (d.uptime).map((u) =>
      '<div class="kv"><span>' + esc(u.name) + '</span><b>'
      + u.calls + ' calls'
      + (u.dataErrors ? ' · <span style="color:var(--bad)">' + u.dataErrors + ' bad replies</span>' : '')
      + (u.medianMs != null ? ' · ' + u.medianMs + 'ms' : '')
      + '</b></div>').join('')
      + '<div class="muted" style="margin-top:8px">Bad replies are answered requests whose body '
      + 'was not usable. A steady stream of them across every method means the credentials have '
      + 'rotated, not that GSRTC is down.</div>'
    : '<div class="empty">No upstream calls since restart.</div>');

  cards.server = card('Server', kv('Memory', d.server.memoryMb + ' MB')
    + kv('Cached entries', d.server.cacheEntries)
    + kv('Road geometry cached', (d.geometry && d.geometry.cached) || 0)
    + kv('Reports stored', d.community.reports)
    + kv('Arrivals observed', d.community.arrivals));

  // Grouped rather than one long grid: twenty panels in a row is a wall, and the questions
  // they answer are different — how many people, what they do, is anything broken.
  cards.problems = card('Where the app fails people', (() => {
    const misses = group('miss:');
    const errs = group('err:');
    const rows = [...misses, ...errs];
    if (!rows.length) return '<div class="empty">Nothing failed today.</div>';
    return bars(rows)
      + '<div class="muted" style="margin-top:8px">Searches that returned nothing, and errors '
      + 'only the device can see. This is where features come from.</div>';
  })());

  cards.perf = card('Phones and networks', (() => {
    const rows = [...group('perf:'), ...group('net:'), ...group('screen:small'), ...group('screen:large')];
    return rows.length ? bars(rows) : '<div class="empty">No measurements yet.</div>';
  })());

  const section = (title, items) => items.filter(Boolean).length
    ? '<h2 class="sec">' + esc(title) + '</h2><div class="grid">' + items.filter(Boolean).join('') + '</div>'
    : '';
  document.getElementById('sections').innerHTML = [
    section('People', [cards.people, cards.returning, cards.growth, cards.hours, cards.devices]),
    section('What they do', [cards.screens, cards.actions, cards.firstScreen, cards.settings]),
    section('Funnels', [cards.onboardFunnel, cards.alertFunnel, cards.onboarding]),
    section('Buses and routes', [cards.lookups, cards.plates, cards.routes, cards.occupancy, cards.replacements]),
    section('Problems', [cards.problems, cards.perf]),
    section('Health', [cards.uptime, cards.tracker, cards.alerts, cards.endpoints, cards.today, cards.server]),
  ].join('');
  document.getElementById('journeys').innerHTML =
    '<h2>Recent visits</h2>' + journeys(p.recent);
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
