import { iconSvg } from './icons.mjs';

/**
 * The admin dashboard's client application — sidebar/topbar shell, all views, the drawer,
 * toasts, and the data-fetch loop. Exported as a JS source string spliced
 * into the page's one inline <script>; CHARTS_JS (server/admin/charts.mjs) must precede it in
 * that concatenation, since every view calls into the `Charts` namespace it defines.
 *
 * All HTML generation inside CLIENT_JS uses string concatenation (`+`), never a nested
 * template literal — this file is itself a template literal in server/admin/client.mjs, so a
 * raw backtick or `${` inside CLIENT_JS's body would terminate it early. This is the same
 * constraint charts.mjs works under.
 *
 * `node --check` cannot see inside a template-literal string, so this — like the file it
 * replaces — is validated by scripts/test-admin-page.mjs (identifier usage) and
 * scripts/test-admin-deep.mjs (renders every view in a vm sandbox against real + empty data).
 */

/**
 * Sidebar navigation.
 *
 * Four groups, not eight. The old shape had eight group headings for fifteen items — three of
 * those groups held exactly one item, so the labels cost as much vertical space as the things
 * they labelled, and the last item ("All Data Explorer") fell below the fold on a laptop.
 * Grouping by *when you'd open it* — something is happening now, who rode today, the network
 * itself, what came back from riders — beats grouping by which table it reads.
 *
 * Titles are one idea each. "Telemetry & Radar" / "Capacity & Readiness" / "Search Intel &
 * Crashes" were ampersand pairs that described a view's contents rather than its question, and
 * three different views ("Audience & Riders", "Journeys & Sessions", "User Flows & Drops") read
 * as near-synonyms — you could not predict which held what without opening all three. `sub` is
 * the disambiguator, shown under the title in the sidebar, so the short name stays scannable.
 */
export const NAV = [
  { group: 'Overview', items: [
    { id: 'overview', title: 'Command Center', sub: 'Fleet, upstream & rider pulse', icon: 'grid' },
  ] },
  { group: 'Operations', items: [
    { id: 'health', title: 'Fleet & uptime', sub: 'Buses on the map, upstream health', icon: 'activity' },
    { id: 'apilogs', title: 'API & GSRTC', sub: 'Origin calls, cache, telemetry', icon: 'bars' },
    { id: 'capacity', title: 'Capacity', sub: 'Headroom and limits', icon: 'gauge' },
    { id: 'conductors', title: 'Crew & Dispatches', sub: 'Live conductor contacts & depots', icon: 'phone' },
    { id: 'gpstracks', title: 'GPS tracks', sub: 'Recorded trails per bus', icon: 'map' },
  ] },
  { group: 'Riders & product', items: [
    { id: 'people', title: 'Audience', sub: 'Who showed up, and from where', icon: 'users' },
    { id: 'sessions', title: 'Sessions', sub: 'Individual visits, end to end', icon: 'clock' },
    { id: 'saved', title: 'Saved & Commutes', sub: 'Starred buses & saved routes', icon: 'bookmark' },
    { id: 'userflows', title: 'Funnels', sub: 'Where riders drop off', icon: 'branch' },
    { id: 'community', title: 'Reports', sub: 'What riders told us', icon: 'message' },
    { id: 'feedback', title: 'Feedback', sub: 'Ratings and written notes', icon: 'star' },
    { id: 'riderdemand', title: 'Demand', sub: 'Routes riders want', icon: 'flame' },
  ] },
  { group: 'Network data', items: [
    { id: 'buses', title: 'Buses', sub: 'Most-tracked plates and timetables', icon: 'bus' },
    { id: 'stations', title: 'Stations', sub: 'Coverage and geocoding', icon: 'pin' },
    { id: 'aliases', title: 'Aliases', sub: 'Name fixes for stations', icon: 'tag' },
    { id: 'searchintel', title: 'Gaps & crashes', sub: 'Empty searches, client errors', icon: 'bug' },
  ] },
  { group: 'Data & exports', items: [
    { id: 'rawdata', title: 'Data explorer', sub: 'Every table, raw & exportable', icon: 'database' },
  ] },
  { group: 'Commercial', items: [
    { id: 'sponsors', title: 'Sponsors', sub: 'Direct-sold banners and slots', icon: 'star' },
  ] },
];

export function renderSidebarNav() {
  return NAV.map((g) => (
    '<div class="nav-group">' +
    '<div class="nav-group-label" data-group="' + g.group + '">' + g.group + '</div>' +
    '<div class="nav-group-items">' +
    g.items.map((it) => (
      '<button type="button" class="nav-item" data-view="' + it.id + '" title="' + it.title + '" onclick="switchView(\'' + it.id + '\')">' +
      '<span class="nav-left"><span class="nav-icon">' + iconSvg(it.icon, 15) + '</span>' +
      '<span class="nav-text"><span class="nav-title">' + it.title + '</span>' +
      (it.sub ? '<span class="nav-sub">' + it.sub + '</span>' : '') + '</span></span>' +
      '<span class="nav-badge" id="nav-badge-' + it.id + '" hidden></span>' +
      '</button>'
    )).join('') +
    '</div></div>'
  )).join('');
}

// Static shell-chrome icons, used by index.mjs when assembling the fixed page markup
// (buttons whose icon never changes at runtime). Dynamic/per-row icons go through the
// client-side ICONS lookup object instead (see index.mjs's generated preamble).
export const SHELL_ICONS = {
  close: iconSvg('x', 16),
  trash: iconSvg('trash', 13),
  plus: iconSvg('plus', 13),
  download: iconSvg('download', 13),
  search: iconSvg('search', 14),
  refresh: iconSvg('refresh', 16),
  sun: iconSvg('sun', 15),
  moon: iconSvg('moon', 15),
  command: iconSvg('command', 15),
  broom: iconSvg('broom', 13),
  bell: iconSvg('bell', 15),
  menu: iconSvg('menu', 18),
  logout: iconSvg('logout', 15),
  calendar: iconSvg('calendar', 14),
  chevronDown: iconSvg('chevronDown', 13),
  chevronRight: iconSvg('chevronRight', 12),
  sidebarCollapse: iconSvg('sidebarCollapse', 16),
  sidebarExpand: iconSvg('sidebarExpand', 16),
};

