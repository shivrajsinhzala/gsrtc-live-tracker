import fs from 'node:fs';
import { SHELL_CSS, LOGIN_CSS } from './styles.mjs';
import { CHARTS_JS } from './charts.mjs';
import { NAV, renderSidebarNav, SHELL_ICONS, CLIENT_JS } from './client.mjs';
import { iconSvg, ICON_NAMES } from './icons.mjs';

const PKG = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Every icon this dashboard can render at runtime, as a name -> inline-SVG-string JS object,
 * so client-side code (generic table/bar helpers, drawer content) can look one up by name
 * without a second icon system. Server-render-time-known icons (the sidebar
 * nav, static shell buttons) are inlined directly as markup instead — this object exists for
 * the pieces that are genuinely decided in the browser.
 */
function iconsPreamble() {
  const entries = ICON_NAMES.map((name) => `${JSON.stringify(name)}: ${JSON.stringify(iconSvg(name, 14))}`);
  return `const ICONS = {${entries.join(',')}};\nconst NAV_JSON = ${JSON.stringify(NAV)};\n`;
}

function scriptBody() {
  return CHARTS_JS + '\n' + iconsPreamble() + '\n' + CLIENT_JS;
}

export function adminLogin(nonce, error = '') {
  return `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>ST Tracker — Admin Login</title>
<style nonce="${nonce}">${SHELL_CSS}${LOGIN_CSS}</style></head><body>
<div class="login-card">
  <div class="login-head">
    <div class="login-dot"></div>
    <div>
      <h1>ST Tracker Admin</h1>
      <div class="muted">Live Telemetry &amp; System Dashboard</div>
    </div>
  </div>
  <form id="f" autocomplete="off">
    <input id="p" type="password" placeholder="Admin Password" autocomplete="current-password" required autofocus>
    <div class="err" id="e">${esc(error)}</div>
    <button type="submit">Sign In to Dashboard</button>
  </form>
</div>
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
    document.documentElement.innerHTML = await res.text();
  });
</script>
</body></html>`;
}

