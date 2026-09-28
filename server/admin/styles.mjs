/**
 * Design tokens + CSS for the admin dashboard.
 *
 * Light is the primary look (Google/Apple analytics-console style: white surfaces, soft
 * shadows instead of heavy borders, one clear accent, generous spacing) with a full dark
 * variant via `prefers-color-scheme` and a manual toggle — mirroring how the rider app
 * (web/styles.css) themes itself, rather than the old dashboard's dark-only bespoke palette.
 *
 * Z-index is a named scale (mirroring the discipline `web/styles.css` uses for the rider app)
 * instead of the old file's hardcoded raw integers. The three Leaflet maps each get their own
 * `.map-wrap` stacking context (`isolation: isolate`, z-index: var(--z-map)) so their internal
 * Leaflet panes — which need their own small 1-8 ordering to draw correctly — can never bleed
 * out and sit above a dropdown, the drawer, or a toast.
 */
export const SHELL_CSS = `
  :root {
    --bg: #f4f5f7;
    --surface: #ffffff;
    --surface-2: #f7f8fa;
    --surface-3: #eef0f3;
    --surface-hover: #f0f2f5;
    --border: #e3e5ea;
    --border-strong: #ccd0d8;
    --ink: #16181d;
    --ink-2: #5b616c;
    --ink-3: #868c97;
    --ink-muted: #b3b8c1;
    --accent: #2563eb;
    --accent-ink: #ffffff;
    --accent-dark: #1d4ed8;
    --accent-bg: rgba(37, 99, 235, 0.08);
    --accent-line: rgba(37, 99, 235, 0.22);
    --good: #15803d;
    --good-bg: rgba(21, 128, 61, 0.09);
    --good-line: rgba(21, 128, 61, 0.24);
    --warn: #b45309;
    --warn-bg: rgba(180, 83, 9, 0.10);
    --warn-line: rgba(180, 83, 9, 0.26);
    --bad: #b91c1c;
    --bad-bg: rgba(185, 28, 28, 0.09);
    --bad-line: rgba(185, 28, 28, 0.24);
    --purple: #7c3aed;
    --purple-bg: rgba(124, 58, 237, 0.09);
    --purple-line: rgba(124, 58, 237, 0.24);
    --font: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    --radius-sm: 4px;
    --radius: 8px;
    --radius-lg: 10px;
    --shadow-sm: 0 1px 2px rgba(20, 24, 33, 0.04);
    --shadow: 0 1px 3px rgba(20, 24, 33, 0.05), 0 3px 10px rgba(20, 24, 33, 0.04);
    --shadow-lg: 0 12px 36px rgba(20, 24, 33, 0.14);
    --z-map: 0;
    --z-content: 1;
    --z-sticky: 40;
    --z-topbar: 60;
    --z-sidebar: 70;
    --z-sidebar-backdrop: 65;
    --z-dropdown: 120;
    --z-range-backdrop: 240;
    --z-range-popover: 245;
    --z-drawer-overlay: 190;
    --z-drawer: 200;
    --z-toast: 300;
    color-scheme: light;
  }
  :root:not([data-theme="light"]) {
    @media (prefers-color-scheme: dark) {
      --bg: #0b0c10;
      --surface: #15171d;
      --surface-2: #1a1c23;
      --surface-3: #21242c;
      --surface-hover: #20232b;
      --border: #262933;
      --border-strong: #383c48;
      --ink: #f2f3f5;
      --ink-2: #a4a9b4;
      --ink-3: #767c88;
      --ink-muted: #4b4f5a;
      --accent: #5b8def;
      --accent-ink: #0b0c10;
      --accent-dark: #3f74e0;
      --accent-bg: rgba(91, 141, 239, 0.14);
      --accent-line: rgba(91, 141, 239, 0.3);
      --good: #34d399;
      --good-bg: rgba(52, 211, 153, 0.12);
      --good-line: rgba(52, 211, 153, 0.3);
      --warn: #fbbf24;
      --warn-bg: rgba(251, 191, 36, 0.12);
      --warn-line: rgba(251, 191, 36, 0.3);
      --bad: #f87171;
      --bad-bg: rgba(248, 113, 113, 0.12);
      --bad-line: rgba(248, 113, 113, 0.3);
      --purple: #b39bfb;
      --purple-bg: rgba(179, 155, 251, 0.14);
      --purple-line: rgba(179, 155, 251, 0.3);
      --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.3);
      --shadow: 0 1px 2px rgba(0, 0, 0, 0.3), 0 4px 16px rgba(0, 0, 0, 0.35);
      --shadow-lg: 0 20px 60px rgba(0, 0, 0, 0.6);
      color-scheme: dark;
    }
  }
  :root[data-theme="dark"] {
    --bg: #0b0c10;
    --surface: #15171d;
    --surface-2: #1a1c23;
    --surface-3: #21242c;
    --surface-hover: #20232b;
    --border: #262933;
    --border-strong: #383c48;
    --ink: #f2f3f5;
    --ink-2: #a4a9b4;
    --ink-3: #767c88;
    --ink-muted: #4b4f5a;
    --accent: #5b8def;
    --accent-ink: #0b0c10;
    --accent-dark: #3f74e0;
    --accent-bg: rgba(91, 141, 239, 0.14);
    --accent-line: rgba(91, 141, 239, 0.3);
    --good: #34d399;
    --good-bg: rgba(52, 211, 153, 0.12);
    --good-line: rgba(52, 211, 153, 0.3);
    --warn: #fbbf24;
    --warn-bg: rgba(251, 191, 36, 0.12);
    --warn-line: rgba(251, 191, 36, 0.3);
    --bad: #f87171;
    --bad-bg: rgba(248, 113, 113, 0.12);
    --bad-line: rgba(248, 113, 113, 0.3);
    --purple: #b39bfb;
    --purple-bg: rgba(179, 155, 251, 0.14);
    --purple-line: rgba(179, 155, 251, 0.3);
    --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.3);
    --shadow: 0 1px 2px rgba(0, 0, 0, 0.3), 0 4px 16px rgba(0, 0, 0, 0.35);
    --shadow-lg: 0 20px 60px rgba(0, 0, 0, 0.6);
    color-scheme: dark;
  }
  * { box-sizing: border-box; }
  html { overflow-x: hidden; }
  body {
    margin: 0; background: var(--bg); color: var(--ink); font: 14px/1.5 var(--font);
    -webkit-font-smoothing: antialiased; width: 100%;
  }
  a { color: var(--accent); }
  ::selection { background: var(--accent-line); }
  ::-webkit-scrollbar { width: 10px; height: 10px; }
  ::-webkit-scrollbar-thumb { background: var(--border-strong); border-radius: 8px; border: 2px solid var(--surface); }
  ::-webkit-scrollbar-track { background: transparent; }

  /* App shell */
  .app { display: flex; min-height: 100vh; }
  .side {
    width: 256px; flex: none; position: sticky; top: 0; align-self: flex-start; height: 100vh;
    display: flex; flex-direction: column; padding: 14px 10px; gap: 4px;
    border-right: 1px solid var(--border); background: var(--surface);
    transition: width .2s cubic-bezier(.16,1,.3,1), transform .2s cubic-bezier(.16,1,.3,1);
    z-index: var(--z-sidebar);
    will-change: transform;
  }
  .brand-wrap {
    display: flex; align-items: center; justify-content: space-between;
    padding: 2px 6px 12px; margin-bottom: 4px; border-bottom: 1px solid var(--border);
  }
  .brand { font-weight: 750; font-size: 15px; letter-spacing: -.3px; display: flex; align-items: center; gap: 8px; }
  .brand-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--good); box-shadow: 0 0 0 3px var(--good-bg); }
  .brand-text { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .brand-tag {
    font-size: 10px; padding: 2px 6px; border-radius: 5px; background: var(--surface-3);
    color: var(--accent); font-weight: 700; font-family: var(--font-mono); text-transform: uppercase;
  }
  .sidebar-toggle-btn {
    background: none; border: 1px solid transparent; border-radius: 6px; color: var(--ink-3);
    width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center;
    cursor: pointer; transition: all .12s; flex: none;
  }
  .sidebar-toggle-btn:hover { background: var(--surface-3); color: var(--ink); border-color: var(--border); }
  .sidebar-toggle-btn svg { width: 15px; height: 15px; }

  /* Quick Search trigger in sidebar */
  .side-quicksearch { padding: 4px 2px 8px; }
  .side-quicksearch-btn {
    width: 100%; display: flex; align-items: center; justify-content: space-between; padding: 6px 10px;
    background: var(--surface-2); border: 1px solid var(--border); border-radius: 8px; font: inherit;
    font-size: 12px; color: var(--ink-3); cursor: pointer; transition: all .12s;
  }
  .side-quicksearch-btn:hover { background: var(--surface-3); border-color: var(--border-strong); color: var(--ink); }
  .side-quicksearch-btn .sq-left { display: flex; align-items: center; gap: 8px; }
  .side-quicksearch-btn kbd {
    font-family: var(--font-mono); font-size: 10px; padding: 2px 5px; border-radius: 4px;
    background: var(--surface); border: 1px solid var(--border-strong); color: var(--ink-3);
  }

  .icon-btn {
    background: none; border: 1px solid transparent; border-radius: 8px; color: var(--ink-2);
    width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center;
    cursor: pointer; transition: all .12s; flex: none;
  }
  .icon-btn:hover { background: var(--surface-3); color: var(--ink); border-color: var(--border); }
  .icon-btn svg { width: 16px; height: 16px; }

  .side-backdrop {
    display: none; position: fixed; inset: 0; background: rgba(10, 12, 16, 0.5);
    backdrop-filter: blur(3px); z-index: var(--z-sidebar-backdrop); opacity: 0;
    transition: opacity .2s; pointer-events: none;
  }
  .side-backdrop.open { opacity: 1; pointer-events: auto; }

  #nav { display: flex; flex-direction: column; gap: 6px; overflow-y: auto; flex: 1; padding-right: 2px; }
  .nav-group { display: flex; flex-direction: column; gap: 2px; }
  .nav-group-items { display: flex; flex-direction: column; gap: 2px; }
  #nav button {
    text-align: left; border: 0; border-left: 3px solid transparent; background: none; color: var(--ink-2); cursor: pointer;
    padding: 7px 9px 7px 7px; border-radius: 0 8px 8px 0; font: inherit; font-size: 13px; width: 100%;
    display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 36px;
    transition: background .1s, color .1s, border-color .1s; position: relative;
  }
  #nav button .nav-left { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1; overflow: hidden; }
  #nav button .nav-text { display: flex; flex-direction: column; min-width: 0; gap: 1px; }
  #nav button .nav-title, #nav button .nav-sub { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: block; }
  #nav button .nav-title { line-height: 1.25; font-weight: 550; }
  #nav button .nav-sub { font-size: 10.5px; color: var(--ink-muted); font-weight: 450; line-height: 1.3; }
  #nav button.on .nav-sub { color: color-mix(in srgb, var(--accent) 75%, var(--ink-3)); }
  #nav button .nav-icon { width: 17px; height: 17px; display: inline-flex; opacity: .8; flex: none; align-items: center; justify-content: center; }
  #nav button .nav-icon svg { width: 15px; height: 15px; }
  #nav button:hover { background: var(--surface-3); color: var(--ink); }
  #nav button.on {
    background: var(--accent-bg); color: var(--accent); font-weight: 650;
    border-left-color: var(--accent);
  }
  .nav-badge {
    font-size: 10px; padding: 2px 6px; border-radius: 999px; background: var(--surface-3);
    color: var(--ink-3); font-weight: 700; font-family: var(--font-mono); flex: none;
    font-variant-numeric: tabular-nums; line-height: 1.2;
  }
  .nav-badge.warn { background: var(--warn-bg); color: var(--warn); border: 1px solid var(--warn-line); }
  .nav-badge.bad { background: var(--bad-bg); color: var(--bad); border: 1px solid var(--bad-line); }
  .nav-badge.good { background: var(--good-bg); color: var(--good); border: 1px solid var(--good-line); }
  .nav-badge[hidden] { display: none; }
  .nav-count {
    font-size: 10px; padding: 1px 6px; border-radius: 999px; background: var(--surface-3);
    color: var(--ink-3); font-weight: 700; font-family: var(--font-mono); flex: none;
    font-variant-numeric: tabular-nums;
  }
  #nav button.on .nav-count { background: var(--accent); color: var(--accent-ink); }
  .nav-group-label {
    font-size: 10px; text-transform: uppercase; letter-spacing: .8px; color: var(--ink-3);
    font-weight: 700; padding: 10px 8px 4px; user-select: none;
  }
  .nav-group:first-child .nav-group-label { padding-top: 2px; }

  .side-mobile-close { display: none; }

  /* Desktop collapsed sidebar mode (only on screens > 900px) */
  @media (min-width: 901px) {
    .sidebar-collapsed .side { width: 64px; padding: 14px 6px; }
    .sidebar-collapsed .brand-text,
    .sidebar-collapsed .brand-tag,
    .sidebar-collapsed .side-quicksearch,
    .sidebar-collapsed .nav-text,
    .sidebar-collapsed .nav-group-label,
    .sidebar-collapsed .user-info,
    .sidebar-collapsed .signout span { display: none; }
    .sidebar-collapsed .brand-wrap { justify-content: center; padding: 4px 0 12px; }
    .sidebar-collapsed .brand { gap: 0; }
    .sidebar-collapsed .brand-dot { display: none; }
    .sidebar-collapsed .sidebar-toggle-btn { margin: 0 auto; }
    .sidebar-collapsed #nav button {
      justify-content: center; padding: 8px 0; border-radius: 8px; border-left: 0;
    }
    .sidebar-collapsed #nav button.on {
      border-left: 0; border-bottom: 2px solid var(--accent);
    }
    .sidebar-collapsed #nav button .nav-left { justify-content: center; margin: 0; }
    .sidebar-collapsed .nav-badge {
      position: absolute; top: 4px; right: 6px; padding: 2px 4px; font-size: 9px;
    }
    .sidebar-collapsed .side-foot .side-user-row { justify-content: center; padding: 0; }
    .sidebar-collapsed .signout { justify-content: center; padding: 8px 0; }
  }

  @media (max-height: 860px) {
    #nav button .nav-sub { display: none; }
    #nav button { min-height: 32px; padding: 6px 8px; }
    .nav-group-label { padding: 8px 8px 3px; }
  }

  .side-foot { margin-top: auto; padding-top: 10px; border-top: 1px solid var(--border); display: flex; flex-direction: column; gap: 8px; }
  .side-user-row { display: flex; align-items: center; gap: 10px; padding: 2px 6px; }
  .user-avatar {
    width: 28px; height: 28px; border-radius: 6px; background: var(--accent-bg); color: var(--accent);
    font-weight: 700; font-size: 11px; display: flex; align-items: center; justify-content: center;
    border: 1px solid var(--accent-line); flex: none;
  }
  .user-info { display: flex; flex-direction: column; min-width: 0; gap: 1px; }
  .user-name { font-size: 12px; font-weight: 600; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .user-role { font-size: 10.5px; color: var(--ink-3); }

  .signout {
    width: 100%; padding: 8px 10px; border-radius: 8px; cursor: pointer; font: inherit; font-size: 12.5px;
    border: 1px solid transparent; background: none; color: var(--ink-3); font-weight: 550;
    display: flex; align-items: center; gap: 8px; transition: all .12s; min-height: 36px;
  }
  .signout svg { width: 14px; height: 14px; flex: none; }
  .signout:hover { background: var(--bad-bg); border-color: var(--bad-line); color: var(--bad); }

  .main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .top-bar {
    position: sticky; top: 0; z-index: var(--z-topbar); background: color-mix(in srgb, var(--surface) 94%, transparent);
    backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); border-bottom: 1px solid var(--border);
    padding: 10px 22px 8px; display: flex; flex-direction: column; gap: 8px;
  }
  .top-loader {
    position: absolute; bottom: 0; left: 0; width: 100%; height: 2.5px;
    background: linear-gradient(90deg, transparent 0%, var(--accent) 50%, transparent 100%);
    background-size: 200% 100%;
    animation: top-loader-shift 1.2s cubic-bezier(0.4, 0, 0.2, 1) infinite;
    pointer-events: none;
    z-index: 10;
  }
  .top-loader[hidden] { display: none; }
  @keyframes top-loader-shift {
    0% { background-position: 200% 0; }
    100% { background-position: -200% 0; }
  }
  .top-bar-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; }
  .top-left-group { display: flex; align-items: center; gap: 12px; min-width: 0; flex: 1; }
  .top-meta-stack { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .breadcrumb { display: flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--ink-3); font-weight: 500; }
  .bc-root { color: var(--ink-3); }
  .bc-sep { opacity: .4; font-size: 11px; }
  .bc-group { color: var(--ink-2); font-weight: 600; }
  .bc-view { color: var(--ink); font-weight: 650; }
  .top-titles { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .top-title { font-size: 18px; font-weight: 750; margin: 0; letter-spacing: -.3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.25; }
  .top-sub { font-size: 11.5px; color: var(--ink-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .top-sub:empty { display: none; }
  .data-stamp { font-size: 11px; color: var(--ink-muted); font-family: var(--font-mono); white-space: nowrap; }
  .top-stamp { font-size: 11px; color: var(--ink-muted); font-family: var(--font-mono); white-space: nowrap; }
  .top-range-row[hidden] { display: none; }
  .mobile-menu-btn {
    display: none; background: var(--surface-2); border: 1px solid var(--border); border-radius: 8px;
    color: var(--ink); width: 34px; height: 34px; align-items: center; justify-content: center; cursor: pointer; flex: none;
  }
  .top-actions { display: flex; align-items: center; gap: 8px; flex: none; }

  /* Environment badge */
  .env-pill {
    display: inline-flex; align-items: center; gap: 5px; padding: 4px 8px; border-radius: 999px;
    font-size: 11px; font-weight: 700; background: var(--good-bg); color: var(--good);
    border: 1px solid var(--good-line); font-family: var(--font-mono); line-height: 1;
  }
  .env-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--good); }

  /* Grouped Range Popover & Mobile Sheet */
  .range-picker-wrap { position: relative; display: inline-block; }
  .range-summary-btn {
    display: inline-flex; align-items: center; gap: 7px; padding: 5px 10px; border-radius: 8px;
    border: 1px solid var(--border); background: var(--surface-2); font: inherit; font-size: 12px;
    font-weight: 600; color: var(--ink); cursor: pointer; transition: all .12s; min-height: 32px;
  }
  .range-summary-btn:hover { background: var(--surface-3); border-color: var(--border-strong); }
  .range-summary-btn .range-icon { display: inline-flex; color: var(--ink-3); }
  .range-summary-btn .range-chev { display: inline-flex; color: var(--ink-3); margin-left: 2px; }

  .range-backdrop {
    position: fixed; inset: 0; background: transparent;
    z-index: var(--z-range-backdrop);
  }
  .range-backdrop[hidden] { display: none; }

  .range-popover {
    position: fixed; top: 56px; right: 20px; width: 330px; background: var(--surface);
    border: 1px solid var(--border); border-radius: var(--radius); box-shadow: var(--shadow-lg);
    z-index: var(--z-range-popover); padding: 14px; display: flex; flex-direction: column; gap: 10px;
    animation: popover-fade .12s ease-out;
  }
  .range-popover[hidden] { display: none; }
  .range-sheet-handle { display: none; }
  .range-popover-head { display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--border); padding-bottom: 8px; }
  .range-popover-title-wrap { display: flex; align-items: center; gap: 8px; }
  .range-popover-title { font-size: 11px; text-transform: uppercase; letter-spacing: .7px; font-weight: 700; color: var(--ink-3); }
  .range-close-btn {
    background: none; border: 0; padding: 4px; border-radius: 6px; color: var(--ink-3); cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center; line-height: 1; transition: all .1s;
  }
  .range-close-btn:hover { background: var(--surface-2); color: var(--ink); }
  .range-close-btn svg { width: 14px; height: 14px; }
  .rangeless-badge { font-size: 10px; padding: 2px 6px; border-radius: 4px; background: var(--warn-bg); color: var(--warn); font-weight: 600; }
  .rangeless-badge[hidden] { display: none; }
  .range-presets-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px; }
  .range-presets-grid button {
    padding: 7px 8px; font: inherit; font-size: 11.5px; font-weight: 600; cursor: pointer; border: 1px solid var(--border);
    background: var(--surface-2); color: var(--ink-2); border-radius: 6px; white-space: nowrap; text-align: center;
    transition: all .1s;
  }
  .range-presets-grid button:hover { background: var(--surface-3); color: var(--ink); }
  .range-presets-grid button.on { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
  .range-custom-box { border-top: 1px solid var(--border); padding-top: 10px; display: flex; flex-direction: column; gap: 8px; }
  .range-custom-label { font-size: 11px; color: var(--ink-3); font-weight: 600; }
  .range-custom-inputs { display: flex; align-items: center; gap: 6px; }
  .range-custom-inputs input[type="date"] {
    flex: 1; min-width: 0; padding: 6px 8px; font: inherit; font-size: 12px; border-radius: 6px;
    border: 1px solid var(--border); background: var(--surface-2); color: var(--ink);
  }
  .range-custom-actions { display: flex; justify-content: flex-end; gap: 6px; margin-top: 2px; }

  /* Command Palette & Bell buttons in header */
  .top-search-btn {
    padding: 0; width: 32px; height: 32px; border-radius: 8px; border: 1px solid var(--border);
    background: var(--surface-2); color: var(--ink-2); cursor: pointer; display: flex;
    align-items: center; justify-content: center; flex: none; transition: all .12s;
  }
  .top-search-btn:hover { color: var(--ink); border-color: var(--border-strong); background: var(--surface-3); }
  .ops-bell {
    position: relative; padding: 0; width: 32px; height: 32px; border-radius: 8px; border: 1px solid var(--border);
    background: var(--surface-2); color: var(--ink-2); cursor: pointer; display: flex;
    align-items: center; justify-content: center; flex: none; transition: all .12s;
  }
  .ops-bell:hover { color: var(--ink); border-color: var(--border-strong); background: var(--surface-3); }
  .ops-bell-dot {
    position: absolute; top: 6px; right: 6px; width: 7px; height: 7px; border-radius: 50%;
    background: var(--warn); box-shadow: 0 0 0 2px var(--surface-2);
  }
  .ops-bell-dot[hidden] { display: none; }

  /* Incident Strip below top header */
  .incident-strip { width: 100%; }
  .incident-strip:empty { display: none; }
  .incident-strip-inner {
    display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 5px 12px;
    border-radius: 6px; font-size: 12px; line-height: 1.4; animation: popover-fade .15s ease-out;
  }
  .incident-strip-inner.good { background: var(--good-bg); border: 1px solid var(--good-line); color: var(--good); }
  .incident-strip-inner.warn { background: var(--warn-bg); border: 1px solid var(--warn-line); color: var(--warn); }
  .incident-strip-inner.bad { background: var(--bad-bg); border: 1px solid var(--bad-line); color: var(--bad); }
  .incident-orb { width: 7px; height: 7px; border-radius: 50%; background: currentColor; flex: none; }
  .incident-strip-inner.bad .incident-orb { animation: status-pulse 1.4s ease-in-out infinite; }
  .incident-text { display: flex; align-items: center; gap: 6px; flex: 1; min-width: 0; }
  .incident-text b { font-weight: 700; white-space: nowrap; }
  .incident-goto {
    padding: 3px 8px; border-radius: 5px; font-size: 11px; font-weight: 700; cursor: pointer;
    background: var(--surface); border: 1px solid var(--border-strong); color: var(--ink);
    white-space: nowrap; flex: none;
  }
  .incident-goto:hover { border-color: var(--ink-2); }

  /* Legacy range support fallback */
  .top-range-row { display: flex; align-items: center; gap: 8px; width: 100%; overflow-x: auto; scrollbar-width: none; }
  .top-range-row::-webkit-scrollbar { display: none; }
  .range { display: flex; gap: 2px; background: var(--surface-2); padding: 3px; border-radius: 9px; border: 1px solid var(--border); }
  .range button {
    padding: 5px 9px; font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; border: 0;
    background: none; color: var(--ink-2); border-radius: 6px; white-space: nowrap; min-height: 27px;
  }
  .range button:hover { color: var(--ink); }
  .range button.on { background: var(--surface); color: var(--accent); box-shadow: var(--shadow-sm); }
  .range-custom {
    display: flex; align-items: center; gap: 4px; padding: 3px 6px; border-radius: 9px;
    background: var(--surface-2); border: 1px solid var(--border);
  }
  .range-custom input[type="date"] {
    border: 0; background: none; color: var(--ink); font: inherit; font-size: 12px; padding: 3px 2px; min-height: 27px;
  }
  .range-custom span { color: var(--ink-3); font-size: 11px; }

  .live-pill {
    display: flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 8px;
    background: var(--surface-2); border: 1px solid var(--border); font-size: 12px; font-weight: 600;
    color: var(--ink-2); cursor: pointer; user-select: none; white-space: nowrap; min-height: 32px;
  }
  .live-pill.active { border-color: var(--good-line); color: var(--good); background: var(--good-bg); }
  .live-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
  .live-pill.active .live-dot { animation: live-blink 2s ease-in-out infinite; }
  @keyframes live-blink { 0%, 100% { opacity: 1; } 50% { opacity: .25; } }
  @media (prefers-reduced-motion: reduce) {
    .live-pill.active .live-dot, .status-banner.bad .status-orb { animation: none; }
  }
  .refresh-btn {
    padding: 0; width: 32px; height: 32px; border-radius: 8px; border: 1px solid var(--border); background: var(--surface-2);
    color: var(--ink-2); cursor: pointer; display: flex; align-items: center; justify-content: center; flex: none;
  }
  .refresh-btn:hover { color: var(--ink); border-color: var(--border-strong); }
  .refresh-btn.spinning svg { animation: spin .7s linear infinite; }
  @keyframes spin { 100% { transform: rotate(360deg); } }
  .theme-toggle {
    display: flex; align-items: center; padding: 0; width: 32px; height: 32px; border-radius: 8px;
    border: 1px solid var(--border); background: var(--surface-2); color: var(--ink-2); cursor: pointer;
    justify-content: center; flex: none;
  }
  .content { padding: 18px 22px 80px; position: relative; z-index: var(--z-content); }

  /* ===================================================== system status banner

     The dashboard's first job is answering "is anything wrong right now?". That answer used to
     be a muted "5 / 7" in the seventh KPI tile plus a small badge in a table three screens
     down. This is the answer, at the top, naming the services by name.

     Colour is never the only signal: the orb has a distinct shape/animation per state and the
     headline says the state in words, so a red banner and an amber one are still tellable apart
     without colour vision. */
  .status-banner {
    display: flex; align-items: center; gap: 12px; padding: 12px 16px; margin-bottom: 16px;
    border-radius: var(--radius); border: 1px solid var(--border); background: var(--surface);
    box-shadow: var(--shadow-sm);
  }
  .status-banner.good { border-color: var(--good-line); background: var(--good-bg); }
  .status-banner.warn { border-color: var(--warn-line); background: var(--warn-bg); }
  .status-banner.bad { border-color: var(--bad-line); background: var(--bad-bg); }
  .status-orb { width: 10px; height: 10px; border-radius: 50%; flex: none; }
  .status-banner.good .status-orb { background: var(--good); box-shadow: 0 0 0 4px var(--good-bg); }
  .status-banner.warn .status-orb { background: var(--warn); box-shadow: 0 0 0 4px var(--warn-bg); border-radius: 2px; }
  .status-banner.bad  .status-orb { background: var(--bad); box-shadow: 0 0 0 4px var(--bad-bg); animation: status-pulse 1.6s ease-in-out infinite; }
  @keyframes status-pulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: .45; transform: scale(.82); } }
  .status-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
  .status-text b { font-size: 13.5px; font-weight: 700; letter-spacing: -.2px; }
  .status-banner.good .status-text b { color: var(--good); }
  .status-banner.warn .status-text b { color: var(--warn); }
  .status-banner.bad  .status-text b { color: var(--bad); }
  .status-text span { font-size: 11.5px; color: var(--ink-2); line-height: 1.4; }
  .status-action {
    flex: none; padding: 7px 12px; border-radius: 8px; cursor: pointer; font: inherit; font-size: 12px;
    font-weight: 650; border: 1px solid var(--border-strong); background: var(--surface); color: var(--ink);
    transition: all .12s; min-height: 34px;
  }
  .status-action:hover { border-color: var(--ink-3); box-shadow: var(--shadow-sm); }

  /* ======================================================= band label

     Separates "this is live" from "this is the date range you picked" — two kinds of number
     that sat in one undifferentiated row of seven and so read as one kind. */
  .band-label {
    display: flex; align-items: baseline; gap: 8px; margin: 2px 2px 8px;
  }
  .band-label > span:first-child {
    font-size: 11px; text-transform: uppercase; letter-spacing: .8px; font-weight: 700; color: var(--ink-2);
  }
  .band-hint { font-size: 11px; color: var(--ink-muted); }

  .badge {
    display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 6px;
    font-size: 11px; font-weight: 650; font-family: var(--font-mono); line-height: 1.3;
    white-space: nowrap;
  }
  .badge.good { background: var(--good-bg); color: var(--good); border: 1px solid var(--good-line); }
  .badge.warn { background: var(--warn-bg); color: var(--warn); border: 1px solid var(--warn-line); }
  .badge.bad { background: var(--bad-bg); color: var(--bad); border: 1px solid var(--bad-line); }
  .badge.accent { background: var(--accent-bg); color: var(--accent); border: 1px solid var(--accent-line); }
  .badge.neutral { background: var(--surface-3); color: var(--ink-2); border: 1px solid var(--border); }
  .badge.purple { background: var(--purple-bg); color: var(--purple); border: 1px solid var(--purple-line); }

  .grid { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); margin-bottom: 14px; }
  .grid.one { grid-template-columns: 1fr; }
  .overview-radar-grid { grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); align-items: start; }
  /* KPI rows carry their own column count rather than using auto-fit. auto-fit packs as many
     tracks as will fit and strands the remainder, so a row of seven rendered as six across and a
     lone seventh underneath — which reads as a new section, not as the last tile of this one.
     An explicit count divides the row evenly and steps down in whole rows. */
  .grid.kpis { gap: 12px; margin-bottom: 20px; }
  .grid.kpis-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .grid.kpis-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .grid.kpis-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .grid.kpis-5 { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  @media (max-width: 1180px) {
    .grid.kpis-4, .grid.kpis-5 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .grid.kpis-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  }
  /* A grid item's default min-width is auto, which sizes to its largest fixed-width
     descendant (.tr's min-width:560px) no matter how many overflow:auto containers sit
     between them. That forced every card holding a table wider than the grid track itself, so
     the surplus spilled out to the page level, where the html/body overflow-x:hidden safety net
     (added to stop the whole page scrolling sideways) clipped it outright with no way to reach
     it: not the table's own scrollbar, not the page's. min-width:0 lets the grid track — and so
     .card — actually shrink to the viewport, so .tbl's own overflow-x:auto is what handles a
     wide table, exactly as it already does on desktop. */
  .grid > * { min-width: 0; }
  .card {
    background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
    padding: 16px 18px; position: relative; box-shadow: var(--shadow-sm); transition: box-shadow .15s, border-color .15s;
    min-width: 0;
  }
  .card:hover { box-shadow: var(--shadow); }
  .card-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; gap: 8px; }
  .card h2 { font-size: 11px; text-transform: uppercase; letter-spacing: .7px; color: var(--ink-3); margin: 0; font-weight: 700; }
  .card-sub { font-size: 11.5px; color: var(--ink-3); }

  .grid.kpis > .card { padding: 14px 16px; }
  .grid.kpis > .card .card-head { margin-bottom: 6px; }
  .big { font-size: 25px; font-weight: 800; letter-spacing: -.6px; line-height: 1.1; font-variant-numeric: tabular-nums; margin-bottom: 3px; }
  /* The unit or denominator after a headline number ("/ 80", "MB", "/sec"). Was an inline
     style repeated at a dozen call sites, which meant it could not be themed or resized once. */
  .kpi-of { font-size: 14px; font-weight: 600; color: var(--ink-3); letter-spacing: 0; }
  /* Wraps rather than compresses: in a five-across row the comparison badge and the sub-line
     could not both fit on one line, and a nowrap flex row squeezed "5,120 sessions" into two
     ragged lines *and* broke the badge across two lines inside its own border. Let the badge
     drop to its own line instead — same information, no shredded text. */
  .kpi-sub { font-size: 11px; color: var(--ink-3); display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px; line-height: 1.35; }

  .kv { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 7px 0; font-size: 13px; }
  .kv + .kv { border-top: 1px solid var(--border); }
  .kv span { color: var(--ink-2); font-size: 12.5px; }
  .kv b { font-weight: 650; font-variant-numeric: tabular-nums; font-family: var(--font-mono); font-size: 12.5px; }

  .row { display: flex; align-items: center; gap: 10px; padding: 7px 0; font-size: 13px; cursor: default; }
  .row + .row { border-top: 1px solid var(--border); }
  .row.clickable { cursor: pointer; border-radius: 6px; margin: 0 -6px; padding: 7px 6px; }
  .row.clickable:hover { background: var(--surface-2); }
  .row .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bar-bg { width: 76px; height: 6px; background: var(--surface-3); border-radius: 4px; overflow: hidden; flex: none; }
  .bar { height: 100%; border-radius: 4px; background: var(--accent); }
  .n { color: var(--ink); font-variant-numeric: tabular-nums; min-width: 38px; text-align: right; font-weight: 650; font-family: var(--font-mono); font-size: 12px; }
  .empty { color: var(--ink-3); font-size: 13px; padding: 24px 0; text-align: center; }
  .show-more-btn {
    width: 100%; margin-top: 8px; padding: 6px; border-radius: 7px; border: 1px dashed var(--border-strong);
    background: none; color: var(--ink-3); font: inherit; font-size: 11.5px; font-weight: 600; cursor: pointer;
  }
  .show-more-btn:hover { color: var(--ink); border-color: var(--accent); }

  /* Charts (canvas-based; see charts.mjs) */
  .chart-wrap { margin-bottom: 4px; }
  .chart-head { display: flex; justify-content: space-between; align-items: baseline; font-size: 11.5px; color: var(--ink-3); margin-bottom: 8px; gap: 8px; }
  .chart-head b { color: var(--ink); font-size: 13px; font-variant-numeric: tabular-nums; font-family: var(--font-mono); }
  .chart-legend { display: flex; gap: 12px; }
  .chart-legend-item { display: flex; align-items: center; gap: 5px; font-size: 11px; color: var(--ink-2); }
  .chart-legend-dot { width: 8px; height: 8px; border-radius: 2px; }
  .chart-canvas-wrap { position: relative; width: 100%; height: 150px; }
  .chart-canvas-wrap canvas { width: 100%; height: 100%; display: block; cursor: crosshair; }
  .chart-canvas-wrap.short { height: 100px; }
  .chart-tooltip {
    position: absolute; pointer-events: none; background: var(--ink); color: var(--bg);
    padding: 6px 9px; border-radius: 7px; font-size: 11.5px; font-weight: 600; white-space: nowrap;
    transform: translate(-50%, -115%); opacity: 0; transition: opacity .08s; z-index: 5;
    box-shadow: var(--shadow); line-height: 1.4;
  }
  .chart-tooltip.show { opacity: 1; }
  .chart-tooltip .tt-sub { font-weight: 500; opacity: .7; font-size: 10.5px; }

  .hours-wrap { position: relative; }
  .bar-chart-wrap { position: relative; width: 100%; }
  .hours { display: flex; align-items: flex-end; gap: 2px; height: 95px; padding-top: 10px; }
  .hours i {
    flex: 1; background: var(--surface-3); border-radius: 2px 2px 0 0; min-height: 2px;
    transition: background .12s; cursor: pointer;
  }
  .hours i:hover { background: var(--accent-dark); }
  .hours i.peak { background: var(--accent); }
  .hours i.busy { background: color-mix(in srgb, var(--accent) 60%, var(--ink-3)); }
  .hours-axis { display: flex; justify-content: space-between; margin-top: 6px; font-size: 10px; color: var(--ink-3); font-family: var(--font-mono); }

  /* Google Search Console style performance scorecards bar */
  .gsc-scorecards-bar {
    display: flex;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow: hidden;
    margin-bottom: 12px;
    box-shadow: var(--shadow-sm);
  }
  .gsc-scorecard {
    flex: 1;
    min-width: 140px;
    padding: 12px 16px;
    cursor: pointer;
    user-select: none;
    position: relative;
    background: var(--surface);
    border-right: 1px solid var(--border);
    transition: background .15s, opacity .15s;
  }
  .gsc-scorecard:last-child { border-right: none; }
  .gsc-scorecard::before {
    content: "";
    position: absolute;
    top: 0; left: 0; right: 0;
    height: 3px;
    background: transparent;
    transition: background .15s;
  }
  .gsc-scorecard.active::before { background: var(--sc-color, var(--accent)); }
  .gsc-scorecard:not(.active) { opacity: 0.55; background: var(--surface-2); }
  .gsc-scorecard:not(.active):hover { opacity: 0.85; background: var(--surface-hover); }
  .gsc-sc-label {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: .6px;
    color: var(--ink-3);
    margin-bottom: 4px;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .gsc-sc-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    display: inline-block;
    background: var(--sc-color, var(--accent));
  }
  .gsc-sc-val {
    font-size: 24px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
    color: var(--ink);
    margin-bottom: 4px;
  }
  .gsc-sc-sub {
    font-size: 11px;
    color: var(--ink-3);
    display: flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
  }

  /* Cloudflare Edge vs Origin Pipeline */
  .cf-pipeline-wrap {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    gap: 10px;
    margin-bottom: 12px;
  }
  .cf-pipe-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 12px 14px;
    display: flex;
    align-items: center;
    gap: 12px;
    box-shadow: var(--shadow-sm);
    position: relative;
  }
  .cf-pipe-icon {
    width: 36px;
    height: 36px;
    border-radius: var(--radius-sm);
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--surface-2);
    color: var(--accent);
    flex-shrink: 0;
  }
  .cf-pipe-body { flex: 1; min-width: 0; }
  .cf-pipe-label {
    font-size: 10.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: .5px;
    color: var(--ink-3);
    margin-bottom: 2px;
  }
  .cf-pipe-val {
    font-size: 19px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    color: var(--ink);
    line-height: 1.2;
  }
  .cf-pipe-sub { font-size: 11px; color: var(--ink-3); }

  /* Subsystem Telemetry pills */
  .subsystem-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 12px;
  }
  .subsystem-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 10px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-2);
    box-shadow: var(--shadow-sm);
  }
  .subsystem-pill .dot { width: 7px; height: 7px; border-radius: 50%; }
  .subsystem-pill .dot.live { background: var(--good); box-shadow: 0 0 6px rgba(21, 128, 61, 0.4); }
  .subsystem-pill .dot.warn { background: var(--warn); }
  .subsystem-pill .dot.off { background: var(--ink-muted); }

  /* Dimension sub-tabs */
  .dim-tabs {
    display: flex;
    border-bottom: 1px solid var(--border);
    margin-bottom: 12px;
    gap: 2px;
    overflow-x: auto;
  }
  .dim-tab {
    padding: 8px 14px;
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-2);
    background: none;
    border: none;
    border-bottom: 2px solid transparent;
    cursor: pointer;
    transition: color .12s, border-color .12s;
    white-space: nowrap;
    border-radius: 4px 4px 0 0;
  }
  .dim-tab:hover { color: var(--ink); background: var(--surface-hover); }
  .dim-tab.active { color: var(--accent); border-bottom-color: var(--accent); background: var(--accent-bg); }

  /* Inline table percentage bar */
  .inline-share-bar { display: flex; align-items: center; gap: 8px; width: 100%; }
  .share-track {
    flex: 1; height: 5px; background: var(--surface-3); border-radius: 3px; overflow: hidden; min-width: 50px;
  }
  .share-fill { height: 100%; background: var(--accent); border-radius: 3px; }
  .share-num {
    font-size: 11px; font-variant-numeric: tabular-nums; font-family: var(--font-mono); color: var(--ink-2); width: 44px; text-align: right;
  }

  .upstream-table-wrap { overflow-x: auto; }
  .upstream-table { width: 100%; border-collapse: collapse; font-size: 12.5px; min-width: 460px; }
  .upstream-table th { text-align: left; padding: 7px 8px; font-size: 10.5px; text-transform: uppercase; color: var(--ink-3); border-bottom: 1px solid var(--border); font-weight: 700; }
  .upstream-table td { padding: 9px 8px; border-bottom: 1px solid var(--border); vertical-align: middle; }
  .upstream-table tr:last-child td { border-bottom: 0; }

  .step { margin-bottom: 10px; cursor: default; }
  .step-top { display: flex; justify-content: space-between; font-size: 12.5px; margin-bottom: 4px; }
  .step-top b { font-variant-numeric: tabular-nums; font-family: var(--font-mono); }
  .step-bar { height: 8px; border-radius: 4px; background: var(--surface-3); overflow: hidden; }
  .step-bar i { display: block; height: 100%; background: linear-gradient(90deg, var(--accent-dark), var(--accent)); border-radius: 4px; }
  .step-drop { font-size: 10.5px; color: var(--bad); margin-top: 3px; font-family: var(--font-mono); }

  .table-toolbar { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 10px; flex-wrap: wrap; }
  .table-search-wrap { position: relative; flex: 1; min-width: 200px; }
  .table-search {
    width: 100%; padding: 7px 11px 7px 30px; font: inherit; font-size: 12.5px; border-radius: 8px;
    border: 1px solid var(--border); background: var(--surface-2); color: var(--ink);
  }
  .table-search:focus { outline: none; border-color: var(--accent); background: var(--surface); }
  .table-search-wrap svg { position: absolute; left: 9px; top: 50%; transform: translateY(-50%); color: var(--ink-3); width: 14px; height: 14px; }
  .table-actions { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .btn-sm {
    padding: 5px 9px; border-radius: 7px; border: 1px solid var(--border); background: var(--surface-2);
    color: var(--ink-2); font: inherit; font-size: 11.5px; font-weight: 600; cursor: pointer;
    display: inline-flex; align-items: center; gap: 5px; text-decoration: none; min-height: 30px;
  }
  .btn-sm:hover { color: var(--ink); background: var(--surface-hover); border-color: var(--border-strong); }
  .btn-sm.active { background: var(--accent-bg); color: var(--accent); border-color: var(--accent-line); }
  .btn-sm.primary { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
  .btn-sm.primary:hover { background: var(--accent-dark); }
  .btn-sm.danger:hover { background: var(--bad-bg); color: var(--bad); border-color: var(--bad-line); }
  .btn-sm[disabled] { opacity: .5; pointer-events: none; }
  select.btn-sm { appearance: none; padding-right: 22px; background-repeat: no-repeat; background-position: right 6px center; }

  .tbl-container { border: 1px solid var(--border); border-radius: 10px; overflow: hidden; background: var(--surface); }
  .tbl { max-height: 560px; overflow: auto; content-visibility: auto; contain-intrinsic-size: auto 560px; }
  .tr { display: grid; gap: 10px; align-items: center; padding: 8px 12px; border-bottom: 1px solid var(--border); font-size: 12.5px; min-width: 560px; }
  .tr.th {
    color: var(--ink-3); font-size: 10.5px; text-transform: uppercase; letter-spacing: .6px;
    position: sticky; top: 0; background: var(--surface-2); z-index: 2; font-weight: 700; border-bottom: 1px solid var(--border);
  }
  .tr.th span { cursor: pointer; user-select: none; display: flex; align-items: center; gap: 4px; }
  .tr.th span:hover { color: var(--ink); }
  .tr.clickable { cursor: pointer; }
  .tr.clickable:hover { background: var(--surface-2); }
  .tr span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tbl-foot {
    display: flex; justify-content: space-between; align-items: center; padding: 8px 12px; gap: 8px; flex-wrap: wrap;
    font-size: 11.5px; color: var(--ink-3); background: var(--surface-2); border-top: 1px solid var(--border);
  }
  .tbl-foot-controls { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .page-size-label { display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; color: var(--ink-3); font-weight: 500; }
  .page-size-select {
    padding: 3px 6px; border-radius: 6px; border: 1px solid var(--border); background: var(--surface);
    color: var(--ink); font: inherit; font-size: 11.5px; min-height: 28px; cursor: pointer;
  }
  .page-size-select:focus { outline: none; border-color: var(--accent); }
  .pager { display: flex; align-items: center; gap: 6px; }

  /* Forms */
  .field-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .field-input, .field-select, textarea.field-input {
    padding: 7px 11px; border-radius: 8px; border: 1px solid var(--border); background: var(--surface-2);
    color: var(--ink); font: inherit; font-size: 12.5px; min-height: 34px;
  }
  .field-input:focus, .field-select:focus, textarea.field-input:focus { outline: none; border-color: var(--accent); background: var(--surface); }
  label.field-label { font-size: 11.5px; color: var(--ink-3); font-weight: 600; display: block; margin-bottom: 4px; }

  /* Slide-over drawer */
  .drawer-overlay {
    position: fixed; inset: 0; background: rgba(10, 12, 16, 0.45); z-index: var(--z-drawer-overlay);
    backdrop-filter: blur(3px); opacity: 0; pointer-events: none; transition: opacity .18s;
  }
  .drawer-overlay.open { opacity: 1; pointer-events: auto; }
  .drawer {
    position: fixed; top: 0; right: 0; width: min(640px, 95vw); height: 100vh; height: 100dvh;
    background: var(--surface); border-left: 1px solid var(--border); z-index: var(--z-drawer);
    display: flex; flex-direction: column; transform: translateX(100%);
    transition: transform .22s cubic-bezier(.16,1,.3,1); box-shadow: var(--shadow-lg);
    will-change: transform;
  }
  .drawer.open { transform: translateX(0); }
  .drawer-head { padding: 16px 20px; border-bottom: 1px solid var(--border); display: flex; justify-content: space-between; align-items: center; background: var(--surface-2); }
  .drawer-title-wrap { min-width: 0; flex: 1; }
  .drawer-title { font-size: 16px; font-weight: 700; margin: 0 0 2px; }
  .drawer-sub { font-size: 11.5px; color: var(--ink-3); font-family: var(--font-mono); }
  .drawer-close {
    background: none; border: 1px solid var(--border); color: var(--ink-2); cursor: pointer; border-radius: 8px;
    width: 34px; height: 34px; display: flex; align-items: center; justify-content: center; flex: none;
  }
  .drawer-close:hover { background: var(--surface-3); color: var(--ink); }
  .drawer-body { padding: 18px; overflow-y: auto; flex: 1; }

  .timeline { position: relative; padding-left: 20px; margin-top: 12px; }
  .timeline::before { content: ""; position: absolute; top: 8px; bottom: 8px; left: 6px; width: 2px; background: var(--border); }
  .timeline-step { position: relative; margin-bottom: 12px; }
  .timeline-dot { position: absolute; left: -20px; top: 4px; width: 14px; height: 14px; border-radius: 50%; background: var(--surface); border: 2px solid var(--accent); }
  .timeline-dot.screen { border-color: var(--accent); }
  .timeline-dot.act { border-color: var(--good); }
  .timeline-dot.err { border-color: var(--bad); }
  .timeline-dot.set { border-color: var(--purple); }
  .timeline-content { background: var(--surface-2); border: 1px solid var(--border); border-radius: 8px; padding: 9px 11px; }
  .timeline-head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 4px; gap: 8px; }
  .timeline-name { font-weight: 650; font-size: 12.5px; }
  .timeline-time { font-size: 11px; color: var(--ink-3); font-family: var(--font-mono); }
  .timeline-detail { font-size: 11.5px; color: var(--ink-2); word-break: break-all; font-family: var(--font-mono); }

  .code-box {
    background: var(--surface-3); border: 1px solid var(--border); border-radius: 8px; padding: 10px;
    font-family: var(--font-mono); font-size: 11.5px; color: var(--ink-2); overflow-x: auto; max-height: 380px; white-space: pre;
  }

  .db-tabs { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 8px; margin-bottom: 10px; border-bottom: 1px solid var(--border); }
  .db-tab {
    padding: 5px 10px; border-radius: 7px; border: 1px solid var(--border); background: var(--surface-2);
    color: var(--ink-2); font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap; min-height: 30px;
  }
  .db-tab:hover { background: var(--surface-hover); color: var(--ink); }
  .db-tab.active { background: var(--accent-bg); color: var(--accent); border-color: var(--accent-line); }

  /* V2 Categorized Database Picker */
  .db-categories { display: flex; flex-direction: column; gap: 10px; margin-bottom: 14px; background: var(--surface); padding: 12px; border-radius: var(--radius); border: 1px solid var(--border); }
  .db-cat-group { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .db-cat-title { font-size: 11px; text-transform: uppercase; font-weight: 700; color: var(--ink-3); min-width: 90px; letter-spacing: .6px; }
  .db-tab-chips { display: flex; gap: 5px; flex-wrap: wrap; flex: 1; }
  .db-chip {
    padding: 4px 9px; border-radius: 6px; font-size: 12px; font-family: var(--font-mono); font-weight: 550;
    border: 1px solid var(--border); background: var(--surface-2); color: var(--ink-2); cursor: pointer;
    transition: all .1s;
  }
  .db-chip:hover { background: var(--surface-3); color: var(--ink); border-color: var(--border-strong); }
  .db-chip.active { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }

  /* V2 Segmented Navigation Tabs */
  .tab-bar {
    display: flex; gap: 4px; border-bottom: 1px solid var(--border); margin-bottom: 16px;
    overflow-x: auto; scrollbar-width: none;
  }
  .tab-bar::-webkit-scrollbar { display: none; }
  .tab-btn {
    padding: 8px 14px; font: inherit; font-size: 13px; font-weight: 600; color: var(--ink-2);
    background: none; border: 0; border-bottom: 2px solid transparent; cursor: pointer;
    white-space: nowrap; transition: color .1s, border-color .1s; margin-bottom: -1px;
  }
  .tab-btn:hover { color: var(--ink); }
  .tab-btn.active { color: var(--accent); border-bottom-color: var(--accent); font-weight: 700; }
  .tab-pane[hidden] { display: none; }

  /* V2 Command Palette Modal */
  .cmd-palette-backdrop {
    position: fixed; inset: 0; background: rgba(10, 12, 16, 0.6); backdrop-filter: blur(4px);
    z-index: var(--z-dropdown); display: flex; align-items: flex-start; justify-content: center;
    padding-top: 14vh; animation: popover-fade .12s ease-out;
  }
  .cmd-palette-backdrop[hidden] { display: none; }
  .cmd-palette {
    width: min(560px, 94vw); background: var(--surface); border: 1px solid var(--border);
    border-radius: 12px; box-shadow: var(--shadow-lg); overflow: hidden; display: flex; flex-direction: column;
  }
  .cmd-head {
    display: flex; align-items: center; gap: 10px; padding: 12px 16px; border-bottom: 1px solid var(--border);
    background: var(--surface);
  }
  .cmd-search-icon { display: inline-flex; color: var(--ink-3); }
  .cmd-input {
    flex: 1; border: 0; background: none; font: inherit; font-size: 14px; color: var(--ink); outline: none;
  }
  .cmd-input::placeholder { color: var(--ink-muted); }
  .cmd-esc-kbd {
    font-family: var(--font-mono); font-size: 10px; padding: 2px 5px; border-radius: 4px;
    background: var(--surface-2); border: 1px solid var(--border); color: var(--ink-3);
  }
  .cmd-list { max-height: 360px; overflow-y: auto; padding: 6px; display: flex; flex-direction: column; gap: 2px; }
  .cmd-group-title { font-size: 10px; text-transform: uppercase; letter-spacing: .7px; color: var(--ink-muted); font-weight: 700; padding: 8px 10px 4px; }
  .cmd-item {
    display: flex; align-items: center; justify-content: space-between; padding: 8px 12px;
    border-radius: 8px; font-size: 13px; color: var(--ink-2); cursor: pointer; text-decoration: none;
    transition: background .08s;
  }
  .cmd-item:hover, .cmd-item.selected { background: var(--surface-3); color: var(--ink); }
  .cmd-item-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .cmd-item-icon { display: inline-flex; color: var(--ink-3); opacity: .8; flex: none; }
  .cmd-item-text { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
  .cmd-item-title { font-weight: 600; font-size: 13px; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cmd-item-sub { font-size: 11px; color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cmd-item-tag { font-size: 10px; padding: 2px 6px; border-radius: 4px; background: var(--surface-2); color: var(--ink-3); font-family: var(--font-mono); }
  .cmd-foot {
    display: flex; align-items: center; justify-content: flex-end; gap: 14px; padding: 8px 14px;
    border-top: 1px solid var(--border); background: var(--surface-2); font-size: 11px; color: var(--ink-3);
  }
  .cmd-foot kbd { font-family: var(--font-mono); padding: 1px 4px; border-radius: 3px; background: var(--surface); border: 1px solid var(--border); font-size: 10px; }

  /* V2 Skeletons & Loading States */
  .skeleton-view { display: flex; flex-direction: column; gap: 14px; padding: 8px 0; }
  .skeleton-banner { height: 44px; border-radius: var(--radius); background: var(--surface-2); overflow: hidden; position: relative; }
  .skeleton-banner::after, .skeleton-card::after {
    content: ""; position: absolute; inset: 0;
    background: linear-gradient(90deg, transparent 0%, color-mix(in srgb, var(--ink) 4%, transparent) 50%, transparent 100%);
    animation: skeleton-sweep 1.5s ease-in-out infinite;
  }
  @keyframes skeleton-sweep { 0% { transform: translateX(-100%); } 100% { transform: translateX(100%); } }
  .skeleton-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
  .skeleton-card { height: 96px; border-radius: var(--radius); background: var(--surface-2); overflow: hidden; position: relative; }
  .skeleton-loading-text { font-size: 12.5px; color: var(--ink-3); text-align: center; margin-top: 10px; font-weight: 500; animation: shimmer 1.4s ease-in-out infinite; }
  @keyframes shimmer { 0%, 100% { opacity: .45; } 50% { opacity: .85; } }
  .content > :first-child { animation: content-in .2s ease-out; }
  @keyframes content-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }

  /* V2 Needs Attention Action Queue */
  .action-queue { display: flex; flex-direction: column; gap: 8px; }
  .action-item {
    display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 10px 14px;
    border-radius: var(--radius); border: 1px solid var(--border); background: var(--surface);
    transition: border-color .12s, box-shadow .12s;
  }
  .action-item:hover { border-color: var(--border-strong); box-shadow: var(--shadow-sm); }
  .action-item.bad { border-left: 3px solid var(--bad); }
  .action-item.warn { border-left: 3px solid var(--warn); }
  .action-item.info { border-left: 3px solid var(--accent); }
  .action-item-left { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .action-item-head { display: flex; align-items: center; gap: 6px; }
  .action-badge { font-size: 10px; font-weight: 700; padding: 2px 5px; border-radius: 4px; text-transform: uppercase; font-family: var(--font-mono); }
  .action-badge.bad { background: var(--bad-bg); color: var(--bad); }
  .action-badge.warn { background: var(--warn-bg); color: var(--warn); }
  .action-badge.info { background: var(--accent-bg); color: var(--accent); }
  .action-item-title { font-weight: 700; font-size: 12.5px; color: var(--ink); }
  .action-item-desc { font-size: 11.5px; color: var(--ink-2); line-height: 1.35; }
  .action-link {
    font-size: 11.5px; font-weight: 650; color: var(--accent); background: none; border: 0;
    cursor: pointer; padding: 4px 6px; border-radius: 6px; white-space: nowrap; flex: none;
  }
  .action-link:hover { text-decoration: underline; background: var(--accent-bg); }
  .empty-queue {
    display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center;
    padding: 28px 16px; gap: 6px; color: var(--ink-3);
  }
  .empty-queue-icon { color: var(--good); margin-bottom: 2px; }
  .empty-queue b { font-size: 13.5px; color: var(--ink); }
  .empty-queue span { font-size: 11.5px; max-width: 38ch; line-height: 1.4; }

  /* V2 Service Detail Drawer */
  .service-metrics-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin-bottom: 14px; }
  .service-metric-card {
    padding: 10px 12px; border-radius: 8px; background: var(--surface-2); border: 1px solid var(--border);
    display: flex; flex-direction: column; gap: 3px;
  }
  .service-metric-label { font-size: 11px; text-transform: uppercase; letter-spacing: .6px; color: var(--ink-3); font-weight: 650; }
  .service-metric-val { font-size: 18px; font-weight: 750; font-family: var(--font-mono); color: var(--ink); }
  .service-info-box { padding: 12px; border-radius: 8px; background: var(--surface-2); border: 1px solid var(--border); font-size: 12px; line-height: 1.45; color: var(--ink-2); margin-bottom: 14px; }

  /* V2 Map Legend Bar */
  .map-legend-bar {
    position: absolute; bottom: 12px; left: 12px; z-index: 10; display: flex; align-items: center; gap: 10px;
    padding: 6px 12px; border-radius: 8px; background: color-mix(in srgb, var(--surface) 92%, transparent);
    backdrop-filter: blur(8px); border: 1px solid var(--border); box-shadow: var(--shadow);
    font-size: 11px; font-weight: 600; color: var(--ink-2);
  }
  .map-legend-item { display: inline-flex; align-items: center; gap: 5px; }
  .map-legend-dot { width: 7px; height: 7px; border-radius: 50%; }
  .map-legend-dot.active { background: var(--good); }
  .map-legend-dot.stale { background: var(--warn); }
  .map-legend-dot.failed { background: var(--bad); }
  .map-ctrls-wrap {
    position: absolute; top: 12px; right: 12px; z-index: 10; display: flex; gap: 6px;
  }
  .map-ctrl-btn {
    padding: 5px 9px; border-radius: 6px; font-size: 11px; font-weight: 650; background: var(--surface);
    border: 1px solid var(--border-strong); color: var(--ink); cursor: pointer; box-shadow: var(--shadow-sm);
    display: inline-flex; align-items: center; gap: 5px;
  }
  .map-ctrl-btn:hover { background: var(--surface-3); }


  .probe-box { background: var(--surface-2); border: 1px solid var(--border); border-radius: 10px; padding: 14px; margin-bottom: 14px; }
  .probe-form { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 8px; }

  /* Map containers — establish their own stacking context so Leaflet's internal panes (which
     need a small 1-8 z-order to draw correctly) can never bleed above page chrome. */
  .map-wrap {
    height: 340px; width: 100%; border-radius: 10px; border: 1px solid var(--border);
    position: relative; overflow: hidden; background: var(--surface-2);
    z-index: var(--z-map); isolation: isolate;
  }

  .cohort-grid { width: 100%; border-collapse: collapse; font-size: 11.5px; min-width: 320px; }
  .cohort-grid th { text-align: left; padding: 6px 8px; color: var(--ink-3); font-size: 10.5px; }
  .cohort-grid td { padding: 6px 8px; border-top: 1px solid var(--border); }
  .cohort-cell { padding: 2px 6px; border-radius: 4px; font-weight: 650; font-family: var(--font-mono); text-align: center; display: inline-block; min-width: 34px; }

  .toast-container { position: fixed; bottom: 22px; right: 22px; z-index: var(--z-toast); display: flex; flex-direction: column; gap: 8px; pointer-events: none; }
  @media (max-width: 480px) { .toast-container { bottom: 14px; right: 12px; left: 12px; } }
  .toast {
    background: var(--surface); border: 1px solid var(--border-strong); color: var(--ink); padding: 10px 14px;
    border-radius: 9px; font-size: 12.5px; font-weight: 550; box-shadow: var(--shadow-lg); display: flex;
    align-items: center; gap: 8px; pointer-events: auto; animation: toastIn .18s cubic-bezier(.16,1,.3,1);
  }
  .toast.good { border-color: var(--good-line); }
  .toast.warn { border-color: var(--warn-line); }
  .toast.bad { border-color: var(--bad-line); }
  .toast.out { opacity: 0; transform: translateY(8px); transition: all .18s ease; }
  @keyframes toastIn { 0% { opacity: 0; transform: translateY(10px); } 100% { opacity: 1; transform: translateY(0); } }


  .btn-sm:active, .db-tab:active, .range button:active { transform: scale(0.96); }

  .tbl, .upstream-table-wrap, .code-box, .dim-tabs, .tab-bar, .range, #nav, .content, .drawer-body {
    -webkit-overflow-scrolling: touch;
  }

  @media (max-width: 1024px) {
    .data-stamp { display: none; }
    .range-summary-btn .range-label { max-width: 80px; overflow: hidden; text-overflow: ellipsis; }
  }

  @media (max-width: 900px) {
    .app { flex-direction: column; }
    .side {
      position: fixed; top: 0; left: 0; bottom: 0; width: min(300px, 85vw); height: 100vh; height: 100dvh;
      z-index: var(--z-sidebar); border-right: 1px solid var(--border); transform: translateX(-100%);
      box-shadow: var(--shadow-lg);
      transition: transform .25s cubic-bezier(.16,1,.3,1);
      padding-bottom: max(14px, env(safe-area-inset-bottom));
    }
    .side.open { transform: translateX(0); }
    .side-backdrop { display: block; }
    .mobile-menu-btn { display: flex; }
    .breadcrumb { display: none; }
    .data-stamp, #top-stamp { display: none !important; }
    .overview-radar-grid { grid-template-columns: 1fr; }
    .sidebar-toggle-btn { display: none !important; }
    .side-mobile-close {
      display: flex; align-items: center; justify-content: center;
      width: 32px; height: 32px; border-radius: 8px; border: 1px solid var(--border);
      background: var(--surface-2); color: var(--ink-2); cursor: pointer; flex: none;
      transition: all .12s;
    }
    .side-mobile-close:hover { background: var(--surface-3); color: var(--ink); }
    .side-quicksearch kbd { display: none; }
    .content { padding-bottom: max(80px, calc(60px + env(safe-area-inset-bottom))); }
    .range-backdrop {
      background: rgba(10, 12, 16, 0.55);
      backdrop-filter: blur(3px); -webkit-backdrop-filter: blur(3px);
    }
    .range-sheet-handle {
      display: block; width: 36px; height: 4px; border-radius: 2px;
      background: var(--border-strong); margin: -4px auto 6px;
    }
    .range-popover {
      position: fixed; top: auto; bottom: 0; left: 0; right: 0;
      width: 100%; max-width: 100vw;
      border-radius: 16px 16px 0 0;
      border: 1px solid var(--border); border-bottom: none;
      box-shadow: 0 -10px 40px rgba(0, 0, 0, 0.28);
      max-height: 85dvh; overflow-y: auto;
      padding: 14px 16px max(18px, env(safe-area-inset-bottom));
      animation: range-slide-up .22s cubic-bezier(0.16, 1, 0.3, 1);
    }
    @keyframes range-slide-up {
      from { transform: translateY(100%); }
      to { transform: translateY(0); }
    }
    .range-presets-grid { gap: 6px; }
    .range-presets-grid button { padding: 9px 8px; font-size: 12px; min-height: 38px; }
    .range-custom-inputs input[type="date"] { padding: 8px 10px; font-size: 13px; min-height: 38px; }
    .range-custom-actions .btn-sm { min-height: 36px; padding: 6px 14px; font-size: 12px; }
  }
  @media (max-width: 640px) {
    .top-bar { padding: 8px 12px; gap: 4px; }
    .top-bar-row { flex-wrap: wrap; gap: 6px; }
    .top-left-group { flex: 1; min-width: 0; }
    .top-title { font-size: 15px; }
    .top-sub { font-size: 11px; }
    .top-actions {
      width: 100%; display: flex; align-items: center; justify-content: flex-start;
      flex-wrap: wrap; gap: 5px; padding-top: 2px;
      border-top: 1px solid var(--border); margin-top: 2px;
    }
    .range-picker-wrap { flex: 1 1 auto; min-width: 0; }
    .range-summary-btn { width: 100%; justify-content: center; }
    .content { padding: 12px 12px 60px; }
    .grid { grid-template-columns: 1fr; gap: 10px; margin-bottom: 10px; }
    .grid.kpis { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; gap: 8px !important; }
    .grid.kpis > .card { padding: 10px 12px !important; }
    .grid.kpis > .card h2 { font-size: 10.5px !important; margin-bottom: 4px !important; }
    .grid.kpis > .card .big { font-size: 19px !important; margin-bottom: 2px !important; }
    .grid.kpis > .card .kpi-sub { font-size: 10px !important; line-height: 1.25 !important; }
    .card { padding: 12px 14px; }
    .map-wrap { height: 260px; }
    .incident-strip-inner { flex-wrap: wrap; gap: 8px; padding: 6px 10px; font-size: 11.5px; }
    .incident-text { word-break: break-word; }
    .status-banner { flex-wrap: wrap; padding: 11px 13px; gap: 10px; }
    .status-action { width: 100%; text-align: center; }
    .grid.kpis-3, .grid.kpis-4, .grid.kpis-5 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .top-range-row { width: 100%; flex-wrap: wrap; overflow-x: visible; }
    .range { width: 100%; overflow-x: auto; scrollbar-width: none; }
    .range::-webkit-scrollbar { display: none; }
    .range button { padding: 5px 10px; font-size: 11px; text-align: center; flex: none; white-space: nowrap; }
    .range-custom { width: 100%; justify-content: center; }
    .db-cat-group { flex-direction: column; align-items: flex-start; gap: 4px; }
    .db-cat-title { min-width: 0; }
    .drawer { width: 100vw; max-width: 100vw; }
    .drawer-head { padding: 12px 14px; }
    .drawer-body { padding: 12px 14px; }
    .cmd-palette-backdrop { padding: 10px 8px; align-items: flex-start; }
    .cmd-palette { width: 100%; max-height: calc(100dvh - 20px); border-radius: 10px; }
    .cmd-list { max-height: calc(100dvh - 120px); }
    .cmd-foot { font-size: 10px; padding: 6px 10px; justify-content: space-between; flex-wrap: wrap; }
    .map-legend-bar { padding: 4px 8px; gap: 6px; font-size: 10px; max-width: calc(100% - 20px); flex-wrap: wrap; bottom: 8px; left: 8px; }
    .map-ctrls-wrap { top: 8px; right: 8px; gap: 4px; }
    .map-ctrl-btn { padding: 4px 7px; font-size: 10.5px; }
    .gsc-scorecards-bar { flex-wrap: wrap; }
    .gsc-scorecard { min-width: 50%; border-bottom: 1px solid var(--border); }
    .gsc-scorecard:nth-child(2n) { border-right: none; }
    .cf-pipeline-wrap { grid-template-columns: 1fr; }
    .table-toolbar { flex-direction: column; align-items: stretch; gap: 8px; }
    .table-search-wrap { min-width: 100%; }
    .table-actions { width: 100%; justify-content: space-between; }
    .table-actions .btn-sm { flex: 1; justify-content: center; }
    .live-pill .live-label { display: none; }
    .live-pill { padding: 5px 7px; min-height: 30px; }
    .refresh-btn, .top-search-btn, .ops-bell, .theme-toggle { width: 30px; height: 30px; }
  }
  @media (max-width: 540px) {
    .action-item { flex-direction: column; align-items: stretch; gap: 8px; }
    .action-link { align-self: flex-start; padding: 4px 0; }
  }
  @media (max-width: 480px) {
    .env-pill { display: none; }
    .field-row { flex-direction: column; align-items: stretch; gap: 6px; }
    .probe-form { flex-direction: column; align-items: stretch; gap: 6px; }
    .probe-form > * { width: 100%; min-width: 0 !important; }
    .field-input, .field-select, textarea.field-input { width: 100%; min-width: 0 !important; }
    .service-metrics-grid { grid-template-columns: 1fr; }
    .tbl-foot { flex-direction: column; align-items: stretch; gap: 6px; padding: 8px 10px; }
    .tbl-foot-controls { justify-content: space-between; width: 100%; }
    .tbl-foot > span { text-align: center; }
    .pager { justify-content: center; width: 100%; }
    .pager .btn-sm { min-width: 36px; justify-content: center; }
    .toast-container { bottom: max(14px, env(safe-area-inset-bottom)); right: 12px; left: 12px; }
  }
  @media (max-width: 400px) {
    .grid.kpis { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; gap: 6px !important; }
    .grid.kpis > .card { padding: 8px 10px !important; }
    .grid.kpis > .card .big { font-size: 17px !important; word-break: break-word; }
    .grid.kpis > .card .kpi-sub { font-size: 9.5px !important; word-break: break-word; }
    .gsc-scorecard { min-width: 100%; border-right: none !important; }
    .range-presets-grid { grid-template-columns: repeat(2, 1fr); }
  }
  @media (max-width: 350px) {
    .grid.kpis { grid-template-columns: 1fr !important; }
  }

  /* Leaflet — scoped entirely inside .map-wrap's own stacking context (see above) */
  .leaflet-container { background: var(--surface-2) !important; font-family: var(--font) !important; z-index: 1 !important; }
  .leaflet-pane, .leaflet-tile-pane { z-index: 2 !important; }
  .leaflet-overlay-pane { z-index: 3 !important; }
  .leaflet-shadow-pane { z-index: 4 !important; }
  .leaflet-marker-pane { z-index: 5 !important; }
  .leaflet-tooltip-pane { z-index: 6 !important; }
  .leaflet-popup-pane { z-index: 7 !important; }
  .leaflet-top, .leaflet-bottom, .leaflet-control { z-index: 8 !important; }
  .admin-map-tooltip, .leaflet-tooltip {
    background: var(--ink) !important; color: var(--bg) !important; border: 0 !important; border-radius: 7px !important;
    padding: 5px 9px !important; font-size: 11.5px !important; box-shadow: var(--shadow) !important;
  }
  .leaflet-tooltip-top:before, .leaflet-tooltip-bottom:before { border-top-color: var(--ink) !important; border-bottom-color: var(--ink) !important; }
  .leaflet-bar { border: 1px solid var(--border-strong) !important; box-shadow: var(--shadow) !important; border-radius: 8px !important; overflow: hidden; }
  .leaflet-bar a { background-color: var(--surface) !important; border-bottom: 1px solid var(--border) !important; color: var(--ink) !important; }
  .leaflet-bar a:hover { background-color: var(--surface-3) !important; color: var(--accent) !important; }

  .feedback-withheld {
    margin-top: 14px; padding: 8px 12px; border-radius: 8px;
    background: var(--warn-bg, rgba(255,176,32,.12));
    color: var(--ink-2); font-size: 13px;
  }

  /* Feedback view. The spread bars are scaled against the busiest rating rather than the
     total, so a set of ratings that are all 5s reads as one full bar instead of five stubs. */
  .fbr-list { display: flex; flex-direction: column; gap: 6px; }
  .fbr-row { display: grid; grid-template-columns: 34px 1fr 42px; align-items: center; gap: 10px; }
  .fbr-star { font-size: 12px; color: var(--ink-3); font-weight: 700; white-space: nowrap; }
  .fbr-track { height: 8px; border-radius: 4px; background: var(--surface-2); overflow: hidden; }
  .fbr-fill { display: block; height: 100%; border-radius: 4px; background: var(--accent); }
  .fbr-n { font-size: 12px; color: var(--ink-3); text-align: right; font-variant-numeric: tabular-nums; }
  .fbr-stars { color: #f59e0b; letter-spacing: 1px; white-space: nowrap; }
  .fbr-dim { color: var(--border-strong); opacity: 0.45; }
  /* The message column is the only free text here, and it is what the view exists to read —
     it gets the room, wraps, and keeps the author's own line breaks. */
  .fbr-msg { white-space: pre-wrap; word-break: break-word; display: block; max-width: 60ch; }
  .tr .fbr-msg { font-size: 12.5px; line-height: 1.45; }

  /* Sponsors view: self-contained so it does not depend on a generic .input the dashboard
     never defined. Kept plain — this is an internal form, not a rider surface. */
  .sp-form { display: flex; flex-direction: column; gap: 4px; }
  .sp-l { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--ink-2); margin-top: 8px; }
  .sp-row { display: flex; gap: 10px; flex-wrap: wrap; }
  .sp-row .sp-l { flex: 1; min-width: 120px; }
  .sp-check { flex-direction: row; align-items: center; gap: 6px; }
  .sp-form { }
  .input {
    width: 100%; box-sizing: border-box; font: inherit; font-size: 13px; padding: 8px 10px;
    border-radius: 8px; border: 1px solid var(--border); background: var(--surface-2); color: var(--ink);
  }
  .input:focus { outline: none; border-color: var(--accent); }
  select.input { appearance: auto; }
  .dtable { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  .dtable th { text-align: left; padding: 7px 8px; font-size: 10.5px; text-transform: uppercase; color: var(--ink-3); border-bottom: 1px solid var(--border); font-weight: 700; }
  .dtable td { padding: 8px; border-bottom: 1px solid var(--border); vertical-align: middle; }
  .dtable tr:last-child td { border-bottom: 0; }

`;