export const CLIENT_JS = `
/* ============================================================== helpers */
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
  return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
});
function num(n) { return n == null ? '0' : Number(n).toLocaleString(); }
function pct(n) { return (n == null || isNaN(n)) ? '0%' : Math.round(n) + '%'; }
function timeAgo(ms) {
  if (!ms) return String.fromCharCode(8212);
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return Math.round(s) + 's ago';
  if (s < 3600) return Math.round(s / 60) + 'm ago';
  if (s < 86400) return Math.round(s / 3600) + 'h ago';
  return Math.round(s / 86400) + 'd ago';
}
function fmtDate(ms) {
  if (!ms) return String.fromCharCode(8212);
  return new Date(ms).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}
function fmtDur(sec) {
  if (!sec) return '0s';
  if (sec < 60) return sec + 's';
  if (sec < 3600) return Math.round(sec / 60) + 'm';
  return (sec / 3600).toFixed(1) + 'h';
}
function debounce(fn, ms) { let t; return function () { const a = arguments; clearTimeout(t); t = setTimeout(function () { fn.apply(null, a); }, ms); }; }
const PLATE_RE = /^GJ[- ]?\\d{1,2}[- ]?[A-Z]{1,3}[- ]?\\d{1,4}$/i;
function $(sel, root) { return (root || document).querySelector(sel); }
function $all(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }

/* ================================================================ state */
let lastData = null;
const statsClientCache = new Map();
// The markup #content last had written into it, so a background refresh that changes nothing
// can leave the DOM alone entirely — see renderCurrentView.
let lastContentHtml = '';
let currentView = 'overview';
let rangeKey = 'today';
let rangeFrom = '', rangeTo = '';
let autoRefresh = true;
let refreshTimer = null;
let mountedCleanups = [];
let gpsSelectedPlate = '';
let activeRawBackgroundPoll = null;
const NAV_FLAT = NAV_JSON.reduce(function (a, g) { return a.concat(g.items); }, []);
const HASH_ALIASES = { realtime: 'health', traffic: 'apilogs', devices: 'people', corridor: 'buses', alerts: 'community', userlocations: 'riderdemand', sql: 'rawdata', telemetry: 'health', probes: 'health', settings: 'community' };

function istToday() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()); }
function shiftDay(day, delta) { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + delta); return d.toISOString().slice(0, 10); }
function mondayOf(day) { const d = new Date(day + 'T00:00:00Z'); const dow = d.getUTCDay(); const delta = dow === 0 ? -6 : 1 - dow; d.setUTCDate(d.getUTCDate() + delta); return d.toISOString().slice(0, 10); }
function rangeParams() {
  const today = istToday();
  if (rangeKey === 'today') return { from: today, to: today };
  if (rangeKey === 'yesterday') { const y = shiftDay(today, -1); return { from: y, to: y }; }
  if (rangeKey === 'thisweek') return { from: mondayOf(today), to: today };
  if (rangeKey === 'lastweek') { const lastMon = shiftDay(mondayOf(today), -7); const lastSun = shiftDay(lastMon, 6); return { from: lastMon, to: lastSun }; }
  if (rangeKey === 'custom') return (rangeFrom && rangeTo) ? { from: rangeFrom, to: rangeTo } : { days: '7' };
  if (rangeKey === 'all') return { days: '0' };
  const days = parseInt(rangeKey, 10) || 7;
  return { from: shiftDay(today, -(days - 1)), to: today };
}
/** The concrete from/to dates the current preset resolves to, for the date-picker display —
 * separate from rangeParams() because numeric-day presets send {days:N} to the API but still
 * have a real anchored date range worth showing the admin. */
function resolvedRangeDates() {
  const today = istToday();
  if (rangeKey === 'today') return { from: today, to: today };
  if (rangeKey === 'yesterday') { const y = shiftDay(today, -1); return { from: y, to: y }; }
  if (rangeKey === 'thisweek') return { from: mondayOf(today), to: today };
  if (rangeKey === 'lastweek') { const lastMon = shiftDay(mondayOf(today), -7); const lastSun = shiftDay(lastMon, 6); return { from: lastMon, to: lastSun }; }
  if (rangeKey === 'custom') return { from: rangeFrom, to: rangeTo };
  if (rangeKey === 'all') return { from: '', to: '' };
  const days = parseInt(rangeKey, 10) || 7;
  return { from: shiftDay(today, -(days - 1)), to: today };
}
/** The current range in words, for the band heading that labels range-scoped numbers. */
function rangeLabelText() {
  const preset = RANGE_PRESETS.filter(function (p) { return p.key === rangeKey; })[0];
  if (rangeKey === 'all') return 'all time';
  if (rangeKey === 'custom') return (rangeFrom && rangeTo) ? rangeFrom + ' to ' + rangeTo : 'custom range';
  if (preset && /^\\d+$/.test(rangeKey)) return 'last ' + rangeKey + ' days';
  return preset ? preset.label.toLowerCase() : 'selected range';
}
const RANGE_PRESETS = [
  { key: 'today', label: 'Today' }, { key: 'yesterday', label: 'Yesterday' },
  { key: 'thisweek', label: 'This week' }, { key: 'lastweek', label: 'Last week' },
  { key: '7', label: '7 days' }, { key: '14', label: '14 days' }, { key: '30', label: '30 days' }, { key: '90', label: '90 days' },
  { key: 'all', label: 'All time' },
];

let cmdPaletteOpen = false;
let cmdSelectedIndex = 0;
let cmdFilteredItems = [];

function toggleSidebarCollapsed() {
  const isCollapsed = document.body.classList.toggle('sidebar-collapsed');
  localStorage.setItem('admin.sidebarCollapsed', isCollapsed ? '1' : '0');
  const btn = $('#sidebar-toggle-btn');
  if (btn) btn.innerHTML = isCollapsed ? ICONS.sidebarExpand : ICONS.sidebarCollapse;
}

function applySidebarState() {
  const collapsed = localStorage.getItem('admin.sidebarCollapsed') === '1';
  if (collapsed) {
    document.body.classList.add('sidebar-collapsed');
    const btn = $('#sidebar-toggle-btn');
    if (btn) btn.innerHTML = ICONS.sidebarExpand;
  }
}

function positionRangePopover() {
  const pop = $('#range-popover');
  const btn = $('#range-picker-btn');
  if (!pop || !btn || pop.hasAttribute('hidden')) return;
  if (window.innerWidth <= 900) {
    pop.style.top = '';
    pop.style.right = '';
    pop.style.left = '';
    return;
  }
  const rect = btn.getBoundingClientRect();
  const rightOffset = Math.max(12, Math.round(window.innerWidth - rect.right));
  const topOffset = Math.round(rect.bottom + 6);
  pop.style.top = topOffset + 'px';
  pop.style.right = rightOffset + 'px';
  pop.style.left = 'auto';
}

function openRangePopover() {
  const pop = $('#range-popover');
  const backdrop = $('#range-backdrop');
  if (!pop) return;
  pop.removeAttribute('hidden');
  if (backdrop) backdrop.removeAttribute('hidden');
  const btn = $('#range-picker-btn');
  if (btn) btn.setAttribute('aria-expanded', 'true');
  const dates = resolvedRangeDates();
  const fromInput = $('#range-from');
  const toInput = $('#range-to');
  if (fromInput && dates.from && !fromInput.value) fromInput.value = dates.from;
  if (toInput && dates.to && !toInput.value) toInput.value = dates.to;
  positionRangePopover();
  if (window.innerWidth <= 900) {
    document.body.style.overflow = 'hidden';
  }
}

function closeRangePopover() {
  const pop = $('#range-popover');
  const backdrop = $('#range-backdrop');
  if (pop) pop.setAttribute('hidden', '');
  if (backdrop) backdrop.setAttribute('hidden', '');
  const btn = $('#range-picker-btn');
  if (btn) btn.setAttribute('aria-expanded', 'false');
  document.body.style.overflow = '';
}

function toggleRangePopover() {
  const pop = $('#range-popover');
  if (!pop) return;
  if (pop.hasAttribute('hidden')) openRangePopover();
  else closeRangePopover();
}

function applyCustomRange() {
  const f = $('#range-from').value, t = $('#range-to').value;
  if (!f || !t) return;
  rangeFrom = f; rangeTo = t; rangeKey = 'custom';
  closeRangePopover();
  load();
}

function openCommandPalette() {
  const backdrop = $('#cmd-palette-backdrop');
  if (!backdrop) return;
  backdrop.removeAttribute('hidden');
  cmdPaletteOpen = true;
  const input = $('#cmd-input');
  if (input) {
    input.value = '';
    input.focus();
  }
  filterCommandPalette('');
}

function closeCommandPalette() {
  const backdrop = $('#cmd-palette-backdrop');
  if (!backdrop) return;
  backdrop.setAttribute('hidden', '');
  cmdPaletteOpen = false;
}

function filterCommandPalette(q) {
  const query = (q || '').trim().toLowerCase();
  const listEl = $('#cmd-list');
  if (!listEl) return;
  const items = [];

  NAV_FLAT.forEach(function (it) {
    if (!query || it.title.toLowerCase().indexOf(query) !== -1 || (it.sub && it.sub.toLowerCase().indexOf(query) !== -1) || (it.group && it.group.toLowerCase().indexOf(query) !== -1)) {
      items.push({
        type: 'nav',
        title: it.title,
        sub: (it.group ? it.group + ' \u00B7 ' : '') + (it.sub || ''),
        icon: it.icon,
        id: it.id,
      });
    }
  });

  const actions = [
    { title: 'Run retention sweep now', sub: 'Prune aged telemetry & checkpoint SQLite WAL', icon: 'broom', action: function () { runTrigger('btn-maintain', '/admin/maintain', 'Retention sweep complete'); } },
    { title: 'Toggle live auto-refresh', sub: 'Pause or resume 20s polling cadence', icon: 'refresh', action: function () { const p = $('.live-pill'); if (p) p.click(); } },
    { title: 'Switch color theme', sub: 'Toggle between dark and light modes', icon: 'sun', action: function () { toggleTheme(); } },
  ];
  actions.forEach(function (act) {
    if (!query || act.title.toLowerCase().indexOf(query) !== -1 || act.sub.toLowerCase().indexOf(query) !== -1) {
      items.push({
        type: 'action',
        title: act.title,
        sub: act.sub,
        icon: act.icon,
        run: act.action,
      });
    }
  });

  if (query.length >= 2) {
    if (PLATE_RE.test(query) || /^[a-z0-9]{2,10}$/i.test(query)) {
      items.unshift({
        type: 'plate',
        title: 'Inspect bus plate: ' + query.toUpperCase(),
        sub: 'Open live telemetry & GPS trail drawer for bus ' + query.toUpperCase(),
        icon: 'bus',
        plate: query.toUpperCase(),
      });
    }
    items.push({
      type: 'station',
      title: 'Inspect station: ' + query,
      sub: 'Open geocode & alias records for ' + query,
      icon: 'pin',
      query: query,
    });
  }

  cmdFilteredItems = items;
  cmdSelectedIndex = 0;
  renderCommandList();
}

function renderCommandList() {
  const listEl = $('#cmd-list');
  if (!listEl) return;
  if (!cmdFilteredItems.length) {
    listEl.innerHTML = '<div class="empty" style="padding:24px 12px">No matching commands or pages</div>';
    return;
  }
  listEl.innerHTML = cmdFilteredItems.map(function (it, idx) {
    const isSelected = idx === cmdSelectedIndex;
    const iconSvgStr = ICONS[it.icon] || ICONS.grid;
    return '<div class="cmd-item' + (isSelected ? ' selected' : '') + '" data-cmd-idx="' + idx + '">' +
      '<div class="cmd-item-left">' +
      '<span class="cmd-item-icon">' + iconSvgStr + '</span>' +
      '<div class="cmd-item-text">' +
      '<span class="cmd-item-title">' + esc(it.title) + '</span>' +
      '<span class="cmd-item-sub">' + esc(it.sub) + '</span>' +
      '</div></div>' +
      '<span class="cmd-item-tag">' + (it.type === 'nav' ? 'Jump' : it.type === 'action' ? 'Action' : 'Lookup') + '</span>' +
      '</div>';
  }).join('');

  $all('.cmd-item', listEl).forEach(function (el) {
    el.addEventListener('click', function () {
      const idx = parseInt(el.dataset.cmdIdx, 10);
      executeCommand(cmdFilteredItems[idx]);
    });
  });
}

function executeCommand(it) {
  if (!it) return;
  closeCommandPalette();
  if (it.type === 'nav') {
    switchView(it.id);
  } else if (it.type === 'action' && typeof it.run === 'function') {
    it.run();
  } else if (it.type === 'plate') {
    inspectPlate(it.plate);
  } else if (it.type === 'station') {
    inspectStation(it.query);
  }
}

/* ================================================================ toasts */
function toast(msg, kind) {
  const c = $('.toast-container');
  const t = document.createElement('div');
  t.className = 'toast' + (kind ? ' ' + kind : '');
  t.textContent = msg;
  c.appendChild(t);
  setTimeout(function () { t.classList.add('out'); setTimeout(function () { t.remove(); }, 220); }, 3200);
}

/* =============================================================== theme */
function applyTheme() {
  const saved = localStorage.getItem('admin.theme') || 'system';
  if (saved === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', saved);
}
function toggleTheme() {
  const cur = localStorage.getItem('admin.theme') || 'system';
  const dark = cur === 'system' ? window.matchMedia('(prefers-color-scheme: dark)').matches : cur === 'dark';
  localStorage.setItem('admin.theme', dark ? 'light' : 'dark');
  applyTheme();
  renderThemeIcon();
}
function renderThemeIcon() {
  const btn = $('#theme-toggle'); if (!btn) return;
  const cur = localStorage.getItem('admin.theme') || 'system';
  const dark = cur === 'system' ? window.matchMedia('(prefers-color-scheme: dark)').matches : cur === 'dark';
  btn.innerHTML = dark ? ICONS.moon : ICONS.sun;
}

/* ============================================================= fetching */
/** True while the admin has a form control inside #content focused — a background refresh
 * must never remount underneath that (it would steal focus and wipe whatever they're typing). */
function contentEngaged() {
  const el = document.activeElement;
  const content = document.getElementById('content');
  if (!el || !content || !content.contains(el)) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
}
/**
 * Read a response that is supposed to be JSON, and say something useful when it is not.
 *
 * Every one of these endpoints was calling res.json() straight out, so anything that answered
 * with a page instead of data — Cloudflare's 502/504, nginx's, or this dashboard's own login
 * screen after a session lapsed — surfaced as an "Unexpected token" JSON parse failure naming
 * a DOCTYPE. That reports the parser's problem, not the owner's: it reads like corrupt data
 * when it actually means the request never arrived, or arrived and timed out.
 *
 * Note for anyone editing this file: no backticks in here. The whole script sits inside a
 * template literal, so one in a comment ends it and takes the page down — which is what
 * scripts/test-admin-page.mjs caught when this comment first quoted the error verbatim.
 *
 * /admin/stats is the one that provokes it — three quarters of a megabyte off about fifty
 * synchronous SQLite calls against a database well past half a gigabyte, which is exactly the
 * shape of request an edge proxy gives up on.
 */
async function readJson(res) {
  if (res.status === 401) { location.replace('/admin'); throw new Error('Signed out'); }
  const body = await res.text();
  const head = body.slice(0, 400).trim();
  if (!head.startsWith('{') && !head.startsWith('[')) {
    throw new Error(res.ok
      ? 'the server sent a page instead of data (HTTP ' + res.status + ') \u2014 the request most likely timed out'
      : 'HTTP ' + res.status + (res.statusText ? ' ' + res.statusText : ''));
  }
  try {
    return JSON.parse(body);
  } catch (e) {
    throw new Error('HTTP ' + res.status + ' \u2014 the response was not valid JSON');
  }
}

async function load(opts) {
  const background = !!(opts && opts.background);
  const force = !!(opts && opts.force);
  // On background refresh, skip polling if on a static or rangeless view — fetching /admin/stats
  // every 20s when the user is browsing aliases, raw data, or sponsors wastes the server's time
  // and the connection. Only overview, health, apilogs, and gpstracks have live telemetry.
  if (background && !BACKGROUND_VIEWS[currentView]) {
    return;
  }
  const btn = $('.refresh-btn');
  const topLoader = $('#top-loader');
  if (btn && !background) btn.classList.add('spinning');
  try {
    const p = rangeParams();
    const qs = new URLSearchParams(p).toString();

    // Instant SWR client-side cache response: if cached, render immediately!
    const cached = statsClientCache.get(qs);
    const isFresh = cached && (Date.now() - cached.ts < 30000);

    if (cached && !force && !background) {
      lastData = cached.data;
      renderShell();
      renderCurrentView();
      if (isFresh) {
        if (btn) btn.classList.remove('spinning');
        return;
      }
    }

    if (topLoader && !background) {
      topLoader.hidden = false;
    }

    const loadStart = performance.now();
    const res = await fetch('/admin/stats?' + qs, { credentials: 'same-origin' });
    if (res.status === 401) { location.replace('/admin'); return; }
    lastData = await readJson(res);
    statsClientCache.set(qs, { ts: Date.now(), data: lastData });
    renderShell();
    if (!background) {
      const elapsed = Math.round(performance.now() - loadStart);
      var stampEl = $('#top-stamp');
      if (stampEl) stampEl.textContent = 'Updated ' + new Date().toLocaleTimeString() + ' (' + elapsed + 'ms)';
      renderCurrentView();
    } else {
      updateCurrentView(lastData);
    }
  } catch (e) {
    if (!background) toast('Failed to load: ' + e.message, 'bad');
  } finally {
    if (btn) btn.classList.remove('spinning');
    if (topLoader) topLoader.hidden = true;
  }
}

function updateCurrentView(d) {
  const view = VIEWS[currentView];
  if (!view) return;
  if (typeof view.update === 'function') {
    try { view.update(d); } catch (e) {}
  } else if (currentView === 'gpstracks' && gpsSelectedPlate) {
    const input = $('#gps-search');
    if (document.activeElement !== input) {
      loadGpsTrail(gpsSelectedPlate);
    }
  } else if (currentView === 'rawdata' && typeof activeRawBackgroundPoll === 'function') {
    activeRawBackgroundPoll();
  }
}

/**
 * Views whose data does not come from /admin/stats and therefore ignores the date range
 * entirely: /admin/raw, /admin/aliases and /admin/gps-trail take a page, a search and a plate,
 * and no from/to at all. Leaving the range picker sitting above them implied a filter that was
 * never applied — the control looked live, responded to clicks, and changed nothing on screen.
 */
const RANGELESS_VIEWS = { rawdata: 1, aliases: 1, gpstracks: 1, sponsors: 1 };
/** Views where the 20s background poll should still fire. Everything else skips the fetch. */
const BACKGROUND_VIEWS = { overview: 1, health: 1, apilogs: 1, gpstracks: 1, rawdata: 1 };

function renderShell() {
  const d = lastData; if (!d) return;
  const v = NAV_FLAT.filter(function (x) { return x.id === currentView; })[0];
  $('#top-title').textContent = v ? v.title : 'Overview';
  $('#top-sub').textContent = v && v.sub ? v.sub : '';
  const bcGroup = $('#top-bc-group');
  if (bcGroup) bcGroup.textContent = v && v.group ? v.group : 'Live';
  const bcView = $('#top-bc-view');
  if (bcView) bcView.textContent = v ? v.title : 'Overview';

  const isRangeless = Boolean(RANGELESS_VIEWS[currentView]);
  const rangeRow = $('.top-range-row');
  if (rangeRow) rangeRow.hidden = isRangeless;
  const rangelessBadge = $('#rangeless-badge');
  if (rangelessBadge) rangelessBadge.hidden = !isRangeless;

  const rangeSum = $('#range-summary');
  if (rangeSum) rangeSum.textContent = rangeLabelText();

  $('#top-stamp').textContent = 'Updated ' + new Date().toLocaleTimeString();
  $all('.range button, .range-presets-grid button').forEach(function (b) {
    b.classList.toggle('on', b.dataset.range === rangeKey);
  });
  const fromEl = $('#range-from'), toEl = $('#range-to');
  if (fromEl && toEl && document.activeElement !== fromEl && document.activeElement !== toEl) {
    const resolved = resolvedRangeDates();
    fromEl.value = resolved.from; toEl.value = resolved.to;
  }

  // Update incident strip
  const s = systemState(d.uptime);
  const incEl = $('#incident-strip');
  if (incEl) {
    if (s.level === 'good') {
      if (currentView === 'overview') {
        incEl.innerHTML = '<div class="incident-strip-inner good"><span class="incident-orb good"></span><span class="incident-text"><b>All systems operational</b> ' + String.fromCharCode(183) + ' ' + s.total + ' of ' + s.total + ' upstream methods answering normally</span></div>';
      } else {
        incEl.innerHTML = '';
      }
    } else if (s.level === 'warn') {
      incEl.innerHTML = '<div class="incident-strip-inner warn"><span class="incident-orb warn"></span><span class="incident-text"><b>' + (s.degraded.length === 1 ? '1 service degraded' : s.degraded.length + ' services degraded') + ':</b> ' + esc(s.degraded.map(function (r) { return r.name || r.method; }).join(', ')) + ' ' + String.fromCharCode(183) + ' ' + s.ok + ' of ' + s.total + ' operational</span><button type="button" class="incident-goto" data-goto="health">View details &rarr;</button></div>';
    } else {
      incEl.innerHTML = '<div class="incident-strip-inner bad"><span class="incident-orb bad"></span><span class="incident-text"><b>Incident detected:</b> ' + esc(s.down.map(function (r) { return r.name || r.method; }).join(', ')) + ' unreachable ' + String.fromCharCode(183) + ' ' + s.ok + ' of ' + s.total + ' operational</span><button type="button" class="incident-goto" data-goto="health">View details &rarr;</button></div>';
    }
    wireGotoButtons();
  }

  // Update notification bell dot
  const bellDot = $('#ops-bell-dot');
  if (bellDot) {
    const hasAlerts = s.level !== 'good' || (d.telemetry && d.telemetry.clientErrorsCount > 10) || (d.feedback && d.feedback.open > 0);
    bellDot.hidden = !hasAlerts;
  }

  // Update navigation badges
  const healthBadge = $('#nav-badge-health');
  if (healthBadge) {
    const issues = s.degraded.length + s.down.length;
    healthBadge.hidden = issues === 0;
    healthBadge.textContent = issues ? String(issues) : '';
    healthBadge.className = 'nav-badge ' + (s.down.length ? 'bad' : 'warn');
  }
  const fbBadge = $('#nav-badge-feedback');
  if (fbBadge && d.feedback) {
    fbBadge.hidden = !d.feedback.open;
    fbBadge.textContent = d.feedback.open ? String(d.feedback.open) : '';
    fbBadge.className = 'nav-badge warn';
  }
  const repBadge = $('#nav-badge-community');
  if (repBadge && d.community) {
    repBadge.hidden = !d.community.reports;
    repBadge.textContent = d.community.reports ? String(d.community.reports) : '';
    repBadge.className = 'nav-badge neutral';
  }
  const errBadge = $('#nav-badge-searchintel');
  if (errBadge && d.telemetry) {
    errBadge.hidden = !d.telemetry.clientErrorsCount;
    errBadge.textContent = d.telemetry.clientErrorsCount ? String(d.telemetry.clientErrorsCount) : '';
    errBadge.className = 'nav-badge bad';
  }
}

/* ========================================================= view switch */
function teardown() {
  activeRawBackgroundPoll = null;
  mountedCleanups.forEach(function (c) { try { c(); } catch (e) {} });
  mountedCleanups = [];
  Object.keys(activeMaps).forEach(disposeMap);
}
function switchView(id) {
  if (!VIEWS[id]) id = 'overview';
  teardown();
  closeRangePopover();
  closeCommandPalette();
  currentView = id;
  location.hash = id;
  $all('#nav button').forEach(function (b) { b.classList.toggle('on', b.dataset.view === id); });
  closeSidebarMobile();
  closeDrawer();
  renderShell();
  renderCurrentView();
  var contentEl = $('.content');
  if (contentEl) contentEl.scrollTop = 0;
  if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);
}
function renderCurrentView(opts) {
  if (!lastData) return;
  const view = VIEWS[currentView] || VIEWS.overview;
  const html = view.render(lastData);
  // A background refresh runs every 20s whether or not anything moved. Rewriting #content when
  // the markup is byte-identical tore down and rebuilt the whole view for no visible change —
  // losing scroll position inside long tables, any text selection, hover state, and re-mounting
  // the charts and maps (which disposeMap only cleans up on a real view switch, so those leaked
  // three times a minute). An explicit re-render — switching view, changing the range, pressing
  // refresh — always writes, because the view or its shape may differ even when this string
  // does not.
  const force = !(opts && opts.background);
  if (!force && html === lastContentHtml) return;
  $('#content').innerHTML = html;
  lastContentHtml = html;
  if (view.mount) view.mount(lastData);
}
function setRange(key) {
  rangeKey = key;
  renderRangePicker();
  closeRangePopover();
  load();
}
function setCustomRange() {
  const f = $('#range-from').value, t = $('#range-to').value;
  if (!f || !t) return;
  rangeFrom = f; rangeTo = t; rangeKey = 'custom';
  renderRangePicker();
  load();
}

/* ======================================================= pagination & table */
const DEFAULT_PAGE_SIZES = [10, 25, 50, 100, 200, 500, 1000, 2000];

function getStoredPageSize(fallback) {
  try {
    const s = localStorage.getItem('admin.pageSize');
    if (!s) return fallback;
    if (s === 'all') return 'all';
    const n = parseInt(s, 10);
    return isNaN(n) || n <= 0 ? fallback : n;
  } catch (e) {
    return fallback;
  }
}

function setStoredPageSize(size) {
  try {
    localStorage.setItem('admin.pageSize', String(size));
  } catch (e) {}
}

function pageSizeSelectHtml(currentSize, customSizes) {
  const set = new Set(DEFAULT_PAGE_SIZES);
  if (Array.isArray(customSizes)) {
    for (const s of customSizes) {
      const n = parseInt(s, 10);
      if (!isNaN(n) && n > 0) set.add(n);
    }
  }
  const currNum = parseInt(currentSize, 10);
  if (!isNaN(currNum) && currNum > 0) set.add(currNum);
  const sorted = Array.from(set).sort(function (a, b) { return a - b; });
  const isAll = currentSize === 'all';
  let optsHtml = sorted.map(function (sz) {
    return '<option value="' + sz + '"' + (!isAll && currNum === sz ? ' selected' : '') + '>' + sz + '</option>';
  }).join('');
  optsHtml += '<option value="all"' + (isAll ? ' selected' : '') + '>All</option>';
  return '<label class="page-size-label"><span>Per page:</span><select class="page-size-select">' + optsHtml + '</select></label>';
}

function tableComp(container, opts) {
  let sortKey = opts.defaultSort || (opts.columns[0] && opts.columns[0].key);
  let sortDir = opts.defaultDir || 'desc';
  let query = '';
  let page = 1;
  let pageSize = getStoredPageSize(opts.pageSize || 1000);
  function filtered() {
    let rows = opts.rows;
    if (query) {
      const q = query.toLowerCase();
      rows = rows.filter(function (r) {
        return opts.columns.some(function (c) { return String(r[c.key] == null ? '' : r[c.key]).toLowerCase().indexOf(q) !== -1; });
      });
    }
    if (sortKey) {
      rows = rows.slice().sort(function (a, b) {
        const av = a[sortKey], bv = b[sortKey];
        const cmp = (typeof av === 'number' && typeof bv === 'number') ? av - bv : String(av == null ? '' : av).localeCompare(String(bv == null ? '' : bv));
        return sortDir === 'asc' ? cmp : -cmp;
      });
    }
    return rows;
  }
  function render() {
    const tblEl = container.querySelector('.tbl');
    const scrollY = tblEl ? tblEl.scrollTop : 0;
    const scrollX = tblEl ? tblEl.scrollLeft : 0;
    const rows = filtered();
    const isAll = pageSize === 'all';
    const effectivePageSize = isAll ? Math.max(1, rows.length) : Number(pageSize);
    const pages = isAll ? 1 : Math.max(1, Math.ceil(rows.length / effectivePageSize));
    page = Math.min(page, pages);
    const pageRows = isAll ? rows : rows.slice((page - 1) * effectivePageSize, page * effectivePageSize);
    const gridCols = opts.columns.map(function (c) { return c.width || '1fr'; }).join(' ');
    let html = '';
    if (opts.search !== false || opts.actions || opts.pageSizeSelector !== false) {
      html += '<div class="table-toolbar">';
      html += opts.search !== false
        ? '<div class="table-search-wrap">' + ICONS.search + '<input class="table-search" placeholder="Search' + String.fromCharCode(8230) + '" value="' + esc(query) + '"></div>'
        : '<div></div>';
      html += '<div class="table-actions">' + pageSizeSelectHtml(pageSize, [opts.pageSize || 1000]) + (opts.actions || '') + '</div></div>';
    }
    html += '<div class="tbl-container"><div class="tbl">';
    html += '<div class="tr th" style="grid-template-columns:' + gridCols + '">' +
      opts.columns.map(function (c) {
        return '<span data-sort="' + c.key + '">' + esc(c.label) + (sortKey === c.key ? (sortDir === 'asc' ? ' \\u25B2' : ' \\u25BC') : '') + '</span>';
      }).join('') + '</div>';
    html += pageRows.length ? pageRows.map(function (r) {
      const idv = r[opts.idKey || 'id'];
      return '<div class="tr' + (opts.onRowClick ? ' clickable' : '') + '" style="grid-template-columns:' + gridCols + '" data-id="' + esc(idv == null ? '' : idv) + '">' +
        opts.columns.map(function (c) {
          const raw = r[c.key];
          return '<span title="' + esc(raw == null ? '' : raw) + '">' + (c.render ? c.render(r) : esc(raw == null ? '' : raw)) + '</span>';
        }).join('') + '</div>';
    }).join('') : '<div class="empty">No rows</div>';
    html += '</div><div class="tbl-foot"><span>' + rows.length.toLocaleString() + ' rows</span>' +
      '<div class="tbl-foot-controls">' +
      pageSizeSelectHtml(pageSize, [opts.pageSize || 1000]) +
      '<div class="pager"><button class="btn-sm" data-pg="prev"' + (page <= 1 ? ' disabled' : '') + '>\\u2190</button><span>' + page + ' / ' + pages + '</span><button class="btn-sm" data-pg="next"' + (page >= pages ? ' disabled' : '') + '>\\u2192</button></div></div></div></div>';
    // Only restore focus if the user was already typing here — landing on this view fresh (a
    // sidebar click, a periodic refresh) must never grab focus into the search box on its own.
    const wasFocused = document.activeElement === container.querySelector('.table-search');
    container.innerHTML = html;
    const newTblEl = container.querySelector('.tbl');
    if (newTblEl && (scrollY > 0 || scrollX > 0)) {
      newTblEl.scrollTop = scrollY;
      newTblEl.scrollLeft = scrollX;
    }
    const search = container.querySelector('.table-search');
    if (search) {
      search.addEventListener('input', debounce(function (e) { query = e.target.value; page = 1; render(); }, 250));
      if (wasFocused) { search.focus(); search.setSelectionRange(query.length, query.length); }
    }
    container.querySelectorAll('[data-sort]').forEach(function (elx) {
      elx.addEventListener('click', function () {
        const k = elx.dataset.sort;
        if (sortKey === k) sortDir = sortDir === 'asc' ? 'desc' : 'asc'; else { sortKey = k; sortDir = 'desc'; }
        render();
      });
    });
    container.querySelectorAll('.page-size-select').forEach(function (pz) {
      pz.addEventListener('change', function (e) {
        pageSize = e.target.value === 'all' ? 'all' : Number(e.target.value);
        setStoredPageSize(pageSize);
        page = 1;
        render();
      });
    });
    const prev = container.querySelector('[data-pg="prev"]'), next = container.querySelector('[data-pg="next"]');
    if (prev) prev.addEventListener('click', function () { if (page > 1) { page--; render(); } });
    if (next) next.addEventListener('click', function () { if (page < pages) { page++; render(); } });
    if (opts.onRowClick) container.querySelectorAll('.tr.clickable').forEach(function (elx) {
      elx.addEventListener('click', function () { opts.onRowClick(elx.dataset.id); });
    });
    if (opts.afterRender) opts.afterRender(container, pageRows);
  }
  render();
  return { refresh: render };
}

/*
 * A tableComp fed from /admin/telemetry instead of from the polled stats payload.
 *
 * The diagnostics tables used to show whatever slice /admin/stats happened to carry, which made
 * "how far back can I look" a function of how big a payload we are willing to resend every 20s.
 * This seeds from that slice so the table paints instantly, then fetches real pages behind it —
 * so sorting and searching still work across everything loaded (tableComp does both client-side,
 * which is far better than paging blind), and "Load more" is there when there is genuinely more.
 */
function loadTelemetryTable(container, opts) {
  var rows = (opts.seed || []).slice();
  var total = rows.length;
  var pageNo = 0;
  var busy = false;

  function actionsHtml() {
    if (busy) return '<span class="muted">loading' + String.fromCharCode(8230) + '</span>';
    if (total > rows.length) {
      return '<button class="btn-sm" data-load-more>Load more (' + rows.length.toLocaleString() +
        ' of ' + total.toLocaleString() + ')</button>';
    }
    return total ? '<span class="muted">all ' + total.toLocaleString() + ' loaded</span>' : '';
  }

  function draw() {
    tableComp(container, Object.assign({}, opts, {
      rows: rows,
      actions: actionsHtml(),
      onRowClick: opts.onRowClick ? function (id) { opts.onRowClick(id, rows); } : undefined,
      afterRender: function (c, pageRows) {
        var more = c.querySelector('[data-load-more]');
        if (more) more.addEventListener('click', function () { fetchPage(pageNo + 1); });
        if (opts.afterRender) opts.afterRender(c, pageRows, rows);
      },
    }));
  }

  async function fetchPage(n) {
    if (busy) return;
    busy = true;
    draw();
    try {
      const lim = String(opts.limit || 100);
      const qs = new URLSearchParams({ table: opts.table, page: String(n), limit: lim }).toString();
      const res = await fetch('/admin/telemetry?' + qs, { credentials: 'same-origin' });
      if (res.status === 401) { location.replace('/admin'); return; }
      const data = await readJson(res);
      const got = data.rows || [];
      // Never let an empty answer blank a table that is already showing the seed. A first page
      // that legitimately has nothing also has total 0, so the two cases stay distinguishable.
      if (n <= 1 && !got.length && rows.length && (data.total || 0) > 0) {
        toast('Kept the cached rows: history request came back empty', 'bad');
        return;
      }
      total = data.total || 0;
      rows = n <= 1 ? got : rows.concat(got);
      pageNo = n;
    } catch (e) {
      toast('Could not load full history: ' + e.message, 'bad');
    } finally {
      busy = false;
      draw();
    }
  }

  draw();
  fetchPage(1);
}

/* =============================================================== cards */
/**
 * A single headline number. \`key\` names the tile so the 20s background refresh can find it.
 *
 * The update hooks used to address tiles by position into \`$all('.kpis .kpi-val')\` — a selector
 * that matched nothing, because this markup emitted \`.big\` and never \`.kpi-val\`. The guard
 * \`if (kpis.length >= 7)\` then quietly did nothing, so every headline number on the dashboard
 * stayed frozen between view switches while the toolbar went on claiming "Live (20s)". A named
 * key also survives reordering a row, which an index does not.
 */
function kpiCard(title, big, sub, key) {
  return '<div class="card"' + (key ? ' data-kpi="' + esc(key) + '"' : '') + '>' +
    '<div class="card-head"><h2>' + esc(title) + '</h2></div>' +
    '<div class="big kpi-val">' + big + '</div><div class="kpi-sub">' + (sub || '') + '</div></div>';
}

/** Rewrites one named KPI in place, if the current view happens to show it. */
function setKpi(key, big, sub) {
  const host = $('[data-kpi="' + key + '"]');
  if (!host) return;
  const val = host.querySelector('.kpi-val');
  if (val) val.innerHTML = big;
  if (sub != null) {
    const s = host.querySelector('.kpi-sub');
    if (s) s.innerHTML = sub;
  }
}

/**
 * A KPI row whose column count is the number of cards in it.
 *
 * The old \`.grid.kpis\` was \`repeat(auto-fit, minmax(175px, 1fr))\`, which packs as many as will
 * fit and leaves the remainder stranded — seven KPIs on Overview rendered as six across and a
 * lone seventh on its own line, reading like a different section rather than the last tile.
 * Passing the count lets CSS divide the row evenly and step down in whole rows.
 */
function kpiGrid(cards) {
  const n = Math.min(cards.length, 5);
  return '<div class="grid kpis kpis-' + n + '">' + cards.join('') + '</div>';
}

/** A quiet heading that separates two bands of content within one view. */
function bandLabel(text, hint) {
  return '<div class="band-label"><span>' + esc(text) + '</span>' +
    (hint ? '<span class="band-hint">' + esc(hint) + '</span>' : '') + '</div>';
}

/**
 * Reduces the per-method uptime rows to one answer: is anything wrong right now?
 *
 * This is the question the dashboard exists to answer first, and it was the hardest thing on it
 * to find — a down service showed up as a muted "5 / 7" in the seventh KPI tile and a small red
 * badge in a table three screens further down. Both are true and neither is an alarm.
 */
function systemState(rows) {
  const list = rows || [];
  const down = list.filter(function (r) { return r.state === 'down'; });
  const degraded = list.filter(function (r) { return r.state === 'degraded'; });
  const level = down.length ? 'bad' : degraded.length ? 'warn' : 'good';
  return { level: level, down: down, degraded: degraded, ok: list.length - down.length - degraded.length, total: list.length };
}

function statusBannerHtml(d, opts) {
  opts = opts || {};
  const s = systemState(d.uptime);
  if (!s.total) return '';
  const nameList = function (rows) {
    return rows.map(function (r) { return esc(r.name || r.method || 'unknown'); }).join(', ');
  };
  let headline, detail;
  if (s.level === 'good') {
    headline = 'All upstream services responding';
    detail = s.total + ' of ' + s.total + ' answering normally' + (d.tracker.backingOff ? ' · tracker is backing off' : '');
  } else if (s.level === 'warn') {
    headline = (s.degraded.length === 1 ? '1 service is slow' : s.degraded.length + ' services are slow');
    detail = nameList(s.degraded) + ' · ' + s.ok + ' of ' + s.total + ' still normal';
  } else {
    headline = (s.down.length === 1 ? '1 service is down' : s.down.length + ' services are down');
    detail = nameList(s.down)
      + (s.degraded.length ? ' · slow: ' + nameList(s.degraded) : '')
      + ' · ' + s.ok + ' of ' + s.total + ' still normal';
  }
  // The button is omitted on the view it would navigate to, so the banner never offers to take
  // you where you already are.
  const action = opts.hideAction ? ''
    : '<button type="button" class="status-action" data-goto="health">Open fleet &amp; uptime</button>';
  return '<div class="status-banner ' + s.level + '" role="status" data-status-banner>' +
    '<span class="status-orb"></span>' +
    '<div class="status-text"><b>' + esc(headline) + '</b><span>' + detail + '</span></div>' +
    action + '</div>';
}

/**
 * Swaps the banner in place on a background refresh.
 *
 * A status line that only tells the truth at the moment you switched views is worse than no
 * status line, so this runs from every update() hook that renders one.
 */
function refreshStatusBanner(d, opts) {
  const host = $('[data-status-banner]');
  if (!host) return;
  const next = statusBannerHtml(d, opts);
  if (!next) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = next;
  const fresh = tmp.querySelector('[data-status-banner]');
  if (!fresh || fresh.outerHTML === host.outerHTML) return;
  host.className = fresh.className;
  host.innerHTML = fresh.innerHTML;
  wireGotoButtons(host);
}

/** Wires any "jump to this view" button inside a container. */
function wireGotoButtons(root) {
  $all('[data-goto]', root).forEach(function (b) {
    b.addEventListener('click', function () { switchView(b.dataset.goto); });
  });
}
/** "+12% vs previous period" / "-8% vs previous period" — null when there's nothing to compare (All time). */
function deltaBadge(current, previous) {
  if (previous == null) return '';
  if (!previous) return current ? '<span class="badge good">new</span>' : '';
  const change = Math.round(((current - previous) / previous) * 100);
  if (change === 0) return '<span class="badge neutral">flat</span>';
  const cls = change > 0 ? 'good' : 'bad';
  const sign = change > 0 ? '+' : '';
  return '<span class="badge ' + cls + '">' + sign + change + '% vs prior</span>';
}
function card(title, inner, opts) {
  opts = opts || {};
  // opts.sub is a one-line explanation under the title, for charts whose axis labels cannot carry
  // their own meaning — "what riders do first" is not self-evident from a bar called
  // "(no action taken)". Callers passed it before this existed and it was silently dropped.
  return '<div class="card' + (opts.cls ? ' ' + opts.cls : '') + '"' + (opts.style ? ' style="' + opts.style + '"' : '') + '>' +
    '<div class="card-head"><h2>' + esc(title) + '</h2>' + (opts.action || '') + '</div>' +
    (opts.sub ? '<div class="card-sub">' + esc(opts.sub) + '</div>' : '') + inner + '</div>';
}
function chartCanvas(id, opts) {
  return '<div id="' + id + '" class="chart-canvas-wrap' + (opts && opts.short ? ' short' : '') + '" style="position:relative"></div>';
}

/* ================================================================ drawer */
function openDrawer(title, sub, bodyHtml) {
  $('#drawer-title').textContent = title;
  $('#drawer-sub').textContent = sub || '';
  $('#drawer-body').innerHTML = bodyHtml;
  $('#drawer-overlay').classList.add('open');
  $('#drawer').classList.add('open');
}
function closeDrawer() {
  $('#drawer-overlay').classList.remove('open');
  $('#drawer').classList.remove('open');
}
/** Elapsed time between two events, as a short "+3s" / "+4.2m" label — how long the rider
    spent between one action and the next, not just when each one happened. */
function elapsedLabel(ms) {
  if (ms == null || ms < 0) return '';
  if (ms < 1000) return '+' + ms + 'ms';
  if (ms < 60000) return '+' + (ms / 1000).toFixed(1) + 's';
  if (ms < 3600000) return '+' + (ms / 60000).toFixed(1) + 'm';
  return '+' + (ms / 3600000).toFixed(1) + 'h';
}
function eventTimeline(path) {
  if (!path || !path.length) return '<div class="empty">No events recorded</div>';
  return '<div class="timeline">' + path.map(function (e, i) {
    const kind = e.name.indexOf('screen:') === 0 ? 'screen' : e.name.indexOf('act:') === 0 ? 'act' : e.name.indexOf('err:') === 0 ? 'err' : e.name.indexOf('set:') === 0 ? 'set' : '';
    const gap = i > 0 ? elapsedLabel(e.at - path[i - 1].at) : '';
    return '<div class="timeline-step"><div class="timeline-dot ' + kind + '"></div><div class="timeline-content">' +
      '<div class="timeline-head"><span class="timeline-name">' + esc(e.name) + '</span><span class="timeline-time">' + fmtDate(e.at) + (gap ? ' <span style="color:var(--accent)">' + gap + '</span>' : '') + '</span></div>' +
      (e.detail ? '<div class="timeline-detail">' + esc(e.detail) + '</div>' : '') + '</div></div>';
  }).join('') + '</div>';
}
async function inspectSession(id) {
  openDrawer('Session', id, '<div class="empty">Loading' + String.fromCharCode(8230) + '</div>');
  try {
    const res = await fetch('/admin/session-detail?id=' + encodeURIComponent(id), { credentials: 'same-origin' });
    if (!res.ok) { $('#drawer-body').innerHTML = '<div class="empty">Session not found</div>'; return; }
    const s = await readJson(res);
    let html = '<div class="grid one" style="margin-bottom:14px">';
    html += '<div class="kv"><span>Device</span><b>' + esc(s.device.slice(0, 10)) + String.fromCharCode(8230) + '</b></div>';
    html += '<div class="kv"><span>Platform</span><b>' + esc(s.platform) + (s.standalone ? ' (installed)' : '') + '</b></div>';
    html += '<div class="kv"><span>Language</span><b>' + esc(s.lang || '—') + '</b></div>';
    html += '<div class="kv"><span>Entry</span><b>' + esc(s.entry || '—') + '</b></div>';
    html += '<div class="kv"><span>City</span><b>' + esc(s.city || '—') + '</b></div>';
    html += '<div class="kv"><span>Duration</span><b>' + fmtDur(Math.round((s.last_at - s.started_at) / 1000)) + '</b></div>';
    html += '<div class="kv"><span>Events</span><b>' + num(s.events) + '</b></div>';
    html += '</div><h2 style="font-size:11px;text-transform:uppercase;letter-spacing:.6px;color:var(--ink-3);margin:0 0 4px">Journey</h2>';
    html += eventTimeline(s.path);
    $('#drawer-body').innerHTML = html;
  } catch (e) { $('#drawer-body').innerHTML = '<div class="empty">Failed to load session</div>'; }
}
async function inspectPlate(plate) {
  openDrawer(plate, 'Bus', '<div class="empty">Loading' + String.fromCharCode(8230) + '</div>');
  try {
    const res = await fetch('/admin/gps-trail?plate=' + encodeURIComponent(plate) + '&limit=60', { credentials: 'same-origin' });
    const data = await readJson(res);
    const pts = data.points || [];
    let html = '';
    if (pts.length) {
      html += '<div class="kv"><span>Recent fixes</span><b>' + pts.length + '</b></div>';
      html += '<div class="kv"><span>Last seen</span><b>' + fmtDate(pts[0].at) + '</b></div>';
      html += '<div class="kv"><span>Last speed</span><b>' + Math.round(pts[0].speed || 0) + ' km/h</b></div>';
      html += '<div id="drawer-gps-map" class="map-wrap" style="margin:12px 0"></div>';
    } else {
      html += '<div class="empty">No recorded positions for this plate yet</div>';
    }
    html += '<div class="table-actions" style="margin-top:10px"><button class="btn-sm" type="button" id="drawer-open-gps" data-plate="' + esc(plate) + '">Open in GPS Tracks</button></div>';
    $('#drawer-body').innerHTML = html;
    if (pts.length) {
      mountGpsTrailMap('drawer-gps-map', pts);
      setTimeout(function () {
        if (activeMaps['drawer-gps-map']) activeMaps['drawer-gps-map'].invalidateSize();
      }, 250);
    }
    const openBtn = $('#drawer-open-gps');
    if (openBtn) openBtn.addEventListener('click', function () {
      const p = openBtn.dataset.plate;
      switchView('gpstracks');
      setTimeout(function () { loadGpsTrail(p); }, 50);
    });
  } catch (e) { $('#drawer-body').innerHTML = '<div class="empty">Failed to load trail</div>'; }
}
async function inspectStation(query) {
  openDrawer(query, 'Station', '<div class="empty">Loading' + String.fromCharCode(8230) + '</div>');
  try {
    const res = await fetch('/admin/raw/stations?search=' + encodeURIComponent(query) + '&limit=15', { credentials: 'same-origin' });
    const data = await readJson(res);
    const rows = data.rows || [];
    if (!rows.length) { $('#drawer-body').innerHTML = '<div class="empty">No matching station</div>'; return; }
    $('#drawer-body').innerHTML = rows.map(function (r) {
      return '<div class="card" style="margin-bottom:8px"><div style="font-weight:700;margin-bottom:4px">' + esc(r.name) + '</div>' +
        '<div class="kv"><span>Gujarati</span><b>' + esc(r.name_gu || '—') + '</b></div>' +
        '<div class="kv"><span>Station id</span><b>' + esc(r.id) + '</b></div>' +
        '<div class="kv"><span>Position</span><b>' + (r.lat ? Number(r.lat).toFixed(4) + ', ' + Number(r.lng).toFixed(4) : 'unplaced') + '</b></div>' +
        '<div class="kv"><span>Source</span><b>' + esc(r.source || '—') + '</b></div></div>';
    }).join('');
  } catch (e) { $('#drawer-body').innerHTML = '<div class="empty">Search failed</div>'; }
}
async function inspectRawRow(table, row) {
  if (table === 'feedback') { inspectFeedback(row); return; }
  const keys = Object.keys(row || {});
  let html = '<div class="raw-row-drawer">';
  html += '<div class="table-actions" style="margin-bottom:12px;display:flex;justify-content:space-between;align-items:center">';
  html += '<span class="badge neutral">' + esc(table) + ' record</span>';
  html += '<button type="button" class="btn-sm" id="btn-copy-raw-json">' + (ICONS.copy || '') + ' Copy JSON</button>';
  html += '</div>';
  html += '<div class="grid one" style="margin-bottom:14px">';
  keys.forEach(function (k) {
    const v = row[k];
    let valStr = v == null ? '<span class="muted">\u2014</span>' : esc(typeof v === 'object' ? JSON.stringify(v) : v);
    if ((k.endsWith('_at') || k === 'at' || k === 'timestamp') && typeof v === 'number' && v > 1000000000000) {
      valStr = fmtDate(v) + ' <span class="muted">(' + timeAgo(v) + ')</span>';
    }
    html += '<div class="kv"><span>' + esc(k) + '</span><b>' + valStr + '</b></div>';
  });
  html += '</div>';
  html += '<div class="field-label" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.6px;color:var(--ink-3);margin-bottom:6px">Raw JSON payload</div>';
  html += '<div class="code-box" id="raw-row-json-box">' + esc(JSON.stringify(row, null, 2)) + '</div>';
  html += '</div>';

  openDrawer(table + ' #' + (row && row.id != null ? row.id : 'record'), 'Database Record', html);

  const copyBtn = $('#btn-copy-raw-json');
  if (copyBtn) {
    copyBtn.addEventListener('click', function () {
      try {
        navigator.clipboard.writeText(JSON.stringify(row, null, 2));
        toast('Copied JSON to clipboard', 'good');
      } catch (e) {
        toast('Could not copy to clipboard', 'bad');
      }
    });
  }
}
/**
 * Full detail for one feedback submission: the rating, category, app version, screen, and
 * the complete un-truncated message from the rider with an action to mark handled/open.
 */
function inspectFeedback(row) {
  const field = function (label, value) {
    return '<div class="kv"><span>' + esc(label) + '</span><b>' + (value ? value : '<span style="color:var(--ink-3)">\u2014</span>') + '</b></div>';
  };
  let html = '<div class="feedback-detail">';
  html += field('Submitted', fmtDate(row.created_at) + ' (' + timeAgo(row.created_at) + ')');
  html += field('Category', row.kind ? '<span class="pill">' + esc(row.kind) + '</span>' : '');
  html += field('Rating', row.rating ? '<span class="fbr-stars">' + '\u2605'.repeat(row.rating) + '<span class="fbr-dim">' + '\u2605'.repeat(5 - row.rating) + '</span></span> (' + row.rating + ' / 5)' : 'No rating given');
  html += field('App build', esc(row.app_version || ''));
  html += field('Screen', esc(row.screen || ''));
  html += field('Status', row.handled ? '<span style="color:var(--good);font-weight:600">Handled</span>' : '<span style="color:var(--warn);font-weight:600">Open / Pending</span>');
  if (row.device) html += field('Device ID', esc(row.device));

  html += '<div style="margin-top:16px">';
  html += '<div style="font-size:11px;font-weight:700;letter-spacing:0.8px;color:var(--ink-3);text-transform:uppercase;margin-bottom:8px">Full Message</div>';
  html += '<div style="background:var(--card);border:1px solid var(--border);border-radius:var(--rad);padding:14px;font-size:13.5px;line-height:1.6;color:var(--ink);white-space:pre-wrap;word-break:break-word">';
  html += row.message ? esc(row.message) : '<span style="color:var(--ink-3);font-style:italic">No written message included</span>';
  html += '</div></div>';

  if (row.screenshot) {
    var src = '/api/feedback/screenshot/' + encodeURIComponent(row.screenshot);
    html += '<div style="margin-top:16px">';
    html += '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">';
    html += '<div style="font-size:11px;font-weight:700;letter-spacing:0.8px;color:var(--ink-3);text-transform:uppercase">Attached Screenshot</div>';
    html += '<a href="' + src + '" target="_blank" rel="noopener" style="font-size:12px;color:var(--accent);text-decoration:none;font-weight:600">Open Full Size ↗</a>';
    html += '</div>';
    html += '<a href="' + src + '" target="_blank" rel="noopener" style="display:block;border-radius:var(--rad);overflow:hidden;border:1px solid var(--border);background:#0a0a0a">';
    html += '<img src="' + src + '" alt="Feedback Screenshot" style="width:100%;max-height:460px;object-fit:contain;display:block">';
    html += '</a></div>';
  }

  if (row.hidden) {
    html += '<div class="feedback-withheld">Withheld: not counted in the published rating.</div>';
  }

  html += '<div style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap">';
  html += '<button type="button" class="btn-sm" id="btn-toggle-feedback" style="padding:6px 14px">'
    + (row.handled ? 'Mark as Open' : 'Mark as Handled')
    + '</button>';
  html += '<button type="button" class="btn-sm" id="btn-hide-feedback" style="padding:6px 14px">'
    + (row.hidden ? 'Restore to public' : 'Withhold from public')
    + '</button>';
  html += '</div></div>';

  openDrawer('Feedback #' + row.id, (row.kind || 'Feedback').toUpperCase(), html);

  const btn = $('#btn-toggle-feedback');
  if (btn) {
    btn.addEventListener('click', async function () {
      btn.disabled = true;
      const nextHandled = !row.handled;
      try {
        const res = await fetch('/admin/feedback-status', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id: row.id, handled: nextHandled })
        });
        if (res.ok) {
          row.handled = nextHandled ? 1 : 0;
          toast(nextHandled ? 'Marked handled' : 'Marked open', 'good');
          closeDrawer();
          load({ background: true });
        } else {
          toast('Failed to update status', 'bad');
          btn.disabled = false;
        }
      } catch (e) {
        toast('Network error: ' + e.message, 'bad');
        btn.disabled = false;
      }
    });
  }

  /*
   * Moderation is one switch: publish, or do not. There is deliberately no control here for
   * changing a rating or rewriting a message — the average feeds schema.org AggregateRating,
   * and a panel that can edit riders' words is not a feedback panel.
   */
  const hideBtn = $('#btn-hide-feedback');
  if (hideBtn) {
    hideBtn.addEventListener('click', async function () {
      hideBtn.disabled = true;
      const nextHidden = !row.hidden;
      try {
        const res = await fetch('/admin/feedback-hide', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id: row.id, hidden: nextHidden })
        });
        if (res.ok) {
          row.hidden = nextHidden ? 1 : 0;
          toast(nextHidden ? 'Withheld from public' : 'Restored to public', 'good');
          closeDrawer();
          load({ background: true });
        } else {
          toast('Failed to update', 'bad');
          hideBtn.disabled = false;
        }
      } catch (e) {
        toast('Network error: ' + e.message, 'bad');
        hideBtn.disabled = false;
      }
    });
  }
}
/**
 * Full detail for one PNR lookup: the mobile number the rider typed alongside everything the
 * operator actually returned for it. fromStation/toStation/journeyDate/passengers are usually
 * blank — GetPnrDetails never fills them in — shown as "not returned" rather than hidden, so
 * that stays visible rather than looking like a missing column.
 */
function inspectPnr(row) {
  const field = function (label, value) {
    return '<div class="kv"><span>' + esc(label) + '</span><b>' + (value ? esc(value) : '<span style="color:var(--ink-3)">not returned</span>') + '</b></div>';
  };
  let html = field('Mobile entered', row.mobile);
  html += field('Status', row.status);
  html += field('Route', row.route);
  html += field('Vehicle', row.vehicle);
  html += field('From station', row.fromStation || row.from_station);
  html += field('To station', row.toStation || row.to_station);
  html += field('Journey date', row.journeyDate || row.journey_date);
  html += field('Passengers', row.passengers);
  html += field('Looked up', fmtDate(row.at));
  openDrawer(row.pnr, 'PNR lookup', html);
}

/* ============================================================ mobile nav */
function openSidebarMobile() { $('.side').classList.add('open'); $('.side-backdrop').classList.add('open'); }
function closeSidebarMobile() { $('.side').classList.remove('open'); $('.side-backdrop').classList.remove('open'); }

/* ================================================================== maps */
const activeMaps = {};
function disposeMap(elId) {
  if (activeMaps[elId]) { try { activeMaps[elId].remove(); } catch (e) {} delete activeMaps[elId]; }
}
function baseTiles(map) {
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, attribution: '' }).addTo(map);
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, opacity: 0.85 }).addTo(map);
}
function updateFleetMapMarkers(map, buses) {
  if (!map) return;
  if (map._fleetMarkers && Array.isArray(map._fleetMarkers)) {
    map._fleetMarkers.forEach(function (m) { try { m.remove(); } catch (e) {} });
  }
  map._fleetMarkers = [];
  const pts = (buses || []).filter(function (b) { return b.lat != null && b.lng != null; });
  const cs = getComputedStyle(document.documentElement);
  pts.forEach(function (b) {
    const age = Date.now() - (b.lastFixAt || 0);
    const varName = age < 60000 ? '--good' : age < 300000 ? '--warn' : '--ink-3';
    const fillColor = cs.getPropertyValue(varName).trim() || '#5b8def';
    const m = L.circleMarker([b.lat, b.lng], { radius: 6, color: 'transparent', fillColor: fillColor, fillOpacity: 0.9, weight: 0 }).addTo(map);
    m.bindTooltip(esc(b.plate) + (b.nextLocation ? ' \u2192 ' + esc(b.nextLocation) : '') + '<br>' + Math.round(b.speed || 0) + ' km/h \u00b7 ' + timeAgo(b.lastFixAt));
    m.on('click', function () { inspectPlate(b.plate); });
    map._fleetMarkers.push(m);
  });
}
function mountFleetMap(elId, buses) {
  const el = document.getElementById(elId); if (!el || typeof L === 'undefined') return;
  const pts = (buses || []).filter(function (b) { return b.lat != null && b.lng != null; });
  disposeMap(elId);
  const map = L.map(el, { attributionControl: false, zoomControl: true }).setView([22.3, 71.2], pts.length ? 8 : 7);
  activeMaps[elId] = map;
  baseTiles(map);
  map._fleetMarkers = [];
  updateFleetMapMarkers(map, buses);
  if (pts.length) {
    try {
      const markers = pts.map(function (b) { return L.marker([b.lat, b.lng]); });
      map.fitBounds(L.featureGroup(markers).getBounds().pad(0.3));
    } catch (e) {}
  }
  return map;
}
function mountHeatmap(elId, points) {
  const el = document.getElementById(elId); if (!el || typeof L === 'undefined') return;
  disposeMap(elId);
  const map = L.map(el, { attributionControl: false }).setView([22.3, 71.2], 7);
  activeMaps[elId] = map;
  baseTiles(map);
  const max = Math.max(1, Math.max.apply(null, (points || []).map(function (p) { return p.count; }).concat([1])));
  (points || []).forEach(function (p) {
    if (p.lat == null || p.lng == null) return;
    const r = 4 + (p.count / max) * 22;
    const c = L.circleMarker([p.lat, p.lng], { radius: r, color: 'transparent', fillColor: '#ec4899', fillOpacity: 0.35 + (p.count / max) * 0.4, weight: 0 }).addTo(map);
    c.bindTooltip(esc(p.city || 'Unknown') + ': <b>' + p.count + '</b> lookups');
  });
  return map;
}
function mountGpsTrailMap(elId, points) {
  const el = document.getElementById(elId); if (!el || typeof L === 'undefined') return;
  disposeMap(elId);
  const pts = (points || []).slice().reverse().filter(function (p) { return p.lat != null && p.lng != null; });
  const map = L.map(el, { attributionControl: false }).setView(pts.length ? [pts[pts.length - 1].lat, pts[pts.length - 1].lng] : [22.3, 71.2], 12);
  activeMaps[elId] = map;
  baseTiles(map);
  if (pts.length) {
    const line = L.polyline(pts.map(function (p) { return [p.lat, p.lng]; }), { color: '#5b8def', weight: 3 }).addTo(map);
    pts.forEach(function (p, i) {
      L.circleMarker([p.lat, p.lng], { radius: i === pts.length - 1 ? 6 : 3, fillColor: i === pts.length - 1 ? '#22c55e' : '#5b8def', color: 'transparent', fillOpacity: 0.9 })
        .addTo(map).bindTooltip(fmtDate(p.at) + '<br>' + Math.round(p.speed || 0) + ' km/h');
    });
    try { map.fitBounds(line.getBounds().pad(0.2)); } catch (e) {}
  }
  return map;
}

/* ======================================================== shared render */
function inspectService(serviceName) {
  const rows = (lastData && lastData.uptime) || [];
  const r = rows.filter(function (x) { return x.name === serviceName || x.method === serviceName; })[0];
  if (!r) {
    openDrawer(serviceName, 'Upstream Service', '<div class="empty">Service details not found in active telemetry</div>');
    return;
  }
  const stateCls = r.state === 'ok' ? 'good' : r.state === 'degraded' ? 'warn' : 'bad';
  const errRate = r.calls ? Math.round(((r.dataErrors || 0) / r.calls) * 100) : 0;
  let html = '<div class="service-drawer-body">';
  html += '<div class="service-metrics-grid">';
  html += '<div class="service-metric-card"><span class="service-metric-label">Status</span><span class="service-metric-val"><span class="badge ' + stateCls + '">' + esc(r.state || 'unknown') + '</span></span></div>';
  html += '<div class="service-metric-card"><span class="service-metric-label">Calls</span><span class="service-metric-val">' + num(r.calls) + '</span></div>';
  html += '<div class="service-metric-card"><span class="service-metric-label">Error Rate</span><span class="service-metric-val">' + errRate + '%</span></div>';
  html += '<div class="service-metric-card"><span class="service-metric-label">Median Latency</span><span class="service-metric-val">' + (r.medianMs != null ? Math.round(r.medianMs) + 'ms' : String.fromCharCode(8212)) + '</span></div>';
  html += '</div>';

  html += '<div class="grid one" style="margin-bottom:14px">';
  html += '<div class="kv"><span>Upstream Method</span><b>' + esc(r.name || r.method) + '</b></div>';
  html += '<div class="kv"><span>Data / Parsing Errors</span><b>' + num(r.dataErrors) + '</b></div>';
  html += '<div class="kv"><span>Last Healthy Response</span><b>' + (r.lastOkAt ? fmtDate(r.lastOkAt) + ' (' + timeAgo(r.lastOkAt) + ')' : String.fromCharCode(8212)) + '</b></div>';
  if (r.lastFailAt) {
    html += '<div class="kv"><span>Last Failure</span><b style="color:var(--bad)">' + fmtDate(r.lastFailAt) + ' (' + timeAgo(r.lastFailAt) + ')</b></div>';
  }
  html += '</div>';

  if (r.lastError) {
    html += '<div style="margin-top:12px"><div class="field-label" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.6px;color:var(--ink-3);margin-bottom:4px">Last Error Message</div><div class="code-box" style="color:var(--bad)">' + esc(r.lastError) + '</div></div>';
  }

  html += '<div class="table-actions" style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap">';
  html += '<button type="button" class="btn-sm" id="btn-service-view-logs">View in API Logs &rarr;</button>';
  html += '<button type="button" class="btn-sm" id="btn-service-test-probe">Test Live Probe &rarr;</button>';
  html += '</div></div>';

  openDrawer(r.name || r.method, 'Upstream Service Telemetry', html);

  const logBtn = $('#btn-service-view-logs');
  if (logBtn) logBtn.addEventListener('click', function () {
    closeDrawer();
    switchView('apilogs');
  });
  const probeBtn = $('#btn-service-test-probe');
  if (probeBtn) probeBtn.addEventListener('click', function () {
    closeDrawer();
    switchView('apilogs');
    setTimeout(function () {
      const probeTab = $('[data-tab="tab-probe"]');
      if (probeTab) probeTab.click();
    }, 100);
  });
}

function needsAttentionQueueHtml(d) {
  if (!d) return '<div class="empty">No data</div>';
  const s = systemState(d.uptime);
  const items = [];

  if (s.down.length) {
    items.push({
      level: 'bad',
      badge: 'Down',
      title: (s.down.length === 1 ? '1 service is down' : s.down.length + ' services are down'),
      desc: s.down.map(function (r) { return r.name || r.method; }).join(', ') + ' unreachable',
      view: 'health',
      btn: 'Inspect upstream',
    });
  }
  if (s.degraded.length) {
    items.push({
      level: 'warn',
      badge: 'Degraded',
      title: (s.degraded.length === 1 ? '1 service is slow' : s.degraded.length + ' services are slow'),
      desc: s.degraded.map(function (r) { return r.name || r.method; }).join(', ') + ' experiencing elevated latency',
      view: 'health',
      btn: 'Inspect latency',
    });
  }
  if (d.tracker && d.tracker.backingOff) {
    items.push({
      level: 'warn',
      badge: 'Backoff',
      title: 'Tracker is backing off',
      desc: 'Automatic backoff active due to upstream delays',
      view: 'health',
      btn: 'View fleet',
    });
  }
  const clientErrors = (d.telemetry && d.telemetry.clientErrorsCount) || 0;
  if (clientErrors > 0) {
    items.push({
      level: clientErrors > 15 ? 'bad' : 'warn',
      badge: 'Errors',
      title: num(clientErrors) + ' client exception' + (clientErrors === 1 ? '' : 's'),
      desc: 'Riders encounter unhandled exceptions in browser PWA',
      view: 'searchintel',
      btn: 'Triage crashes',
    });
  }
  const openFeedback = (d.feedback && d.feedback.open) || 0;
  if (openFeedback > 0) {
    items.push({
      level: 'info',
      badge: 'Feedback',
      title: num(openFeedback) + ' open rider submission' + (openFeedback === 1 ? '' : 's'),
      desc: 'Commuter ratings and suggestions awaiting review',
      view: 'feedback',
      btn: 'Review notes',
    });
  }
  const flagged = (d.stations && d.stations.flaggedAliases) ? d.stations.flaggedAliases.length : 0;
  if (flagged > 0) {
    items.push({
      level: 'warn',
      badge: 'Aliases',
      title: num(flagged) + ' suspicious station alias' + (flagged === 1 ? '' : 'es'),
      desc: 'Target station city mismatch detected in dictionary',
      view: 'stations',
      btn: 'Check aliases',
    });
  }

  if (!items.length) {
    return '<div class="empty-queue">' +
      '<div class="empty-queue-icon">' + (ICONS.checkCircle || '') + '</div>' +
      '<b>All operational queues clear</b>' +
      '<span>No active upstream incidents, uncaught browser exceptions, or pending rider feedback.</span>' +
      '</div>';
  }

  return '<div class="action-queue">' +
    items.map(function (it) {
      return '<div class="action-item ' + it.level + '">' +
        '<div class="action-item-left">' +
        '<div class="action-item-head">' +
        '<span class="action-badge ' + it.level + '">' + esc(it.badge) + '</span>' +
        '<span class="action-item-title">' + esc(it.title) + '</span>' +
        '</div>' +
        '<div class="action-item-desc">' + esc(it.desc) + '</div>' +
        '</div>' +
        '<button type="button" class="action-link" data-view="' + it.view + '" onclick="switchView(this.dataset.view)">' + esc(it.btn) + ' &rarr;</button>' +
        '</div>';
    }).join('') +
    '</div>';
}

function upstreamTableHtml(rows) {
  if (!rows || !rows.length) return '<div class="empty">No upstream data yet</div>';
  return '<div class="upstream-table-wrap"><table class="upstream-table"><thead><tr><th>Service</th><th>State</th><th>Calls</th><th>Data errors</th><th>Median</th><th>Last OK</th><th></th></tr></thead><tbody>' +
    rows.map(function (r) {
      const badge = r.state === 'ok' ? 'good' : r.state === 'degraded' ? 'warn' : 'bad';
      const sName = esc(r.name || r.method || '');
      return '<tr class="clickable" data-service="' + sName + '" onclick="inspectService(this.dataset.service)" style="cursor:pointer"><td><b>' + sName + '</b></td><td><span class="badge ' + badge + '">' + esc(r.state) + '</span></td><td>' + num(r.calls) + '</td><td>' + num(r.dataErrors) + '</td><td>' + (r.medianMs != null ? Math.round(r.medianMs) + 'ms' : String.fromCharCode(8212)) + '</td><td>' + timeAgo(r.lastOkAt) + '</td><td style="text-align:right"><span style="color:var(--accent);font-size:12px;font-weight:700">&rarr;</span></td></tr>';
    }).join('') + '</tbody></table></div>';
}
function journeyListHtml(rows, limit) {
  if (!rows || !rows.length) return '<div class="empty">No sessions yet</div>';
  return rows.slice(0, limit || 12).map(function (s) {
    return '<div class="row clickable" data-session="' + esc(s.id) + '"><span class="name">' + esc(s.device) + String.fromCharCode(8230) + ' ' + String.fromCharCode(183) + ' ' + esc(s.platform || String.fromCharCode(8212)) + (s.standalone ? ' (installed)' : '') + ' ' + String.fromCharCode(183) + ' ' + esc(s.entry || '') + '</span><span class="n" style="font-weight:500;color:var(--ink-3)">' + fmtDur(s.durationSec != null ? s.durationSec : Math.round((s.last_at - s.started_at) / 1000)) + '</span></div>';
  }).join('');
}
function wireSessionRows(root) {
  root.querySelectorAll('[data-session]').forEach(function (elx) { elx.addEventListener('click', function () { inspectSession(elx.dataset.session); }); });
}
function wirePlateRows(root, sel) {
  root.querySelectorAll(sel || '[data-plate]').forEach(function (elx) { elx.addEventListener('click', function () { inspectPlate(elx.dataset.plate); }); });
}
function triggerBtn(id, label, icon) { return '<button class="btn-sm" type="button" id="' + id + '">' + (ICONS[icon] || '') + ' ' + esc(label) + '</button>'; }
async function runTrigger(btnId, url, okMsg) {
  const btn = document.getElementById(btnId); if (!btn) return;
  const original = btn.innerHTML;
  btn.disabled = true; btn.innerHTML = 'Running' + String.fromCharCode(8230);
  try {
    const res = await fetch(url, { method: 'POST', credentials: 'same-origin' });
    const data = await readJson(res);
    toast(data.ok === false ? ('Failed: ' + (data.error || 'unknown error')) : okMsg, data.ok === false ? 'bad' : 'good');
    if (data.ok !== false) load();
  } catch (e) {
    toast('Request failed: ' + e.message, 'bad');
  } finally {
    btn.disabled = false; btn.innerHTML = original;
  }
}

/* ----------------------------------------------------- operational alerts */

/** base64url VAPID key to the Uint8Array the Push API insists on. */
function urlBase64ToUint8Array(base64) {
  var padding = '='.repeat((4 - (base64.length % 4)) % 4);
  var raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  var out = new Uint8Array(raw.length);
  for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** The VAPID key a subscription was made with, base64url, or '' if the browser will not say. */
function subKeyOf(sub) {
  try {
    var raw = sub && sub.options && sub.options.applicationServerKey;
    if (!raw) return '';
    var bytes = new Uint8Array(raw);
    var binary = '';
    for (var i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    // split/join rather than a regex on purpose: this file is interpolated into a template
    // literal before it reaches the browser, so a backslash escape written here is consumed on
    // the way out and /\+/ arrives as /+/, which is not a valid pattern.
    return btoa(binary).split('+').join('-').split('/').join('_').split('=').join('');
  } catch (e) { return ''; }
}

/**
 * Wires the "alert this device" card.
 *
 * The dashboard is served from the same origin as the app, so it shares the app's service
 * worker registration and does not need one of its own — the push arrives at the handler in
 * web/sw.js either way, and registering a second worker here would fight the first.
 */
async function mountOpsPush() {
  var stateEl = $('#ops-push-state');
  var btn = $('#btn-ops-push');
  var testBtn = $('#btn-ops-test');
  if (!stateEl || !btn) return;

  var supported = 'serviceWorker' in navigator && 'PushManager' in window;
  if (!supported) {
    stateEl.textContent = 'not supported by this browser';
    btn.disabled = true; if (testBtn) testBtn.disabled = true;
    return;
  }

  async function currentSub() {
    var reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return null;
    return reg.pushManager.getSubscription();
  }

  async function refresh() {
    var sub = await currentSub();
    var qs = sub ? '?endpoint=' + encodeURIComponent(sub.endpoint) : '';
    var res = await fetch('/admin/push/status' + qs, { credentials: 'same-origin' });
    var d = await readJson(res);
    var on = Boolean(d && d.thisDevice);
    // "Someone is listening" and "this phone is listening" are different questions, and only
    // the second one tells the person standing here whether they will be woken up.
    stateEl.innerHTML = on
      ? '<span class="badge good">on for this device</span>'
      : (d && d.devices ? '<span class="badge warn">on for ' + d.devices + ' other device(s)</span>'
        : '<span class="badge bad">nobody is being alerted</span>');
    btn.textContent = on ? 'Turn off for this device' : 'Enable on this device';
    btn.dataset.on = on ? '1' : '';
    if (testBtn) testBtn.disabled = !(d && d.devices);
    return on;
  }

  btn.addEventListener('click', async function () {
    btn.disabled = true;
    try {
      var sub = await currentSub();
      if (btn.dataset.on === '1') {
        if (sub) {
          await fetch('/admin/push/unsubscribe', {
            method: 'POST', credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ endpoint: sub.endpoint }),
          });
        }
        toast('Alerts off for this device', 'good');
      } else {
        if (Notification.permission !== 'granted') {
          var perm = await Notification.requestPermission();
          if (perm !== 'granted') { toast('Notification permission denied', 'bad'); return; }
        }
        var reg = await navigator.serviceWorker.getRegistration();
        if (!reg) { toast('No service worker registered — open the app once, then retry', 'bad'); return; }
        var keyRes = await fetch('/api/push/key');
        var keyData = await readJson(keyRes);
        if (!keyData || !keyData.key) { toast('Push is not configured on the server (VAPID keys)', 'bad'); return; }
        /*
         * Not "reuse whatever is already there". A push subscription is bound to the VAPID key
         * that created it, and this dashboard shares the app's service worker — so the
         * subscription sitting here is usually one the rider side made, possibly before a key
         * rotation. Reusing it registers an endpoint the push service will refuse forever with
         * a 403 about mismatched credentials, and the card cheerfully reports success.
         */
        if (sub && subKeyOf(sub) && subKeyOf(sub) !== keyData.key) {
          await sub.unsubscribe().catch(function () {});
          sub = null;
        }
        sub = sub || await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(keyData.key),
        });
        var json = sub.toJSON();
        var res = await fetch('/admin/push/subscribe', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            endpoint: json.endpoint,
            p256dh: json.keys && json.keys.p256dh,
            auth: json.keys && json.keys.auth,
            label: navigator.platform || '',
          }),
        });
        toast(res.ok ? 'Alerts on for this device' : 'Could not enable alerts', res.ok ? 'good' : 'bad');
      }
    } catch (e) {
      toast('Failed: ' + e.message, 'bad');
    } finally {
      btn.disabled = false;
      refresh();
    }
  });

  if (testBtn) {
    testBtn.addEventListener('click', async function () {
      testBtn.disabled = true;
      try {
        var res = await fetch('/admin/push/test', { method: 'POST', credentials: 'same-origin' });
        var d = await readJson(res);
        toast(d && d.reached ? 'Test sent to ' + d.reached + ' device(s)' : 'Nothing reached', d && d.reached ? 'good' : 'bad');
      } catch (e) {
        toast('Failed: ' + e.message, 'bad');
      } finally { testBtn.disabled = false; }
    });
  }

  refresh();
}

/* =================================================================== VIEWS */
/* ----------------------------------------------------------- sponsors view */

function ctrOf(imp, clk) { return imp > 0 ? (100 * clk / imp).toFixed(1) + '%' : '\u2014'; }
function dInput(ms) { if (!ms) return ''; var d = new Date(Number(ms)); return isNaN(d) ? '' : d.toISOString().slice(0, 10); }
function dToMs(v, endOfDay) { if (!v) return 0; var t = Date.parse(v + (endOfDay ? 'T23:59:59' : 'T00:00:00')); return isNaN(t) ? 0 : t; }

function sponsorsView() {
  var h = '';
  h += '<div class="grid kpis" id="sp-kpis"></div>';
  h += '<div class="grid">';
  h += card('Add or edit a sponsor',
    '<form id="sp-form" class="sp-form">'
    + '<input type="hidden" id="sp-id">'
    + '<label class="sp-l">Name<input class="input" id="sp-name" maxlength="80" placeholder="Rajkot Travels" required></label>'
    + '<label class="sp-l">Banner image URL<input class="input" id="sp-image" type="url" placeholder="https://…/banner.jpg"></label>'
    + '<label class="sp-l">Click-through link<input class="input" id="sp-link" type="url" placeholder="https://…"></label>'
    + '<div class="sp-row">'
    + '<label class="sp-l">Placement<select class="input" id="sp-placement">'
    + '<option value="all">All screens</option><option value="home">Home</option><option value="track">Track</option>'
    + '<option value="routes">Routes</option><option value="nearby">Nearby</option><option value="services">Services</option>'
    + '</select></label>'
    + '<label class="sp-l">Weight<input class="input" id="sp-weight" type="number" min="1" value="1"></label>'
    + '<label class="sp-l">Price (INR)<input class="input" id="sp-price" type="number" min="0" step="1" value="0"></label>'
    + '</div>'
    + '<div class="sp-row">'
    + '<label class="sp-l">Starts<input class="input" id="sp-start" type="date"></label>'
    + '<label class="sp-l">Ends<input class="input" id="sp-end" type="date"></label>'
    + '<label class="sp-l sp-check"><input type="checkbox" id="sp-active" checked> Active</label>'
    + '</div>'
    + '<div class="table-actions" style="margin-top:10px;display:flex;gap:8px">'
    + '<button class="btn-sm" type="submit" id="sp-save">Save sponsor</button>'
    + '<button class="btn-sm" type="button" id="sp-reset">Clear</button>'
    + '</div></form>');
  h += card('House "advertise here" contact',
    '<p class="hint" style="margin:0 0 8px">Shown when no slot is sold. Leave blank to hide the banner entirely when empty.</p>'
    + '<label class="sp-l">Contact link (mailto:, tel:, https://wa.me/…)<input class="input" id="sp-contact-url" placeholder="https://wa.me/9198…"></label>'
    + '<label class="sp-l">Banner text<input class="input" id="sp-contact-label" maxlength="60" placeholder="Advertise to Gujarat commuters"></label>'
    + '<div class="table-actions" style="margin-top:10px"><button class="btn-sm" type="button" id="sp-contact-save">Save contact</button></div>');
  h += '</div>';
  h += '<div class="grid one">' + card('All sponsors', '<div id="sp-table">Loading\u2026</div>') + '</div>';
  return h;
}

function sponsorRowHtml(s) {
  var live = s.active && (!s.starts_at || s.starts_at <= Date.now()) && (!s.ends_at || s.ends_at >= Date.now());
  var when = (s.starts_at ? dInput(s.starts_at) : '—') + ' → ' + (s.ends_at ? dInput(s.ends_at) : '—');
  var thumb = s.image ? '<img src="/si/' + s.id + '" alt="" style="height:34px;max-width:120px;object-fit:contain;background:#fff;border-radius:4px">' : '<span class="hint">no image</span>';
  return '<tr>'
    + '<td>' + thumb + '</td>'
    + '<td><b>' + esc(s.name) + '</b><br><span class="hint">' + esc(s.placement) + ' · w' + num(s.weight) + ' · ' + when + '</span></td>'
    + '<td>' + (live ? '<span class="badge good">live</span>' : (s.active ? '<span class="badge warn">scheduled</span>' : '<span class="badge">off</span>')) + '</td>'
    + '<td style="text-align:right">' + num(s.impressions) + '</td>'
    + '<td style="text-align:right">' + num(s.clicks) + '</td>'
    + '<td style="text-align:right">' + ctrOf(s.impressions, s.clicks) + '</td>'
    + '<td style="text-align:right">₹' + num(s.price) + '</td>'
    + '<td style="text-align:right;white-space:nowrap">'
    + '<button class="btn-sm sp-edit" data-id="' + s.id + '">Edit</button> '
    + '<button class="btn-sm sp-toggle" data-id="' + s.id + '" data-active="' + (s.active ? '1' : '') + '">' + (s.active ? 'Pause' : 'Resume') + '</button> '
    + '<button class="btn-sm sp-del" data-id="' + s.id + '">Delete</button>'
    + '</td></tr>';
}

async function mountSponsors() {
  var res = await fetch('/admin/sponsors', { credentials: 'same-origin' });
  var d = await readJson(res);
  var list = (d && d.sponsors) || [];
  var sum = (d && d.summary) || { liveSlots: 0, revenueBooked: 0, impressions: 0, clicks: 0, total: 0 };

  var kpis = $('#sp-kpis');
  if (kpis) kpis.innerHTML = ''
    + kpiCard('Live slots', num(sum.liveSlots), num(sum.total) + ' total', 'sp1')
    + kpiCard('Revenue booked', '₹' + num(sum.revenueBooked), 'active slots', 'sp2')
    + kpiCard('Impressions', num(sum.impressions), 'all time', 'sp3')
    + kpiCard('Clicks', num(sum.clicks), ctrOf(sum.impressions, sum.clicks) + ' CTR', 'sp4');

  var table = $('#sp-table');
  if (table) {
    table.innerHTML = list.length
      ? '<table class="dtable"><thead><tr><th>Banner</th><th>Sponsor</th><th>Status</th>'
        + '<th style="text-align:right">Impr.</th><th style="text-align:right">Clicks</th><th style="text-align:right">CTR</th>'
        + '<th style="text-align:right">Price</th><th></th></tr></thead><tbody>'
        + list.map(sponsorRowHtml).join('') + '</tbody></table>'
      : '<p class="hint">No sponsors yet. Add one above, or set the house contact so the empty banner still sells the space.</p>';
  }

  // Prefill the contact fields.
  var c = (d && d.contact) || {};
  if ($('#sp-contact-url')) $('#sp-contact-url').value = c.url || '';
  if ($('#sp-contact-label')) $('#sp-contact-label').value = c.label || '';

  var byId = {};
  list.forEach(function (s) { byId[s.id] = s; });

  function resetForm() {
    ['sp-id', 'sp-name', 'sp-image', 'sp-link', 'sp-price', 'sp-start', 'sp-end'].forEach(function (id) { var el = $('#' + id); if (el) el.value = ''; });
    if ($('#sp-weight')) $('#sp-weight').value = '1';
    if ($('#sp-placement')) $('#sp-placement').value = 'all';
    if ($('#sp-active')) $('#sp-active').checked = true;
  }

  var form = $('#sp-form');
  if (form && !form._wired) {
    form._wired = true;
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var payload = {
        id: $('#sp-id').value || undefined,
        name: $('#sp-name').value.trim(),
        image: $('#sp-image').value.trim(),
        link: $('#sp-link').value.trim(),
        placement: $('#sp-placement').value,
        weight: Number($('#sp-weight').value) || 1,
        price: Number($('#sp-price').value) || 0,
        startsAt: dToMs($('#sp-start').value, false),
        endsAt: dToMs($('#sp-end').value, true),
        active: $('#sp-active').checked,
      };
      if (!payload.name) { toast('Name is required', 'bad'); return; }
      var r = await fetch('/admin/sponsors', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
      var rd = await readJson(r);
      if (r.ok) { toast(rd.warn ? rd.warn : 'Saved', rd.warn ? 'bad' : 'good'); resetForm(); mountSponsors(); }
      else { toast('Failed: ' + (rd && rd.error || 'error'), 'bad'); }
    });
  }
  if ($('#sp-reset')) $('#sp-reset').onclick = resetForm;

  if ($('#sp-contact-save')) $('#sp-contact-save').onclick = async function () {
    var r = await fetch('/admin/sponsor-contact', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: $('#sp-contact-url').value.trim(), label: $('#sp-contact-label').value.trim() }) });
    toast(r.ok ? 'Contact saved' : 'Failed', r.ok ? 'good' : 'bad');
  };

  var t2 = $('#sp-table');
  if (t2 && !t2._wired) {
    t2._wired = true;
    t2.addEventListener('click', async function (e) {
      var edit = e.target.closest('.sp-edit');
      var tog = e.target.closest('.sp-toggle');
      var del = e.target.closest('.sp-del');
      if (edit) {
        var s = byId[edit.dataset.id]; if (!s) return;
        $('#sp-id').value = s.id; $('#sp-name').value = s.name; $('#sp-image').value = s.image; $('#sp-link').value = s.link;
        $('#sp-placement').value = s.placement; $('#sp-weight').value = s.weight; $('#sp-price').value = s.price;
        $('#sp-start').value = dInput(s.starts_at); $('#sp-end').value = dInput(s.ends_at); $('#sp-active').checked = !!s.active;
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (tog) {
        await fetch('/admin/sponsors/toggle', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: Number(tog.dataset.id), active: !tog.dataset.active }) });
        mountSponsors();
      } else if (del) {
        if (!confirm('Delete this sponsor and its stats?')) return;
        await fetch('/admin/sponsors/delete', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: Number(del.dataset.id) }) });
        mountSponsors();
      }
    });
  }
}

const VIEWS = {
  sponsors: {
    render: function () { return sponsorsView(); },
    mount: function () { mountSponsors(); },
  },
  feedback: {
    render: function (d) {
      const f = d.feedback || { total: 0, rated: 0, open: 0, average: null, byKind: [], byRating: [], recent: [] };
      var html = '<div class="grid kpis">';
      html += kpiCard('Average Rating', f.average ? String(f.average) + ' <span style="font-size:14px;color:var(--ink-3)">/ 5</span>' : '\u2014', num(f.rated) + ' ratings ' + String.fromCharCode(183) + ' ' + (f.rated < 5 ? 'below the 5 needed to publish' : 'published to search'));
      html += kpiCard('Submissions', num(f.total), num(f.open) + ' not marked handled'
        + (f.hidden ? ' ' + String.fromCharCode(183) + ' ' + num(f.hidden) + ' withheld' : ''));
      html += kpiCard('Suggestions', num((f.byKind.filter(function (k) { return k.kind === 'suggestion'; })[0] || {}).n || 0), 'ideas from riders');
      html += kpiCard('Bug Reports', num((f.byKind.filter(function (k) { return k.kind === 'bug'; })[0] || {}).n || 0), 'things riders say are broken');
      html += '</div>';

      // The spread, as bars against the most common rating rather than against the total —
      // five ratings that are all 5s should read as one full bar, not five stubs.
      if (f.byRating && f.byRating.length) {
        var peak = Math.max.apply(null, f.byRating.map(function (r) { return r.n; }));
        html += card('Rating spread', '<div class="fbr-list">' + [5, 4, 3, 2, 1].map(function (star) {
          var hit = f.byRating.filter(function (r) { return r.rating === star; })[0];
          var n = hit ? hit.n : 0;
          var w = peak ? Math.round((n / peak) * 100) : 0;
          return '<div class="fbr-row">'
            + '<span class="fbr-star">' + star + '\u2605</span>'
            + '<span class="fbr-track"><span class="fbr-fill" style="width:' + w + '%"></span></span>'
            + '<span class="fbr-n">' + num(n) + '</span></div>';
        }).join('') + '</div>');
      }

      html += '<div class="grid one">' + card('Everything riders have sent', '<div id="feedback-table"></div>') + '</div>';
      return html;
    },
    mount: function (d) {
      var f = d.feedback || { recent: [] };
      tableComp($('#feedback-table'), {
        rows: f.recent || [], idKey: 'id', pageSize: 25, defaultSort: 'created_at',
        onRowClick: function (id) {
          var row = (f.recent || []).filter(function (r) { return String(r.id) === String(id); })[0];
          if (row) inspectFeedback(row);
        },
        columns: [
          { key: 'created_at', label: 'When', render: function (r) { return timeAgo(r.created_at); } },
          { key: 'rating', label: 'Rating', render: function (r) {
            return r.rating
              ? '<span class="fbr-stars">' + '\u2605'.repeat(r.rating) + '<span class="fbr-dim">' + '\u2605'.repeat(5 - r.rating) + '</span></span>'
              : '<span class="muted">\u2014</span>';
          } },
          { key: 'kind', label: 'Kind', render: function (r) { return '<span class="pill">' + esc(r.kind) + '</span>'; } },
          // esc() on the message: this is the one column in the dashboard holding text a
          // stranger typed, and it is rendered as HTML like every other cell.
          { key: 'message', label: 'Message', render: function (r) {
            return r.message ? '<span class="fbr-msg">' + esc(r.message) + '</span>' : '<span class="muted">\u2014</span>';
          } },
          { key: 'screenshot', label: 'Photo', render: function (r) {
            if (!r.screenshot) return '<span class="muted">\u2014</span>';
            var src = '/api/feedback/screenshot/' + encodeURIComponent(r.screenshot);
            return '<a href="' + src + '" target="_blank" rel="noopener" onclick="event.stopPropagation()" style="display:inline-flex;align-items:center;gap:6px;text-decoration:none" title="Click to view full screenshot">'
              + '<img src="' + src + '" alt="Photo" style="width:32px;height:32px;border-radius:4px;object-fit:cover;border:1px solid var(--border);background:var(--card);vertical-align:middle">'
              + '<span class="pill" style="background:var(--accent);color:#fff;font-size:10px;padding:2px 6px">View ↗</span></a>';
          } },
          { key: 'app_version', label: 'Build', render: function (r) { return esc(r.app_version || '\u2014'); } },
          { key: 'screen', label: 'Screen', render: function (r) { return esc(r.screen || '\u2014'); } },
          { key: 'handled', label: 'Status', render: function (r) {
            return r.handled
              ? '<span style="color:var(--good);font-weight:600">Handled</span>'
              : '<span style="color:var(--warn);font-weight:600">Open</span>';
          } },
        ],
      });
    },
  },

  overview: {
    render: function (d) {
      const s = systemState(d.uptime);
      let html = statusBannerHtml(d);
      html += bandLabel('System state', 'live signals across network & fleet');
      html += kpiGrid([
        kpiCard('Upstream services', s.ok + ' <span class="kpi-of">/ ' + s.total + '</span>', '<span class="badge ' + (s.level === 'good' ? 'good' : s.level === 'warn' ? 'warn' : 'bad') + '">' + (s.level === 'good' ? 'all healthy' : s.level === 'warn' ? 'degraded' : 'down') + '</span>', 'health-kpi'),
        kpiCard('Live fleet', num(d.tracker.watching) + ' <span class="kpi-of">/ ' + num(d.tracker.maxPlates) + '</span>', num(d.tracker.withFixes) + ' reporting live positions', 'watching'),
        kpiCard('Polling rate', d.tracker.pollsPerSecond + ' <span class="kpi-of">/sec</span>', d.tracker.backingOff ? '<span class="badge warn">backing off</span>' : 'normal cadence', 'pps'),
        kpiCard('Server uptime', fmtDur(d.server.uptimeSec), d.server.memoryMb + ' MB memory ' + String.fromCharCode(183) + ' ' + (d.server.dbInfo ? d.server.dbInfo.dbSizeMb + ' MB db' : ''), 'uptime-kpi'),
      ]);
      html += bandLabel('Selected range', rangeLabelText());
      const gsrtcTotal = (d.gsrtc && d.gsrtc.total) || 0;
      const gsrtcLifetime = (d.gsrtc && d.gsrtc.lifetime) || 0;
      html += kpiGrid([
        kpiCard('Unique devices', num(d.people.devices), num(d.people.sessions) + ' sessions ' + deltaBadge(d.people.devices, d.compare && d.compare.devices), 'devices'),
        kpiCard('Avg session', fmtDur(d.people.avgSessionSec), pct(d.people.bouncedPct) + ' bounced', 'avgsession'),
        kpiCard('Returning rate', pct(d.people.retention.returningPct), num(d.people.retention.returning) + ' of ' + num(d.people.retention.total) + ' commuters', 'returning'),
        kpiCard('Commuter requests', num(d.traffic.requests), 'this range ' + deltaBadge(d.traffic.requests, d.compare && d.compare.requests), 'requests'),
        kpiCard('GSRTC origin calls', num(gsrtcTotal), num(gsrtcLifetime) + ' lifetime ' + deltaBadge(gsrtcTotal, d.compare && d.compare.gsrtcRequests), 'gsrtccalls'),
      ]);
      html += '<div class="grid overview-radar-grid">';
      html += card('Live Fleet Radar',
        '<div id="map-overview-fleet" class="map-wrap"></div>' +
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;font-size:11.5px;color:var(--ink-3)">' +
        '<span>Showing ' + num(d.tracker.watching) + ' tracked buses in memory</span>' +
        '<button type="button" class="btn-sm" onclick="switchView(this.dataset.view)" data-view="gpstracks">Inspect GPS trails &rarr;</button>' +
        '</div>',
        { sub: 'Real-time GPS positions of active buses across Gujarat' }
      );
      html += card('Needs Attention', needsAttentionQueueHtml(d), { sub: 'Immediate operational triage and active incidents queue' });
      html += '</div>';
      html += '<div class="grid">';
      html += card('Daily Growth & Traffic', '<div class="chart-head"><span>Devices &amp; sessions</span><div class="chart-legend"><span class="chart-legend-item"><i class="chart-legend-dot" style="background:var(--accent)"></i>Devices</span><span class="chart-legend-item"><i class="chart-legend-dot" style="background:var(--purple)"></i>Sessions</span></div></div>' + chartCanvas('chart-growth'));
      html += card('Activity by Hour (IST)', '<div class="hours-wrap">' + chartCanvas('chart-hours-holder', {}) + '</div>');
      html += '</div>';
      html += '<div class="grid">';
      html += card('Top Tracked Buses', '<div id="bars-top-plates"></div>');
      html += card('Busiest Route Corridors', '<div id="bars-top-routes"></div>');
      html += card('Platform Distribution', '<div id="bars-platforms"></div>');
      html += '</div>';
      html += '<div class="grid">';
      html += card('Upstream Health Matrix', upstreamTableHtml(d.uptime), { sub: 'Click any service to view metrics or run a test probe' });
      html += card('Recent Rider Journeys', '<div id="recent-journeys"></div>', { sub: 'Click any journey to inspect device and action trace' });
      html += '</div>';
      return html;
    },
    mount: function (d) {
      wireGotoButtons();
      const growth = d.people.daily.map(function (r) { return { day: r.day, devices: r.devices, sessions: r.sessions }; });
      const growthChart = Charts.line($('#chart-growth'), [
        { label: 'Devices', color: 'var(--accent)', points: growth.map(function (r) { return { x: r.day, y: r.devices, xLabel: r.day.slice(5) }; }) },
        { label: 'Sessions', color: 'var(--purple)', points: growth.map(function (r) { return { x: r.day, y: r.sessions, xLabel: r.day.slice(5) }; }) },
      ]);
      mountedCleanups.push(growthChart.stop);
      Charts.hours($('#chart-hours-holder'), d.people.hours.map(function (r) { return { key: r.hour, n: r.n }; }));
      mountFleetMap('map-overview-fleet', d.buses.activeWatched);
      Charts.bars($('#bars-top-plates'), d.buses.topPlates, { onClick: function (plate) { inspectPlate(plate); } });
      Charts.bars($('#bars-top-routes'), d.routes.topRoutes);
      Charts.bars($('#bars-platforms'), d.people.platforms);
      $('#recent-journeys').innerHTML = journeyListHtml(d.people.recent);
      wireSessionRows($('#recent-journeys'));
    },
    update: function (d) {
      refreshStatusBanner(d);
      const s = systemState(d.uptime);
      setKpi('health-kpi', s.ok + ' <span class="kpi-of">/ ' + s.total + '</span>', '<span class="badge ' + (s.level === 'good' ? 'good' : s.level === 'warn' ? 'warn' : 'bad') + '">' + (s.level === 'good' ? 'all healthy' : s.level === 'warn' ? 'degraded' : 'down') + '</span>');
      setKpi('watching', num(d.tracker.watching) + ' <span class="kpi-of">/ ' + num(d.tracker.maxPlates) + '</span>', num(d.tracker.withFixes) + ' reporting live positions');
      setKpi('pps', d.tracker.pollsPerSecond + ' <span class="kpi-of">/sec</span>', d.tracker.backingOff ? '<span class="badge warn">backing off</span>' : 'normal cadence');
      setKpi('uptime-kpi', fmtDur(d.server.uptimeSec), d.server.memoryMb + ' MB memory ' + String.fromCharCode(183) + ' ' + (d.server.dbInfo ? d.server.dbInfo.dbSizeMb + ' MB db' : ''));
      setKpi('devices', num(d.people.devices));
      setKpi('avgsession', fmtDur(d.people.avgSessionSec));
      setKpi('returning', pct(d.people.retention.returningPct));
      setKpi('requests', num(d.traffic.requests));
      setKpi('gsrtccalls', num(d.gsrtc ? d.gsrtc.total : 0), num(d.gsrtc ? d.gsrtc.lifetime : 0) + ' lifetime');
      setKpi('reports', num(d.community.reports));
      if (activeMaps['map-overview-fleet']) {
        updateFleetMapMarkers(activeMaps['map-overview-fleet'], d.buses.activeWatched);
      }
    },
  },

  health: {
    render: function (d) {
      let html = statusBannerHtml(d, { hideAction: true });
      html += kpiGrid([
        kpiCard('Watching now', num(d.tracker.watching) + ' <span class="kpi-of">/ ' + num(d.tracker.maxPlates) + '</span>', d.tracker.backingOff ? '<span class="badge warn">backing off</span>' : 'normal polling', 'watching'),
        kpiCard('Polling rate', d.tracker.pollsPerSecond + ' <span class="kpi-of">/sec</span>', num(d.tracker.polls) + ' total ' + String.fromCharCode(183) + ' ' + num(d.tracker.errors) + ' errors', 'pps'),
        kpiCard('Server memory', d.server.memoryMb + ' <span class="kpi-of">MB</span>', 'uptime ' + fmtDur(d.server.uptimeSec), 'memory'),
        kpiCard('Database size', d.server.dbInfo.dbSizeMb + ' <span class="kpi-of">MB</span>', 'WAL ' + d.server.dbInfo.walSizeMb + ' MB ' + String.fromCharCode(183) + ' ' + num(d.server.dbInfo.totalRows) + ' rows', 'dbsize'),
      ]);
      html += '<div class="tab-bar" id="health-tabs" style="margin-bottom:14px">' +
        '<button type="button" class="tab-btn active" data-htab="services">Services &amp; Upstream (' + ((d.uptime && d.uptime.length) || 0) + ')</button>' +
        '<button type="button" class="tab-btn" data-htab="fleet">Fleet Radar (' + num(d.tracker.watching) + ')</button>' +
        '<button type="button" class="tab-btn" data-htab="storage">Jobs &amp; Storage</button>' +
        '<button type="button" class="tab-btn" data-htab="alerts">Device Alerts</button>' +
        '</div>';

      // Tab 1: Services
      html += '<div id="htab-services" class="htab-panel">';
      html += '<div class="grid">' + card('Upstream Health Matrix', upstreamTableHtml(d.uptime), { sub: 'Click any row to inspect telemetry & test live probe' });
      html += card('Timetable Harvester', '<div class="kv"><span>Status</span><b>' + (d.harvest.enabled ? 'enabled' : 'disabled') + '</b></div><div class="kv"><span>Every</span><b>' + d.harvest.everyMin + 'm</b></div><div class="kv"><span>Runs</span><b>' + num(d.harvest.runs) + '</b></div><div class="kv"><span>Trips fetched</span><b>' + num(d.harvest.trips) + '</b></div><div class="kv"><span>Arrivals recorded</span><b>' + num(d.harvest.arrivals) + '</b></div><div class="kv"><span>Errors</span><b>' + num(d.harvest.errors) + '</b></div><div class="kv"><span>Corridor buses live</span><b>' + num(d.harvest.watched) + ' / ' + num(d.harvest.trackMax) + '</b></div></div>');
      html += '</div>';
      html += '<div class="grid one">' + card('Background Probes & Routing', '<div class="kv"><span>Probe interval</span><b>' + d.probe.everySec + 's</b></div><div class="kv"><span>Checks / cycle</span><b>' + d.probe.checks + '</b></div><div class="kv"><span>Checks / day</span><b>' + num(d.probe.perDay) + '</b></div><div class="kv"><span>Geometry cache hits</span><b>' + num(d.geometry.hits) + '</b></div><div class="kv"><span>Geometry cache misses</span><b>' + num((d.geometry.fetched || 0) + (d.geometry.failed || 0)) + '</b></div>') + '</div>';
      html += '</div>';

      // Tab 2: Fleet
      html += '<div id="htab-fleet" class="htab-panel" style="display:none">';
      html += '<div class="grid one">' + card('Live fleet radar', '<div id="map-health-fleet" class="map-wrap"></div>') + '</div>';
      html += '<div class="grid one">' + card('Active Watched Fleet (in memory)', '<div id="watched-fleet-table"></div>') + '</div>';
      html += '</div>';

      // Tab 3: Storage
      html += '<div id="htab-storage" class="htab-panel" style="display:none">';
      html += '<div class="grid">' +
        card('SQLite Storage & Maintenance', '<div class="kv"><span>File size</span><b>' + d.server.dbInfo.dbSizeMb + ' MB</b></div><div class="kv"><span>WAL size</span><b>' + d.server.dbInfo.walSizeMb + ' MB</b></div><div class="kv"><span>Total rows</span><b>' + num(d.server.dbInfo.totalRows) + '</b></div><div class="table-actions" style="margin-top:10px">' + triggerBtn('btn-maintain', 'Run retention sweep now', 'broom') + '</div>', { sub: 'Prunes aged logs and checkpoints SQLite write-ahead log' }) +
        card('Retention Windows', ['api_logs: 2 days', 'bus_positions: 3 days', 'events / sessions: 90 days (privacy policy)', 'user_locations: 60 days', 'timetable_searches: 60 days', 'pnr_lookups: 60 days', 'missed_searches / client_errors: 30 days'].map(function (t) { return '<div class="kv"><span>' + esc(t.split(':')[0]) + '</span><b>' + esc(t.split(':')[1].trim()) + '</b></div>'; }).join('')) +
        '</div>';
      html += '<div class="grid one">' + card('Database Table Breakdown', '<div id="health-table-sizes"></div>') + '</div>';
      html += '</div>';

      // Tab 4: Alerts
      html += '<div id="htab-alerts" class="htab-panel" style="display:none">';
      html += '<div class="grid one">' + card('Alerts to this device',
        '<div id="ops-push"><div class="kv"><span>Status</span><b id="ops-push-state">checking…</b></div></div>'
        + '<p class="hint" style="margin:8px 0 0">Told when a monitored upstream method stops answering, '
        + 'and when riders’ browsers start throwing — the signal a bad deploy actually produces.</p>'
        + '<div class="table-actions" style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">'
        + '<button type="button" class="btn-sm" id="btn-ops-push">Enable on this device</button>'
        + '<button type="button" class="btn-sm" id="btn-ops-test">Send test</button>'
        + '</div>') + '</div>';
      html += '</div>';

      return html;
    },
    mount: function (d) {
      $all('#health-tabs .tab-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          $all('#health-tabs .tab-btn').forEach(function (b) { b.classList.remove('active'); });
          btn.classList.add('active');
          const target = btn.dataset.htab;
          $all('.htab-panel').forEach(function (p) { p.style.display = 'none'; });
          const panel = $('#htab-' + target);
          if (panel) panel.style.display = 'block';
          if (target === 'fleet' && activeMaps['map-health-fleet']) {
            setTimeout(function () { activeMaps['map-health-fleet'].invalidateSize(); }, 50);
          }
        });
      });

      mountFleetMap('map-health-fleet', d.buses.activeWatched);
      tableComp($('#watched-fleet-table'), {
        rows: d.buses.activeWatched, idKey: 'plate', pageSize: 15,
        columns: [
          { key: 'plate', label: 'Plate' },
          { key: 'nextLocation', label: 'Heading to' },
          { key: 'speed', label: 'Speed', render: function (r) { return Math.round(r.speed || 0) + ' km/h'; } },
          { key: 'fixes', label: 'Fixes' },
          { key: 'failures', label: 'Failures' },
          { key: 'lastFixAt', label: 'Last fix', render: function (r) { return timeAgo(r.lastFixAt); } },
        ],
        onRowClick: function (plate) { inspectPlate(plate); },
      });

      const maintainBtn = $('#btn-maintain');
      if (maintainBtn) {
        maintainBtn.addEventListener('click', function () {
          if (!confirm('Run manual retention sweep now? This will prune logs older than retention thresholds and checkpoint the SQLite WAL.')) return;
          runTrigger('btn-maintain', '/admin/maintain', 'Retention sweep complete');
        });
      }

      const tblSizesEl = $('#health-table-sizes');
      if (tblSizesEl && d.server && d.server.dbInfo && d.server.dbInfo.tables) {
        const rows = d.server.dbInfo.tables.map(function (t) { return { key: t.name, n: t.count }; }).sort(function (a, b) { return b.n - a.n; });
        Charts.bars(tblSizesEl, rows, { cap: 15 });
      }

      mountOpsPush();
    },
    update: function (d) {
      refreshStatusBanner(d, { hideAction: true });
      setKpi('watching', num(d.tracker.watching) + ' <span class="kpi-of">/ ' + num(d.tracker.maxPlates) + '</span>', d.tracker.backingOff ? '<span class="badge warn">backing off</span>' : 'normal polling');
      setKpi('pps', d.tracker.pollsPerSecond + ' <span class="kpi-of">/sec</span>');
      setKpi('memory', d.server.memoryMb + ' <span class="kpi-of">MB</span>', 'uptime ' + fmtDur(d.server.uptimeSec));
      setKpi('dbsize', d.server.dbInfo.dbSizeMb + ' <span class="kpi-of">MB</span>');
      if (activeMaps['map-health-fleet']) {
        updateFleetMapMarkers(activeMaps['map-health-fleet'], d.buses.activeWatched);
      }
    },
  },

  capacity: {
    render: function (d) {
      const fleetPct = Math.min(100, Math.round((d.tracker.watching / Math.max(1, d.tracker.maxPlates)) * 100));
      const corridorPct = Math.min(100, Math.round((d.harvest.watched / Math.max(1, d.harvest.trackMax)) * 100));
      let html = '<div class="grid kpis">';
      html += kpiCard('Fleet Watch Budget', fleetPct + '%', num(d.tracker.watching) + ' of ' + num(d.tracker.maxPlates) + ' plates');
      html += kpiCard('Corridor Watch Budget', corridorPct + '%', num(d.harvest.watched) + ' of ' + num(d.harvest.trackMax) + ' pinned-corridor buses');
      html += kpiCard('Push Delivery', num(d.push.sent), num(d.push.failed) + ' failed ' + String.fromCharCode(183) + ' ' + num(d.push.expired) + ' expired');
      html += kpiCard('DB Growth Headroom', d.server.dbInfo.dbSizeMb + ' MB', 'on a fixed-size instance; retention keeps this bounded');
      html += '</div>';
      html += '<div class="grid">';
      html += card('Watch Budgets', '<div class="step"><div class="step-top"><span>Live fleet (server/tracker.mjs)</span><b>' + fleetPct + '%</b></div><div class="step-bar"><i style="width:' + Math.max(2, fleetPct) + '%"></i></div></div><div class="step"><div class="step-top"><span>Pinned corridor</span><b>' + corridorPct + '%</b></div><div class="step-bar"><i style="width:' + Math.max(2, corridorPct) + '%"></i></div></div><div class="card-sub" style="margin-top:8px">Both are budgets against a third-party API the app has no agreement with &mdash; approaching 100% here means demand, not a bug.</div>');
      html += card('Retention Windows (automatic, every 6h)', ['api_logs: 2 days', 'bus_positions: 3 days', 'events / sessions: 90 days (privacy policy)', 'user_locations: 60 days', 'timetable_searches: 60 days', 'pnr_lookups: 60 days', 'missed_searches / client_errors: 30 days'].map(function (t) { return '<div class="kv"><span>' + esc(t.split(':')[0]) + '</span><b>' + esc(t.split(':')[1].trim()) + '</b></div>'; }).join('') + '<div class="table-actions" style="margin-top:10px">' + triggerBtn('btn-maintain-2', 'Run retention sweep now', 'broom') + '</div>');
      html += '</div>';
      html += '<div class="grid one">' + card('Table Sizes', '<div id="table-sizes"></div>') + '</div>';
      return html;
    },
    mount: function (d) {
      $('#btn-maintain-2').addEventListener('click', function () { runTrigger('btn-maintain-2', '/admin/maintain', 'Retention sweep complete'); });
      const rows = d.server.dbInfo.tables.map(function (t) { return { key: t.name, n: t.count }; }).sort(function (a, b) { return b.n - a.n; });
      Charts.bars($('#table-sizes'), rows, { cap: 20 });
    },
  },

  apilogs: {
    render: function (d) {
      const gsrtc = d.gsrtc || { total: 0, lifetime: 0, byMethod: [], byStatus: [], daily: [] };
      const clientTotal = (d.traffic && d.traffic.requests) || 0;
      const gsrtcTotal = gsrtc.total || 0;
      const gsrtcLifetime = gsrtc.lifetime || 0;
      const savedRequests = Math.max(0, clientTotal - gsrtcTotal);
      const cacheOffloadPct = clientTotal ? Math.min(100, Math.max(0, Math.round((savedRequests / clientTotal) * 100))) : 0;
      const clientStats = (d.apiLogs && d.apiLogs.client) || {};
      const errorCount = clientStats.errors ?? ((d.apiLogs && d.apiLogs.errors) || 0);
      const clientReqs = clientTotal || clientStats.total || 0;
      const errorPct = clientReqs ? pct((errorCount / clientReqs) * 100) : '0%';
      const clientLatency = Math.round(clientStats.avgMs || (d.apiLogs && d.apiLogs.avgMs) || 0);
      const prevCompare = d.compare;

      let html = '';

      // 1. Subsystem Telemetry Pills
      const sub = d.subsystems || {};
      const token = sub.token || {};
      const phone = sub.phone || {};
      const pre = sub.prewarmer || {};
      html += '<div class="subsystem-bar">';
      if (token.valid) {
        html += '<span class="subsystem-pill"><span class="dot live"></span>Play Integrity: <b>Valid (' + (token.remainingMinutes || 0) + 'm remaining)</b></span>';
      } else if (token.hasToken) {
        html += '<span class="subsystem-pill"><span class="dot warn"></span>Play Integrity: <b>Refreshing token</b></span>';
      } else {
        html += '<span class="subsystem-pill"><span class="dot off"></span>Play Integrity: <b>Unconfigured / Legacy</b></span>';
      }
      if (token.hasAdb) {
        html += '<span class="subsystem-pill"><span class="dot live"></span>ADB Hardware Device: <b>Connected</b></span>';
      }
      if (phone.phoneAlive) {
        html += '<span class="subsystem-pill"><span class="dot live"></span>Residential Phone Bridge: <b>Online (' + (phone.lastPollAgoSeconds || 0) + 's ping)</b></span>';
      } else if (phone.enabled) {
        html += '<span class="subsystem-pill"><span class="dot warn"></span>Residential Phone Bridge: <b>Waiting for phone</b></span>';
      } else {
        html += '<span class="subsystem-pill"><span class="dot live"></span>Egress: <b>Direct / Cloudflare Relay</b></span>';
      }
      if (pre.enabled) {
        html += '<span class="subsystem-pill"><span class="dot live"></span>Corridor Pre-warmer: <b>' + (pre.isCommuterHours ? 'Active' : 'Idle (Night)') + '</b></span>';
      }
      html += '</div>';

      // 2. Cloudflare Edge vs Origin Pipeline Cards
      html += '<div class="cf-pipeline-wrap">';
      html += '<div class="cf-pipe-card">';
      html += '<div class="cf-pipe-icon">' + (ICONS.users || '') + '</div>';
      html += '<div class="cf-pipe-body"><div class="cf-pipe-label">1. Commuter Edge Traffic</div><div class="cf-pipe-val">' + num(clientTotal) + '</div><div class="cf-pipe-sub">Incoming rider app hits ' + (prevCompare ? deltaBadge(clientTotal, prevCompare.requests) : '') + '</div></div>';
      html += '</div>';

      html += '<div class="cf-pipe-card">';
      html += '<div class="cf-pipe-icon" style="color:var(--good)">' + (ICONS.shield || ICONS.activity || '') + '</div>';
      html += '<div class="cf-pipe-body"><div class="cf-pipe-label">2. Origin Cache Shield</div><div class="cf-pipe-val">' + pct(cacheOffloadPct) + ' <span style="font-size:11.5px;font-weight:600;color:var(--good)">absorbed</span></div><div class="cf-pipe-sub">' + num(savedRequests) + ' calls spared from GSRTC</div></div>';
      html += '</div>';

      html += '<div class="cf-pipe-card">';
      html += '<div class="cf-pipe-icon" style="color:var(--accent)">' + (ICONS.server || ICONS.bars || '') + '</div>';
      html += '<div class="cf-pipe-body"><div class="cf-pipe-label">3. GSRTC Origin Calls</div><div class="cf-pipe-val">' + num(gsrtcTotal) + '</div><div class="cf-pipe-sub">Dispatched to GSRTC servers ' + (prevCompare ? deltaBadge(gsrtcTotal, prevCompare.gsrtcRequests) : '') + '</div></div>';
      html += '</div>';

      html += '<div class="cf-pipe-card">';
      html += '<div class="cf-pipe-icon" style="color:var(--purple)">' + (ICONS.database || '') + '</div>';
      html += '<div class="cf-pipe-body"><div class="cf-pipe-label">Total GSRTC Calls (All-Time)</div><div class="cf-pipe-val">' + num(gsrtcLifetime) + '</div><div class="cf-pipe-sub">Lifetime calls to operator</div></div>';
      html += '</div>';
      html += '</div>';

      // 3. Google Search Console Performance Scorecards Bar (Interactive Tabs above Chart)
      html += '<div class="card" style="padding:0;overflow:hidden;margin-bottom:12px">';
      html += '<div class="gsc-scorecards-bar" style="margin-bottom:0;border:none;border-radius:0;border-bottom:1px solid var(--border)">';
      html += '<div class="gsc-scorecard active" id="sc-gsrtc" style="--sc-color:var(--accent)">' +
        '<div class="gsc-sc-label"><span class="gsc-sc-dot"></span>Total GSRTC Calls</div>' +
        '<div class="gsc-sc-val">' + num(gsrtcTotal) + '</div>' +
        '<div class="gsc-sc-sub">' + num(gsrtcLifetime) + ' lifetime all-time</div>' +
        '</div>';
      html += '<div class="gsc-scorecard active" id="sc-commuter" style="--sc-color:var(--purple)">' +
        '<div class="gsc-sc-label"><span class="gsc-sc-dot"></span>Commuter Requests</div>' +
        '<div class="gsc-sc-val">' + num(clientTotal) + '</div>' +
        '<div class="gsc-sc-sub">Internal app traffic</div>' +
        '</div>';
      html += '<div class="gsc-scorecard" id="sc-shield" style="--sc-color:var(--good);cursor:default">' +
        '<div class="gsc-sc-label"><span class="gsc-sc-dot"></span>Cache Shield %</div>' +
        '<div class="gsc-sc-val">' + pct(cacheOffloadPct) + '</div>' +
        '<div class="gsc-sc-sub">' + num(savedRequests) + ' requests saved</div>' +
        '</div>';
      html += '<div class="gsc-scorecard" id="sc-errors" style="--sc-color:var(--warn);cursor:default">' +
        '<div class="gsc-sc-label"><span class="gsc-sc-dot"></span>Client Health &amp; Latency</div>' +
        '<div class="gsc-sc-val">' + num(errorCount) + ' errors</div>' +
        '<div class="gsc-sc-sub">' + clientLatency + ' ms avg ' + String.fromCharCode(183) + ' ' + errorPct + ' error rate</div>' +
        '</div>';
      html += '</div>';

      // Chart area
      html += '<div style="padding:16px 18px">' +
        '<div class="chart-head"><span>Daily Volume Trend</span>' +
        '<div class="chart-legend">' +
        '<span class="chart-legend-item"><i class="chart-legend-dot" style="background:var(--accent)"></i>GSRTC Origin Calls</span>' +
        '<span class="chart-legend-item"><i class="chart-legend-dot" style="background:var(--purple)"></i>Commuter Requests</span>' +
        '</div></div>' +
        chartCanvas('chart-api-volume') +
        '</div>';
      html += '</div>';

      // 4. Dimension Sub-Tabs
      html += '<div class="card">' +
        '<div class="dim-tabs" id="traffic-dim-tabs">' +
        '<button type="button" class="dim-tab active" data-tab="tab-methods">GSRTC Upstream Methods (' + ((gsrtc.byMethod && gsrtc.byMethod.length) || 0) + ')</button>' +
        '<button type="button" class="dim-tab" data-tab="tab-status">Status Codes (' + ((gsrtc.byStatus && gsrtc.byStatus.length) || 0) + ')</button>' +
        '<button type="button" class="dim-tab" data-tab="tab-endpoints">Commuter API Endpoints (' + ((d.traffic && d.traffic.byEndpoint && d.traffic.byEndpoint.length) || 0) + ')</button>' +
        '<button type="button" class="dim-tab" data-tab="tab-logs">Recent Traffic Log</button>' +
        '<button type="button" class="dim-tab" data-tab="tab-probe">Live GSRTC Probe</button>' +
        '</div>' +
        '<div id="traffic-tab-methods" class="dim-tab-panel"><div id="methods-table"></div></div>' +
        '<div id="traffic-tab-status" class="dim-tab-panel" style="display:none"><div id="status-table"></div></div>' +
        '<div id="traffic-tab-endpoints" class="dim-tab-panel" style="display:none"><div id="endpoints-table"></div></div>' +
        '<div id="traffic-tab-logs" class="dim-tab-panel" style="display:none"><div id="apilogs-table"></div></div>' +
        '<div id="traffic-tab-probe" class="dim-tab-panel" style="display:none">' +
        '<div class="probe-box"><div class="card-sub" style="margin-bottom:8px">Send a live request straight to the upstream GSRTC API, bypassing cache.</div><div class="probe-form">' +
        '<select class="field-select" id="probe-target"><option value="plate">Track a plate</option><option value="timetable">Timetable lookup</option></select>' +
        '<input class="field-input" id="probe-plate" placeholder="GJ-18-ZT-1234" style="min-width:160px">' +
        '<button class="btn-sm primary" type="button" id="probe-send">Send Probe</button></div><div id="probe-result" style="margin-top:10px"></div></div>' +
        '</div>' +
        '</div>';

      return html;
    },
    mount: function (d) {
      let showGsrtc = true;
      let showClient = true;
      let activeChart = null;

      function renderVolumeChart() {
        if (activeChart && activeChart.stop) activeChart.stop();
        const filterPts = function (arr) {
          if (!arr || !Array.isArray(arr)) return [];
          let list = arr;
          if (d.range && !d.range.isAll && d.range.from && d.range.to) {
            list = list.filter(function (r) { return r.day >= d.range.from && r.day <= d.range.to; });
          }
          return list.map(function (r) { return { x: r.day, y: r.n, xLabel: r.day.slice(5) }; });
        };
        const series = [];
        if (showGsrtc) {
          series.push({
            label: 'GSRTC Origin Calls',
            color: 'var(--accent)',
            points: filterPts((d.gsrtc && d.gsrtc.daily) || [])
          });
        }
        if (showClient) {
          series.push({
            label: 'Commuter Hits',
            color: 'var(--purple)',
            points: filterPts((d.traffic && d.traffic.dailyRequests) || [])
          });
        }
        if (!series.length) {
          series.push({
            label: 'GSRTC Origin Calls',
            color: 'var(--accent)',
            points: filterPts((d.gsrtc && d.gsrtc.daily) || [])
          });
        }
        activeChart = Charts.line($('#chart-api-volume'), series, {
          formatY: function (v) { return Math.round(v).toLocaleString(); }
        });
        mountedCleanups.push(activeChart.stop);
      }
      renderVolumeChart();

      const scGsrtc = $('#sc-gsrtc');
      if (scGsrtc) {
        scGsrtc.addEventListener('click', function () {
          showGsrtc = !showGsrtc;
          scGsrtc.classList.toggle('active', showGsrtc);
          renderVolumeChart();
        });
      }
      const scCommuter = $('#sc-commuter');
      if (scCommuter) {
        scCommuter.addEventListener('click', function () {
          showClient = !showClient;
          scCommuter.classList.toggle('active', showClient);
          renderVolumeChart();
        });
      }

      $all('#traffic-dim-tabs .dim-tab').forEach(function (tab) {
        tab.addEventListener('click', function () {
          $all('#traffic-dim-tabs .dim-tab').forEach(function (t) { t.classList.remove('active'); });
          tab.classList.add('active');
          const targetId = tab.dataset.tab;
          $all('.dim-tab-panel').forEach(function (p) { p.style.display = 'none'; });
          const targetPanel = $('#traffic-' + targetId);
          if (targetPanel) targetPanel.style.display = 'block';
        });
      });

      const methodTotal = (d.gsrtc && d.gsrtc.total) || 1;
      const methodRows = ((d.gsrtc && d.gsrtc.byMethod) || []).map(function (m) {
        const sharePct = Math.round((m.n / methodTotal) * 100);
        return { method: m.key, n: m.n, share: sharePct };
      });
      tableComp($('#methods-table'), {
        rows: methodRows, pageSize: 25, defaultSort: 'n', defaultDir: 'desc',
        columns: [
          { key: 'method', label: 'Upstream GSRTC Method / Endpoint' },
          { key: 'n', label: 'Calls', width: '110px', render: function (r) { return '<b style="font-family:var(--font-mono)">' + num(r.n) + '</b>'; } },
          {
            key: 'share', label: 'Share of Traffic', width: '180px',
            render: function (r) {
              return '<div class="inline-share-bar">' +
                '<div class="share-track"><div class="share-fill" style="width:' + Math.max(3, r.share) + '%"></div></div>' +
                '<span class="share-num">' + r.share + '%</span>' +
                '</div>';
            }
          },
        ],
      });

      const statusTotal = (d.gsrtc && d.gsrtc.total) || 1;
      const statusRows = ((d.gsrtc && d.gsrtc.byStatus) || []).map(function (s) {
        const sharePct = Math.round((s.n / statusTotal) * 100);
        let desc = 'Operator responded';
        if (s.key === '200') desc = '200 OK — Successful upstream response';
        else if (s.key === '401') desc = '401 Unauthorized — Attestation token expired / refreshed';
        else if (s.key === '502') desc = '502 Bad Gateway — Upstream operator backend fault';
        else if (s.key === '504') desc = '504 Timeout — Operator server exceeded response limit';
        else if (s.key === '403') desc = '403 Forbidden — Edge WAF Cloud Armor filter';
        return { status: s.key, n: s.n, share: sharePct, desc: desc };
      });
      tableComp($('#status-table'), {
        rows: statusRows, pageSize: 25, defaultSort: 'n', defaultDir: 'desc',
        columns: [
          {
            key: 'status', label: 'HTTP Status', width: '120px',
            render: function (r) {
              const code = Number(r.status);
              const cls = code >= 500 ? 'bad' : (code >= 400 ? 'warn' : 'good');
              return '<span class="badge ' + cls + '">' + r.status + '</span>';
            }
          },
          { key: 'desc', label: 'Description & Meaning' },
          { key: 'n', label: 'Count', width: '100px', render: function (r) { return '<b style="font-family:var(--font-mono)">' + num(r.n) + '</b>'; } },
          {
            key: 'share', label: 'Share', width: '160px',
            render: function (r) {
              return '<div class="inline-share-bar">' +
                '<div class="share-track"><div class="share-fill" style="width:' + Math.max(3, r.share) + '%;background:var(--warn)"></div></div>' +
                '<span class="share-num">' + r.share + '%</span>' +
                '</div>';
            }
          },
        ],
      });

      const endTotal = (d.traffic && d.traffic.requests) || 1;
      const endpointRows = ((d.traffic && d.traffic.byEndpoint) || []).map(function (e) {
        const sharePct = Math.round((e.n / endTotal) * 100);
        return { endpoint: e.key, n: e.n, share: sharePct };
      });
      tableComp($('#endpoints-table'), {
        rows: endpointRows, pageSize: 25, defaultSort: 'n', defaultDir: 'desc',
        columns: [
          { key: 'endpoint', label: 'Client /api/* Route' },
          { key: 'n', label: 'Hits', width: '110px', render: function (r) { return '<b style="font-family:var(--font-mono)">' + num(r.n) + '</b>'; } },
          {
            key: 'share', label: 'Share', width: '160px',
            render: function (r) {
              return '<div class="inline-share-bar">' +
                '<div class="share-track"><div class="share-fill" style="width:' + Math.max(3, r.share) + '%;background:var(--purple)"></div></div>' +
                '<span class="share-num">' + r.share + '%</span>' +
                '</div>';
            }
          },
        ],
      });

      $('#probe-send').addEventListener('click', async function () {
        const target = $('#probe-target').value, plate = $('#probe-plate').value.trim();
        $('#probe-result').innerHTML = '<div class="empty">Sending' + String.fromCharCode(8230) + '</div>';
        try {
          const res = await fetch('/admin/probe', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ target: target, plate: plate }) });
          const data = await readJson(res);
          $('#probe-result').innerHTML = '<div class="code-box">' + esc(JSON.stringify(data, null, 2)) + '</div>';
        } catch (e) { $('#probe-result').innerHTML = '<div class="empty">Probe failed</div>'; }
      });

      tableComp($('#apilogs-table'), {
        rows: (d.apiLogs && d.apiLogs.recent) || [], pageSize: 25,
        columns: [
          { key: 'type', label: 'Type', width: '85px', render: function (r) {
            const isClient = r.type === 'client_api' || r.type === 'client';
            return '<span class="badge ' + (isClient ? 'good' : 'warn') + '">' + (isClient ? 'Client' : 'GSRTC') + '</span>';
          } },
          { key: 'endpoint', label: 'Endpoint' },
          { key: 'method', label: 'Method', width: '70px' },
          { key: 'status', label: 'Status', width: '70px', render: function (r) { return '<span class="badge ' + (r.status >= 500 ? 'bad' : r.status >= 400 ? 'warn' : 'good') + '">' + r.status + '</span>'; } },
          { key: 'duration_ms', label: 'Time', width: '70px', render: function (r) { return Math.round(r.duration_ms) + 'ms'; } },
          { key: 'at', label: 'When', render: function (r) { return fmtDate(r.at); } },
        ],
        onRowClick: function (id) {
          const rows = (d.apiLogs && d.apiLogs.recent) || [];
          const row = rows.filter(function (r) { return String(r.id) === id; })[0];
          if (row) inspectRawRow('api_logs', row);
        },
      });
    },
  },

  people: {
    render: function (d) {
      let html = '<div class="grid kpis">';
      html += kpiCard('Unique Devices', num(d.people.devices), num(d.people.sessions) + ' sessions');
      html += kpiCard('Avg Session', fmtDur(d.people.avgSessionSec), pct(d.people.bouncedPct) + ' bounced');
      html += kpiCard('Bounce Rate', pct(d.people.bouncedPct), 'sessions with no real interaction');
      html += kpiCard('Returning Today', pct(d.people.retention.returningPct), num(d.people.retention.returning) + ' of ' + num(d.people.retention.total));
      html += '</div>';

      html += '<div class="tab-bar" id="people-tabs" style="margin-bottom:14px">' +
        '<button type="button" class="tab-btn active" data-ptab="acq">Acquisition &amp; Reach</button>' +
        '<button type="button" class="tab-btn" data-ptab="beh">In-App Behavior &amp; First Actions</button>' +
        '<button type="button" class="tab-btn" data-ptab="ret">Cohort Retention</button>' +
        '</div>';

      // Tab 1: Acquisition
      html += '<div id="ptab-acq" class="ptab-panel">';
      html += '<div class="grid">';
      html += card('Client Platforms', '<div id="bars-platforms-2"></div>');
      html += card('How Riders Arrive', '<div id="bars-entries"></div>');
      html += card('First Screen Seen', '<div id="bars-firstscreens"></div>');
      html += card('Top Visitor Cities', '<div id="bars-cities"></div>');
      html += '</div>';
      html += '</div>';

      // Tab 2: Behavior
      html += '<div id="ptab-beh" class="ptab-panel" style="display:none">';
      html += '<div class="grid one">' + card('What Riders Do First',
        '<div id="bars-firstactions"></div>',
        { sub: 'the first meaningful thing in a session, including the ones that never got that far' }) + '</div>';
      html += '<div class="grid">';
      html += card('First Bus Looked Up', '<div id="bars-firstplates"></div>', { sub: 'the bus that brought them in (click plate to inspect)' });
      html += card('First Route Looked Up', '<div id="bars-firstroutes"></div>', { sub: 'the journey that brought them in' });
      html += '</div>';
      html += '</div>';

      // Tab 3: Retention
      html += '<div id="ptab-ret" class="ptab-panel" style="display:none">';
      html += '<div class="grid one">' + card('14-Day Cohort Retention', '<div style="overflow-x:auto"><div id="cohort-matrix"></div></div>') + '</div>';
      html += '</div>';

      return html;
    },
    mount: function (d) {
      $all('#people-tabs .tab-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          $all('#people-tabs .tab-btn').forEach(function (b) { b.classList.remove('active'); });
          btn.classList.add('active');
          const target = btn.dataset.ptab;
          $all('.ptab-panel').forEach(function (p) { p.style.display = 'none'; });
          const panel = $('#ptab-' + target);
          if (panel) panel.style.display = 'block';
        });
      });

      Charts.bars($('#bars-platforms-2'), d.people.platforms);
      Charts.bars($('#bars-entries'), d.people.entries);
      Charts.bars($('#bars-firstscreens'), d.people.firstScreens);
      Charts.bars($('#bars-cities'), (d.telemetry.cityBreakdown || []).map(function (r) { return { key: r.city, n: r.devices, sub: r.sessions + ' sessions' }; }));
      Charts.bars($('#bars-firstactions'), d.people.firstActions || [], { cap: 10 });
      // Clicking through to the bus drawer, the same as the Top Buses chart — the whole point of
      // knowing which bus brought someone in is being able to go and look at it.
      Charts.bars($('#bars-firstplates'), d.people.firstPlates || [], { onClick: function (plate) { inspectPlate(plate); } });
      Charts.bars($('#bars-firstroutes'), d.people.firstRoutes || []);
      renderCohortMatrix($('#cohort-matrix'), d.people.cohorts);
    },
  },

  sessions: {
    render: function () {
      let html = '<div class="grid one">' + card('Recent Live Journeys', '<div id="recent-journeys-2"></div>') + '</div>';
      html += '<div class="grid one">' + card('All Sessions', '<div id="sessions-table"></div>') + '</div>';
      return html;
    },
    mount: function (d) {
      $('#recent-journeys-2').innerHTML = journeyListHtml(d.people.recent, 8);
      wireSessionRows($('#recent-journeys-2'));
      tableComp($('#sessions-table'), {
        rows: d.people.sessionList, pageSize: 30, defaultSort: 'last_at',
        columns: [
          { key: 'device', label: 'Device' },
          { key: 'platform', label: 'Platform', render: function (r) { return esc(r.platform || String.fromCharCode(8212)) + (r.standalone ? ' \\u2022 PWA' : ''); } },
          { key: 'entry', label: 'Entry' },
          { key: 'events', label: 'Events', width: '70px' },
          { key: 'last_at', label: 'Last active', render: function (r) { return timeAgo(r.last_at); } },
        ],
        onRowClick: function (id) { inspectSession(id); },
      });
    },
  },

  userflows: {
    render: function () {
      let html = '<div class="grid">';
      html += card('Onboarding Funnel', '<div id="funnel-onboarding"></div>');
      html += card('Bus Tracking & Alert Funnel', '<div id="funnel-alerts"></div>');
      html += '</div>';
      html += '<div class="grid">';
      html += card('What Riders Do First', '<div id="bars-firstaction"></div>');
      html += card('Dwell & Idle Signals', '<div id="bars-dwell"></div>');
      html += '</div>';
      html += '<div class="grid one">' + card('Full Action Sequence (all events)', '<div id="events-table"></div>') + '</div>';
      return html;
    },
    mount: function (d) {
      Charts.funnel($('#funnel-onboarding'), d.people.funnels.onboarding.map(function (s) { return { label: s.label, n: s.devices }; }));
      Charts.funnel($('#funnel-alerts'), d.people.funnels.alerts.map(function (s) { return { label: s.label, n: s.devices }; }));
      const ev = d.people.eventCounts;
      const firstAction = ev.filter(function (r) { return r.key.indexOf('act:') === 0; }).slice(0, 12);
      const dwell = ev.filter(function (r) { return r.key.indexOf('dwell:') === 0 || r.key.indexOf('inactive:') === 0; });
      Charts.bars($('#bars-firstaction'), firstAction);
      Charts.bars($('#bars-dwell'), dwell, { emptyText: 'No dwell/idle signals in this range' });
      tableComp($('#events-table'), {
        rows: ev, pageSize: 25, search: true,
        columns: [{ key: 'key', label: 'Event' }, { key: 'n', label: 'Count', width: '90px' }, { key: 'devices', label: 'Devices', width: '90px' }],
      });
    },
  },
};

Object.assign(VIEWS, {
  buses: {
    render: function (d) {
      let html = '';
      const p = d?.telemetry?.punctuality;
      if (p) {
        html += '<div class="grid kpis">';
        html += kpiCard('High Consistency (\\u226415m)', p.onTimePct + '%', 'arrivals within predictable \\u00b115m window');
        html += kpiCard('Moderate Variance (15-30m)', p.delayedShortPct + '%', 'traffic & roadside halts');
        html += kpiCard('High Variance (>30m)', p.delayedLongPct + '%', 'long-distance & corridor delays');
        html += kpiCard('Arrivals Analyzed', num(p.total), (p.groupsAnalyzed ? num(p.groupsAnalyzed) + ' corridors from ' : 'from ') + 'live sightings');
        html += '</div>';
      }
      html += '<div class="grid">';
      html += card('Top Tracked Buses', '<div id="bars-buses-1"></div>');
      html += card('Most Searched Route Corridors', '<div id="bars-buses-2"></div>');
      html += card('Busiest API Endpoints', '<div id="bars-buses-3"></div>');
      html += '</div>';
      html += '<div class="grid">';
      html += card('Bus Lookup Volume by Device', '<div id="bushistory-table"></div>');
      html += card('Regular Daily Commuters', '<div id="regulars-table"></div>');
      html += '</div>';
      return html;
    },
    mount: function (d) {
      Charts.bars($('#bars-buses-1'), d.buses.topPlates, { onClick: function (plate) { inspectPlate(plate); } });
      Charts.bars($('#bars-buses-2'), d.routes.topRoutes);
      Charts.bars($('#bars-buses-3'), d.traffic.byEndpoint);
      tableComp($('#bushistory-table'), {
        rows: d.people.busHistory, pageSize: 15,
        columns: [{ key: 'plate', label: 'Plate' }, { key: 'lookups', label: 'Lookups', width: '80px' }, { key: 'devices', label: 'Devices', width: '80px' }, { key: 'sessions', label: 'Sessions', width: '80px' }],
        onRowClick: function (plate) { inspectPlate(plate); },
      });
      tableComp($('#regulars-table'), {
        rows: d.people.regulars, pageSize: 15,
        columns: [{ key: 'device', label: 'Device' }, { key: 'plate', label: 'Plate' }, { key: 'n', label: 'Lookups', width: '80px' }, { key: 'days', label: 'Days', width: '70px' }],
        onRowClick: function (id, ev) {},
      });
    },
  },

  conductors: {
    render: function (d) {
      const stats = d.conductors?.stats || { total: 0, phones: 0, depots: 0, topDepots: [], topDivisions: [] };
      let html = '<div class="grid kpis">';
      html += kpiCard('Active Dispatches', num(stats.total), 'current live crew records');
      html += kpiCard('Conductor Contacts', num(stats.phones), 'distinct mobile numbers indexed');
      html += kpiCard('Depots with Crew', num(stats.depots), 'across Gujarat ST divisions');
      html += '</div>';
      html += '<div class="grid">';
      html += card('Top Depots by Crew Coverage', '<div id="bars-conductor-depots"></div>');
      html += card('Top Divisions by Crew Coverage', '<div id="bars-conductor-divs"></div>');
      html += '</div>';
      html += '<div class="grid one">' + card('Live Conductor Dispatches', '<div id="dispatches-table"></div>') + '</div>';
      return html;
    },
    mount: function (d) {
      const stats = d.conductors?.stats || { topDepots: [], topDivisions: [] };
      Charts.bars($('#bars-conductor-depots'), stats.topDepots || []);
      Charts.bars($('#bars-conductor-divs'), stats.topDivisions || []);
      loadTelemetryTable($('#dispatches-table'), {
        table: 'dispatches',
        seed: (d.conductors && d.conductors.recent) || [],
        pageSize: 25,
        columns: [
          { key: 'plate_fmt', label: 'Bus Plate' },
          { key: 'phone', label: 'Conductor Mobile', render: function (r) {
            return r.phone ? '<a href="tel:' + esc(r.phone) + '" style="color:var(--brand);font-weight:600">' + esc(r.phone) + '</a>' : String.fromCharCode(8212);
          }},
          { key: 'depot', label: 'Depot' },
          { key: 'division', label: 'Division' },
          { key: 'class', label: 'Class' },
          { key: 'start_place', label: 'Route', render: function (r) {
            return esc(r.start_place || '') + (r.end_place ? ' &rarr; ' + esc(r.end_place) : '');
          }},
          { key: 'trip_code', label: 'Trip Code' },
          { key: 'at', label: 'Updated', render: function (r) { return timeAgo(r.at); } },
        ],
      });
    },
  },

  saved: {
    render: function (d) {
      const s = d.saved || { totalStarredBuses: 0, totalBusStars: 0, busSavers: 0, totalSavedCommutes: 0, totalCommuteSaves: 0, commuteSavers: 0, totalSavers: 0, topBuses: [], topCommutes: [], recent: [] };
      let html = '<div class="grid kpis">';
      html += kpiCard('Starred Buses', num(s.totalStarredBuses), num(s.totalBusStars) + ' stars across ' + num(s.busSavers) + ' riders');
      html += kpiCard('Saved Commutes', num(s.totalSavedCommutes), num(s.totalCommuteSaves) + ' saves across ' + num(s.commuteSavers) + ' commuters');
      html += kpiCard('Riders with Saves', num(s.totalSavers), 'active daily regulars bookmarking buses & routes');
      html += kpiCard('Total Saved Items', num(s.totalBusStars + s.totalCommuteSaves), 'buses + commute pairs stored on devices');
      html += '</div>';

      html += '<div class="grid">';
      html += card('Top Starred Buses by Commuters', '<div id="bars-saved-buses"></div>');
      html += card('Top Saved Commute Routes', '<div id="bars-saved-commutes"></div>');
      html += '</div>';

      html += '<div class="grid">';
      html += card('Starred Buses Directory', '<div id="saved-buses-table"></div>');
      html += card('Saved Commutes Directory', '<div id="saved-commutes-table"></div>');
      html += '</div>';

      html += '<div class="grid one">' + card('Recent Save & Commute Activity', '<div id="saved-recent-table"></div>') + '</div>';
      return html;
    },
    mount: function (d) {
      const s = d.saved || { topBuses: [], topCommutes: [], recent: [] };
      Charts.bars($('#bars-saved-buses'), (s.topBuses || []).map(function (x) { return { key: x.plate, n: x.riders || x.total_saves }; }), {
        onClick: function (plate) { inspectPlate(plate); },
      });
      Charts.bars($('#bars-saved-commutes'), (s.topCommutes || []).map(function (x) { return { key: x.resolved_route || x.route, n: x.riders || x.total_saves }; }));

      loadTelemetryTable($('#saved-buses-table'), {
        table: 'saved_buses',
        seed: s.topBuses || [],
        pageSize: 15,
        columns: [
          { key: 'plate', label: 'Plate', render: function (r) { return '<span class="cell-primary" style="cursor:pointer" data-plate="' + esc(r.plate || '') + '" onclick="inspectPlate(this.dataset.plate)">' + esc(r.plate || '') + '</span>'; } },
          { key: 'riders', label: 'Riders', width: '80px', render: function (r) { return num(r.riders || 1); } },
          { key: 'total_saves', label: 'Stars', width: '80px', render: function (r) { return num(r.total_saves || 1); } },
          { key: 'depot', label: 'Depot', render: function (r) { return esc(r.depot || String.fromCharCode(8212)); } },
          { key: 'division', label: 'Division', render: function (r) { return esc(r.division || String.fromCharCode(8212)); } },
          { key: 'last_saved', label: 'Last Starred', width: '120px', render: function (r) { return r.last_saved ? timeAgo(r.last_saved) : String.fromCharCode(8212); } },
        ],
      });

      loadTelemetryTable($('#saved-commutes-table'), {
        table: 'saved_commutes',
        seed: s.topCommutes || [],
        pageSize: 15,
        columns: [
          { key: 'resolved_route', label: 'Route Corridor', render: function (r) { return '<span class="cell-primary">' + esc(r.resolved_route || r.route || '') + '</span>'; } },
          { key: 'riders', label: 'Commuters', width: '90px', render: function (r) { return num(r.riders || 1); } },
          { key: 'total_saves', label: 'Saves', width: '80px', render: function (r) { return num(r.total_saves || 1); } },
          { key: 'last_saved', label: 'Last Saved', width: '120px', render: function (r) { return r.last_saved ? timeAgo(r.last_saved) : String.fromCharCode(8212); } },
        ],
      });

      tableComp($('#saved-recent-table'), {
        rows: s.recent || [],
        pageSize: 15,
        columns: [
          { key: 'action', label: 'Action', width: '130px', render: function (r) {
            let cls = 'badge-good';
            if (r.action && (r.action.includes('Unstar') || r.action.includes('Remove'))) cls = 'badge-warn';
            return '<span class="badge ' + cls + '">' + esc(r.action || 'Save') + '</span>';
          } },
          { key: 'target', label: 'Target', render: function (r) {
            if (r.name === 'act:save' || r.name === 'act:unsave') {
              return '<span class="cell-primary" style="cursor:pointer" data-plate="' + esc(r.detail || '') + '" onclick="inspectPlate(this.dataset.plate)">' + esc(r.target || r.detail || '') + '</span>';
            }
            return '<span class="cell-primary">' + esc(r.target || r.detail || '') + '</span>';
          } },
          { key: 'device', label: 'Device', width: '140px', render: function (r) { return '<span class="mono-code">' + (r.device ? esc(r.device.slice(0, 10)) + '…' : '-') + '</span>'; } },
          { key: 'at', label: 'When', width: '120px', render: function (r) { return r.at ? timeAgo(r.at) : '-'; } },
        ],
      });
    },
  },

  gpstracks: {
    render: function (d) {
      const active = (d.buses.activeWatched || []).slice(0, 10);
      let html = '<div class="grid one">' + card('Find a Bus', '<div class="field-row"><input class="field-input" id="gps-search" placeholder="GJ-18-ZT-1234" value="' + esc(gpsSelectedPlate) + '" style="flex:1;min-width:200px"><button class="btn-sm primary" type="button" id="gps-search-btn">Load Trail</button></div>' +
        (active.length ? '<div class="table-actions" style="margin-top:10px">' + active.map(function (b) { return '<button class="btn-sm" type="button" data-plate="' + esc(b.plate) + '">' + esc(b.plate) + '</button>'; }).join('') + '</div>' : '')) + '</div>';
      html += '<div class="grid one">' + card('Trail', '<div id="gps-trail-map" class="map-wrap">' +
        (gpsSelectedPlate ? '' : '<div class="empty" style="padding-top:140px">Select or enter a bus plate above to view its GPS trail</div>') +
        '</div>') + '</div>';
      html += '<div class="grid one">' + card('Coordinates', '<div id="gps-trail-table">' +
        (gpsSelectedPlate ? '' : '<div class="empty">Select a bus plate above to view recorded coordinates</div>') +
        '</div>') + '</div>';
      return html;
    },
    mount: function () {
      $('#gps-search-btn').addEventListener('click', function () { loadGpsTrail($('#gps-search').value.trim()); });
      $('#gps-search').addEventListener('keydown', function (e) { if (e.key === 'Enter') loadGpsTrail($('#gps-search').value.trim()); });
      $all('[data-plate]').forEach(function (b) { b.addEventListener('click', function () { $('#gps-search').value = b.dataset.plate; loadGpsTrail(b.dataset.plate); }); });
      // A periodic background refresh remounts this view fresh — reload whichever plate was
      // already selected so the trail keeps updating live instead of going blank.
      if (gpsSelectedPlate) loadGpsTrail(gpsSelectedPlate);
    },
  },

  stations: {
    render: function (d) {
      const progress = d.stations.progress || { located: 0, explored: 0 };
      const explorePct = progress.located ? Math.round((progress.explored / progress.located) * 100) : 0;
      let html = '<div class="grid kpis">';
      html += kpiCard('Station Names', num(d.stations.total), 'in the learned gazetteer');
      html += kpiCard('Positioned', num(d.stations.located), d.stations.total ? pct((d.stations.located / d.stations.total) * 100) + ' of all names' : '');
      html += kpiCard('Aliases', num(d.telemetry.stationAliasesCount), 'colloquial name mappings');
      html += kpiCard('Explorer Progress', explorePct + '%', num(progress.explored) + ' of ' + num(progress.located) + ' explored');
      html += '</div>';
      html += '<div class="grid">';
      html += card('Coordinate Sources', chartCanvas('chart-sources', { short: true }) + '<div id="sources-legend" style="margin-top:8px"></div>');
      html += card('Actions', '<div class="card-sub" style="margin-bottom:10px">These call the live upstream API or run a local matching pass &mdash; each is safe to re-run.</div><div class="table-actions" style="flex-direction:column;align-items:stretch;gap:8px">' +
        triggerBtn('btn-explore', 'Run Route Explorer now', 'branch') +
        triggerBtn('btn-geocode', 'Run High-Confidence Geocoder', 'pin') +
        triggerBtn('btn-gazetteer', 'Run Gazetteer Seeder', 'database') +
        '<button class="btn-sm" type="button" data-goto="aliases">' + (ICONS.tag || '') + ' Manage Station Aliases</button></div>');
      html += '</div>';
      const flagged = d.stations.flaggedAliases || [];
      html += '<div class="grid one">' + card('Alias Integrity Check', flagged.length
        ? '<div class="card-sub" style="margin-bottom:10px;color:var(--warn)">' + flagged.length + ' alias' + (flagged.length === 1 ? '' : 'es') + ' likely point at the wrong station &mdash; the city label shares no word with either the alias or the station it resolves to. This is the exact class of bug found in the old colloquial-alias list (e.g. "Godhara" once resolved to Nashik, Maharashtra).</div><div id="flagged-aliases"></div>'
        : '<div class="card-sub" style="color:var(--good)">No suspicious aliases found &mdash; every alias\\'s city label matches its target station.</div>') + '</div>';
      return html;
    },
    mount: function (d) {
      const donut = Charts.donut($('#chart-sources'), d.stations.bySource.map(function (r) { return { key: r.source, n: r.n }; }));
      mountedCleanups.push(donut.stop);
      $('#sources-legend').innerHTML = d.stations.bySource.map(function (r, i) {
        const colors = ['var(--accent)', 'var(--good)', 'var(--purple)', 'var(--warn)', 'var(--bad)'];
        return '<div class="kv"><span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:' + colors[i % colors.length] + ';margin-right:6px"></i>' + esc(r.source) + '</span><b>' + num(r.n) + '</b></div>';
      }).join('');
      $('#btn-explore').addEventListener('click', function () { runTrigger('btn-explore', '/admin/explore/trigger', 'Route explorer run complete'); });
      $('#btn-geocode').addEventListener('click', function () { runTrigger('btn-geocode', '/admin/geocode/trigger', 'Geocoder run complete'); });
      $('#btn-gazetteer').addEventListener('click', function () { runTrigger('btn-gazetteer', '/admin/gazetteer/trigger', 'Gazetteer seeder run complete'); });
      $all('[data-goto]').forEach(function (b) { b.addEventListener('click', function () { switchView(b.dataset.goto); }); });
      const flaggedHolder = $('#flagged-aliases');
      if (flaggedHolder) {
        tableComp(flaggedHolder, {
          rows: d.stations.flaggedAliases, pageSize: 10, search: false,
          columns: [
            { key: 'alias_name', label: 'Alias' },
            { key: 'city_name', label: 'Labelled city' },
            { key: 'target_name', label: 'Actually resolves to', render: function (r) { return esc(r.target_name || '(missing station)'); } },
          ],
          onRowClick: function () { switchView('aliases'); },
        });
      }
    },
  },

  aliases: {
    render: function () {
      return '<div class="grid one">' + card('Add / Edit Alias', '<div class="field-row">' +
        '<div><label class="field-label">Colloquial name</label><input class="field-input" id="al-name" placeholder="e.g. Baroda"></div>' +
        '<div><label class="field-label">Gujarati (optional)</label><input class="field-input" id="al-name-gu" placeholder=""></div>' +
        '<div><label class="field-label">Target station id</label><input class="field-input" id="al-station-id" placeholder="e.g. 502" style="width:120px"></div>' +
        '<div><label class="field-label">City label</label><input class="field-input" id="al-city" placeholder="e.g. Vadodara"></div>' +
        '<div style="align-self:flex-end"><button class="btn-sm primary" type="button" id="al-save">' + (ICONS.plus || '') + ' Save</button></div></div>' +
        '<div class="card-sub" style="margin-top:8px">Saving validates that the target station id actually exists, so a typo cannot silently misroute a search.</div>') + '</div>' +
        '<div class="grid one">' + card('All Aliases', '<div id="aliases-table"></div>') + '</div>';
    },
    mount: function () {
      $('#al-save').addEventListener('click', async function () {
        const body = { name: $('#al-name').value.trim(), nameGu: $('#al-name-gu').value.trim(), stationId: $('#al-station-id').value.trim(), cityName: $('#al-city').value.trim() };
        if (!body.name || !body.stationId) { toast('Name and station id are required', 'warn'); return; }
        try {
          const res = await fetch('/admin/aliases', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
          const data = await readJson(res);
          if (!res.ok || data.ok === false) { toast('Failed: ' + (data.error || res.status), 'bad'); return; }
          toast('Alias saved', 'good');
          $('#al-name').value = ''; $('#al-name-gu').value = ''; $('#al-station-id').value = ''; $('#al-city').value = '';
          loadAliasesTable();
        } catch (e) { toast('Save failed: ' + e.message, 'bad'); }
      });
      loadAliasesTable();
    },
  },
});

let aliasesPage = 1, aliasesSearch = '', aliasesLimit = getStoredPageSize(30);
async function loadAliasesTable() {
  const container = $('#aliases-table'); if (!container) return;
  // Captured here, not right before the final render below — the "Loading…" placeholder a few
  // lines down already destroys the old search box (and with it, focus) well before the fetch
  // resolves, so checking activeElement after that point would always read false.
  const wasFocused = document.activeElement === container.querySelector('#aliases-search');
  container.innerHTML = '<div class="empty">Loading' + String.fromCharCode(8230) + '</div>';
  try {
    const isAll = aliasesLimit === 'all';
    const reqLimit = isAll ? 5000 : Number(aliasesLimit);
    const qs = new URLSearchParams({ page: aliasesPage, limit: reqLimit, search: aliasesSearch }).toString();
    const res = await fetch('/admin/aliases?' + qs, { credentials: 'same-origin' });
    const data = await readJson(res);
    const pages = isAll ? 1 : Math.max(1, Math.ceil(data.total / (data.limit || reqLimit)));
    let html = '<div class="table-toolbar"><div class="table-search-wrap">' + ICONS.search + '<input class="table-search" id="aliases-search" placeholder="Search aliases' + String.fromCharCode(8230) + '" value="' + esc(aliasesSearch) + '"></div>' +
      '<div class="table-actions">' + pageSizeSelectHtml(aliasesLimit, [30]) + '</div></div>';
    html += '<div class="tbl-container"><div class="tbl"><div class="tr th" style="grid-template-columns:1.4fr 1fr 0.7fr 1fr 60px"><span>Alias</span><span>Gujarati</span><span>Station id</span><span>Resolves to</span><span></span></div>';
    html += data.rows.length ? data.rows.map(function (r) {
      return '<div class="tr" style="grid-template-columns:1.4fr 1fr 0.7fr 1fr 60px"><span>' + esc(r.name) + '</span><span>' + esc(r.name_gu || String.fromCharCode(8212)) + '</span><span>' + esc(r.station_id) + '</span><span>' + esc(r.target_name || '(missing station)') + '</span><span><button class="btn-sm danger" type="button" data-del="' + esc(r.name) + '">' + ICONS.trash + '</button></span></div>';
    }).join('') : '<div class="empty">No aliases match</div>';
    html += '</div><div class="tbl-foot"><span>' + data.total.toLocaleString() + ' aliases</span>' +
      '<div class="tbl-foot-controls">' +
      pageSizeSelectHtml(aliasesLimit, [30]) +
      '<div class="pager"><button class="btn-sm" data-pg="prev"' + (aliasesPage <= 1 ? ' disabled' : '') + '>\\u2190</button><span>' + aliasesPage + ' / ' + pages + '</span><button class="btn-sm" data-pg="next"' + (aliasesPage >= pages ? ' disabled' : '') + '>\\u2192</button></div></div></div></div>';
    container.innerHTML = html;
    const search = container.querySelector('#aliases-search');
    search.addEventListener('input', debounce(function (e) { aliasesSearch = e.target.value; aliasesPage = 1; loadAliasesTable(); }, 300));
    if (wasFocused) { search.focus(); search.setSelectionRange(aliasesSearch.length, aliasesSearch.length); }
    container.querySelectorAll('.page-size-select').forEach(function (pz) {
      pz.addEventListener('change', function (e) {
        aliasesLimit = e.target.value === 'all' ? 'all' : Number(e.target.value);
        setStoredPageSize(aliasesLimit);
        aliasesPage = 1;
        loadAliasesTable();
      });
    });
    container.querySelectorAll('[data-pg="prev"]').forEach(function (b) { b.addEventListener('click', function () { if (aliasesPage > 1) { aliasesPage--; loadAliasesTable(); } }); });
    container.querySelectorAll('[data-pg="next"]').forEach(function (b) { b.addEventListener('click', function () { if (aliasesPage < pages) { aliasesPage++; loadAliasesTable(); } }); });
    container.querySelectorAll('[data-del]').forEach(function (b) {
      b.addEventListener('click', async function () {
        if (!confirm('Delete alias "' + b.dataset.del + '"?')) return;
        await fetch('/admin/aliases?name=' + encodeURIComponent(b.dataset.del), { method: 'DELETE', credentials: 'same-origin' });
        toast('Alias removed', 'good');
        loadAliasesTable();
      });
    });
  } catch (e) { container.innerHTML = '<div class="empty">Failed to load aliases</div>'; }
}
async function loadGpsTrail(plate) {
  if (!plate) return;
  gpsSelectedPlate = plate;
  try {
    const res = await fetch('/admin/gps-trail?plate=' + encodeURIComponent(plate) + '&limit=300', { credentials: 'same-origin' });
    const data = await readJson(res);
    const pts = data.points || [];
    if (pts.length) {
      mountGpsTrailMap('gps-trail-map', pts);
    } else {
      disposeMap('gps-trail-map');
      $('#gps-trail-map').innerHTML = '<div class="empty">No recorded positions for this plate</div>';
    }
    tableComp($('#gps-trail-table'), {
      rows: pts, pageSize: 30,
      columns: [
        { key: 'at', label: 'Time', render: function (r) { return fmtDate(r.at); } },
        { key: 'lat', label: 'Lat', render: function (r) { return Number(r.lat).toFixed(5); } },
        { key: 'lng', label: 'Lng', render: function (r) { return Number(r.lng).toFixed(5); } },
        { key: 'speed', label: 'Speed', render: function (r) { return Math.round(r.speed || 0) + ' km/h'; } },
        { key: 'next_stop', label: 'Heading to' },
      ],
    });
  } catch (e) { toast('Failed to load trail', 'bad'); }
}

function renderCohortMatrix(container, cohorts) {
  if (!cohorts || !cohorts.length) { container.innerHTML = '<div class="empty">Not enough data yet</div>'; return; }
  container.innerHTML = '<table class="cohort-grid"><thead><tr><th>Day</th><th>New devices</th><th>Returned since</th><th>Rate</th></tr></thead><tbody>' +
    cohorts.map(function (c) {
      const rate = c.devices ? Math.round((c.returned / c.devices) * 100) : 0;
      const cls = rate > 40 ? 'good' : rate > 15 ? 'warn' : 'neutral';
      return '<tr><td>' + esc(c.day) + '</td><td>' + num(c.devices) + '</td><td>' + num(c.returned) + '</td><td><span class="cohort-cell badge ' + cls + '">' + rate + '%</span></td></tr>';
    }).join('') + '</tbody></table>';
}

const OCC_LABELS = { 1: 'Many seats', 2: 'Some seats', 3: 'Standing room', 4: 'Crowded', 5: 'Cannot board' };
Object.assign(VIEWS, {
  community: {
    render: function (d) {
      let html = '<div class="grid kpis">';
      html += kpiCard('Push Subscriptions', num(d.community.subscriptions), num(d.community.pendingAlerts) + ' pending alerts');
      html += kpiCard('Push Delivered', num(d.push.sent), num(d.push.failed) + ' failed');
      html += kpiCard('Crowd Reports', num(d.community.reports), 'all time');
      html += kpiCard('Observed Arrivals', num(d.community.arrivals), 'feeding on-time history');
      html += '</div>';
      html += '<div class="grid">';
      html += card('Crowd Occupancy (today)', '<div id="bars-occupancy"></div>');
      html += card('Crowd Reports by Category', '<div id="bars-report-kinds"></div>');
      html += '</div>';
      html += '<div class="grid one">' + card('Bus Replacements (today)', '<div id="replacements-table"></div>') + '</div>';
      html += '<div class="grid one">' + card('Broadcast Announcement Banner', '<div class="card-sub" style="margin-bottom:10px">Rides on /api/status, which the app already polls every 60s &mdash; no extra cost. Shown to every rider until turned off.</div>' +
        '<div class="field-row"><label class="field-label" style="display:flex;align-items:center;gap:6px;margin:0"><input type="checkbox" id="banner-enabled"> Enabled</label>' +
        '<select class="field-select" id="banner-type"><option value="info">Info</option><option value="warn">Warning</option><option value="alert">Alert</option><option value="success">Success</option></select></div>' +
        '<textarea class="field-input" id="banner-msg" maxlength="280" rows="2" style="width:100%;margin-top:8px;resize:vertical" placeholder="Message shown to every rider' + String.fromCharCode(8230) + '"></textarea>' +
        '<div class="table-actions" style="margin-top:8px"><button class="btn-sm primary" type="button" id="banner-save">Save Banner</button><span class="card-sub" id="banner-chars">0 / 280</span></div>') + '</div>';
      return html;
    },
    mount: function (d) {
      Charts.bars($('#bars-occupancy'), (d.community.occupancy || []).map(function (r) { return { key: OCC_LABELS[r.level] || ('Level ' + r.level), n: r.n }; }));
      Charts.bars($('#bars-report-kinds'), d.community.reportKinds || []);
      tableComp($('#replacements-table'), {
        rows: d.community.replacements, pageSize: 10, search: false,
        columns: [{ key: 'plate', label: 'Original' }, { key: 'replacement', label: 'Replaced by' }, { key: 'n', label: 'Reports', width: '80px' }],
      });
      const b = d.banner || {};
      $('#banner-enabled').checked = Boolean(b.enabled);
      $('#banner-type').value = b.type || 'info';
      $('#banner-msg').value = b.message || '';
      $('#banner-chars').textContent = ($('#banner-msg').value.length) + ' / 280';
      $('#banner-msg').addEventListener('input', function () { $('#banner-chars').textContent = $('#banner-msg').value.length + ' / 280'; });
      $('#banner-save').addEventListener('click', async function () {
        try {
          const res = await fetch('/admin/banner', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled: $('#banner-enabled').checked, type: $('#banner-type').value, message: $('#banner-msg').value }) });
          if (!res.ok) throw new Error('save failed');
          toast('Banner saved', 'good');
        } catch (e) { toast('Failed to save banner', 'bad'); }
      });
    },
  },

  riderdemand: {
    render: function (d) {
      const heat = d.telemetry.userLocationsHeatmap || [];
      const byCity = {};
      heat.forEach(function (p) { byCity[p.city || 'Unknown'] = (byCity[p.city || 'Unknown'] || 0) + p.count; });
      const cityRows = Object.keys(byCity).map(function (k) { return { key: k, n: byCity[k] }; }).sort(function (a, b) { return b.n - a.n; });
      let html = '<div class="grid kpis">';
      html += kpiCard('Location Lookups', num(d.telemetry.userLocationsCount), 'nearby-stations feature, last 30 days shown below');
      html += kpiCard('Distinct Clusters', num(heat.length), 'rounded to ~100m grid');
      html += kpiCard('Cities Represented', num(cityRows.length), '');
      html += '</div>';
      html += '<div class="grid one">' + card('Rider Demand Heatmap', '<div id="map-demand" class="map-wrap"></div>') + '</div>';
      html += '<div class="grid">';
      html += card('Top Passenger Origins', '<div id="bars-origins"></div>');
      html += card('Recent Lookups', '<div id="locations-table"></div>');
      html += '</div>';
      return html;
    },
    mount: function (d) {
      mountHeatmap('map-demand', d.telemetry.userLocationsHeatmap);
      const heat = d.telemetry.userLocationsHeatmap || [];
      const byCity = {};
      heat.forEach(function (p) { byCity[p.city || 'Unknown'] = (byCity[p.city || 'Unknown'] || 0) + p.count; });
      Charts.bars($('#bars-origins'), Object.keys(byCity).map(function (k) { return { key: k, n: byCity[k] }; }).sort(function (a, b) { return b.n - a.n; }));
      tableComp($('#locations-table'), {
        rows: d.telemetry.recentLocations, pageSize: 15,
        columns: [
          { key: 'city', label: 'City' },
          { key: 'accuracy', label: 'Accuracy', render: function (r) { return r.accuracy ? Math.round(r.accuracy) + 'm' : String.fromCharCode(8212); } },
          { key: 'source', label: 'Source' },
          { key: 'at', label: 'When', render: function (r) { return timeAgo(r.at); } },
        ],
      });
    },
  },
});

function csvEscape(v) { const s = String(v == null ? '' : v); return /[",\\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function downloadText(filename, text, mime) {
  const blob = new Blob([text], { type: mime || 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
}
function rowsToCsv(columns, rows) {
  return [columns.join(',')].concat(rows.map(function (r) { return columns.map(function (c) { return csvEscape(r[c]); }).join(','); })).join('\\n');
}

Object.assign(VIEWS, {
  searchintel: {
    render: function (d) {
      let html = '<div class="grid">';
      html += card('Top Missed / Zero-Result Searches', '<div id="missed-table"></div>');
      html += card('Top Crash Exceptions', '<div id="crashes-table"></div>');
      html += '</div>';
      html += '<div class="grid one">' + card('Zero-Result Trend', chartCanvas('chart-missed-trend')) + '</div>';
      html += '<div class="grid">';
      html += card('Recent Crash Traces', '<div id="crashes-recent-table"></div>');
      html += card('Top Routes by Observed Arrival Data', '<div id="arrivals-table"></div>');
      html += '</div>';
      html += '<div class="grid">';
      html += card('Top Booked Routes (PNR)', '<div id="bars-pnr-routes"></div>');
      html += card('Booked Service Classes (PNR)', '<div id="bars-pnr-classes"></div>');
      html += '</div>';
      html += '<div class="grid">';
      html += card('Recent Timetable Searches', '<div id="timetable-searches-table"></div>');
      html += card('Recent PNR Lookups', '<div id="pnr-table"></div>');
      html += '</div>';
      return html;
    },
    mount: function (d) {
      loadTelemetryTable($('#missed-table'), { table: 'missed', seed: d.telemetry.missedSearchesTop, pageSize: 25, columns: [{ key: 'query', label: 'Query' }, { key: 'kind', label: 'Kind', width: '90px' }, { key: 'count', label: 'Count', width: '70px' }] });
      tableComp($('#crashes-table'), {
        rows: d.telemetry.clientErrorsTop, pageSize: 25,
        columns: [
          { key: 'message', label: 'Message' },
          { key: 'count', label: 'Count', width: '70px' },
          {
            key: 'unresolved', label: 'Triage', width: '130px', render: function (r) {
              if (!r.unresolved) return '<span class="badge good">all triaged</span>';
              return '<button class="btn sm ghost" data-triage-msg="' + esc(r.message) + '" style="font-size:11px;padding:2px 8px;min-height:24px">Mark ' + r.unresolved + ' fixed</button>';
            },
          },
        ],
        afterRender: function (container) {
          container.querySelectorAll('[data-triage-msg]').forEach(function (btn) {
            btn.addEventListener('click', async function (e) {
              e.stopPropagation();
              const msg = btn.dataset.triageMsg;
              btn.disabled = true;
              try {
                await fetch('/admin/client-error-status', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: msg, status: 'fixed' }) });
                toast('Marked all as fixed', 'good');
                btn.outerHTML = '<span class="badge good">all triaged</span>';
              } catch (err) { btn.disabled = false; toast('Failed to update status', 'bad'); }
            });
          });
        },
      });
      const chart = Charts.line($('#chart-missed-trend'), [{ label: 'Zero-result searches', color: 'var(--bad)', points: (d.telemetry.missedSearchDaily || []).map(function (r) { return { x: r.day, y: r.n, xLabel: r.day.slice(5) }; }) }]);
      mountedCleanups.push(chart.stop);
      loadTelemetryTable($('#crashes-recent-table'), {
        table: 'crashes', seed: d.telemetry.clientErrorsRecent, pageSize: 25,
        columns: [
          { key: 'message', label: 'Message' },
          { key: 'url', label: 'URL' },
          {
            key: 'status', label: 'Status', width: '110px', render: function (r) {
              const s = r.status || 'new';
              return '<select class="field-select" data-status-id="' + r.id + '" style="min-height:26px;padding:2px 6px;font-size:11px">' +
                ['new', 'viewed', 'fixed'].map(function (v) { return '<option value="' + v + '"' + (v === s ? ' selected' : '') + '>' + v + '</option>'; }).join('') + '</select>';
            },
          },
          { key: 'at', label: 'When', render: function (r) { return timeAgo(r.at); } },
        ],
        onRowClick: function (id, rows) { const row = rows.filter(function (r) { return String(r.id) === id; })[0]; if (row) inspectRawRow('client_errors', row); },
        afterRender: function (container) {
          container.querySelectorAll('[data-status-id]').forEach(function (sel) {
            sel.addEventListener('click', function (e) { e.stopPropagation(); });
            sel.addEventListener('change', async function (e) {
              e.stopPropagation();
              const id = sel.dataset.statusId, status = sel.value;
              try {
                await fetch('/admin/client-error-status', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: id, status: status }) });
                toast('Marked ' + status, 'good');
              } catch (err) { toast('Failed to update status', 'bad'); }
            });
          });
        },
      });
      tableComp($('#arrivals-table'), {
        rows: d.telemetry.arrivalsTopRoutes, pageSize: 10,
        columns: [
          { key: 'route', label: 'Route' },
          { key: 'stop_name', label: 'Stop' },
          { key: 'observations', label: 'Obs.', width: '60px' },
          { key: 'typical_arrival', label: 'Typical Arrival', width: '110px', render: function (r) { return r.typical_arrival ? '<b style="color:var(--text)">' + esc(r.typical_arrival) + '</b>' : String.fromCharCode(8212); } },
          { key: 'window', label: 'Variance Window', width: '120px', render: function (r) {
            const w = r.window || (r.avg_delay_min != null ? '\\u00b1' + r.avg_delay_min + 'm' : String.fromCharCode(8212));
            const spread = r.spread_min != null ? r.spread_min : (r.avg_delay_min != null ? r.avg_delay_min : 0);
            const cls = spread <= 15 ? 'good' : spread <= 30 ? 'warn' : 'bad';
            return '<span class="badge ' + cls + '">' + esc(w) + '</span>';
          } },
        ],
      });
      loadTelemetryTable($('#timetable-searches-table'), {
        table: 'timetable', seed: d.telemetry.recentTimetableSearches, pageSize: 25,
        columns: [{ key: 'from_name', label: 'From' }, { key: 'to_name', label: 'To' }, { key: 'total_buses', label: 'Buses', width: '70px' }, { key: 'at', label: 'When', render: function (r) { return timeAgo(r.at); } }],
      });
      loadTelemetryTable($('#pnr-table'), {
        table: 'pnr', seed: d.telemetry.recentPnrLookups, pageSize: 25,
        columns: [
          { key: 'pnr', label: 'PNR' },
          { key: 'mobile', label: 'Mobile entered', render: function (r) { return esc(r.mobile || String.fromCharCode(8212)); } },
          { key: 'status', label: 'Status' },
          { key: 'route', label: 'Route' },
          { key: 'at', label: 'When', render: function (r) { return timeAgo(r.at); } },
        ],
        onRowClick: function (id, rows) {
          const row = rows.filter(function (r) { return String(r.id) === id; })[0];
          if (row) inspectPnr(row);
        },
      });
      Charts.bars($('#bars-pnr-routes'), d.telemetry.pnrTopRoutes || []);
      Charts.bars($('#bars-pnr-classes'), d.telemetry.pnrClasses || []);
    },
  },

  rawdata: {
    render: function (d) {
      const allTables = d.server.dbInfo.tables.map(function (t) { return t.name; }).sort();
      let html = '<div class="category-chips-bar" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid var(--border)">' +
        '<span style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.6px;color:var(--ink-3);align-self:center;margin-right:4px">Category:</span>' +
        '<button type="button" class="db-chip active" data-dbcat="All">All (' + allTables.length + ')</button>' +
        '<button type="button" class="db-chip" data-dbcat="Operations">Operations</button>' +
        '<button type="button" class="db-chip" data-dbcat="Riders">Riders</button>' +
        '<button type="button" class="db-chip" data-dbcat="Telemetry">Telemetry</button>' +
        '<button type="button" class="db-chip" data-dbcat="Content">Content</button>' +
        '<button type="button" class="db-chip" data-dbcat="System">System</button>' +
        '</div>';
      html += '<div class="db-tabs" id="raw-table-tabs">' + allTables.map(function (t, i) { return '<button class="db-tab' + (i === 0 ? ' active' : '') + '" type="button" data-table="' + t + '">' + t + '</button>'; }).join('') + '</div>';
      html += '<div id="rawdata-table"></div>';
      return html;
    },
    mount: function (d) {
      const allTables = d.server.dbInfo.tables.map(function (t) { return t.name; }).sort();
      const DB_CATS = {
        Operations: ['api_logs', 'bus_positions', 'dispatches', 'observed_arrivals', 'tracker_state', 'active_watched'],
        Riders: ['events', 'sessions', 'saved_buses', 'saved_commutes', 'user_locations', 'feedback', 'reports', 'crowd_reports'],
        Telemetry: ['probes', 'client_errors', 'missed_searches', 'timetable_searches', 'pnr_lookups'],
        Content: ['stations', 'station_aliases', 'sponsors', 'announcements', 'banner'],
        System: ['migrations', 'key_value', 'metadata']
      };
      let table = allTables[0], page = 1, search = '', sort = '', order = 'DESC', rawLimit = getStoredPageSize(1000);
      let currentRows = [];
      let currentCols = [];
      let isPolling = false;

      function filterTableTabs(cat) {
        $all('.category-chips-bar .db-chip').forEach(function (c) { c.classList.toggle('active', c.dataset.dbcat === cat); });
        let firstMatch = null;
        $all('#raw-table-tabs .db-tab').forEach(function (tab) {
          const tName = tab.dataset.table;
          let match = true;
          if (cat !== 'All') {
            const list = DB_CATS[cat] || [];
            match = list.indexOf(tName) !== -1;
          }
          tab.style.display = match ? '' : 'none';
          if (match && !firstMatch) firstMatch = tName;
        });
        if (firstMatch && (!table || (cat !== 'All' && (DB_CATS[cat] || []).indexOf(table) === -1))) {
          selectTable(firstMatch);
        }
      }

      function selectTable(tName) {
        table = tName;
        $all('#raw-table-tabs .db-tab').forEach(function (x) { x.classList.toggle('active', x.dataset.table === tName); });
        page = 1; search = ''; sort = '';
        loadRaw();
      }

      $all('.category-chips-bar .db-chip').forEach(function (b) {
        b.addEventListener('click', function () { filterTableTabs(b.dataset.dbcat); });
      });

      $all('#raw-table-tabs .db-tab').forEach(function (b) {
        b.addEventListener('click', function () { selectTable(b.dataset.table); });
      });

      function rawRowKey(r) {
        if (r.id != null) return 'id:' + r.id;
        if (r.timestamp != null && r.plate) return 'ts:' + r.timestamp + ':' + r.plate;
        if (r.at != null && r.device) return 'at:' + r.at + ':' + r.device;
        return JSON.stringify(r);
      }

      async function loadRaw() {
        const wasFocused = document.activeElement === $('#raw-search');
        const tblEl = $('#rawdata-table .tbl');
        const scrollY = tblEl ? tblEl.scrollTop : 0;
        const scrollX = tblEl ? tblEl.scrollLeft : 0;
        if (!$('#rawdata-table').innerHTML) {
          $('#rawdata-table').innerHTML = '<div class="empty">Loading' + String.fromCharCode(8230) + '</div>';
        }
        const isAll = rawLimit === 'all';
        const reqLimit = isAll ? 5000 : Number(rawLimit);
        const qs = new URLSearchParams({ page: page, limit: reqLimit, search: search, sort: sort, order: order }).toString();
        const res = await fetch('/admin/raw/' + table + '?' + qs, { credentials: 'same-origin' });
        const data = await readJson(res);
        const cols = data.columns.map(function (c) { return c.name || c; });
        currentRows = data.rows ? data.rows.slice() : [];
        currentCols = cols;
        const pages = isAll ? 1 : Math.max(1, Math.ceil(data.total / (data.limit || reqLimit)));
        let html = '<div class="table-toolbar"><div class="table-search-wrap">' + ICONS.search + '<input class="table-search" id="raw-search" placeholder="Search all columns' + String.fromCharCode(8230) + '" value="' + esc(search) + '"></div>' +
          '<div class="table-actions">' +
          pageSizeSelectHtml(rawLimit, [1000]) +
          '<button class="btn-sm" type="button" id="raw-json">' + ICONS.download + ' JSON</button><button class="btn-sm" type="button" id="raw-csv">' + ICONS.download + ' CSV</button></div></div>';
        html += '<div class="tbl-container"><div class="tbl"><div class="tr th" style="grid-template-columns:repeat(' + cols.length + ',minmax(100px,1fr))">' +
          cols.map(function (c) { return '<span data-col="' + esc(c) + '">' + esc(c) + (sort === c ? (order === 'ASC' ? ' \\u25B2' : ' \\u25BC') : '') + '</span>'; }).join('') + '</div>';
        html += data.rows.length ? data.rows.map(function (r) {
          return '<div class="tr clickable" style="grid-template-columns:repeat(' + cols.length + ',minmax(100px,1fr))" data-rid="' + esc(r.id != null ? r.id : '') + '">' +
            cols.map(function (c) { return '<span title="' + esc(r[c]) + '">' + esc(r[c]) + '</span>'; }).join('') + '</div>';
        }).join('') : '<div class="empty">No rows</div>';
        html += '</div><div class="tbl-foot"><span>' + data.total.toLocaleString() + ' rows in ' + table + '</span>' +
          '<div class="tbl-foot-controls">' +
          pageSizeSelectHtml(rawLimit, [1000]) +
          '<div class="pager"><button class="btn-sm" data-pg="prev"' + (page <= 1 ? ' disabled' : '') + '>\\u2190</button><span>' + page + ' / ' + pages + '</span><button class="btn-sm" data-pg="next"' + (page >= pages ? ' disabled' : '') + '>\\u2192</button></div></div></div></div>';
        $('#rawdata-table').innerHTML = html;
        const newTblEl = $('#rawdata-table .tbl');
        if (newTblEl && (scrollY > 0 || scrollX > 0)) {
          newTblEl.scrollTop = scrollY;
          newTblEl.scrollLeft = scrollX;
        }
        const s = $('#raw-search');
        s.addEventListener('input', debounce(function (e) { search = e.target.value; page = 1; loadRaw(); }, 350));
        if (wasFocused) { s.focus(); s.setSelectionRange(search.length, search.length); }
        $all('#rawdata-table .page-size-select').forEach(function (pz) {
          pz.addEventListener('change', function (e) {
            rawLimit = e.target.value === 'all' ? 'all' : Number(e.target.value);
            setStoredPageSize(rawLimit);
            page = 1;
            loadRaw();
          });
        });
        $all('[data-col]').forEach(function (elx) { elx.addEventListener('click', function () { const c = elx.dataset.col; if (sort === c) order = order === 'ASC' ? 'DESC' : 'ASC'; else { sort = c; order = 'DESC'; } page = 1; loadRaw(); }); });
        $all('[data-rid]').forEach(function (elx) { elx.addEventListener('click', function () { const row = data.rows.filter(function (r) { return String(r.id) === elx.dataset.rid; })[0]; if (row) inspectRawRow(table, row); }); });
        const prevB = $('[data-pg="prev"]'), nextB = $('[data-pg="next"]');
        if (prevB) prevB.addEventListener('click', function () { if (page > 1) { page--; loadRaw(); } });
        if (nextB) nextB.addEventListener('click', function () { if (page < pages) { page++; loadRaw(); } });
        $('#raw-json').addEventListener('click', function () { downloadText(table + '.json', JSON.stringify(data.rows, null, 2), 'application/json'); });
        $('#raw-csv').addEventListener('click', function () { downloadText(table + '.csv', rowsToCsv(cols, data.rows), 'text/csv'); });
      }

      activeRawBackgroundPoll = async function () {
        if (isPolling) return;
        if (page !== 1) return;
        isPolling = true;
        try {
          const isAll = rawLimit === 'all';
          const reqLimit = isAll ? 5000 : Number(rawLimit);
          const qs = new URLSearchParams({ page: 1, limit: reqLimit, search: search, sort: sort, order: order }).toString();
          const res = await fetch('/admin/raw/' + table + '?' + qs, { credentials: 'same-origin' });
          if (!res.ok) return;
          const fresh = await readJson(res);
          if (!fresh || !Array.isArray(fresh.rows)) return;
          const existingKeys = new Set(currentRows.map(rawRowKey));
          const newRows = fresh.rows.filter(function (r) { return !existingKeys.has(rawRowKey(r)); });
          const totalEl = $('#rawdata-table .tbl-foot > span');
          if (totalEl && typeof fresh.total === 'number') totalEl.textContent = fresh.total.toLocaleString() + ' rows in ' + table;
          if (newRows.length === 0) return;
          const tblEl = $('#rawdata-table .tbl');
          if (!tblEl) return;
          const emptyEl = tblEl.querySelector('.empty');
          if (emptyEl && emptyEl.remove) emptyEl.remove();
          const cols = (fresh.columns || currentCols).map(function (c) { return c.name || c; });
          const newRowsHtml = newRows.map(function (r) {
            return '<div class="tr clickable" style="grid-template-columns:repeat(' + cols.length + ',minmax(100px,1fr))" data-rid="' + esc(r.id != null ? r.id : '') + '">' +
              cols.map(function (c) { return '<span title="' + esc(r[c]) + '">' + esc(r[c]) + '</span>'; }).join('') + '</div>';
          }).join('');
          const thEl = tblEl.querySelector('.tr.th');
          if (order === 'ASC') {
            if (tblEl.insertAdjacentHTML) tblEl.insertAdjacentHTML('beforeend', newRowsHtml);
            currentRows = currentRows.concat(newRows);
          } else {
            if (thEl && thEl.insertAdjacentHTML) thEl.insertAdjacentHTML('afterend', newRowsHtml);
            else if (tblEl.insertAdjacentHTML) tblEl.insertAdjacentHTML('afterbegin', newRowsHtml);
            currentRows = newRows.concat(currentRows);
          }
          if (!isAll && currentRows.length > reqLimit) {
            const excess = currentRows.length - reqLimit;
            currentRows = currentRows.slice(0, reqLimit);
            const allTrs = tblEl.querySelectorAll('.tr:not(.th)');
            for (let i = allTrs.length - excess; i < allTrs.length; i++) {
              if (allTrs[i] && allTrs[i].remove) allTrs[i].remove();
            }
          }
          newRows.forEach(function (r) {
            const rid = esc(r.id != null ? r.id : '');
            const rowEls = tblEl.querySelectorAll('.tr[data-rid="' + rid + '"]');
            rowEls.forEach(function (elx) {
              if (!elx._hasClick) {
                elx._hasClick = true;
                elx.addEventListener('click', function () { inspectRawRow(table, r); });
              }
            });
          });
        } catch (e) {
        } finally {
          isPolling = false;
        }
      };

      mountedCleanups.push(function () { activeRawBackgroundPoll = null; });
      loadRaw();
    },
  },
});

/* =================================================================== boot */
function renderRangePicker() {
  const el = $('#range-presets');
  el.innerHTML = RANGE_PRESETS.map(function (p) { return '<button type="button" data-range="' + p.key + '" class="' + (rangeKey === p.key ? 'on' : '') + '">' + p.label + '</button>'; }).join('');
  $all('[data-range]', el).forEach(function (b) { b.addEventListener('click', function () { setRange(b.dataset.range); }); });
}
function wireShell() {
  renderRangePicker();
  $('#range-from').addEventListener('change', setCustomRange);
  $('#range-to').addEventListener('change', setCustomRange);
  $('.refresh-btn').addEventListener('click', function () { load({ force: true }); });
  // The pill is a pause button, not a badge. It used to keep reading "Live (20s)" after being
  // clicked — only a CSS class changed — so a paused dashboard still announced itself as live
  // and stale numbers looked current. Say which state it is in, and what clicking does next.
  $('.live-pill').addEventListener('click', function () {
    autoRefresh = !autoRefresh;
    const pill = $('.live-pill');
    pill.classList.toggle('active', autoRefresh);
    pill.setAttribute('aria-pressed', String(autoRefresh));
    pill.setAttribute('title', autoRefresh ? 'Auto-refreshes every 20 seconds. Click to pause.' : 'Paused. Click to resume auto-refresh.');
    const label = pill.querySelector('.live-label');
    if (label) label.textContent = autoRefresh ? 'Live' : 'Paused';
    resetRefreshTimer();
  });
  $('#theme-toggle').addEventListener('click', toggleTheme);
  $('.mobile-menu-btn').addEventListener('click', openSidebarMobile);
  $('.side-backdrop').addEventListener('click', closeSidebarMobile);
  $('#drawer-overlay').addEventListener('click', closeDrawer);
  $('#drawer-close').addEventListener('click', closeDrawer);
  $('.signout').addEventListener('click', async function () {
    await fetch('/admin/logout', { method: 'POST', credentials: 'same-origin' });
    location.replace('/admin');
  });

  // V2 Sidebar Collapse Toggle & Mobile Close
  const sbToggle = $('#sidebar-toggle-btn');
  if (sbToggle) sbToggle.addEventListener('click', toggleSidebarCollapsed);
  const smClose = $('#side-mobile-close');
  if (smClose) smClose.addEventListener('click', closeSidebarMobile);

  // V2 Quick Search / Command Palette Triggers
  const sqBtn = $('#side-quicksearch-btn');
  if (sqBtn) sqBtn.addEventListener('click', openCommandPalette);
  const topSearch = $('#top-search-btn');
  if (topSearch) topSearch.addEventListener('click', openCommandPalette);

  // V2 Range Picker Popover
  const rangeBtn = $('#range-picker-btn');
  if (rangeBtn) rangeBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    toggleRangePopover();
  });
  const rangeBackdrop = $('#range-backdrop');
  if (rangeBackdrop) rangeBackdrop.addEventListener('click', closeRangePopover);
  const rangeClose = $('#range-close-btn');
  if (rangeClose) rangeClose.addEventListener('click', closeRangePopover);
  const rangeCancel = $('#range-cancel-btn');
  if (rangeCancel) rangeCancel.addEventListener('click', closeRangePopover);
  const rangeApply = $('#range-apply-btn');
  if (rangeApply) rangeApply.addEventListener('click', applyCustomRange);

  window.addEventListener('resize', positionRangePopover);
  window.addEventListener('scroll', positionRangePopover, { passive: true });

  // V2 Ops Bell Navigation
  const opsBell = $('#ops-bell');
  if (opsBell) opsBell.addEventListener('click', function () { switchView('health'); });

  // V2 Command Palette Modal Backdrop & Keyboard Input
  const cmdBackdrop = $('#cmd-palette-backdrop');
  if (cmdBackdrop) {
    cmdBackdrop.addEventListener('click', function (e) {
      if (e.target === cmdBackdrop) closeCommandPalette();
    });
  }
  const cmdInput = $('#cmd-input');
  if (cmdInput) {
    cmdInput.addEventListener('input', function (e) { filterCommandPalette(e.target.value); });
    cmdInput.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (cmdFilteredItems.length) {
          cmdSelectedIndex = (cmdSelectedIndex + 1) % cmdFilteredItems.length;
          renderCommandList();
          const sel = $('.cmd-item.selected', $('#cmd-list'));
          if (sel && sel.scrollIntoView) sel.scrollIntoView({ block: 'nearest' });
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (cmdFilteredItems.length) {
          cmdSelectedIndex = (cmdSelectedIndex - 1 + cmdFilteredItems.length) % cmdFilteredItems.length;
          renderCommandList();
          const sel = $('.cmd-item.selected', $('#cmd-list'));
          if (sel && sel.scrollIntoView) sel.scrollIntoView({ block: 'nearest' });
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (cmdFilteredItems[cmdSelectedIndex]) executeCommand(cmdFilteredItems[cmdSelectedIndex]);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeCommandPalette();
      }
    });
  }

  // Global Keyboard Shortcuts
  document.addEventListener('keydown', function (e) {
    if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      if (cmdPaletteOpen) closeCommandPalette(); else openCommandPalette();
    } else if (e.key === '/' && !contentEngaged() && !cmdPaletteOpen) {
      e.preventDefault();
      openCommandPalette();
    } else if (e.key === 'Escape') {
      if (cmdPaletteOpen) closeCommandPalette();
      closeRangePopover();
      closeDrawer();
    }
  });

  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { if ((localStorage.getItem('admin.theme') || 'system') === 'system') renderThemeIcon(); });
  }
}
function resetRefreshTimer() {
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = autoRefresh ? setInterval(function () { load({ background: true }); }, 20000) : null;
}
function viewIdFromHash() {
  try {
    const h = String(location.hash || '').replace('#', '');
    return VIEWS[h] ? h : (HASH_ALIASES[h] || 'overview');
  } catch (e) {
    return 'overview';
  }
}
function boot() {
  applyTheme();
  renderThemeIcon();
  applySidebarState();
  wireShell();
  currentView = viewIdFromHash();
  $all('#nav button').forEach(function (b) { b.classList.toggle('on', b.dataset.view === currentView); });
  load();
  resetRefreshTimer();
  window.addEventListener('hashchange', function () {
    const id = viewIdFromHash();
    if (id !== currentView) switchView(id);
  });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
`;