export function adminPage(nonce) {
  return `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>ST Tracker &mdash; Ops Console</title>
<link rel="stylesheet" href="/vendor/leaflet.css">
<style nonce="${nonce}">${SHELL_CSS}</style></head>
<body>
<div class="app" id="app">
  <div class="side-backdrop"></div>
  <aside class="side" id="side">
    <div class="brand-wrap">
      <div class="brand">
        <span class="brand-dot"></span>
        <span class="brand-text">ST Tracker</span>
        <span class="brand-tag">Ops V2</span>
      </div>
      <button type="button" class="sidebar-toggle-btn" id="sidebar-toggle-btn" title="Toggle compact sidebar" aria-label="Toggle compact sidebar">
        ${SHELL_ICONS.sidebarCollapse}
      </button>
      <button type="button" class="side-mobile-close" id="side-mobile-close" title="Close navigation" aria-label="Close navigation">
        ${SHELL_ICONS.close}
      </button>
    </div>
    <div class="side-quicksearch">
      <button type="button" class="side-quicksearch-btn" id="side-quicksearch-btn" title="Jump to view or search (Cmd+K)">
        <span class="sq-left">${SHELL_ICONS.search} <span>Jump to&#8230;</span></span>
        <kbd>&#8984;K</kbd>
      </button>
    </div>
    <nav id="nav">${renderSidebarNav()}</nav>
    <div class="side-foot">
      <div class="side-user-row">
        <div class="user-avatar" title="Operations Lead">OP</div>
        <div class="user-info">
          <span class="user-name">Operations Lead</span>
          <span class="user-role">Console Admin</span>
        </div>
      </div>
      <button type="button" class="signout" title="Sign out">${SHELL_ICONS.logout} <span>Sign out</span></button>
    </div>
  </aside>
  <div class="main">
    <header class="top-bar">
      <div class="top-bar-row">
        <div class="top-left-group">
          <button type="button" class="mobile-menu-btn" title="Open navigation" aria-label="Open navigation">${SHELL_ICONS.menu}</button>
          <div class="top-meta-stack">
            <div class="breadcrumb" id="top-breadcrumb">
              <span class="bc-root">ST Tracker</span>
              <span class="bc-sep">/</span>
              <span class="bc-group" id="top-bc-group">Live</span>
              <span class="bc-sep">/</span>
              <span class="bc-view" id="top-bc-view">Overview</span>
            </div>
            <div class="top-titles">
              <h1 class="top-title" id="top-title">Overview</h1>
              <div class="top-sub" id="top-sub"></div>
            </div>
          </div>
        </div>
        <div class="top-actions">
          <div class="env-pill"><span class="env-dot"></span><span>Prod</span></div>
          <div class="data-stamp" id="top-stamp">Updated just now</div>
          <div class="range-picker-wrap" id="range-picker-wrap">
            <button type="button" class="range-summary-btn" id="range-picker-btn" aria-haspopup="dialog" aria-expanded="false" title="Change date window">
              <span class="range-icon">${SHELL_ICONS.calendar}</span>
              <span class="range-label" id="range-summary">Today</span>
              <span class="range-chev">${SHELL_ICONS.chevronDown}</span>
            </button>
          </div>
          <button type="button" class="live-pill active" aria-pressed="true" title="Auto-refreshes every 20 seconds. Click to pause."><span class="live-dot"></span><span class="live-label">Live</span></button>
          <button type="button" class="refresh-btn" title="Refresh now" aria-label="Refresh now">${SHELL_ICONS.refresh}</button>
          <button type="button" class="top-search-btn" id="top-search-btn" title="Command Palette (Cmd+K)" aria-label="Search and jump">${SHELL_ICONS.search}</button>
          <button type="button" class="ops-bell" id="ops-bell" title="System alerts" aria-label="System alerts">${SHELL_ICONS.bell}<span class="ops-bell-dot" id="ops-bell-dot" hidden></span></button>
          <button type="button" class="theme-toggle" id="theme-toggle" title="Switch theme" aria-label="Switch theme"></button>
        </div>
      <div class="incident-strip" id="incident-strip"></div>
      <div class="top-loader" id="top-loader" hidden></div>
    </header>
    <div class="content" id="content">
      <div class="skeleton-view">
        <div class="skeleton-banner"></div>
        <div class="skeleton-grid">
          <div class="skeleton-card"></div>
          <div class="skeleton-card"></div>
          <div class="skeleton-card"></div>
          <div class="skeleton-card"></div>
        </div>
        <div class="skeleton-loading-text">Collecting live system signals&#8230;</div>
      </div>
    </div>
  </div>
</div>

<div class="range-backdrop" id="range-backdrop" hidden></div>
<div class="range-popover" id="range-popover" role="dialog" aria-modal="true" aria-label="Date range selector" hidden>
  <div class="range-sheet-handle" aria-hidden="true"></div>
  <div class="range-popover-head">
    <div class="range-popover-title-wrap">
      <span class="range-popover-title">Date window</span>
      <span class="rangeless-badge" id="rangeless-badge" hidden>Real-time view</span>
    </div>
    <button type="button" class="range-close-btn" id="range-close-btn" title="Close" aria-label="Close date window">${SHELL_ICONS.close}</button>
  </div>
  <div class="range-presets-grid" id="range-presets"></div>
  <div class="range-custom-box">
    <div class="range-custom-label">Custom date window</div>
    <div class="range-custom-inputs">
      <input type="date" id="range-from" aria-label="Start date">
      <span class="range-arrow">&rarr;</span>
      <input type="date" id="range-to" aria-label="End date">
    </div>
    <div class="range-custom-actions">
      <button type="button" class="btn-sm" id="range-cancel-btn">Close</button>
      <button type="button" class="btn-sm" id="range-apply-btn" style="background:var(--accent);color:var(--accent-ink)">Apply</button>
    </div>
  </div>
</div>

<div class="cmd-palette-backdrop" id="cmd-palette-backdrop" hidden>
  <div class="cmd-palette" id="cmd-palette" role="dialog" aria-modal="true" aria-label="Command Palette">
    <div class="cmd-head">
      <span class="cmd-search-icon">${SHELL_ICONS.search}</span>
      <input type="text" class="cmd-input" id="cmd-input" placeholder="Jump to view, inspect bus (e.g. GJ01), station, or action..." autocomplete="off" spellcheck="false">
      <kbd class="cmd-esc-kbd">ESC</kbd>
    </div>
    <div class="cmd-list" id="cmd-list"></div>
    <div class="cmd-foot">
      <span><kbd>&uarr;</kbd><kbd>&darr;</kbd> Navigate</span>
      <span><kbd>&crarr;</kbd> Select</span>
      <span><kbd>ESC</kbd> Close</span>
    </div>
  </div>
</div>

<div class="drawer-overlay" id="drawer-overlay"></div>
<div class="drawer" id="drawer">
  <div class="drawer-head">
    <div class="drawer-title-wrap"><div class="drawer-title" id="drawer-title">&nbsp;</div><div class="drawer-sub" id="drawer-sub"></div></div>
    <button type="button" class="drawer-close" id="drawer-close">${SHELL_ICONS.close}</button>
  </div>
  <div class="drawer-body" id="drawer-body"></div>
</div>

<div class="toast-container"></div>

<script src="/vendor/leaflet.js"></script>
<script nonce="${nonce}">${scriptBody()}</script>
</body></html>`;
}
