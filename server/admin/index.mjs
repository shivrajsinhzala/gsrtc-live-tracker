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
 * so client-side code (the command palette's dynamic results, generic table/bar helpers) can
 * look one up by name without a second icon system. Server-render-time-known icons (the sidebar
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
<title>ST Tracker — Admin</title>
<link rel="stylesheet" href="/vendor/leaflet.css">
<style nonce="${nonce}">${SHELL_CSS}</style></head>
<body>
<div class="app">
  <div class="side-backdrop"></div>
  <aside class="side">
    <div class="brand-wrap">
      <div class="brand"><span class="brand-dot"></span>ST Tracker<span class="brand-tag">admin</span></div>
    </div>
    <nav id="nav">${renderSidebarNav()}</nav>
    <div class="side-foot">
      <button type="button" class="signout">${SHELL_ICONS.logout} Sign out</button>
    </div>
  </aside>
  <div class="main">
    <div class="top-bar">
      <div class="top-bar-row">
        <div class="top-left-group">
          <button type="button" class="mobile-menu-btn">${SHELL_ICONS.menu}</button>
          <div>
            <h1 class="top-title" id="top-title">Overview</h1>
            <div class="top-stamp" id="top-stamp"></div>
          </div>
        </div>
        <div class="top-actions">
          <button type="button" class="quick-cmd-btn">${SHELL_ICONS.command}<span>Jump to</span><span class="cmd-key">&#8984;K</span></button>
          <button type="button" class="live-pill active"><span class="live-dot"></span>Live (20s)</button>
          <button type="button" class="refresh-btn">${SHELL_ICONS.refresh}</button>
          <button type="button" class="theme-toggle" id="theme-toggle"></button>
        </div>
      </div>
      <div class="top-range-row">
        <div class="range" id="range-presets"></div>
        <div class="range-custom">
          <input type="date" id="range-from"><span>&rarr;</span><input type="date" id="range-to">
        </div>
      </div>
    </div>
    <div class="content" id="content"><div class="empty">Loading&#8230;</div></div>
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

<div class="cmd-overlay" id="cmd-overlay"></div>
<div class="cmd-palette" id="cmd-palette">
  <div class="cmd-input-wrap">${SHELL_ICONS.search}<input class="cmd-input" id="cmd-input" placeholder="Jump to a view, inspect a bus plate, search a station&#8230;"><span class="cmd-esc">ESC</span></div>
  <div class="cmd-list" id="cmd-list"></div>
</div>

<div class="toast-container"></div>

<script src="/vendor/leaflet.js"></script>
<script nonce="${nonce}">${scriptBody()}</script>
</body></html>`;
}