export const LOGIN_CSS = `
  body { display: grid; place-items: center; min-height: 100vh; padding: 16px; background: var(--bg); }
  .login-card {
    width: min(380px, 100%); background: var(--surface); border: 1px solid var(--border);
    border-radius: var(--radius-lg); padding: 26px 22px; box-shadow: var(--shadow-lg);
  }
  .login-head { display: flex; align-items: center; gap: 10px; margin-bottom: 18px; }
  .login-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--good); box-shadow: 0 0 0 3px var(--good-bg); }
  h1 { font-size: 19px; margin: 0; font-weight: 700; letter-spacing: -.3px; }
  .muted { color: var(--ink-3); font-size: 12.5px; }
  input {
    width: 100%; font: inherit; padding: 11px 13px; margin: 14px 0 10px; box-sizing: border-box;
    border-radius: 9px; border: 1px solid var(--border); background: var(--surface-2); color: var(--ink); font-size: 14px;
  }
  input:focus { outline: none; border-color: var(--accent); }
  button {
    width: 100%; padding: 11px; background: var(--accent); border: 0; border-radius: 9px;
    color: var(--accent-ink); font-weight: 700; cursor: pointer; font-size: 14px; min-height: 44px;
  }
  button:hover { background: var(--accent-dark); }
  .err { color: var(--bad); font-size: 12.5px; min-height: 18px; margin-bottom: 10px; }
`;
