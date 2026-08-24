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
  /* Sidebar layout. Twenty panels on one scroll is a wall however it is grouped; splitting by
     the question being asked means each screen holds one idea. */
  .app { display: flex; min-height: 100vh; }
  .side {
    width: 208px; flex: none; position: sticky; top: 0; align-self: flex-start; height: 100vh;
    display: flex; flex-direction: column; gap: 4px;
    padding: 20px 12px; border-right: 1px solid var(--line); background: #121b2b;
  }
  .brand { font-weight: 700; font-size: 15px; padding: 0 10px 14px; letter-spacing: -.2px; }
  #nav { display: flex; flex-direction: column; gap: 2px; }
  #nav button {
    text-align: left; border: 0; background: none; color: var(--ink-2);
    padding: 9px 10px; border-radius: 8px; font-size: 13.5px; width: 100%;
  }
  #nav button:hover { background: #18233a; color: var(--ink); }
  #nav button.on { background: var(--brand); color: #08111f; font-weight: 650; }
  .side-foot { margin-top: auto; display: flex; flex-direction: column; gap: 8px; }
  .signout { width: 100%; }
  .main { flex: 1; min-width: 0; padding: 22px 22px 60px; }
  @media (max-width: 760px) {
    .app { flex-direction: column; }
    .side { width: auto; height: auto; position: static; border-right: 0; border-bottom: 1px solid var(--line); }
    #nav { flex-direction: row; flex-wrap: wrap; }
    #nav button { width: auto; }
  }
  header { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; margin-bottom: 18px; }
  header h1 { font-size: 20px; margin: 0; letter-spacing: -.3px; }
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
  .grid.one { grid-template-columns: 1fr; }
  .range { display: flex; gap: 4px; background: #131d2e; padding: 3px; border-radius: 10px; }
  .range { justify-content: space-between; }
  .range button { flex: 1; padding: 6px 4px; font-size: 12px; border: 0; background: none; border-radius: 7px; }
  .range button.on { background: var(--brand); color: #08111f; font-weight: 650; }
  .chart { width: 100%; height: 54px; display: block; }
  .chart .area { fill: rgba(91, 141, 239, .16); }
  .chart .line { fill: none; stroke: var(--brand); stroke-width: 1.6; vector-effect: non-scaling-stroke; }
  .chart-axis {
    display: flex; justify-content: space-between; font-size: 10.5px; color: var(--ink-2);
    margin: 3px 0 12px;
  }
  .filter {
    width: 100%; padding: 9px 12px; margin-bottom: 10px; font: inherit; font-size: 13px;
    border-radius: 9px; border: 1px solid var(--line); background: #0f1828; color: var(--ink);
  }
  .tbl { max-height: 460px; overflow: auto; }
  .tr {
    display: grid; gap: 10px; align-items: center;
    padding: 6px 0; border-bottom: 1px solid #1a2437; font-size: 13px;
  }
  .tr.th { color: var(--ink-2); font-size: 11px; text-transform: uppercase; letter-spacing: .7px; }
  .tr.th span { cursor: pointer; user-select: none; }
  .tr.th span:hover { color: var(--ink); }
  .tr span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tr .k { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  .tr .v { display: flex; align-items: center; gap: 7px; font-variant-numeric: tabular-nums; }
  .tr .v i { height: 5px; border-radius: 3px; background: var(--brand); min-width: 2px; }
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
<div class="app">
  <aside class="side">
    <div class="brand">ST Tracker</div>
    <nav id="nav">
      <button data-view="overview" class="on">Overview</button>
      <button data-view="people">People</button>
      <button data-view="behaviour">Behaviour</button>
      <button data-view="buses">Buses &amp; routes</button>
      <button data-view="community">Rider reports</button>
      <button data-view="sessions">Sessions</button>
      <button data-view="health">Health</button>
    </nav>
    <div class="side-foot">
      <div class="range" id="range">
        <button data-days="1" class="on">1d</button>
        <button data-days="7">7d</button>
        <button data-days="30">30d</button>
        <button data-days="90">90d</button>
      </div>
      <button id="out" class="signout">Sign out</button>
    </div>
  </aside>
  <main class="main">
    <header><h1 id="title">Overview</h1><span class="muted" id="stamp">loading…</span></header>
    <div id="view"></div>
  </main>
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

/**
 * A line chart, drawn as inline SVG.
 *
 * No charting library: the page runs under a CSP that permits one nonced script and no external
 * hosts, and a trend line is a polyline. Pulling in a CDN bundle would mean loosening the policy
 * for the one page that most needs it tight.
 */
function line(rows, pick, label) {
  if (!rows || rows.length < 2) return '<div class="empty">Not enough days yet.</div>';
  const vals = rows.map(pick);
  const max = Math.max(...vals, 1);
  const w = 100, h = 40;
  // Concatenation, not template literals: this whole script lives inside the page's own
  // template literal, so an inner placeholder would be evaluated at module load, not here.
  const pts = vals.map((v, i) =>
    ((i / (vals.length - 1)) * w) + ',' + (h - (v / max) * h)).join(' ');
  const area = '0,' + h + ' ' + pts + ' ' + w + ',' + h;
  return '<svg class="chart" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">'
    + '<polygon points="' + area + '" class="area"/>'
    + '<polyline points="' + pts + '" class="line"/></svg>'
    + '<div class="chart-axis"><span>' + esc(rows[0].day) + '</span>'
    + '<span>' + max + ' ' + esc(label) + '</span>'
    + '<span>' + esc(rows[rows.length - 1].day) + '</span></div>';
}

/** Every recorded event, searchable — the raw data behind every other panel on the page. */
function eventTable(rows) {
  if (!rows || !rows.length) return '<div class="empty">Nothing recorded in this range.</div>';
  const max = Math.max(...rows.map((r) => r.n));
  return '<input class="filter" id="evfilter" placeholder="Filter events…">'
    + '<div class="tbl" id="evtable">'
    + '<div class="tr th"><span>Event</span><span>Count</span><span>Devices</span></div>'
    + rows.map((r) =>
      '<div class="tr" data-k="' + esc(r.key) + '">'
      + '<span class="k">' + esc(r.key) + '</span>'
      + '<span class="v"><i style="width:' + Math.round((r.n / max) * 60) + 'px"></i>' + r.n + '</span>'
      + '<span class="v">' + (r.devices != null ? r.devices : '—') + '</span></div>').join('')
    + '</div>';
}

let days = 1;
let view = 'overview';

async function load() {
  const res = await fetch('/admin/stats?days=' + days);
  if (res.status === 401) return location.replace('/admin');
  const d = await res.json();

  document.getElementById('stamp').textContent =
    (d.range.days === 1 ? d.range.to : d.range.from + ' to ' + d.range.to)
    + ' · up ' + Math.floor(d.server.uptimeSec / 3600) + 'h · v' + d.server.version;

  const p = d.people || {};
  const ret = p.retention || {};
  const events = (p.eventCounts) || [];
  const group = (prefix) => events
    .filter((e) => e.key.indexOf(prefix) === 0)
    .map((e) => ({ key: e.key.slice(prefix.length).replace(/-/g, ' '), n: e.n }));

  const VIEWS = {
    overview: () => grid([
      card('People', big(p.devices || 0,
        (p.sessions || 0) + ' visits · ' + (p.avgSessionSec || 0) + 's average · '
        + (p.bouncedPct || 0) + '% did nothing')),
      card('Coming back', big((ret.returningPct || 0) + '%',
        (ret.returning || 0) + ' of ' + (ret.total || 0) + ' had used it before')),
      card('Requests', big(d.traffic.requests, 'API calls in range')),
      card('Rider reports', big(d.community.reports, 'occupancy and status reports stored')),
      card('Devices and visits per day',
        line(p.daily || [], (r) => r.devices, 'devices')
        + line(p.daily || [], (r) => r.sessions, 'visits')),
      card('When the app is used (IST)', hours(clockRows(p.hours))),
    ]),

    people: () => grid([
      card('Devices', bars((p.platforms || []).map((r) => ({ key: r.key, n: r.devices })))),
      card('How people arrive', bars((p.entries || []).map((r) => ({ key: pretty(r.key), n: r.n })))),
      card('Where people start', bars((p.firstScreens || []).map((r) => ({ key: pretty(r.key), n: r.n })))),
      card('Did they come back?', (p.cohorts || []).length
        ? (p.cohorts).map((c) =>
          '<div class="row"><span class="name">' + esc(c.day) + '</span>'
          + '<span class="bar" style="width:' + Math.round((c.returned / Math.max(1, c.devices)) * 90) + 'px"></span>'
          + '<span class="n">' + c.returned + '/' + c.devices + '</span></div>').join('')
        : '<div class="empty">Needs more than one day.</div>'),
      card('Phones and networks', bars([...group('perf:'), ...group('net:'),
        ...events.filter((e) => e.key === 'screen:small' || e.key === 'screen:large')
          .map((e) => ({ key: e.key.slice(7), n: e.n }))])),
    ]),

    behaviour: () => grid([
      card('Screens opened', bars(group('screen:').filter((r) => !['small', 'large'].includes(r.key)))),
      card('What people do', bars(group('act:'))),
      card('Onboarding', bars(group('onboard:'))),
      card('Settings chosen', bars(group('set:'))),
      card('Onboarding funnel', funnel(p.funnels && p.funnels.onboarding)),
      card('Getting to an alert', funnel(p.funnels && p.funnels.alerts)),
      card('Where the app fails people', [...group('miss:'), ...group('err:')].length
        ? bars([...group('miss:'), ...group('err:')])
        : '<div class="empty">Nothing failed in this range.</div>'),
    ]) + wide(card('Every event recorded', table(
      ['Event', 'Count', 'Devices'],
      events.map((r) => [r.key, r.n, r.devices != null ? r.devices : '—']),
      'events'))),

    buses: () => grid([
      card('Most tracked buses', bars(d.buses.topPlates)),
      card('Most searched routes', bars(d.routes.topRoutes)),
      card('Busiest endpoints', bars(d.traffic.byEndpoint)),
      card('Observed timetable', (() => {
        const h = d.harvest || {};
        return kv('Harvest runs', h.runs || 0) + kv('Services read', h.trips || 0)
          + kv('Arrival times captured', h.arrivals || 0)
          + kv('Stored in total', d.community.arrivals) + kv('Errors', h.errors || 0);
      })()),
    ]) + wide(card('Bus lookups per device', table(
      ['Bus', 'Lookups', 'Devices', 'Sessions'],
      (p.busHistory || []).map((r) => [r.plate, r.lookups, r.devices, r.sessions]),
      'bushist')))
      + wide(card('Regulars — devices that keep returning to one bus', table(
        ['Device', 'Bus', 'Lookups', 'Days'],
        (p.regulars || []).map((r) => [r.device, r.plate, r.n, r.days]),
        'regulars'))),

    community: () => grid([
      card('How full riders say buses are', bars((d.community.occupancy || []).map(
        (r) => ({ key: OCCUPANCY[r.level] || r.level, n: r.n })))),
      card('Replacements reported', (d.community.replacements || []).length
        ? d.community.replacements.map((r) =>
          '<div class="row"><span class="name">' + esc(r.plate) + ' → ' + esc(r.replacement)
          + '</span><span class="n">' + r.n + '</span></div>').join('')
        : '<div class="empty">None reported.</div>'),
      card('Alerts', kv('Subscriptions', d.community.subscriptions)
        + kv('Waiting to fire', d.community.pendingAlerts) + kv('Sent', d.push.sent)
        + kv('Failed', d.push.failed) + kv('Expired', d.push.expired)),
    ]),

    sessions: () => wide(card('All sessions', table(
      ['Device', 'Day', 'Started', 'Seconds', 'Events', 'Platform', 'Entry'],
      (p.sessionList || []).map((r) => [
        r.device, r.day,
        new Date(r.started_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
        Math.round((r.last_at - r.started_at) / 1000), r.events,
        r.platform + (r.standalone ? ' (installed)' : ''), pretty(r.entry || ''),
      ]), 'sessions')))
      + wide(card('Recent journeys', journeys(p.recent))),

    health: () => grid([
      card('GSRTC API health', (d.uptime || []).length
        ? (d.uptime).map((u) =>
          '<div class="kv"><span>' + esc(u.name) + '</span><b>' + u.calls + ' calls'
          + (u.dataErrors ? ' · <span style="color:var(--bad)">' + u.dataErrors + ' bad</span>' : '')
          + (u.medianMs != null ? ' · ' + u.medianMs + 'ms' : '') + '</b></div>').join('')
        : '<div class="empty">No upstream calls since restart.</div>'),
      card('Tracker', kv('Watching', d.tracker.watching) + kv('With a live fix', d.tracker.withFixes)
        + kv('Polls/sec', d.tracker.pollsPerSecond) + kv('Upstream errors', d.tracker.errors)),
      card('Probe', kv('Every', (d.probe && d.probe.everySec) + 's')
        + kv('Checks', d.probe && d.probe.checks) + kv('Per day', d.probe && d.probe.perDay)),
      card('Server', kv('Memory', d.server.memoryMb + ' MB') + kv('Cached', d.server.cacheEntries)
        + kv('Node', d.server.node) + kv('Version', d.server.version)),
    ]),
  };

  document.getElementById('view').innerHTML = (VIEWS[view] || VIEWS.overview)();
  document.getElementById('title').textContent =
    document.querySelector('#nav button.on')?.textContent || 'Overview';
}

const grid = (cards) => '<div class="grid">' + cards.filter(Boolean).join('') + '</div>';
const wide = (c) => '<div class="grid one">' + c + '</div>';
const big = (v, sub) => '<div class="big">' + esc(v) + '</div><div class="muted">' + esc(sub) + '</div>';
const clockRows = (rows) => (rows || []).map((r) => ({ key: String(r.hour).padStart(2, '0'), n: r.n }));

/**
 * A sortable, searchable table.
 *
 * Every panel above is a summary of something; this is the something. Sorting is by click on a
 * header and filtering is live over the rows already rendered — no refetch, because the data is
 * already here and a round trip to re-sort numbers would be theatre.
 */
function table(headers, rows, id) {
  if (!rows.length) return '<div class="empty">Nothing in this range.</div>';
  return '<input class="filter" data-filter="' + id + '" placeholder="Search…">'
    + '<div class="tbl" id="t-' + id + '">'
    + '<div class="tr th" style="grid-template-columns:repeat(' + headers.length + ',1fr)">'
    + headers.map((h, i) => '<span data-sort="' + i + '">' + esc(h) + '</span>').join('')
    + '</div>'
    + rows.map((r) => '<div class="tr" style="grid-template-columns:repeat(' + headers.length + ',1fr)" '
      + 'data-k="' + esc(r.join(' ').toLowerCase()) + '">'
      + r.map((c) => '<span>' + esc(c) + '</span>').join('') + '</div>').join('')
    + '</div>';
}

// Live search across any rendered table.
document.addEventListener('input', (e) => {
  const id = e.target.dataset && e.target.dataset.filter;
  if (!id) return;
  const q = e.target.value.trim().toLowerCase();
  [...document.querySelectorAll('#t-' + id + ' .tr[data-k]')].forEach((row) => {
    row.style.display = row.dataset.k.includes(q) ? '' : 'none';
  });
});

// Click a header to sort. Numbers sort numerically, everything else alphabetically.
document.addEventListener('click', (e) => {
  const h = e.target.closest('[data-sort]');
  if (!h) return;
  const tbl = h.closest('.tbl');
  const i = Number(h.dataset.sort);
  const asc = tbl.dataset.asc === String(i);
  tbl.dataset.asc = asc ? '' : String(i);
  const rows = [...tbl.querySelectorAll('.tr[data-k]')];
  rows.sort((a, b) => {
    const x = a.children[i].textContent.trim();
    const y = b.children[i].textContent.trim();
    const nx = Number(x); const ny = Number(y);
    const cmp = (!Number.isNaN(nx) && !Number.isNaN(ny)) ? nx - ny : x.localeCompare(y);
    return asc ? cmp : -cmp;
  });
  rows.forEach((r) => tbl.appendChild(r));
});

document.getElementById('nav').addEventListener('click', (e) => {
  const b = e.target.closest('[data-view]');
  if (!b) return;
  view = b.dataset.view;
  [...document.querySelectorAll('#nav button')].forEach((x) => x.classList.toggle('on', x === b));
  load();
});

document.getElementById('range').addEventListener('click', (e) => {
  const b = e.target.closest('[data-days]');
  if (!b) return;
  days = Number(b.dataset.days);
  [...document.querySelectorAll('#range button')].forEach((x) => x.classList.toggle('on', x === b));
  load();
});

// The event filter is live, and applies to the table already rendered rather than refetching.
document.addEventListener('input', (e) => {
  if (e.target.id !== 'evfilter') return;
  const q = e.target.value.trim().toLowerCase();
  [...document.querySelectorAll('#evtable .tr[data-k]')].forEach((row) => {
    row.style.display = row.dataset.k.toLowerCase().includes(q) ? '' : 'none';
  });
});

document.getElementById('out').addEventListener('click', async () => {
  await fetch('/admin/logout', { method: 'POST' });
  location.replace('/admin');
});

load();
setInterval(load, 20000);
</script>
</body></html>`;
}
