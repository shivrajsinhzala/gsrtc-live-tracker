import fs from 'node:fs';

const PKG = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SHELL_CSS = `
  :root {
    --bg: #060911;
    --panel: #0b1120;
    --panel-hover: #101930;
    --panel-2: #131f3b;
    --panel-3: #18284c;
    --line: #1a2942;
    --line-subtle: #121e33;
    --line-bright: #2b446e;
    --ink: #f8fafc;
    --ink-2: #94a3b8;
    --ink-3: #64748b;
    --ink-muted: #475569;
    --brand: #38bdf8;
    --brand-dark: #0284c7;
    --brand-bg: rgba(56, 189, 248, 0.12);
    --brand-glow: rgba(56, 189, 248, 0.25);
    --good: #10b981;
    --good-bg: rgba(16, 185, 129, 0.12);
    --good-line: rgba(16, 185, 129, 0.28);
    --warn: #f59e0b;
    --warn-bg: rgba(245, 158, 11, 0.12);
    --warn-line: rgba(245, 158, 11, 0.28);
    --bad: #f43f5e;
    --bad-bg: rgba(244, 63, 94, 0.12);
    --bad-line: rgba(244, 63, 94, 0.28);
    --purple: #a855f7;
    --purple-bg: rgba(168, 85, 247, 0.12);
    --cyan: #06b6d4;
    --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    color-scheme: dark;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; background: var(--bg); color: var(--ink);
    font: 14px/1.5 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
    overflow-x: hidden;
  }

  /* App Shell */
  .app { display: flex; min-height: 100vh; }
  .side {
    width: 268px; flex: none; position: sticky; top: 0; align-self: flex-start; height: 100vh;
    display: flex; flex-direction: column;
    padding: 18px 14px; border-right: 1px solid var(--line); background: var(--panel);
    z-index: 85; transition: transform .25s cubic-bezier(0.16, 1, 0.3, 1);
  }
  .brand-wrap {
    display: flex; align-items: center; justify-content: space-between;
    padding: 0 6px 16px; margin-bottom: 8px; border-bottom: 1px solid var(--line-subtle);
  }
  .brand {
    font-weight: 750; font-size: 16px; letter-spacing: -.4px;
    display: flex; align-items: center; gap: 8px; color: var(--ink);
  }
  .brand-dot {
    width: 8px; height: 8px; border-radius: 50%; background: var(--good);
    box-shadow: 0 0 0 3px var(--good-bg); animation: pulse 2.5s infinite;
  }
  @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: .4; } }
  .brand-tag {
    font-size: 11px; padding: 2px 6px; border-radius: 5px; background: var(--panel-2);
    color: var(--brand); font-weight: 600; font-family: var(--font-mono);
  }

  /* Mobile Close Button in Sidebar */
  .mobile-menu-close {
    display: none; background: none; border: 1px solid var(--line); border-radius: 8px;
    color: var(--ink-2); width: 32px; height: 32px; align-items: center; justify-content: center;
    cursor: pointer; font-size: 16px; transition: all .12s;
  }
  .mobile-menu-close:hover { background: var(--panel-3); color: var(--ink); }

  /* Mobile Backdrop */
  .side-backdrop {
    display: none; position: fixed; inset: 0; background: rgba(4, 7, 14, 0.75);
    backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); z-index: 90;
    opacity: 0; transition: opacity .25s ease; pointer-events: none;
  }
  .side-backdrop.open { opacity: 1; pointer-events: auto; }

  #nav { display: flex; flex-direction: column; gap: 3px; overflow-y: auto; flex: 1; -webkit-overflow-scrolling: touch; }
  #nav button {
    text-align: left; border: 0; background: none; color: var(--ink-2); cursor: pointer;
    padding: 8px 10px; border-radius: 8px; font: inherit; font-size: 13px; width: 100%;
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    transition: background .12s, color .12s; min-height: 38px;
  }
  #nav button .nav-left { display: flex; align-items: center; gap: 9px; min-width: 0; flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  #nav button .nav-icon {
    width: 18px; height: 18px; display: inline-flex; align-items: center; justify-content: center;
    opacity: .85; flex: none;
  }
  #nav button .nav-icon svg { width: 15px; height: 15px; }
  #nav button:hover { background: var(--panel-hover); color: var(--ink); }
  #nav button.on { background: var(--brand-bg); color: var(--brand); font-weight: 650; }
  .nav-count {
    font-size: 10.5px; padding: 1px 7px; border-radius: 999px; background: var(--panel-2);
    color: var(--ink-3); font-weight: 600; font-family: var(--font-mono); flex: none;
    white-space: nowrap; font-variant-numeric: tabular-nums;
  }
  #nav button.on .nav-count { background: var(--brand); color: #070b12; }

  .side-foot { margin-top: auto; padding-top: 14px; border-top: 1px solid var(--line-subtle); display: flex; flex-direction: column; gap: 10px; }
  .sys-mini { font-size: 11.5px; color: var(--ink-3); padding: 0 4px; display: flex; justify-content: space-between; font-family: var(--font-mono); }
  .signout {
    width: 100%; padding: 8px 10px; border-radius: 8px; cursor: pointer; font: inherit; font-size: 13px;
    border: 1px solid var(--line); background: var(--panel-2); color: var(--ink-2); font-weight: 550;
    transition: all .15s; min-height: 38px;
  }
  .signout:hover { background: var(--bad-bg); border-color: var(--bad-line); color: var(--bad); }

  /* Main View Area */
  .main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  
  /* Top Control Bar */
  .top-bar {
    position: sticky; top: 0; z-index: 80; background: rgba(11, 17, 32, 0.94);
    backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
    border-bottom: 1px solid var(--line); padding: 12px 24px;
    display: flex; flex-direction: column; gap: 10px;
  }
  .top-bar-row {
    display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%;
  }
  .top-left-group { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1; }
  .top-title { font-size: 18px; font-weight: 700; margin: 0; letter-spacing: -.4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .top-stamp { font-size: 12px; color: var(--ink-3); font-family: var(--font-mono); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  .mobile-menu-btn {
    display: none; background: var(--panel-2); border: 1px solid var(--line); border-radius: 8px;
    color: var(--ink); width: 36px; height: 36px; align-items: center; justify-content: center;
    cursor: pointer; flex: none; transition: all .15s; padding: 0;
  }
  .mobile-menu-btn:active { transform: scale(0.95); background: var(--panel-3); }

  .top-actions { display: flex; align-items: center; gap: 8px; flex: none; }
  
  /* Range Selector */
  .top-range-row {
    display: flex; align-items: center; width: 100%; overflow-x: auto;
    -webkit-overflow-scrolling: touch; scrollbar-width: none;
  }
  .top-range-row::-webkit-scrollbar { display: none; }
  .range {
    display: flex; gap: 3px; background: var(--panel-2); padding: 3px;
    border-radius: 8px; border: 1px solid var(--line); width: auto;
  }
  .range button {
    padding: 5px 9px; font: inherit; font-size: 12px; font-weight: 600; cursor: pointer;
    border: 0; background: none; color: var(--ink-2); border-radius: 6px; transition: all .12s;
    white-space: nowrap; min-height: 28px;
  }
  .range button:hover { color: var(--ink); }
  .range button.on { background: var(--brand); color: #070b12; }

  /* Live Auto-Refresh Pill */
  .live-pill {
    display: flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 8px;
    background: var(--panel-2); border: 1px solid var(--line); font-size: 12px; font-weight: 600;
    color: var(--ink-2); cursor: pointer; user-select: none; transition: all .15s; white-space: nowrap;
    min-height: 32px;
  }
  .live-pill.active { border-color: var(--good-line); color: var(--good); background: var(--good-bg); }
  .live-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
  .refresh-btn {
    padding: 0; width: 32px; height: 32px; border-radius: 8px; border: 1px solid var(--line); background: var(--panel-2);
    color: var(--ink-2); cursor: pointer; font-size: 14px; transition: all .15s; display: flex;
    align-items: center; justify-content: center; flex: none;
  }
  .refresh-btn:hover { color: var(--ink); border-color: var(--line-bright); background: var(--panel-hover); }
  .refresh-btn.spinning { animation: spin .7s linear infinite; }
  @keyframes spin { 100% { transform: rotate(360deg); } }

  .quick-cmd-btn {
    display: flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 8px;
    background: var(--panel-2); border: 1px solid var(--line); font-size: 12px; font-weight: 600;
    color: var(--ink-2); cursor: pointer; transition: all .15s; white-space: nowrap; min-height: 32px;
  }
  .quick-cmd-btn:hover { color: var(--ink); border-color: var(--line-bright); background: var(--panel-hover); }
  .quick-cmd-btn:active { transform: scale(0.96); }
  .cmd-key {
    background: rgba(255,255,255,0.08); border: 1px solid var(--line); padding: 1px 5px;
    border-radius: 4px; font-size: 10px; font-family: var(--font-mono); color: var(--ink-3);
  }

  .content { padding: 20px 24px 80px; }

  /* Quick Actions Launchpad */
  .launchpad {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(135px, 1fr));
    gap: 10px; margin-bottom: 14px;
  }
  .launch-btn {
    display: flex; align-items: center; gap: 10px; padding: 10px 12px;
    background: #0b1222; border: 1px solid var(--line); border-radius: 10px;
    color: var(--ink); cursor: pointer; text-decoration: none; transition: all .15s ease;
    user-select: none; text-align: left;
  }
  .launch-btn:hover {
    background: #111c36; border-color: var(--line-bright); transform: translateY(-1.5px);
    box-shadow: 0 4px 16px rgba(0,0,0,0.3);
  }
  .launch-btn:active { transform: scale(0.97); }
  .launch-icon { font-size: 18px; line-height: 1; flex: none; }
  .launch-text { min-width: 0; display: flex; flex-direction: column; }
  .launch-title { font-size: 12.5px; font-weight: 700; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .launch-sub { font-size: 10.5px; color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  /* Badges & Pills */
  .badge {
    display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 6px;
    font-size: 11.5px; font-weight: 600; font-family: var(--font-mono); line-height: 1.3;
  }
  .badge.good { background: var(--good-bg); color: var(--good); border: 1px solid var(--good-line); }
  .badge.warn { background: var(--warn-bg); color: var(--warn); border: 1px solid var(--warn-line); }
  .badge.bad { background: var(--bad-bg); color: var(--bad); border: 1px solid var(--bad-line); }
  .badge.brand { background: var(--brand-bg); color: var(--brand); border: 1px solid rgba(56, 189, 248, 0.25); }
  .badge.neutral { background: var(--panel-2); color: var(--ink-2); border: 1px solid var(--line); }
  .badge.purple { background: var(--purple-bg); color: var(--purple); border: 1px solid rgba(168, 85, 247, 0.25); }

  /* Cards & Grids */
  .grid { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); margin-bottom: 14px; }
  .grid.kpis { grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); }
  .grid.one { grid-template-columns: 1fr; }
  .card {
    background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 16px 18px;
    position: relative; overflow: hidden; transition: border-color .15s;
  }
  .card:hover { border-color: var(--line-bright); }
  .card-head {
    display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;
  }
  .card h2 {
    font-size: 11.5px; text-transform: uppercase; letter-spacing: .8px;
    color: var(--ink-3); margin: 0; font-weight: 700;
  }
  .card-sub { font-size: 11.5px; color: var(--ink-3); }

  /* KPI Card specifics */
  .grid.kpis > .card { padding: 14px 16px; border-radius: 10px; }
  .grid.kpis > .card .card-head { margin-bottom: 6px; }
  .grid.kpis > .card h2 { font-size: 11px; }
  .big {
    font-size: 26px; font-weight: 800; letter-spacing: -.8px; line-height: 1.1;
    font-variant-numeric: tabular-nums; margin-bottom: 3px; color: var(--ink);
  }
  .kpi-sub { font-size: 11px; color: var(--ink-3); display: flex; align-items: center; gap: 6px; line-height: 1.35; }

  /* Key-Value Lists */
  .kv { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 7px 0; font-size: 13px; }
  .kv + .kv { border-top: 1px solid var(--line-subtle); }
  .kv span { color: var(--ink-2); font-size: 12.5px; }
  .kv b { font-weight: 600; font-variant-numeric: tabular-nums; font-family: var(--font-mono); font-size: 12.5px; }

  /* Bar Rows */
  .row { display: flex; align-items: center; gap: 10px; padding: 7px 0; font-size: 13px; }
  .row + .row { border-top: 1px solid var(--line-subtle); }
  .row .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bar-bg { width: 80px; height: 6px; background: var(--panel-2); border-radius: 4px; overflow: hidden; flex: none; }
  .bar { height: 100%; border-radius: 4px; background: var(--brand); }
  .n { color: var(--ink); font-variant-numeric: tabular-nums; min-width: 40px; text-align: right; font-weight: 650; font-family: var(--font-mono); font-size: 12px; }
  .empty { color: var(--ink-3); font-size: 13px; padding: 20px 0; text-align: center; }

  /* Charts */
  .chart-wrap { margin-bottom: 4px; }
  .chart-head { display: flex; justify-content: space-between; align-items: baseline; font-size: 11.5px; color: var(--ink-3); margin-bottom: 6px; }
  .chart-head b { color: var(--ink); font-size: 13px; font-variant-numeric: tabular-nums; font-family: var(--font-mono); }
  .chart { width: 100%; height: 120px; display: block; overflow: visible; }
  .chart .grid-line { stroke: var(--line); stroke-width: 1; vector-effect: non-scaling-stroke; }
  .chart .area { fill: url(#g1); }
  .chart .area-2 { fill: url(#g2); }
  .chart .line { fill: none; stroke: var(--brand); stroke-width: 2; vector-effect: non-scaling-stroke; stroke-linejoin: round; stroke-linecap: round; }
  .chart .line-2 { fill: none; stroke: var(--purple); stroke-width: 2; vector-effect: non-scaling-stroke; stroke-linejoin: round; stroke-linecap: round; }
  .chart .dot { fill: var(--brand); transition: r .1s; }
  .chart .dot-2 { fill: var(--purple); transition: r .1s; }
  .chart .dot:hover, .chart .dot-2:hover { r: 5; }
  .chart-axis { display: flex; justify-content: space-between; font-size: 10.5px; color: var(--ink-3); margin: 6px 0 10px; font-family: var(--font-mono); }

  /* Hours Histogram */
  .hours { display: flex; align-items: flex-end; gap: 2px; height: 95px; padding-top: 10px; }
  .hours i {
    flex: 1; background: var(--panel-2); border-radius: 2px 2px 0 0; min-height: 2px;
    transition: background .12s; position: relative; cursor: pointer;
  }
  .hours i:hover { background: var(--brand-dark); }
  .hours i.peak { background: var(--brand); box-shadow: 0 0 8px var(--brand-glow); }
  .hours i.busy { background: #2563eb; }
  .hours-axis { display: flex; justify-content: space-between; margin-top: 6px; font-size: 10px; color: var(--ink-3); font-family: var(--font-mono); }

  /* Upstream Health Matrix */
  .upstream-table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }
  .upstream-table { width: 100%; border-collapse: collapse; font-size: 12.5px; min-width: 480px; }
  .upstream-table th { text-align: left; padding: 7px 8px; font-size: 10.5px; text-transform: uppercase; color: var(--ink-3); border-bottom: 1px solid var(--line); font-weight: 700; }
  .upstream-table td { padding: 9px 8px; border-bottom: 1px solid var(--line-subtle); vertical-align: middle; }
  .beats-row { display: flex; gap: 2px; align-items: center; }
  .beat { width: 4px; height: 14px; border-radius: 2px; background: var(--line); }
  .beat.ok { background: var(--good); }
  .beat.slow { background: var(--warn); }
  .beat.fail { background: var(--bad); }

  /* Funnels */
  .step { margin-bottom: 10px; }
  .step-top { display: flex; justify-content: space-between; font-size: 12.5px; margin-bottom: 4px; }
  .step-top b { font-variant-numeric: tabular-nums; font-family: var(--font-mono); }
  .step-bar { height: 7px; border-radius: 4px; background: var(--panel-2); overflow: hidden; }
  .step-bar i { display: block; height: 100%; background: linear-gradient(90deg, var(--brand-dark), var(--brand)); border-radius: 4px; }
  .step-drop { font-size: 10.5px; color: var(--bad); margin-top: 3px; font-family: var(--font-mono); }

  /* Table Controls */
  .table-toolbar {
    display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 10px; flex-wrap: wrap;
  }
  .table-search-wrap { position: relative; flex: 1; min-width: 200px; }
  .table-search {
    width: 100%; padding: 7px 11px; font: inherit; font-size: 12.5px;
    border-radius: 8px; border: 1px solid var(--line); background: #080d18; color: var(--ink);
    transition: border-color .15s;
  }
  .table-search:focus { outline: none; border-color: var(--brand); }
  .table-actions { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .btn-sm {
    padding: 5px 9px; border-radius: 7px; border: 1px solid var(--line); background: var(--panel-2);
    color: var(--ink-2); font: inherit; font-size: 11.5px; font-weight: 600; cursor: pointer;
    display: inline-flex; align-items: center; gap: 5px; transition: all .12s; text-decoration: none;
    min-height: 30px;
  }
  .btn-sm:hover { color: var(--ink); background: var(--panel-hover); border-color: var(--line-bright); }
  .btn-sm.active { background: var(--brand-bg); color: var(--brand); border-color: rgba(56, 189, 248, 0.3); }

  .tbl-container { border: 1px solid var(--line); border-radius: 10px; overflow: hidden; background: var(--panel); }
  .tbl { max-height: 560px; overflow: auto; -webkit-overflow-scrolling: touch; }
  .tr {
    display: grid; gap: 10px; align-items: center;
    padding: 8px 12px; border-bottom: 1px solid var(--line-subtle); font-size: 12.5px;
    transition: background .08s; min-width: 560px;
  }
  .tr.th {
    color: var(--ink-3); font-size: 10.5px; text-transform: uppercase; letter-spacing: .7px;
    position: sticky; top: 0; background: var(--panel-2); z-index: 2; font-weight: 700;
    border-bottom: 1px solid var(--line);
  }
  .tr.th span { cursor: pointer; user-select: none; display: flex; align-items: center; gap: 4px; }
  .tr.th span:hover { color: var(--ink); }
  .tr.clickable { cursor: pointer; }
  .tr.clickable:hover { background: var(--panel-hover); }
  .tr span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tbl-foot {
    display: flex; justify-content: space-between; align-items: center; padding: 8px 12px;
    font-size: 11.5px; color: var(--ink-3); background: var(--panel-2); border-top: 1px solid var(--line);
  }

  /* Slide-Over Detail Inspector Drawer */
  .drawer-overlay {
    position: fixed; inset: 0; background: rgba(0, 0, 0, 0.65); z-index: 110;
    backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); opacity: 0; pointer-events: none; transition: opacity .2s;
  }
  .drawer-overlay.open { opacity: 1; pointer-events: auto; }
  .drawer {
    position: fixed; top: 0; right: 0; width: min(640px, 95vw); height: 100vh; height: 100dvh;
    background: var(--panel); border-left: 1px solid var(--line); z-index: 120;
    display: flex; flex-direction: column; transform: translateX(100%);
    transition: transform .25s cubic-bezier(0.16, 1, 0.3, 1); box-shadow: -8px 0 32px rgba(0,0,0,.6);
  }
  .drawer.open { transform: translateX(0); }
  .drawer-head {
    padding: 16px 20px; border-bottom: 1px solid var(--line); display: flex;
    justify-content: space-between; align-items: center; background: var(--panel-2);
  }
  .drawer-title-wrap { min-width: 0; flex: 1; }
  .drawer-title { font-size: 16px; font-weight: 700; margin: 0 0 2px; }
  .drawer-sub { font-size: 11.5px; color: var(--ink-3); font-family: var(--font-mono); }
  .drawer-close {
    background: none; border: 1px solid var(--line); color: var(--ink-2); cursor: pointer;
    font-size: 16px; border-radius: 8px; width: 36px; height: 36px; display: flex;
    align-items: center; justify-content: center; transition: all .12s; flex: none;
  }
  .drawer-close:hover { background: var(--panel-3); color: var(--ink); }
  .drawer-body { padding: 18px; overflow-y: auto; flex: 1; -webkit-overflow-scrolling: touch; }

  /* Journey Timeline in Drawer */
  .timeline { position: relative; padding-left: 20px; margin-top: 12px; }
  .timeline::before {
    content: ""; position: absolute; top: 8px; bottom: 8px; left: 6px; width: 2px;
    background: var(--line);
  }
  .timeline-step { position: relative; margin-bottom: 12px; }
  .timeline-dot {
    position: absolute; left: -20px; top: 4px; width: 14px; height: 14px;
    border-radius: 50%; background: var(--panel); border: 2px solid var(--brand);
  }
  .timeline-dot.screen { border-color: var(--brand); }
  .timeline-dot.act { border-color: var(--good); }
  .timeline-dot.err { border-color: var(--bad); }
  .timeline-dot.set { border-color: var(--purple); }
  .timeline-content {
    background: var(--panel-2); border: 1px solid var(--line); border-radius: 8px;
    padding: 9px 11px;
  }
  .timeline-head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 4px; }
  .timeline-name { font-weight: 650; font-size: 12.5px; }
  .timeline-time { font-size: 11px; color: var(--ink-3); font-family: var(--font-mono); }
  .timeline-detail { font-size: 11.5px; color: var(--ink-2); word-break: break-all; font-family: var(--font-mono); }

  /* Raw JSON & Code box */
  .code-box {
    background: #050810; border: 1px solid var(--line); border-radius: 8px;
    padding: 10px; font-family: var(--font-mono); font-size: 11.5px; color: #a5b4fc;
    overflow-x: auto; max-height: 380px; white-space: pre; -webkit-overflow-scrolling: touch;
  }

  /* Database table tabs */
  .db-tabs { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 8px; margin-bottom: 10px; border-bottom: 1px solid var(--line); -webkit-overflow-scrolling: touch; }
  .db-tab {
    padding: 5px 10px; border-radius: 7px; border: 1px solid var(--line); background: var(--panel-2);
    color: var(--ink-2); font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap;
    display: flex; align-items: center; gap: 5px; transition: all .12s; min-height: 30px;
  }
  .db-tab:hover { background: var(--panel-hover); color: var(--ink); }
  .db-tab.active { background: var(--brand-bg); color: var(--brand); border-color: rgba(56, 189, 248, 0.35); }

  /* SQL Studio Area */
  .sql-box {
    width: 100%; height: 100px; padding: 10px; font-family: var(--font-mono); font-size: 12.5px;
    background: #060a14; border: 1px solid var(--line); border-radius: 8px; color: #bae6fd;
    margin-bottom: 8px; resize: vertical;
  }
  .sql-box:focus { outline: none; border-color: var(--brand); }
  .sql-presets { display: flex; gap: 5px; flex-wrap: wrap; margin-bottom: 8px; }
  .preset-btn {
    padding: 4px 8px; border-radius: 6px; background: var(--panel-2); border: 1px solid var(--line);
    color: var(--ink-2); font-size: 11px; cursor: pointer; transition: all .12s; min-height: 26px;
  }
  .preset-btn:hover { background: var(--panel-hover); color: var(--ink); border-color: var(--line-bright); }

  /* API Probe box */
  .probe-box {
    background: #080d18; border: 1px solid var(--line); border-radius: 10px; padding: 14px; margin-bottom: 14px;
  }
  .probe-form { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 8px; }
  .probe-input {
    padding: 7px 11px; border-radius: 8px; border: 1px solid var(--line); background: #050810;
    color: var(--ink); font-size: 12.5px; font-family: var(--font-mono); min-width: 180px;
  }
  .probe-input:focus { outline: none; border-color: var(--brand); }

  /* Radar map container */
  .radar-map-wrap {
    height: 340px; width: 100%; border-radius: 10px; border: 1px solid var(--line);
    position: relative; overflow: hidden; background: #070c16;
  }

  /* Cohort Matrix */
  .cohort-grid { width: 100%; border-collapse: collapse; font-size: 11.5px; min-width: 320px; }
  .cohort-grid th { text-align: left; padding: 6px 8px; color: var(--ink-3); font-size: 10.5px; }
  .cohort-grid td { padding: 6px 8px; border-top: 1px solid var(--line-subtle); }
  .cohort-cell {
    padding: 2px 6px; border-radius: 4px; font-weight: 600; font-family: var(--font-mono);
    text-align: center; display: inline-block; min-width: 34px;
  }

  /* Toast Notification System */
  .toast-container {
    position: fixed; bottom: 24px; right: 24px; z-index: 300;
    display: flex; flex-direction: column; gap: 8px; pointer-events: none;
  }
  @media (max-width: 480px) {
    .toast-container { bottom: 16px; right: 14px; left: 14px; }
  }
  .toast {
    background: #0d1527; border: 1px solid var(--line-bright); color: var(--ink);
    padding: 10px 14px; border-radius: 9px; font-size: 12.5px; font-weight: 550;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6); display: flex; align-items: center; gap: 8px;
    pointer-events: auto; animation: toastIn .2s cubic-bezier(0.16, 1, 0.3, 1);
    backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
  }
  .toast.good { border-color: var(--good-line); color: #ecfdf5; background: rgba(6, 44, 30, 0.95); }
  .toast.warn { border-color: var(--warn-line); color: #fffbeb; background: rgba(53, 34, 4, 0.95); }
  .toast.bad { border-color: var(--bad-line); color: #fff1f2; background: rgba(56, 9, 20, 0.95); }
  .toast.out { opacity: 0; transform: translateY(8px); transition: all .2s ease; }
  @keyframes toastIn { 0% { opacity: 0; transform: translateY(12px); } 100% { opacity: 1; transform: translateY(0); } }

  /* Command Palette Modal */
  .cmd-overlay {
    position: fixed; inset: 0; background: rgba(3, 7, 18, 0.75);
    backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
    z-index: 250; opacity: 0; pointer-events: none; transition: opacity .15s ease;
  }
  .cmd-overlay.open { opacity: 1; pointer-events: auto; }
  .cmd-palette {
    position: fixed; top: 16%; left: 50%; transform: translateX(-50%) translateY(-10px) scale(0.98);
    width: min(560px, 92vw); background: #0c1322; border: 1px solid var(--line-bright);
    border-radius: 14px; box-shadow: 0 20px 60px rgba(0,0,0,0.7);
    z-index: 260; opacity: 0; pointer-events: none; transition: all .15s cubic-bezier(0.16, 1, 0.3, 1);
    display: flex; flex-direction: column; overflow: hidden;
  }
  .cmd-palette.open {
    opacity: 1; pointer-events: auto; transform: translateX(-50%) translateY(0) scale(1);
  }
  .cmd-input-wrap {
    display: flex; align-items: center; gap: 10px; padding: 14px 16px;
    border-bottom: 1px solid var(--line); background: #090e1a;
  }
  .cmd-input-wrap svg { color: var(--ink-3); flex: none; }
  .cmd-input {
    flex: 1; background: transparent; border: 0; outline: none; font-size: 14.5px;
    color: var(--ink); font-family: inherit;
  }
  .cmd-esc {
    font-size: 10px; font-family: var(--font-mono); color: var(--ink-3);
    background: var(--panel-2); border: 1px solid var(--line); padding: 2px 6px; border-radius: 4px;
  }
  .cmd-list {
    max-height: 380px; overflow-y: auto; padding: 8px; display: flex; flex-direction: column; gap: 2px;
  }
  .cmd-item {
    display: flex; align-items: center; justify-content: space-between; padding: 9px 12px;
    border-radius: 8px; cursor: pointer; color: var(--ink-2); transition: all .1s ease;
    font-size: 13px; user-select: none;
  }
  .cmd-item:hover, .cmd-item.selected {
    background: #142038; color: var(--ink);
  }
  .cmd-item-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .cmd-item-icon { font-size: 16px; width: 22px; display: flex; align-items: center; justify-content: center; }
  .cmd-item-title { font-weight: 600; }
  .cmd-item-sub { font-size: 11px; color: var(--ink-3); margin-left: 6px; }
  .cmd-badge {
    font-size: 10.5px; font-family: var(--font-mono); color: var(--ink-3);
    background: var(--panel-2); border: 1px solid var(--line); padding: 2px 6px; border-radius: 4px;
  }

  /* Tactile Interactive Micro-interactions */
  .btn-sm:active, .preset-btn:active, .db-tab:active, .range button:active {
    transform: scale(0.96);
  }
  .table-search:focus, .probe-input:focus, .sql-box:focus {
    box-shadow: 0 0 0 3px rgba(56, 189, 248, 0.15);
  }
  /* Leaflet Scoped Overrides & Z-Index Containment */
  .leaflet-container {
    background: #080d18 !important;
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
    z-index: 1 !important;
  }
  .leaflet-pane { z-index: 2 !important; }
  .leaflet-tile-pane { z-index: 2 !important; }
  .leaflet-overlay-pane { z-index: 3 !important; }
  .leaflet-shadow-pane { z-index: 4 !important; }
  .leaflet-marker-pane { z-index: 5 !important; }
  .leaflet-tooltip-pane { z-index: 6 !important; }
  .leaflet-popup-pane { z-index: 7 !important; }
  .leaflet-top, .leaflet-bottom { z-index: 8 !important; }
  .leaflet-control { z-index: 8 !important; }
  .admin-map-tooltip, .leaflet-tooltip {
    background: #0b1120 !important; color: #f8fafc !important;
    border: 1px solid #2b446e !important; border-radius: 8px !important;
    padding: 5px 9px !important; font-size: 11.5px !important;
    box-shadow: 0 6px 18px rgba(0,0,0,0.5) !important;
  }
  .leaflet-tooltip-top:before { border-top-color: #2b446e !important; }
  .leaflet-tooltip-bottom:before { border-bottom-color: #2b446e !important; }
  .leaflet-bar {
    border: 1px solid var(--line-bright) !important;
    box-shadow: 0 4px 12px rgba(0,0,0,0.4) !important;
    border-radius: 8px !important; overflow: hidden;
  }
  .leaflet-bar a {
    background-color: #131f3b !important; border-bottom: 1px solid #1a2942 !important; color: #f8fafc !important;
  }
  .leaflet-bar a:hover { background-color: #18284c !important; color: var(--brand) !important; }

  /* Responsive Rules: Tablet & Mobile down to 360px */
  @media (max-width: 900px) {
    .app { flex-direction: column; }
    .side {
      position: fixed; top: 0; left: 0; bottom: 0; width: min(300px, 85vw); height: 100vh; height: 100dvh;
      z-index: 100 !important; background: #0b1120 !important; border-right: 1px solid var(--line);
      transform: translateX(-100%); box-shadow: 0 0 40px rgba(0, 0, 0, 0.7);
    }
    .side.open { transform: translateX(0); }
    .side-backdrop { display: block; }
    .mobile-menu-btn { display: flex; }
    .mobile-menu-close { display: flex; }
  }

  @media (max-width: 640px) {
    .top-bar { padding: 10px 14px; gap: 8px; }
    .top-title { font-size: 15px; }
    .live-pill { padding: 4px 8px; font-size: 11px; }
    .content { padding: 12px; }
    .grid { grid-template-columns: 1fr; gap: 10px; margin-bottom: 10px; }
    .grid.kpis { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; gap: 8px !important; }
    .grid.kpis > .card { padding: 10px 12px !important; border-radius: 10px !important; }
    .grid.kpis > .card h2 { font-size: 10.5px !important; margin-bottom: 4px !important; }
    .grid.kpis > .card .big { font-size: 20px !important; letter-spacing: -.5px !important; margin-bottom: 2px !important; }
    .grid.kpis > .card .kpi-sub { font-size: 10px !important; line-height: 1.25 !important; }
    
    .card { padding: 12px 14px; border-radius: 10px; }
    .radar-map-wrap { height: 280px; }

    .top-stamp { display: none; }
    .top-range-row { width: 100%; }
    .range { width: 100%; justify-content: space-between; }
    .range button { flex: 1; padding: 5px 3px; font-size: 11px; text-align: center; }

    .hours { gap: 1px; height: 75px; }
    .hours i { border-radius: 1.5px 1.5px 0 0; min-height: 2px; }
    .hours-axis { font-size: 9px; }

    .drawer { width: 100vw; max-width: 100vw; }
    .drawer-head { padding: 12px 14px; }
    .drawer-body { padding: 14px 12px; }

    .table-toolbar { flex-direction: column; align-items: stretch; gap: 8px; }
    .table-search-wrap { min-width: 100%; }
    .table-actions { width: 100%; justify-content: space-between; }
    .table-actions .btn-sm { flex: 1; justify-content: center; }

    .probe-form { flex-direction: column; align-items: stretch; gap: 8px; }
    .probe-form .probe-input { width: 100%; min-width: 0; box-sizing: border-box; }
    .probe-form button { width: 100%; }

    .gps-search-row { flex-direction: column; align-items: stretch; }
    .gps-search-input { width: 100%; box-sizing: border-box; }
    .gps-search-btn { width: 100%; }
  }
`;

const LOGIN_CSS = `
  body { display: grid; place-items: center; min-height: 100vh; padding: 16px; background: #060911; }
  .login-card {
    width: min(380px, 100%); background: #0b1120; border: 1px solid #1a2942;
    border-radius: 14px; padding: 24px 20px; box-shadow: 0 12px 36px rgba(0,0,0,0.5);
  }
  .login-head { display: flex; align-items: center; gap: 10px; margin-bottom: 18px; }
  .login-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--good); box-shadow: 0 0 0 3px var(--good-bg); }
  h1 { font-size: 19px; margin: 0; font-weight: 700; letter-spacing: -.4px; }
  .muted { color: var(--ink-3); font-size: 12.5px; }
  input {
    width: 100%; font: inherit; padding: 11px 13px; margin: 14px 0 10px;
    border-radius: 9px; border: 1px solid var(--line); background: #080d18; color: var(--ink); font-size: 14px;
  }
  input:focus { outline: none; border-color: var(--brand); }
  button {
    width: 100%; padding: 11px; background: var(--brand); border: 0; border-radius: 9px;
    color: #070b12; font-weight: 700; cursor: pointer; font-size: 14px; transition: opacity .15s; min-height: 44px;
  }
  button:hover { opacity: .9; }
  .err { color: var(--bad); font-size: 12.5px; min-height: 18px; margin-bottom: 10px; }
`;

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
<script src="/vendor/leaflet.js"></script>
<style nonce="${nonce}">${SHELL_CSS}</style></head><body>
<div class="app">
  <aside class="side" id="side-nav">
    <div class="brand-wrap">
      <div class="brand">
        <span class="brand-dot"></span>
        <span>ST Tracker</span>
      </div>
      <div style="display:flex;align-items:center;gap:6px">
        <span class="brand-tag" id="side-ver">v${PKG.version}</span>
        <button class="mobile-menu-close" id="mobile-menu-close" aria-label="Close menu">✕</button>
      </div>
    </div>
    <nav id="nav">
      <button data-view="overview" class="on">
        <span class="nav-left"><span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg></span> Overview</span>
      </button>
      <button data-view="health">
        <span class="nav-left"><span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 3 14h7l-1 8 11-14h-7z"/></svg></span> Telemetry &amp; Radar</span>
        <span class="nav-count" id="cnt-watching">0</span>
      </button>
      <button data-view="apilogs">
        <span class="nav-left"><span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18z"/></svg></span> API Traffic &amp; Probe</span>
        <span class="nav-count" id="cnt-apilogs">0</span>
      </button>
      <button data-view="people">
        <span class="nav-left"><span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17.5" cy="9" r="2.6"/><path d="M15.5 13.2a5.2 5.2 0 0 1 6 4.8"/></svg></span> Audience &amp; Riders</span>
      </button>
      <button data-view="sessions">
        <span class="nav-left"><span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m15 9-5 2-2 5 5-2z"/></svg></span> Journeys &amp; Sessions</span>
        <span class="nav-count" id="cnt-sessions">0</span>
      </button>
      <button data-view="buses">
        <span class="nav-left"><span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="12" rx="2.5"/><path d="M4 12h16"/><circle cx="8" cy="19" r="1.6"/><circle cx="16" cy="19" r="1.6"/></svg></span> Buses &amp; Timetables</span>
      </button>
      <button data-view="community">
        <span class="nav-left"><span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H8l-4 4z"/></svg></span> Reports &amp; Alerts</span>
        <span class="nav-count" id="cnt-community">0</span>
      </button>
      <button data-view="stations">
        <span class="nav-left"><span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21.5s7-6.2 7-11.7a7 7 0 1 0-14 0c0 5.5 7 11.7 7 11.7z"/><circle cx="12" cy="9.7" r="2.4"/></svg></span> Stations &amp; Gazetteer</span>
        <span class="nav-count" id="cnt-stations">0</span>
      </button>
      <button data-view="userflows">
        <span class="nav-left"><span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17h4l6-11h8"/><path d="m17 3 4 3-4 3"/><path d="M3 7h4l2.5 4.5"/><path d="M13.5 14 15 17h6"/><path d="m17 21 4-4-4-3"/></svg></span> User Flows &amp; Drops</span>
      </button>
      <button data-view="riderdemand">
        <span class="nav-left"><span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6.5 9 4l6 2.5 6-2.5v15L15 21.5 9 19l-6 2.5z"/><path d="M9 4v15"/><path d="M15 6.5v15"/></svg></span> Rider Locations &amp; Heatmap</span>
      </button>
      <button data-view="gpstracks">
        <span class="nav-left"><span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8.5" y="8.5" width="7" height="7" rx="1.2" transform="rotate(45 12 12)"/><path d="m4.5 4.5 3 3"/><path d="m16.5 16.5 3 3"/><path d="m19.5 4.5-3 3"/><path d="m7.5 16.5-3 3"/></svg></span> Bus GPS Tracks Archive</span>
      </button>
      <button data-view="searchintel">
        <span class="nav-left"><span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.6-4.6"/></svg></span> Search Intel &amp; Crashes</span>
      </button>
      <button data-view="sqlstudio">
        <span class="nav-left"><span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m8 9-4 3.5L8 16"/><path d="m16 9 4 3.5L16 16"/><path d="m13.5 6-3 12"/></svg></span> SQL Query Studio</span>
      </button>
      <button data-view="rawdata">
        <span class="nav-left"><span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5.5" rx="8" ry="2.7"/><path d="M4 5.5v13c0 1.5 3.6 2.7 8 2.7s8-1.2 8-2.7v-13"/><path d="M4 12c0 1.5 3.6 2.7 8 2.7s8-1.2 8-2.7"/></svg></span> All Data Explorer</span>
      </button>
    </nav>
    <div class="side-foot">
      <div class="sys-mini">
        <span id="side-mem">0 MB RAM</span>
        <span id="side-db">0 MB DB</span>
        <span id="side-up">0h up</span>
      </div>
      <div style="display:flex;gap:6px;margin:8px 0">
        <a href="/" target="_blank" class="btn-sm" style="flex:1;text-align:center;text-decoration:none;justify-content:center;font-size:11.5px;padding:5px 6px">🌐 Live App ↗</a>
        <a href="https://gsrtc.in" target="_blank" class="btn-sm" style="flex:1;text-align:center;text-decoration:none;justify-content:center;font-size:11.5px;padding:5px 6px">🏛️ GSRTC ↗</a>
      </div>
      <button id="out" class="signout">Sign Out</button>
    </div>
  </aside>
  <div class="side-backdrop" id="side-backdrop"></div>

  <main class="main">
    <header class="top-bar">
      <div class="top-bar-row">
        <div class="top-left-group">
          <button class="mobile-menu-btn" id="mobile-menu-btn" aria-label="Open Navigation Menu">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg>
          </button>
          <h1 class="top-title" id="title">Overview</h1>
          <span class="top-stamp" id="stamp">Loading telemetry…</span>
        </div>
        <div class="top-actions">
          <button class="quick-cmd-btn" id="btn-cmd-palette" title="Quick Jump & Search (⌘K or /)">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <span>Jump</span>
            <span class="cmd-key">⌘K</span>
          </button>
          <a class="quick-cmd-btn" href="/" target="_blank" title="Open Live Rider App in new tab" style="text-decoration:none">
            <span class="live-dot" style="background:var(--brand)"></span>
            <span>Live App</span>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
          </a>
          <div class="live-pill active" id="live-toggle" title="Click to pause/resume 20s auto-refresh">
            <span class="live-dot"></span>
            <span id="live-text">LIVE (20s)</span>
          </div>
          <button class="refresh-btn" id="btn-refresh" title="Instant Refresh">↻</button>
        </div>
      </div>
      <div class="top-range-row">
        <div class="range" id="range">
          <button data-days="1" class="on">Today</button>
          <button data-days="7">7d</button>
          <button data-days="14">14d</button>
          <button data-days="30">30d</button>
          <button data-days="90">90d</button>
          <button data-days="0" style="font-weight:750">ALL</button>
        </div>
      </div>
    </header>

    <div class="content">
      <div id="view"></div>
    </div>
  </main>
</div>

<!-- Slide-Over Detail Inspector Drawer -->
<div class="drawer-overlay" id="drawer-overlay"></div>
<div class="drawer" id="drawer">
  <div class="drawer-head">
    <div class="drawer-title-wrap">
      <h2 class="drawer-title" id="d-title">Inspector</h2>
      <div class="drawer-sub" id="d-sub">Entity details</div>
    </div>
    <button class="drawer-close" id="d-close">✕</button>
  </div>
  <div class="drawer-body" id="d-body"></div>
</div>

<!-- Command Palette Jump Modal -->
<div class="cmd-overlay" id="cmd-overlay"></div>
<div class="cmd-palette" id="cmd-palette">
  <div class="cmd-input-wrap">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
    <input id="cmd-input" placeholder="Jump to view, search vehicle plate (e.g. 7837), or station…" autocomplete="off">
    <span class="cmd-esc">ESC</span>
  </div>
  <div class="cmd-list" id="cmd-list"></div>
</div>

<!-- Floating Toast Notification System -->
<div class="toast-container" id="toast-container"></div>

<script nonce="${nonce}">
function showAdminToast(msg, type = 'good') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  const icon = type === 'good'
    ? '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m4 12.5 5.5 5.5L20 6.5"/></svg>'
    : (type === 'bad'
      ? '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2 20h20z"/><path d="M12 9.5v4.2"/><circle cx="12" cy="17" r=".2" fill="currentColor"/></svg>'
      : '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.5" r=".2" fill="currentColor"/></svg>');
  t.innerHTML = '<span>' + icon + '</span><span>' + esc(msg) + '</span>';
  container.appendChild(t);
  setTimeout(() => {
    t.classList.add('out');
    setTimeout(() => t.remove(), 220);
  }, 2600);
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Plate buttons carry their value in a data attribute and are handled by one delegated
 * listener — deliberately, rather than by interpolating into onclick="inspectPlate('…')".
 *
 * That inline form was wrong and the live database proves it: an act:track row holds the detail
 * 0712 followed by a backslash — a rider's stray keystroke — which rendered as
 * onclick="inspectPlate('0712\')". The backslash escapes the closing quote, the string never
 * terminates, and that row's button is dead. A single quote would have been worse than dead.
 *
 * esc() is not a fix there, because a value inside an inline handler is parsed twice: the
 * browser HTML-decodes the attribute, *then* the JS engine parses what comes out, so it needs
 * JS-escaping under HTML-escaping. Getting that right here is harder still — this whole script
 * is a template literal, so every backslash written below is halved before it ever reaches a
 * browser, and the obvious spelling produces the invalid regex /\/g and takes the entire
 * dashboard down with a blank body. A data attribute is read as text and parsed once, so esc()
 * is exactly and only what it needs.
 */
function plateAttrs(plate) {
  return ' class="js-plate" style="cursor:pointer" data-plate="' + esc(plate) + '"';
}

// Leaflet's SVG renderer sets stroke/fill as presentation attributes, not "style" — resolving
// the value ourselves (same pattern the main app's applyAppearance() uses for theme-color) is
// more certain than trusting var() to resolve inside one, and keeps map marker colors from
// silently drifting out of sync with the palette declared in :root.
function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

const OCCUPANCY = { 1: 'Many seats', 2: 'Some seats', 3: 'Standing', 4: 'Crowded', 5: 'Cannot board' };
const PREFIXES = ['screen:', 'act:', 'onboard:', 'set:', 'app:', 'entry:', 'err:', 'miss:', 'perf:', 'net:', 'dwell:'];

const HASH_ALIASES = {
  overview: 'overview',
  realtime: 'health',
  health: 'health',
  traffic: 'apilogs',
  apilogs: 'apilogs',
  people: 'people',
  devices: 'people',
  sessions: 'sessions',
  buses: 'buses',
  corridor: 'buses',
  community: 'community',
  alerts: 'community',
  stations: 'stations',
  userflows: 'userflows',
  riderdemand: 'riderdemand',
  userlocations: 'riderdemand',
  gpstracks: 'gpstracks',
  searchintel: 'searchintel',
  sqlstudio: 'sqlstudio',
  sql: 'sqlstudio',
  rawdata: 'rawdata',
  telemetry: 'rawdata',
  probes: 'apilogs',
  settings: 'health',
};

function getActiveViewKey() {
  const h = (location.hash || '').replace(/^#/, '').toLowerCase().trim();
  return HASH_ALIASES[h] || (HASH_ALIASES[view] || view || 'overview');
}

let days = 1;
let view = (location.hash || '').replace(/^#/, '').toLowerCase().trim() || 'overview';
let autoRefresh = true;
let refreshTimer = null;
let lastData = null;
let activeRawTable = 'api_logs';
let rawPage = 1;
let rawLimit = 50;
let rawSearch = '';
let rawSort = '';
let rawOrder = 'DESC';

function pretty(name) {
  for (const p of PREFIXES) if (name.indexOf(p) === 0) return name.slice(p.length).replace(/-/g, ' ');
  return String(name || '').replace(/-/g, ' ');
}

const card = (title, inner) => '<div class="card"><div class="card-head"><h2>' + esc(title) + '</h2></div>' + inner + '</div>';
const kv = (k, v) => '<div class="kv"><span>' + esc(k) + '</span><b>' + esc(v) + '</b></div>';
const grid = (cards) => '<div class="grid">' + cards.filter(Boolean).join('') + '</div>';
const wide = (c) => '<div class="grid one">' + c + '</div>';
const big = (v, sub) => '<div class="big">' + esc(v) + '</div><div class="kpi-sub">' + esc(sub) + '</div>';
const clockRows = (rows) => (rows || []).map((r) => ({ key: String(r.hour).padStart(2, '0'), n: r.n }));

function bars(rows, label = (r) => r.key) {
  if (!rows || !rows.length) return '<div class="empty">No records in this period.</div>';
  const max = Math.max(...rows.map((r) => r.n), 1);
  return rows.map((r) => {
    const lbl = String(label(r)).trim();
    const isBus = /^[A-Z]{2}[-\s]?[0-9]{1,2}[-\s]?[A-Z]{1,3}[-\s]?[0-9]{1,4}$/i.test(lbl) || /^[0-9]{4}$/.test(lbl);
    const clickAttr = isBus
      ? plateAttrs(lbl)
      : ' class="row js-station" style="cursor:pointer" data-station="' + esc(lbl) + '"';
    return '<div' + (isBus ? ' class="row"' + clickAttr : clickAttr) + ' title="' + esc(lbl + ' (' + r.n + ')') + '"><span class="name">' + esc(lbl) + '</span>'
      + '<div class="bar-bg"><div class="bar" style="width:' + Math.round((r.n / max) * 100) + '%"></div></div>'
      + '<span class="n">' + r.n + '</span></div>';
  }).join('');
}

function hours(rows) {
  if (!rows || !rows.length) return '<div class="empty">No activity recorded.</div>';
  const byHour = Object.fromEntries(rows.map((r) => [String(r.key).padStart(2, '0'), r.n]));
  const max = Math.max(...rows.map((r) => r.n), 1);
  const peak = rows.reduce((a, b) => (b.n > a.n ? b : a), rows[0]);
  const total = rows.reduce((a, b) => a + b.n, 0);

  let out = '<div class="chart-head"><span>' + total + ' total events</span><b>Peak at '
    + esc(String(peak.key).padStart(2, '0')) + ':00 IST</b></div><div class="hours">';
  for (let h = 0; h < 24; h += 1) {
    const key = String(h).padStart(2, '0');
    const n = byHour[key] || 0;
    const isPeak = n === max && n > 0;
    const isBusy = n > max * 0.4;
    const cls = isPeak ? ' class="peak"' : (isBusy ? ' class="busy"' : '');
    out += '<i' + cls + ' style="height:' + Math.max(4, Math.round((n / max) * 95)) + 'px" title="'
      + esc(key + ':00 IST — ' + n + ' events') + '"></i>';
  }
  out += '</div><div class="hours-axis"><span>00:00</span><span>06:00 (Rush)</span><span>12:00</span>'
    + '<span>18:00 (Rush)</span><span>23:00</span></div>';
  return out;
}

function line(rows, pick, label, variant = 0) {
  const vals = (rows || []).map(pick);
  const max = Math.max(...vals, 1);
  const total = vals.reduce((a, b) => a + b, 0);

  if (vals.length < 2) {
    return '<div class="chart-head"><span>' + esc(label) + '</span><b>' + (vals[0] || 0) + '</b></div>'
      + '<div class="empty">Needs at least two days of data for trend polyline.</div>';
  }

  const w = 360; const h = 110; const pad = 6;
  const x = (i) => (i / (vals.length - 1)) * w;
  const y = (v) => h - pad - (v / max) * (h - pad * 2);
  const pts = vals.map((v, i) => x(i) + ',' + y(v)).join(' ');
  const gridLines = [0, 0.5, 1].map((q) =>
    '<line class="grid-line" x1="0" y1="' + y(max * q) + '" x2="' + w + '" y2="' + y(max * q) + '"/>').join('');
  // Two calls stack in the same card (Overview's "Daily Growth & Traffic Trends"): the CSS
  // already carries a second variant (.area-2/.line-2/.dot-2, purple) for exactly this, but this
  // function used to always render the first — both charts landed on id="g1"/class="area", so
  // the two areas were not just visually identical but the same SVG id twice in one document.
  const dotClass = variant ? 'dot dot-2' : 'dot';
  const dots = vals.map((v, i) =>
    '<circle class="' + dotClass + '" cx="' + x(i) + '" cy="' + y(v) + '" r="3.5" data-val="' + v + '" data-day="' + (rows[i]?.day || '') + '"><title>' + esc(rows[i]?.day || '') + ': ' + v + ' ' + esc(label) + '</title></circle>').join('');

  const gid = variant ? 'g2' : 'g1';
  const color = cssVar(variant ? '--purple' : '--brand');
  return '<div class="chart-wrap">'
    + '<div class="chart-head"><span>' + esc(label) + ' · ' + total + ' total</span><b>Peak: ' + max + '</b></div>'
    + '<svg class="chart" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">'
    + '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1">'
    + '<stop offset="0%" stop-color="' + color + '" stop-opacity=".36"/>'
    + '<stop offset="100%" stop-color="' + color + '" stop-opacity="0"/></linearGradient></defs>'
    + gridLines
    + '<polygon class="' + (variant ? 'area-2' : 'area') + '" points="0,' + h + ' ' + pts + ' ' + w + ',' + h + '"/>'
    + '<polyline class="' + (variant ? 'line-2' : 'line') + '" points="' + pts + '"/>' + dots
    + '</svg>'
    + '<div class="chart-axis"><span>' + esc(rows[0]?.day || '') + '</span><span>' + esc(rows[rows.length - 1]?.day || '') + '</span></div></div>';
}

function funnel(steps) {
  if (!steps || !steps.length) return '<div class="empty">No funnel data available.</div>';
  const top = steps[0].devices || 1;
  return steps.map((s, i) => {
    const pct = Math.round((s.devices / top) * 100);
    const prev = i ? steps[i - 1].devices : s.devices;
    const drop = prev && i ? prev - s.devices : 0;
    return '<div class="step"><div class="step-top"><span>' + esc(s.label) + '</span>'
      + '<b>' + s.devices + ' <span style="color:var(--ink-3);font-size:11px">(' + pct + '%)</span></b></div>'
      + '<div class="step-bar"><i style="width:' + pct + '%"></i></div>'
      + (drop > 0 ? '<div class="step-drop">▼ ' + drop + ' dropoff here (' + Math.round((drop / prev) * 100) + '%)</div>' : '')
      + '</div>';
  }).join('');
}

function journeys(rows) {
  if (!rows || !rows.length) return '<div class="empty">No recent journeys recorded.</div>';
  return rows.map((s) => {
    const when = new Date(s.last_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const path = (s.path || []).map((e) =>
      '<span class="badge neutral">' + esc(pretty(e.name)) + (e.detail ? ' ' + esc(e.detail) : '') + '</span>')
      .join('<span style="color:var(--ink-3)">›</span>');
    const safeId = String(s.id).replace(/[^a-zA-Z0-9_-]/g, '');
    return '<div class="row clickable" onclick="inspectSession(\\'' + safeId + '\\')" style="padding:10px 0;align-items:flex-start">'
      + '<div style="display:flex;flex-direction:column;gap:6px;width:100%">'
      + '<div style="display:flex;justify-content:space-between;align-items:center">'
      + '<div style="display:flex;gap:8px;align-items:center">'
      + '<span class="badge brand">' + esc(s.device) + '</span>'
      + '<span style="font-size:12px;color:var(--ink-2)">' + esc(when) + ' · ' + s.durationSec + 's</span>'
      + (s.standalone ? '<span class="badge good">Installed PWA</span>' : '<span class="badge neutral">' + esc(s.platform || 'Web') + '</span>')
      + '</div>'
      + '<span class="btn-sm" style="padding:2px 8px;font-size:11px">Inspect Journey ›</span>'
      + '</div>'
      + '<div style="display:flex;flex-wrap:wrap;gap:5px;align-items:center">' + (path || '<span class="muted">No events</span>') + '</div>'
      + '</div></div>';
  }).join('');
}

function table(headers, rows, id, options = {}) {
  if (!rows.length) return '<div class="empty">No records found.</div>';
  const cols = headers.length;
  const colTemplate = options.colTemplate || 'repeat(' + cols + ', 1fr)';
  const csvData = headers.join(',') + '\\n' + rows.map((r) => r.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\\n');

  return '<div class="table-toolbar">'
    + '<div class="table-search-wrap">'
    + '<input class="table-search" data-filter="' + id + '" placeholder="Filter table records…">'
    + '</div>'
    + '<div class="table-actions">'
    + '<button class="btn-sm" onclick="copyCsv(' + esc(JSON.stringify(id)) + ')">Copy JSON</button>'
    + '<button class="btn-sm" onclick="downloadCsv(' + esc(JSON.stringify(id)) + ')">Export CSV</button>'
    + '</div></div>'
    + '<div class="tbl-container">'
    + '<div class="tbl" id="t-' + id + '" data-csv="' + esc(csvData) + '">'
    + '<div class="tr th" style="grid-template-columns:' + colTemplate + '">'
    + headers.map((h, i) => '<span data-sort="' + i + '">' + esc(h) + ' ⇕</span>').join('')
    + '</div>'
    + rows.map((r, idx) => {
      const clickAttr = options.rowClick ? ' onclick="' + options.rowClick(r, idx) + '"' : '';
      return '<div class="tr' + (options.rowClick ? ' clickable' : '') + '" style="grid-template-columns:' + colTemplate + '" '
        + 'data-k="' + esc(r.join(' ').toLowerCase().replace(/<[^>]+>/g, '')) + '"' + clickAttr + '>'
        + r.map((c) => '<span>' + (typeof c === 'string' && (c.startsWith('<') || c.includes('<span') || c.includes('<b') || c.includes('<pre') || c.includes('<a') || c.includes('<div')) ? c : esc(c)) + '</span>').join('') + '</div>';
    }).join('')
    + '</div>'
    + '<div class="tbl-foot">'
    + '<span id="count-' + id + '">Showing ' + rows.length + ' records</span>'
    + '<span>Click any column header to sort</span>'
    + '</div></div>';
}

function copyCsv(id) {
  const tbl = document.getElementById('t-' + id);
  if (!tbl) return;
  const rows = [...tbl.querySelectorAll('.tr:not(.th)')].filter((r) => r.style.display !== 'none');
  const headers = [...tbl.querySelectorAll('.tr.th span')].map((s) => s.textContent.replace(' ⇕', '').replace(' ▲', '').replace(' ▼', '').trim());
  const data = rows.map((r) => {
    const obj = {};
    [...r.children].forEach((c, i) => { obj[headers[i] || ('col' + i)] = c.textContent.trim(); });
    return obj;
  });
  navigator.clipboard.writeText(JSON.stringify(data, null, 2));
  showAdminToast('Copied ' + data.length + ' records to clipboard (JSON)', 'good');
}

function downloadCsv(id) {
  const tbl = document.getElementById('t-' + id);
  if (!tbl || !tbl.dataset.csv) return;
  const blob = new Blob([tbl.dataset.csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = id + '-' + new Date().toISOString().slice(0, 10) + '.csv';
  a.click();
  showAdminToast('Exported ' + id + '.csv', 'good');
}

function openDrawer(title, sub, bodyHtml) {
  document.getElementById('d-title').textContent = title;
  document.getElementById('d-sub').textContent = sub;
  document.getElementById('d-body').innerHTML = bodyHtml;
  document.getElementById('drawer').classList.add('open');
  document.getElementById('drawer-overlay').classList.add('open');
}

function closeDrawer() {
  document.getElementById('drawer').classList.remove('open');
  document.getElementById('drawer-overlay').classList.remove('open');
}

document.getElementById('d-close').addEventListener('click', closeDrawer);
document.getElementById('drawer-overlay').addEventListener('click', closeDrawer);
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });

async function inspectSession(sessionId) {
  if (!sessionId) return;
  const safeId = String(sessionId).replace(/[^a-zA-Z0-9_-]/g, '');
  openDrawer('Session ' + safeId.slice(0, 8), 'Loading journey details…', '<div class="empty">Loading journey telemetry from database…</div>');

  let s = null;
  if (lastData && lastData.people) {
    const p = lastData.people;
    s = (p.sessionList || []).find((x) => x.id === safeId) || (p.recent || []).find((x) => x.id === safeId);
  }

  // If not found in memory, query sessions table from SQLite
  if (!s) {
    try {
      const sRes = await fetch('/admin/sql', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: "SELECT * FROM sessions WHERE id = '" + safeId + "' LIMIT 1" }),
      });
      const sData = await sRes.json();
      if (sData.success && sData.rows && sData.rows.length) {
        s = sData.rows[0];
      }
    } catch {}
  }

  // Query all chronological events from events table in SQLite
  let events = [];
  try {
    const evRes = await fetch('/admin/sql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: "SELECT name, detail, at, datetime(at/1000, 'unixepoch', '+5 hours', '+30 minutes') AS ist_time FROM events WHERE session = '" + safeId + "' ORDER BY at ASC LIMIT 200",
      }),
    });
    const evData = await evRes.json();
    if (evData.success && evData.rows) {
      events = evData.rows;
    }
  } catch {}

  // Fallback to in-memory path if SQL events was empty
  if (!events.length && s?.path) {
    events = s.path;
  }

  const startedAt = s?.started_at || (events[0]?.at) || Date.now();
  const lastAt = s?.last_at || (events[events.length - 1]?.at) || startedAt;
  const durationSec = Math.max(0, Math.round((lastAt - startedAt) / 1000));
  const deviceId = s?.device || (events[0]?.device) || 'Unknown Device';
  const platform = s?.platform || 'Web';

  let html = '<div class="card" style="margin-bottom:14px">'
    + kv('Session ID', safeId)
    + kv('Device ID', deviceId)
    + kv('Platform', platform + (s?.standalone ? ' (Installed PWA)' : ''))
    + (s?.city ? kv('User City', s.city) : '')
    + (s?.first_search ? kv('First Search', s.first_search) : '')
    + kv('Started IST', new Date(startedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))
    + kv('Session Duration', durationSec + 's')
    + kv('Total Journey Actions', events.length || (s?.events || 0))
    + '</div>';

  if (events.length) {
    html += '<h3 style="font-size:13px;text-transform:uppercase;color:var(--ink-3);margin:16px 0 8px">Chronological Journey Timeline (' + events.length + ' hops)</h3>'
      + '<div class="timeline">';
    events.forEach((e) => {
      const offsetSec = Math.round(((e.at || startedAt) - startedAt) / 1000);
      const cat = e.name.split(':')[0] || 'act';
      html += '<div class="timeline-step">'
        + '<div class="timeline-dot ' + esc(cat) + '"></div>'
        + '<div class="timeline-content">'
        + '<div class="timeline-head">'
        + '<span class="timeline-name">' + esc(pretty(e.name)) + '</span>'
        + '<span class="timeline-time">+' + Math.max(0, offsetSec) + 's (' + esc(e.ist_time || '') + ')</span>'
        + '</div>'
        + (e.detail ? '<div class="timeline-detail">' + esc(e.detail) + '</div>' : '')
        + '</div></div>';
    });
    html += '</div>';
  } else {
    html += '<div class="empty">No deep event hops recorded for this session.</div>';
  }

  html += '<div style="margin-top:16px"><button class="btn-sm" onclick="navigator.clipboard.writeText(' + esc(JSON.stringify(JSON.stringify({ session: s, events }, null, 2))) + ');showAdminToast(\\'Copied journey &amp; events JSON\\', \\'good\\')">Copy Full Journey JSON</button></div>';

  openDrawer('Session ' + safeId.slice(0, 8), deviceId + ' · ' + platform, html);
}

function inspectPlate(plate) {
  if (!lastData) return;
  const cleanPlate = String(plate || '').toUpperCase().trim();
  const p = lastData.people || {};
  const history = (p.busHistory || []).find((b) => b.plate === cleanPlate);
  const active = (lastData.buses?.activeWatched || []).find((w) => w.plate === cleanPlate);

  let html = '<div class="card" style="margin-bottom:14px">'
    + '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">'
    + '  <span class="badge brand" style="font-size:14px;padding:4px 10px">' + esc(cleanPlate) + '</span>'
    + '  <span class="badge ' + (active ? 'good' : 'neutral') + '">' + (active ? '● LIVE WATCHED' : 'IDLE') + '</span>'
    + '</div>'
    + kv('Bus Registration Plate', cleanPlate)
    + kv('Total Lookups in Range', history?.lookups || '—')
    + kv('Unique Devices', history?.devices || '—')
    + kv('Distinct Sessions', history?.sessions || '—')
    + (active ? kv('Next Scheduled Stop', active.nextLocation || 'N/A') : '')
    + (active ? kv('Current Speed', active.speed + ' km/h') : '')
    + (active && active.lat ? kv('GPS Coordinates', active.lat + ', ' + active.lng) : '')
    + '</div>'
    + '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">'
    + '  <a class="btn-sm active" href="/?plate=' + encodeURIComponent(cleanPlate) + '" target="_blank" style="text-decoration:none">🌐 Track on Rider App ↗</a>'
    + '  <button class="btn-sm" onclick="closeDrawer();location.hash=\\'gpstracks\\';setTimeout(()=>{const inp=document.getElementById(\\'gps-plate-input\\');if(inp){inp.value=\\'' + esc(cleanPlate) + '\\';loadGpsTrail(\\'' + esc(cleanPlate) + '\\');}},150)">🛰️ Load GPS Trail</button>'
    + '  <button class="btn-sm" onclick="closeDrawer();location.hash=\\'apilogs\\';setTimeout(()=>{const inp=document.getElementById(\\'probe-plate\\');if(inp){inp.value=\\'' + esc(cleanPlate) + '\\';runProbe();}},150)">⚡ Run GSRTC Probe</button>'
    + '  <button class="btn-sm" onclick="navigator.clipboard.writeText(\\'' + esc(cleanPlate) + '\\');showAdminToast(\\'Copied plate ' + esc(cleanPlate) + '\\', \\'good\\')">📋 Copy Plate</button>'
    + '</div>';

  openDrawer('Vehicle ' + cleanPlate, 'GSRTC Fleet Inspector', html);
}

function inspectStation(station) {
  const safeName = String(station || '').trim();
  if (!safeName) return;

  let html = '<div class="card" style="margin-bottom:14px">'
    + '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">'
    + '  <span class="badge brand" style="font-size:14px;padding:4px 10px">' + esc(safeName) + '</span>'
    + '  <span class="badge neutral">Transit Station</span>'
    + '</div>'
    + kv('Station Name', safeName)
    + kv('Quick Actions', 'Direct lookup & timetables')
    + '</div>'
    + '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">'
    + '  <a class="btn-sm active" href="/#nearby" target="_blank" style="text-decoration:none">🚏 Open Nearby in App ↗</a>'
    + '  <a class="btn-sm" href="/#routes" target="_blank" style="text-decoration:none">📋 Search Routes ↗</a>'
    + '  <button class="btn-sm" onclick="navigator.clipboard.writeText(\\'' + esc(safeName) + '\\');showAdminToast(\\'Copied station ' + esc(safeName) + '\\', \\'good\\')">📋 Copy Name</button>'
    + '</div>';

  openDrawer('Station: ' + safeName, 'Transit Node Inspector', html);
}

let currentApiLogs = [];

function inspectApiLog(idxOrLog) {
  const l = typeof idxOrLog === 'number' ? currentApiLogs[idxOrLog] : (typeof idxOrLog === 'string' ? JSON.parse(idxOrLog) : idxOrLog);
  if (!l) return;
  let html = '<div class="card" style="margin-bottom:14px">'
    + kv('Log ID', l.id)
    + kv('Type', l.type === 'upstream_asmx' ? 'Upstream ASMX ➔ GSRTC' : 'Client API Request')
    + kv('HTTP Method', l.method)
    + kv('Endpoint', l.endpoint)
    + kv('HTTP Status', l.status)
    + kv('Duration', l.duration_ms + ' ms')
    + kv('Client IP', l.ip || '—')
    + kv('User Agent', l.user_agent || '—')
    + kv('Timestamp IST', new Date(l.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))
    + '</div>';

  if (l.req_body) {
    html += '<h3 style="font-size:12px;text-transform:uppercase;color:var(--ink-3);margin:14px 0 6px">Request Body / Parameters</h3>'
      + '<div class="code-box">' + esc(l.req_body) + '</div>';
  }
  if (l.res_body) {
    html += '<h3 style="font-size:12px;text-transform:uppercase;color:var(--ink-3);margin:14px 0 6px">Response Body Snippet</h3>'
      + '<div class="code-box">' + esc(l.res_body) + '</div>';
  }

  html += '<div style="margin-top:14px"><button class="btn-sm" onclick="navigator.clipboard.writeText(' + esc(JSON.stringify(JSON.stringify(l, null, 2))) + ');showAdminToast(\\'Copied API log JSON\\', \\'good\\')">Copy Complete Log JSON</button></div>';

  openDrawer((l.method || 'GET') + ' ' + l.endpoint, 'HTTP ' + l.status + ' · ' + l.duration_ms + 'ms', html);
}

let currentRawRows = [];

function inspectRawRowByIndex(tableName, idx) {
  const row = currentRawRows[idx];
  if (!row) return;
  const entries = Object.entries(row);
  let html = '<table class="upstream-table" style="margin-bottom:14px"><thead><tr><th style="width:140px">Column</th><th>Value</th></tr></thead><tbody>';
  entries.forEach(([k, v]) => {
    let display = v === null ? '<span style="color:var(--ink-3)">null</span>' : esc(String(v));
    if (typeof v === 'number' && (k.includes('at') || k.includes('time') || k.includes('created')) && v > 1600000000000) {
      display += ' <span class="badge neutral" style="font-size:10.5px">' + new Date(v).toISOString().replace('T', ' ').slice(0, 19) + '</span>';
    }
    html += '<tr><td><b>' + esc(k) + '</b></td><td><pre style="margin:0;font-family:var(--font-mono);font-size:11.5px;max-height:140px;overflow:auto;white-space:pre-wrap;word-break:break-word">' + display + '</pre></td></tr>';
  });
  html += '</tbody></table>'
    + '<div><button class="btn-sm" onclick="navigator.clipboard.writeText(' + esc(JSON.stringify(JSON.stringify(row, null, 2))) + ');showAdminToast(\\'Copied row JSON\\', \\'good\\')">Copy Full Row JSON</button></div>';
  openDrawer(tableName + ' record', 'Row ID: ' + (row.id || row.key || '#' + (idx + 1)), html);
}

async function loadRawTable(tableName, page = 1) {
  activeRawTable = tableName;
  rawPage = page;
  const container = document.getElementById('raw-table-area');
  if (container) container.innerHTML = '<div class="empty">Loading ' + esc(tableName) + ' data…</div>';

  const res = await fetch('/admin/raw/' + encodeURIComponent(tableName) + '?page=' + rawPage + '&limit=' + rawLimit + '&search=' + encodeURIComponent(rawSearch) + '&sort=' + encodeURIComponent(rawSort) + '&order=' + encodeURIComponent(rawOrder));
  if (!res.ok) {
    if (container) container.innerHTML = '<div class="empty" style="color:var(--bad)">Failed to load table: ' + res.status + '</div>';
    return;
  }
  const data = await res.json();
  if (!container) return;

  currentRawRows = data.rows || [];

  if (!data.rows || !data.rows.length) {
    container.innerHTML = '<div class="empty">No rows found in table <b>' + esc(tableName) + '</b>' + (rawSearch ? ' matching "' + esc(rawSearch) + '"' : '') + '.</div>';
    return;
  }

  // Cells are tagged { safe } only for markup this code built itself; every other value is a
  // raw DB value (e.g. from the public, unauthenticated /api/error) and must always be escaped
  // before it reaches innerHTML — it is never trusted just because it happens to start with '<'.
  const cols = data.columns || [];
  const rows = data.rows.map((r) => cols.map((c) => {
    const val = r[c];
    if (val === null || val === undefined) return { safe: '<span style="color:var(--ink-3)">null</span>' };
    if (typeof val === 'number' && (c.includes('at') || c.includes('time') || c.includes('created'))) {
      if (val > 1600000000000) return { safe: esc(new Date(val).toISOString().replace('T', ' ').slice(0, 19)) };
    }
    return String(val);
  }));

  const colTemplate = 'repeat(' + Math.min(cols.length, 8) + ', minmax(120px, 1fr))';

  let paginationHtml = '<div class="tbl-foot">'
    + '<span>Showing ' + ((data.page - 1) * data.limit + 1) + ' - ' + Math.min(data.total, data.page * data.limit) + ' of ' + data.total + ' rows</span>'
    + '<div class="tbl-page-btns">'
    + (data.page > 1 ? '<button class="btn-sm" onclick="loadRawTable(\\'' + tableName + '\\', ' + (data.page - 1) + ')">‹ Previous</button>' : '')
    + '<span class="badge neutral">Page ' + data.page + ' of ' + (data.pages || 1) + '</span>'
    + (data.page < data.pages ? '<button class="btn-sm" onclick="loadRawTable(\\'' + tableName + '\\', ' + (data.page + 1) + ')">Next ›</button>' : '')
    + '</div></div>';

  container.innerHTML = '<div class="tbl-container"><div class="tbl" style="max-height:580px">'
    + '<div class="tr th" style="grid-template-columns:' + colTemplate + '">'
    + cols.map((col) => '<span onclick="sortRawTable(\\'' + col + '\\')">' + esc(col) + (rawSort === col ? (rawOrder === 'ASC' ? ' ▲' : ' ▼') : ' ⇕') + '</span>').join('')
    + '</div>'
    + data.rows.map((rawRow, idx) => {
      const displayCells = rows[idx];
      return '<div class="tr clickable" style="grid-template-columns:' + colTemplate + '" onclick="inspectRawRowByIndex(\\'' + tableName + '\\', ' + idx + ')">'
        + displayCells.map((c) => '<span>' + (typeof c === 'object' ? c.safe : esc(c)) + '</span>').join('') + '</div>';
    }).join('')
    + '</div>' + paginationHtml + '</div>';
}

function sortRawTable(col) {
  if (rawSort === col) {
    rawOrder = rawOrder === 'ASC' ? 'DESC' : 'ASC';
  } else {
    rawSort = col;
    rawOrder = 'DESC';
  }
  loadRawTable(activeRawTable, 1);
}

function searchRawTable(val) {
  rawSearch = String(val || '').trim();
  rawPage = 1;
  loadRawTable(activeRawTable, 1);
}

async function exportActiveTableJson() {
  const res = await fetch('/admin/raw/' + encodeURIComponent(activeRawTable) + '?page=1&limit=500&search=' + encodeURIComponent(rawSearch));
  if (!res.ok) return showAdminToast('Failed to export table JSON', 'bad');
  const data = await res.json();
  const blob = new Blob([JSON.stringify(data.rows, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = activeRawTable + '-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
  showAdminToast('Exported ' + activeRawTable + ' JSON', 'good');
}

async function exportActiveTableCsv() {
  const res = await fetch('/admin/raw/' + encodeURIComponent(activeRawTable) + '?page=1&limit=500&search=' + encodeURIComponent(rawSearch));
  if (!res.ok) return showAdminToast('Failed to export table CSV', 'bad');
  const data = await res.json();
  const cols = data.columns || [];
  const csv = cols.join(',') + '\\n' + (data.rows || []).map((r) => cols.map((c) => '"' + String(r[c] ?? '').replace(/"/g, '""') + '"').join(',')).join('\\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = activeRawTable + '-' + new Date().toISOString().slice(0, 10) + '.csv';
  a.click();
  showAdminToast('Exported ' + activeRawTable + ' CSV', 'good');
}

async function runSqlQuery(presetSql) {
  const query = presetSql || document.getElementById('sql-input')?.value;
  if (!query) return;
  if (presetSql && document.getElementById('sql-input')) {
    document.getElementById('sql-input').value = presetSql;
  }
  const resultArea = document.getElementById('sql-result-area');
  if (resultArea) resultArea.innerHTML = '<div class="empty">Executing query…</div>';

  const res = await fetch('/admin/sql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const data = await res.json();

  if (!data.success) {
    resultArea.innerHTML = '<div class="badge bad" style="padding:10px;font-size:13px;width:100%">SQL Error: ' + esc(data.error) + '</div>';
    return;
  }

  if (!data.rows.length) {
    resultArea.innerHTML = '<div class="empty">Query returned 0 rows (' + data.ms + ' ms).</div>';
    return;
  }

  const cols = data.columns || [];
  const colTemplate = 'repeat(' + Math.min(cols.length, 8) + ', minmax(120px, 1fr))';
  const csvData = cols.join(',') + '\\n' + data.rows.map((r) => cols.map((c) => '"' + String(r[c] ?? '').replace(/"/g, '""') + '"').join(',')).join('\\n');

  resultArea.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">'
    + '<span class="badge good">Returned ' + data.total + ' rows in ' + data.ms + ' ms' + (data.truncated ? ' (capped at 200)' : '') + '</span>'
    + '<button class="btn-sm" onclick="downloadCsv(\\'sql-export\\')">Export Query Results to CSV</button>'
    + '</div>'
    + '<div class="tbl-container"><div class="tbl" id="t-sql-export" data-csv="' + esc(csvData) + '" style="max-height:480px">'
    + '<div class="tr th" style="grid-template-columns:' + colTemplate + '">'
    + cols.map((c) => '<span>' + esc(c) + '</span>').join('')
    + '</div>'
    + data.rows.map((r) => '<div class="tr" style="grid-template-columns:' + colTemplate + '">'
      + cols.map((c) => '<span>' + esc(r[c] ?? 'null') + '</span>').join('') + '</div>').join('')
    + '</div></div>';
}

async function sendApiProbe() {
  const plate = document.getElementById('probe-plate')?.value.trim();
  const resArea = document.getElementById('probe-result');
  if (!plate || !resArea) return;
  resArea.innerHTML = '<div class="empty">Sending probe to GSRTC upstream ASMX…</div>';

  const res = await fetch('/admin/probe', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ target: 'plate', plate }),
  });
  const data = await res.json();

  if (!data.ok) {
    resArea.innerHTML = '<div class="badge bad" style="padding:10px;font-size:13px;width:100%">Upstream Probe Failed: ' + esc(data.error) + ' (' + data.ms + ' ms)</div>';
    return;
  }

  resArea.innerHTML = '<div class="badge good" style="padding:8px 12px;font-size:12.5px;margin-bottom:8px">Upstream 200 OK in ' + data.ms + ' ms</div>'
    + '<div class="code-box">' + esc(typeof data.response === 'object' ? JSON.stringify(data.response, null, 2) : data.response) + '</div>';
}

async function saveBroadcastBanner() {
  const enabled = document.getElementById('banner-enabled')?.checked;
  const message = document.getElementById('banner-msg')?.value.trim();
  const type = document.getElementById('banner-type')?.value;

  const res = await fetch('/admin/banner', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ enabled, message, type }),
  });
  if (res.ok) showAdminToast('Broadcast banner updated successfully!', 'good');
  else showAdminToast('Failed to update broadcast banner', 'bad');
}

async function triggerRouteExplorer() {
  showAdminToast('Starting route exploration sweep…', 'good');
  try {
    const res = await fetch('/admin/explore/trigger', { method: 'POST' });
    const data = await res.json();
    if (data.ok) {
      showAdminToast('Route explorer complete! Located ' + (data.stats?.located || 0) + ' total stands', 'good');
      load();
    } else {
      showAdminToast(data.msg || data.error || 'Exploration in progress', 'warn');
    }
  } catch (err) {
    showAdminToast('Failed to trigger explorer: ' + err.message, 'bad');
  }
}

async function triggerGeocoder() {
  showAdminToast('Running 100% confidence geocoder…', 'good');
  try {
    const res = await fetch('/admin/geocode/trigger', { method: 'POST' });
    const data = await res.json();
    if (data.ok) {
      showAdminToast('High-confidence geocoding finished! Placed: ' + (data.stats?.placed || 0), 'good');
      load();
    } else {
      showAdminToast(data.msg || data.error || 'Geocoding in progress', 'warn');
    }
  } catch (err) {
    showAdminToast('Failed to trigger geocoder: ' + err.message, 'bad');
  }
}

async function triggerDbMaintain() {
  showAdminToast('Running database rolling retention sweep & WAL checkpoint…', 'good');
  try {
    const res = await fetch('/admin/maintain', { method: 'POST' });
    const data = await res.json();
    if (data.ok) {
      const del = data.deleted || {};
      const summary = 'Swept ' + (del.api_logs || 0) + ' logs, ' + (del.bus_positions || 0) + ' GPS points. DB Size: ' + (data.info?.dbSizeMb || '0') + ' MB';
      showAdminToast(summary, 'good');
      load();
    } else {
      showAdminToast(data.error || 'Maintenance sweep failed', 'bad');
    }
  } catch (err) {
    showAdminToast('Failed to run maintenance: ' + err.message, 'bad');
  }
}

function searchStationAliases() {
  const inp = document.getElementById('alias-search-inp');
  const q = inp ? inp.value.trim() || 'Morbi' : 'Morbi';
  const escaped = q.replace(/'/g, "''");
  runSqlQuery("SELECT name, name_gu, station_id, city_name FROM station_aliases WHERE name LIKE '%" + escaped + "%' OR city_name LIKE '%" + escaped + "%' LIMIT 30");
  location.hash = 'sqlstudio';
}

function renderCurrentView() {
  const activeKey = getActiveViewKey();
  const viewEl = document.getElementById('view');
  if (!viewEl) return;

  document.querySelectorAll('#nav button').forEach((b) => {
    b.classList.toggle('on', b.dataset.view === activeKey);
  });
  document.getElementById('title').textContent =
    document.querySelector('#nav button.on')?.textContent.trim() || 'Overview';

  if (!lastData) {
    viewEl.innerHTML = '<div class="card" style="padding:48px;text-align:center"><div class="empty">Loading ' + esc(activeKey) + ' telemetry…</div></div>';
    return;
  }

  const d = lastData;
  const p = d.people || {};
  const ret = p.retention || {};
  const events = (p.eventCounts) || [];
  const group = (prefix) => events
    .filter((e) => e.key.indexOf(prefix) === 0)
    .map((e) => ({ key: e.key.slice(prefix.length).replace(/-/g, ' '), n: e.n }));

  const VIEWS = {
      overview: () => {
        const okUptime = (d.uptime || []).filter((u) => u.state === 'ok').length;
        const totalUptime = (d.uptime || []).length;
        const launchpad = '<div class="launchpad">'
          + '<a class="launch-btn" href="/" target="_blank">'
          + '  <span class="launch-icon">🌐</span>'
          + '  <div class="launch-text"><div class="launch-title">Live Rider App ↗</div><div class="launch-sub">PWA Commuter UI</div></div>'
          + '</a>'
          + '<button class="launch-btn" onclick="location.hash=\\'health\\';">'
          + '  <span class="launch-icon">🛰️</span>'
          + '  <div class="launch-text"><div class="launch-title">Fleet Radar</div><div class="launch-sub">' + (d.tracker?.watching || 0) + ' active buses</div></div>'
          + '</button>'
          + '<button class="launch-btn" onclick="location.hash=\\'apilogs\\';">'
          + '  <span class="launch-icon">⚡</span>'
          + '  <div class="launch-text"><div class="launch-title">API Probe</div><div class="launch-sub">Test GSRTC endpoints</div></div>'
          + '</button>'
          + '<button class="launch-btn" onclick="location.hash=\\'riderdemand\\';">'
          + '  <span class="launch-icon">🔥</span>'
          + '  <div class="launch-text"><div class="launch-title">Rider Heatmap</div><div class="launch-sub">' + (d.telemetry?.userLocationsCount || 0) + ' origin hits</div></div>'
          + '</button>'
          + '<button class="launch-btn" onclick="location.hash=\\'gpstracks\\';">'
          + '  <span class="launch-icon">🗺️</span>'
          + '  <div class="launch-text"><div class="launch-title">GPS Archive</div><div class="launch-sub">' + (d.telemetry?.busPositionsCount || 0) + ' saved points</div></div>'
          + '</button>'
          + '<button class="launch-btn" onclick="location.hash=\\'searchintel\\';">'
          + '  <span class="launch-icon">🔍</span>'
          + '  <div class="launch-text"><div class="launch-title">Crash &amp; Intel</div><div class="launch-sub">' + (d.telemetry?.clientErrorsCount || 0) + ' exceptions</div></div>'
          + '</button>'
          + '<button class="launch-btn" onclick="location.hash=\\'sqlstudio\\';">'
          + '  <span class="launch-icon">💻</span>'
          + '  <div class="launch-text"><div class="launch-title">SQL Studio</div><div class="launch-sub">Direct DB query</div></div>'
          + '</button>'
          + '<button class="launch-btn" onclick="location.hash=\\'rawdata\\';">'
          + '  <span class="launch-icon">💾</span>'
          + '  <div class="launch-text"><div class="launch-title">Data Explorer</div><div class="launch-sub">CSV export &amp; browse</div></div>'
          + '</button>'
          + '</div>';

        return launchpad
          + '<div class="grid kpis">'
          + card('Live Active Fleet', big(d.tracker?.watching || 0, (d.tracker?.withFixes || 0) + ' with GPS fix · ' + (d.tracker?.pollsPerSecond || 0) + ' polls/sec'))
          + card('Unique Devices', big(p.devices || 0, (p.sessions || 0) + ' visits (' + (p.avgSessionSec || 0) + 's avg)'))
          + card('Returning Rate', big((ret.returningPct || 0) + '%', (ret.returning || 0) + ' returning / ' + (ret.new || 0) + ' new'))
          + card('API Traffic', big(d.traffic?.requests || 0, (d.apiLogs?.total || 0) + ' total logged calls today'))
          + card('Rider Reports', big(d.community?.reports || 0, (d.community?.arrivals || 0) + ' arrivals captured'))
          + card('Upstream API', big(okUptime + '/' + totalUptime + ' OK', 'GSRTC backend services'))
          + '</div>'
          + grid([
            card('Daily Growth & Traffic Trends',
              line(p.daily || [], (r) => r.devices, 'Unique Devices')
              + line(p.daily || [], (r) => r.sessions, 'Total Visits', 1)),
            card('24-Hour Passenger Traffic Curve (IST)', hours(clockRows(p.hours))),
          ])
          + wide(card('Live Gujarat Fleet Radar Map', renderRadarMap(d.buses?.activeWatched || [])))
          + grid([
            card('Top Tracked Buses Today', bars(d.buses?.topPlates || [], (r) => r.key)),
            card('Busiest Route Corridors', bars(d.routes?.topRoutes || [], (r) => r.key)),
            card('Platform Distribution', bars((p.platforms || []).map((r) => ({ key: r.key, n: r.devices })))),
          ])
          + wide(card('Live Upstream Service Health Matrix', renderUpstreamTable(d.uptime || [])))
          + wide(card('Recent Rider Journey Stream', journeys(p.recent || [])));
      },

      health: () => {
        return '<div class="grid kpis">'
          + card('Upstream State', big(d.tracker?.backingOff ? 'Backing Off' : 'Operational', 'Circuit breaker status'))
          + card('Watched Fleet', big(d.tracker?.watching || 0, (d.tracker?.withFixes || 0) + ' buses reporting live coordinates'))
          + card('Tracker Polling', big(d.tracker?.pollsPerSecond || 0, 'Polls per second (' + (d.tracker?.errors || 0) + ' upstream errors)'))
          + card('Server Memory', big((d.server?.memoryMb || 0) + ' MB', 'Node RSS · ' + (d.server?.cacheEntries || 0) + ' cache entries'))
          + '</div>'
          + wide(card('Gujarat Fleet Live Telemetry Radar Map', renderRadarMap(d.buses?.activeWatched || [])))
          + wide(card('GSRTC ASMX Upstream API Endpoint Matrix', renderUpstreamTable(d.uptime || [])))
          + wide(card('Active Watched Fleet in Memory', renderWatchedFleetTable(d.buses?.activeWatched || [])))
          + grid([
            card('Timetable Harvester Stats', (() => {
              const h = d.harvest || {};
              return kv('Harvester Engine', h.enabled ? 'Active (every ' + (h.everyMin || 2) + 'm)' : 'Disabled')
                + kv('Harvest Runs Today', h.runs || 0)
                + kv('Timetable Trips Fetched', h.trips || 0)
                + kv('Observed Arrival Times Stored', h.arrivals || 0)
                + kv('Harvester Error Count', h.errors || 0)
                + kv('Total Stand Gazetteers Explored', (h.explored || 0) + ' / ' + (h.located || 0))
                // CLAUDE.md documents this cap as 25, but the code's actual default
                // (HARVEST_TRACK_MAX, harvest.mjs) is 40 with no .env override set — reading the
                // configured value here rather than repeating the stale "25" from memory.
                + kv('Corridor Buses Live (Morbi–Rajkot)', (h.watched || 0) + ' / ' + (h.trackMax || 40));
            })()),
            card('Background Probes & Routing', (() => {
              const pr = d.probe || {};
              const geom = d.geometry || {};
              const tr = d.tracker || {};
              // geometry.mjs' stats() has no "misses" field — it counts hits/fetched/failed/skipped.
              // A fetch that had to hit the routing service at all (whether it then succeeded or
              // failed) is what "cache miss" means here.
              return kv('Probe Cadence', 'Every ' + (pr.everySec || 30) + 's')
                + kv('Synthetic Probes Run', pr.checks || 0)
                + kv('Estimated Probes / Day', pr.perDay || 0)
                + kv('Road Geometry Cache Hits', geom.hits || 0)
                + kv('Road Geometry Cache Misses', (geom.fetched || 0) + (geom.failed || 0))
                + kv('Tracker State on Last Restart', tr.persisted ? 'Persisted (warm)' : 'Cold');
            })()),
            card('SQLite Database Storage & Maintenance', (() => {
              const info = d.server?.dbInfo || {};
              return kv('Database File Size', (info.dbSizeMb || 0) + ' MB')
                + kv('WAL Journal Cache', (info.walSizeMb || 0) + ' MB')
                + kv('Total Indexed Records', fmtBadge(info.totalRows || 0))
                + kv('API Logs / GPS Breadcrumbs', (info.counts?.api_logs || 0) + ' / ' + (info.counts?.bus_positions || 0))
                + '<div style="margin-top:10px"><button class="btn-sm active" onclick="triggerDbMaintain()">🧹 Run Rolling Retention Sweep</button></div>';
            })()),
          ]);
      },

      apilogs: () => {
        const logs = d.apiLogs?.recent || [];
        currentApiLogs = logs;
        return '<div class="grid kpis">'
          + card('API Calls Logged', big(d.apiLogs?.total || 0, 'Total recorded requests today'))
          + card('Error Rate', big(d.apiLogs?.errors || 0, 'Failed (HTTP 4xx / 5xx)'))
          + card('Avg Latency', big((d.apiLogs?.avgMs || 0) + ' ms', 'Average response time'))
          + '</div>'
          + wide(card('Daily API Request Volume', line(d.traffic?.dailyRequests || [], (r) => r.n, 'API Requests')))
          + '<div class="card" style="margin-bottom:16px">'
          + '<h2 style="margin:0 0 6px">Live GSRTC Upstream API Tester &amp; Probe</h2>'
          + '<div class="probe-box">'
          + '<div class="probe-form">'
          + '<input class="probe-input" id="probe-plate" placeholder="Registration Plate (e.g. GJ-18-ZT-1028)" value="GJ-18-ZT-1028">'
          + '<button class="btn-sm active" onclick="sendApiProbe()">Send Live Probe to GSRTC</button>'
          + '</div>'
          + '<div id="probe-result" style="margin-top:12px"></div>'
          + '</div></div>'
          + wide(card('Live API Traffic & Response Inspector (Click any row to inspect)', table(
            ['Type', 'Time IST', 'Method', 'Endpoint', 'Status', 'Duration', 'Client IP', 'Response'],
            logs.map((l) => [
              l.type === 'upstream_asmx' ? '<span class="badge purple">Upstream ASMX</span>' : '<span class="badge brand">Client API</span>',
              new Date(l.at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit' }),
              '<span class="badge neutral">' + esc(l.method) + '</span>',
              esc(l.endpoint),
              l.status >= 500 ? '<span class="badge bad">' + l.status + '</span>' : (l.status >= 400 ? '<span class="badge warn">' + l.status + '</span>' : '<span class="badge good">' + l.status + '</span>'),
              l.duration_ms + 'ms',
              esc(l.ip || '—'),
              esc((l.res_body || '').slice(0, 50) + '…'),
            ]),
            'apilogs',
            {
              rowClick: (_r, idx) => 'inspectApiLog(' + idx + ')',
              colTemplate: '120px 90px 75px 1fr 80px 80px 110px 140px',
            }
          )));
      },

      sqlstudio: () => {
        return '<div class="card" style="margin-bottom:16px">'
          + '<h2 style="margin:0 0 4px">Interactive SQL Studio &amp; Data Query Engine</h2>'
          + '<div class="muted" style="margin-bottom:12px">Execute secure read-only SQL queries directly against SQLite database</div>'
          + '<div class="sql-presets">'
          + '<button class="preset-btn" onclick="runSqlQuery(\\'SELECT route, stop_name, COUNT(*) as observations, ROUND(AVG(CASE WHEN sched_min >= 0 THEN (arrived_min - sched_min) ELSE 0 END), 1) as avg_delay_min FROM arrivals GROUP BY route, stop_name ORDER BY observations DESC LIMIT 10\\')">⏱️ Top Bus Corridors &amp; Delays</button>'
          + '<button class="preset-btn" onclick="runSqlQuery(\\'SELECT device, COUNT(DISTINCT day) as days_active, COUNT(*) as total_events FROM events GROUP BY device HAVING days_active >= 2 ORDER BY total_events DESC LIMIT 15\\')">Power Commuters</button>'
          + '<button class="preset-btn" onclick="runSqlQuery(\\'SELECT endpoint, status, COUNT(*) as calls, ROUND(AVG(duration_ms), 1) as avg_ms FROM api_logs GROUP BY endpoint, status ORDER BY calls DESC LIMIT 15\\')">API Performance Matrix</button>'
          + '<button class="preset-btn" onclick="runSqlQuery(\\'SELECT query, kind, COUNT(*) as failed_searches, MAX(day) as last_day FROM missed_searches GROUP BY query ORDER BY failed_searches DESC LIMIT 15\\')">Zero-Result Missed Queries</button>'
          + '<button class="preset-btn" onclick="runSqlQuery(\\'SELECT lang, standalone, COUNT(*) as sessions, COUNT(DISTINCT device) as devices FROM sessions GROUP BY lang, standalone\\')">Language &amp; PWA Distribution</button>'
          + '<button class="preset-btn" onclick="runSqlQuery(\\'SELECT plate, kind, COUNT(*) as report_count FROM reports GROUP BY plate, kind ORDER BY report_count DESC LIMIT 15\\')">Crowd Reports &amp; Occupancy</button>'
          + '<button class="preset-btn" onclick="runSqlQuery(\\'SELECT * FROM api_logs WHERE status >= 400 ORDER BY id DESC LIMIT 20\\')">Recent Error Logs</button>'
          + '</div>'
          + '<textarea class="sql-box" id="sql-input" placeholder="Enter SQL query (e.g. SELECT * FROM api_logs ORDER BY id DESC LIMIT 50)">SELECT * FROM api_logs ORDER BY id DESC LIMIT 50</textarea>'
          + '<div style="display:flex;gap:8px;margin-bottom:16px">'
          + '<button class="btn-sm active" onclick="runSqlQuery()">▶ Run Query</button>'
          + '<button class="btn-sm" onclick="document.getElementById(\\'sql-input\\').value=\\'\\'">Clear</button>'
          + '</div>'
          + '<div id="sql-result-area"><div class="empty">Click "Run Query" or choose a preset to inspect results.</div></div>'
          + '</div>';
      },

      people: () => {
        return '<div class="grid kpis">'
          + card('Total Devices', big(p.devices || 0, 'Unique client IDs in range'))
          + card('Total Sessions', big(p.sessions || 0, (p.avgSessionSec || 0) + 's avg duration'))
          + card('Bounce Rate', big((p.bouncedPct || 0) + '%', 'Visits with zero user interactions'))
          + card('Returning Ratio', big((ret.returningPct || 0) + '%', (ret.returning || 0) + ' returning vs ' + (ret.new || 0) + ' new'))
          + '</div>'
          + grid([
            card('Client Platforms', bars((p.platforms || []).map((r) => ({ key: r.key, n: r.devices })))),
            card('How Riders Arrive', bars((p.entries || []).map((r) => ({ key: pretty(r.key), n: r.n })))),
            card('First Screen Opened', bars((p.firstScreens || []).map((r) => ({ key: pretty(r.key), n: r.n })))),
            card('Network Types & Displays', bars([...group('perf:'), ...group('net:'),
              ...events.filter((e) => e.key === 'screen:small' || e.key === 'screen:large')
                .map((e) => ({ key: e.key.slice(7), n: e.n }))])),
          ])
          + grid([
            card('Top Visitor Cities', (d.telemetry?.cityBreakdown || []).length
              ? bars((d.telemetry.cityBreakdown).map((r) => ({ key: r.city, n: r.devices })))
              : '<div class="empty">No city data recorded yet (requires GPS or IP geo).</div>'),
            card('14-Day Cohort Retention Matrix', renderCohortMatrix(p.cohorts || [])),
          ]);
      },

      sessions: () => {
        return wide(card('All Sessions Explorer (Click any row to inspect full journey)', table(
          ['Device', 'Date', 'Started IST', 'Duration', 'Events', 'Platform', 'Entry Channel'],
          (p.sessionList || []).map((r) => [
            '<span class="badge brand">' + esc(r.device) + '</span>',
            r.day,
            new Date(r.started_at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit' }),
            Math.round(((r.last_at || r.started_at) - r.started_at) / 1000) + 's',
            '<span class="badge neutral">' + r.events + '</span>',
            '<span class="badge neutral">' + esc(r.platform || 'Web') + '</span>' + (r.standalone ? ' <span class="badge good">PWA</span>' : ''),
            pretty(r.entry || 'direct'),
          ]),
          'sessions',
          {
            rowClick: (_r, idx) => {
              const s = (p.sessionList || [])[idx];
              return s ? 'inspectSession(\\'' + String(s.id).replace(/[^a-zA-Z0-9_-]/g, '') + '\\')' : '';
            },
            colTemplate: '100px 100px 110px 85px 80px 1fr 120px',
          }
        )))
        + wide(card('Recent Live Journeys Stream', journeys(p.recent || [])));
      },

      buses: () => {
        return grid([
          card('Top Tracked Buses Today', bars(d.buses?.topPlates || [])),
          card('Most Searched Route Corridors', bars(d.routes?.topRoutes || [])),
          card('Busiest API Endpoints', bars(d.traffic?.byEndpoint || [])),
          card('Observed Timetables', (() => {
            const h = d.harvest || {};
            return kv('Harvest Runs', h.runs || 0)
              + kv('Services Harvested', h.trips || 0)
              + kv('Arrivals Captured', h.arrivals || 0)
              + kv('Total Stored Observations', d.community?.arrivals || 0)
              + kv('Errors', h.errors || 0);
          })()),
        ])
        + wide(card('Bus Lookup Volume by Device', table(
          ['Plate', 'Lookups', 'Unique Devices', 'Sessions'],
          (p.busHistory || []).map((r) => [
            '<span class="badge brand"' + plateAttrs(r.plate) + '>' + esc(r.plate) + '</span>',
            r.lookups,
            r.devices,
            r.sessions,
          ]),
          'bushist',
          { colTemplate: '1fr 120px 120px 120px' }
        )))
        + wide(card('Regular Daily Commuters (Devices tracking same bus repeatedly)', table(
          ['Device ID', 'Plate', 'Total Lookups', 'Active Days'],
          (p.regulars || []).map((r) => [
            '<span class="badge neutral">' + esc(r.device) + '</span>',
            '<span class="badge brand"' + plateAttrs(r.plate) + '>' + esc(r.plate) + '</span>',
            r.n,
            r.days,
          ]),
          'regulars',
          { colTemplate: '120px 1fr 120px 120px' }
        )));
      },

      community: () => {
        return grid([
          card('Crowd Occupancy Feedback Distribution', bars((d.community?.occupancy || []).map(
            (r) => ({ key: OCCUPANCY[r.level] || r.level, n: r.n })))),
          card('Bus Replacements Reported by Riders', (d.community?.replacements || []).length
            ? d.community.replacements.map((r) =>
              '<div class="row"><span class="name">' + esc(r.plate) + ' ➔ ' + esc(r.replacement)
              + '</span><span class="n">' + r.n + '</span></div>').join('')
            : '<div class="empty">No replacements reported in this period.</div>'),
          card('Web Push Notifications Telemetry', kv('Active Device Subscriptions', d.community?.subscriptions || 0)
            + kv('Pending Alerts Waiting', d.community?.pendingAlerts || 0)
            + kv('Successfully Sent', d.push?.sent || 0)
            + kv('Failed Delivery', d.push?.failed || 0)
            + kv('Expired Subscriptions', d.push?.expired || 0)),
          // Rendered from the stored value, not blank. This form used to show an empty box and
          // an unchecked switch however loud a notice was live on every rider's screen, so the
          // only way to know was to open the app.
          card('Broadcast Announcement Banner', (() => {
            const b = d.banner || {};
            const opt = (v, label) => '<option value="' + v + '"'
              + (b.type === v ? ' selected' : '') + '>' + label + '</option>';
            return '<div style="display:flex;flex-direction:column;gap:8px">'
              + '<div style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="banner-enabled"'
              + (b.enabled ? ' checked' : '') + '> <label for="banner-enabled"><b>Enable global banner alert</b></label></div>'
              + '<input class="probe-input" id="banner-msg" maxlength="280" value="' + esc(b.message || '')
              + '" placeholder="e.g. GSRTC tracking server maintenance tonight" style="width:100%">'
              + '<div style="display:flex;gap:8px">'
              + '<select id="banner-type" class="probe-input" style="min-width:120px">'
              + opt('info', 'Info (Blue)') + opt('warn', 'Warning (Yellow)') + opt('alert', 'Alert (Red)')
              + '</select>'
              + '<button class="btn-sm active" onclick="saveBroadcastBanner()">Save Banner</button>'
              + '</div>'
              + (b.enabled && b.message
                ? '<div class="hint" style="opacity:.75">Showing on every rider screen right now.</div>' : '')
              + '</div>';
          })()),
        ]);
      },

      stations: () => {
        const st = d.stations || {};
        const sources = st.bySource || [];
        const prog = st.progress || {};
        const pct = prog.located ? Math.round(((prog.explored || 0) / prog.located) * 100) : 0;

        return '<div class="grid kpis">'
          + card('Total Station Names', big(st.total || 0, 'Learned gazetteer entries'))
          + card('Located Stands', big(st.located || 0, Math.round(((st.located || 0) / Math.max(1, st.total || 1)) * 100) + '% placed with GPS coords'))
          + card('Station Aliases', big(d.telemetry?.stationAliasesCount || 0, 'Name variants mapped (e.g. "Morbi" → multiple stands)'))
          + card('Pickup Points', big(d.telemetry?.pickupPointsCount || 0, 'Sub-stop pickup locations recorded'))
          + card('Continuous Explorer', big(pct + '%', (prog.explored || 0) + ' of ' + (prog.located || 0) + ' explored (continuous loop)'))
          + '</div>'
          + grid([
            card('Station Coordinate Sources', bars(sources.map((s) => ({ key: s.source || 'operator', n: s.n })))),
            card('Coverage & Geocoder Status', kv('Operator Trip Feed (100% Ground Truth)', sources.find((s) => s.source === 'operator')?.n || 0)
              + kv('Google Maps (100% Rooftop/Transit)', sources.find((s) => s.source === 'google')?.n || 0)
              + kv('OpenStreetMap Transit Gazetteer', sources.find((s) => s.source === 'osm')?.n || 0)
              + kv('Stations Missing Coordinates', (st.total || 0) - (st.located || 0))),
            card('Station Aliases Explorer & Search', '<div style="display:flex;flex-direction:column;gap:8px">'
              + '<div style="font-size:12px;color:var(--ink-2);line-height:1.4">'
              + (d.telemetry?.stationAliasesCount || 0) + ' colloquial city names & shortcuts mapped to official ST bus stand codes (e.g. "Morbi" maps to both Old and New Bus Stands).'
              + '</div>'
              + '<div style="display:flex;gap:6px;align-items:center">'
              + '<input class="probe-input" id="alias-search-inp" placeholder="e.g. Morbi, Rajkot, Jasoda" style="flex:1" onkeydown="if(event.keyCode===13)searchStationAliases()">'
              + '<button class="btn-sm active" onclick="searchStationAliases()">Explore Aliases ↗</button>'
              + '</div>'
              + '</div>'),
            card('Location Exploration & Discovery Actions', '<div style="display:flex;flex-direction:column;gap:10px">'
              + '<div style="font-size:12px;color:var(--ink-2);line-height:1.4">'
              + 'The continuous explorer walks all 20 Gujarat transit divisions 24/7 to learn village coordinates directly from live bus trips. Geocoders strictly verify 100% rooftop and transit confidence before placement.'
              + '</div>'
              + '<div style="display:flex;gap:8px;flex-wrap:wrap">'
              + '<button class="btn-sm active" onclick="triggerRouteExplorer()">Run Route Explorer Now</button>'
              + '<button class="btn-sm" onclick="triggerGeocoder()">Run High-Confidence Geocoder</button>'
              + '</div>'
              + '</div>'),
          ]);
      },

      userflows: () => {
        const sessions = p.sessionList || [];
        const firstActions = {};
        const firstSearches = {};
        sessions.forEach((s) => {
          if (s.first_action) firstActions[s.first_action] = (firstActions[s.first_action] || 0) + 1;
          if (s.first_search) firstSearches[s.first_search] = (firstSearches[s.first_search] || 0) + 1;
        });
        const firstActionBars = Object.entries(firstActions).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, n]) => ({ key: k, n }));
        const firstSearchBars = Object.entries(firstSearches).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, n]) => ({ key: k, n }));

        return grid([
          card('Onboarding Conversion Funnel', funnel(p.funnels && p.funnels.onboarding)),
          card('Bus Tracking & Alert Funnel', funnel(p.funnels && p.funnels.alerts)),
          card('What Riders Do First (Immediate Action)', firstActionBars.length ? bars(firstActionBars) : '<div class="empty">No first action events recorded yet.</div>'),
          card('First Search Performed After App Open', firstSearchBars.length ? bars(firstSearchBars) : '<div class="empty">No first search queries recorded yet.</div>'),
          card('Dwell Attention & Drop-off Telemetry', bars(group('dwell:'))),
          card('Inactive Features & Missed Flows', [...group('inactive:'), ...group('miss:')].length
            ? bars([...group('inactive:'), ...group('miss:')])
            : '<div class="empty">No inactive feature alerts recorded in this period.</div>'),
        ])
        + wide(card('User Action Sequence Stream', table(
          ['Action Identifier', 'Action Count', 'Unique Devices'],
          events.filter((e) => e.key.indexOf('act:') === 0 || e.key.indexOf('inactive:') === 0).map((r) => ['<span class="badge neutral">' + esc(r.key) + '</span>', r.n, r.devices != null ? r.devices : '—']),
          'events',
          { colTemplate: '1fr 140px 140px' }
        )));
      },

      riderdemand: () => {
        const heatmap = d.telemetry?.userLocationsHeatmap || [];
        const cities = {};
        heatmap.forEach((h) => {
          const name = h.city || (h.lat + ',' + h.lng);
          cities[name] = (cities[name] || 0) + h.count;
        });
        const topCities = Object.entries(cities).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, n]) => ({ key: k, n }));
        const recentLocs = d.telemetry?.recentLocations || [];

        return '<div class="grid kpis">'
          + card('Total Location Hits', big(d.telemetry?.userLocationsCount || 0, 'Rider search origins recorded'))
          + card('Distinct Clusters', big(heatmap.length, 'Geographic coordinate hubs across Gujarat'))
          + '</div>'
          + wide(card('Gujarat Commuter Demand & Location Heatmap', renderUserLocationsMap(heatmap)))
          + grid([
            card('Top Passenger Stand Origins', topCities.length ? bars(topCities) : '<div class="empty">No location hubs recorded yet.</div>'),
            card('Location Accuracy & Proximity', kv('Total Geo Queries', d.telemetry?.userLocationsCount || 0)
              + kv('Located Stations Placed', d.stations?.located || 0)
              + kv('Exploration Progress', d.stations?.progress?.explored || 0)),
          ])
          + wide(card('Recent Rider Geolocation Lookups (' + (d.telemetry?.userLocationsCount || 0) + ' total)', recentLocs.length
            ? table(
              ['Time (IST)', 'City / Area', 'GPS Coords', 'Accuracy', 'Source', 'Client IP'],
              recentLocs.map((l) => [
                new Date(l.at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }),
                '<b>' + esc(l.city || 'Gujarat') + '</b>',
                esc(Number(l.lat).toFixed(4) + ', ' + Number(l.lng).toFixed(4)),
                (l.accuracy ? '±' + Math.round(l.accuracy) + 'm' : '—'),
                '<span class="badge neutral sm">' + esc(l.source || 'nearby') + '</span>',
                '<span class="muted" style="font-size:10px">' + esc(l.ip || '—') + '</span>',
              ]),
              'recent-locations'
            )
            : '<div class="empty">No recent rider location queries recorded.</div>'));
      },

      gpstracks: () => {
        const topBuses = (d.buses?.activeWatched || d.buses?.topPlates || []).slice(0, 8).map((b) => b.plate || b.key).filter(Boolean);
        const quickButtons = topBuses.length
          ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;align-items:center">'
            + '<span class="muted small">Quick Pick:</span>'
            + topBuses.map((p) => '<button class="btn-sm" onclick="document.getElementById(\\'gps-plate-input\\').value=\\'' + esc(p) + '\\';loadGpsTrail(\\'' + esc(p) + '\\')">' + esc(p) + '</button>').join('')
            + '</div>'
          : '';

        return '<div class="card" style="margin-bottom:16px">'
          + '<h2 style="margin:0 0 6px">Historical Bus GPS Movement Breadcrumbs</h2>'
          + '<div class="muted" style="margin-bottom:12px">Search historical GPS coordinates, speeds, and timestamps recorded for any vehicle in SQLite (Total saved: ' + (d.telemetry?.busPositionsCount || 0) + ')</div>'
          + quickButtons
          + '<div class="gps-search-row">'
          + '<input class="probe-input gps-search-input" id="gps-plate-input" placeholder="e.g. GJ-18-ZT-1028 or 8580" value="' + esc(topBuses[0] || 'GJ-18-ZT-1028') + '" onkeydown="if(event.key===\\'Enter\\')loadGpsTrail()">'
          + '<button class="btn-sm active gps-search-btn" onclick="loadGpsTrail()">Load GPS Trail</button>'
          + '</div>'
          + '<div id="admin-gps-trail-map" style="height:420px;width:100%;border-radius:10px;overflow:hidden;border:1px solid var(--line);background:#09101d;margin-bottom:14px;display:none;"></div>'
          + '<div id="gps-results-area"><div class="empty">Enter a bus plate and click Load GPS Trail.</div></div>'
          + '</div>';
      },

      searchintel: () => {
        const missed = d.telemetry?.missedSearchesTop || [];
        const errors = d.telemetry?.clientErrorsTop || [];
        const recentErrors = d.telemetry?.clientErrorsRecent || [];
        const recentSearches = d.telemetry?.recentTimetableSearches || [];
        const recentPnr = d.telemetry?.recentPnrLookups || [];

        return grid([
          card('Top Missed & Zero-Result Searches (' + (d.telemetry?.missedSearchesCount || 0) + ' total)', missed.length
            ? table(
              ['Query', 'Kind', 'Searches'],
              missed.map((m) => ['<b>' + esc(m.query) + '</b>', '<span class="badge warn">' + esc(m.kind) + '</span>', m.count]),
              'missed'
            )
            : '<div class="empty">No missed searches recorded.</div>'),
          card('Top Client-Side JS Crash Exceptions (' + (d.telemetry?.clientErrorsCount || 0) + ' total)', errors.length
            ? table(
              ['Error Message', 'Crashes'],
              errors.map((e) => ['<span style="color:var(--bad);font-family:monospace;font-size:11px">' + esc(e.message) + '</span>', e.count]),
              'errors'
            )
            : '<div class="empty">No client-side JavaScript crashes recorded.</div>'),
        ])
        + (d.telemetry?.missedSearchDaily?.length >= 2
          ? wide(card('Zero-Result Search Trend (Daily)', line(d.telemetry.missedSearchDaily, (r) => r.n, 'Missed Searches')))
          : '')
        + wide(card('Recent Client JS Crash Traces & Exceptions', recentErrors.length
          ? table(
            ['Time (IST)', 'Error Message', 'Stack / URL / Line', 'User Agent'],
            recentErrors.map((e) => [
              new Date(e.at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }),
              '<b style="color:var(--bad)">' + esc(e.message) + '</b>',
              '<pre style="font-size:10px;margin:0;max-height:60px;overflow:auto">' + esc((e.url ? e.url + ':' + (e.line || 0) + ' ' : '') + (e.stack || '—')) + '</pre>',
              '<span class="muted" style="font-size:10px">' + esc(e.user_agent) + '</span>',
            ]),
            'recent-errors',
            { colTemplate: '90px 200px 1fr 180px' }
          )
          : '<div class="empty">No recent client exceptions recorded.</div>'))
        + grid([
          card('Recent Timetable Searches (' + (d.telemetry?.timetableSearchesCount || 0) + ' total)', recentSearches.length
            ? table(
              ['Time (IST)', 'From Station', 'To Station', 'Buses', 'IP'],
              recentSearches.map((s) => [
                new Date(s.at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }),
                '<b>' + esc(s.from_name || s.from_id || '—') + '</b>',
                '<b>' + esc(s.to_name || s.to_id || '—') + '</b>',
                s.total_buses === 0 ? '<span class="badge warn">0</span>' : String(s.total_buses),
                '<span class="muted" style="font-size:10px">' + esc(s.ip || '—') + '</span>',
              ]),
              'timetable-searches'
            )
            : '<div class="empty">No timetable searches recorded.</div>'),
          card('Recent PNR Lookups (' + (d.telemetry?.pnrLookupsCount || 0) + ' total)', recentPnr.length
            ? table(
              ['Time (IST)', 'PNR', 'Mobile', 'Route / Seats', 'IP'],
              recentPnr.map((r) => [
                new Date(r.at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }),
                '<b>' + esc(r.pnr) + '</b>' + (r.status ? ' <span class="badge neutral sm">' + esc(r.status) + '</span>' : ''),
                r.mobile ? '<b style="color:var(--brand)">' + esc(r.mobile) + '</b>' : '<span style="color:var(--ink-3)">—</span>',
                esc((r.route || r.vehicle || '') + (r.passengers ? ' (' + r.passengers + ')' : '') || '—'),
                '<span class="muted" style="font-size:10px">' + esc(r.ip || '—') + '</span>',
              ]),
              'pnr-lookups'
            )
            : '<div class="empty">No PNR lookups recorded.</div>'),
        ])
        + ((d.telemetry?.arrivalsTopRoutes || []).length
          ? wide(card('Top Routes by Observed Arrival Data (Arrivals Harvested)', table(
            ['Route', 'Stop', 'Observations', 'Avg Delay (min)'],
            (d.telemetry.arrivalsTopRoutes).map((r) => [
              '<span class="badge neutral">' + esc(r.route) + '</span>',
              esc(r.stop_name),
              '<b>' + r.observations + '</b>',
              r.avg_delay_min != null
                ? '<span class="badge ' + (r.avg_delay_min > 5 ? 'warn' : r.avg_delay_min > 0 ? 'brand' : 'good') + '">' + (r.avg_delay_min > 0 ? '+' : '') + r.avg_delay_min + ' min</span>'
                : '<span style="color:var(--ink-3)">—</span>',
            ]),
            'arrivals-routes',
            { colTemplate: '140px 1fr 120px 130px' }
          )))
          : '');
      },

      rawdata: () => {
        const tables = [
          'bus_positions',
          'timetable_searches',
          'pnr_lookups',
          'user_locations',
          'pickup_points',
          'missed_searches',
          'client_errors',
          'api_logs',
          'sessions',
          'events',
          'stations',
          'arrivals',
          'reports',
          'metrics',
          'alerts',
          'subscriptions',
          'state',
        ];
        return '<div class="card" style="margin-bottom:16px">'
          + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:10px">'
          + '<div><h2 style="margin:0 0 4px">SQLite Database &amp; Complete Data Inspector</h2><div class="muted">Query, search, browse and export all 17 SQLite tables in real-time</div></div>'
          + '<div style="display:flex;gap:8px;flex-wrap:wrap">'
          + '<button class="btn-sm" onclick="exportActiveTableJson()">Export ' + esc(activeRawTable) + ' (JSON)</button>'
          + '<button class="btn-sm" onclick="exportActiveTableCsv()">Export ' + esc(activeRawTable) + ' (CSV)</button>'
          + '<button class="btn-sm active" onclick="exportFullSnapshot()">Full DB Snapshot</button>'
          + '</div>'
          + '</div>'
          + '<div class="db-tabs" id="raw-db-tabs">'
          + tables.map((t) => '<button class="db-tab' + (t === activeRawTable ? ' active' : '') + '" onclick="switchRawTable(\\'' + t + '\\')">' + esc(t) + '</button>').join('')
          + '</div>'
          + '<div style="display:flex;gap:10px;align-items:center;margin-bottom:14px;flex-wrap:wrap">'
          + '<input class="probe-input" id="raw-search-input" placeholder="Search across all columns in ' + esc(activeRawTable) + '…" value="' + esc(rawSearch) + '" oninput="searchRawTable(this.value)" style="flex:1;min-width:260px">'
          + (rawSearch ? '<button class="btn-sm" onclick="searchRawTable(\\'\\')">Clear</button>' : '')
          + '</div>'
          + '<div id="raw-table-area"><div class="empty">Loading table data…</div></div>'
          + '</div>';
      },
    };

    document.getElementById('view').innerHTML = (VIEWS[activeKey] || VIEWS.overview)();
    document.querySelectorAll('#nav button').forEach((b) => {
      b.classList.toggle('on', b.dataset.view === activeKey);
    });
    document.getElementById('title').textContent =
      document.querySelector('#nav button.on')?.textContent.trim() || 'Overview';

    if (activeKey === 'overview' || activeKey === 'health') {
      initAdminFleetMap(d.buses?.activeWatched || []);
    } else if (activeKey === 'riderdemand') {
      initAdminHeatmap(d.telemetry?.userLocationsHeatmap || []);
    } else if (activeKey === 'rawdata') {
      loadRawTable(activeRawTable, rawPage);
    } else {
      destroyAdminMap();
      destroyAdminGpsMap();
    }
}

async function load() {
  const btn = document.getElementById('btn-refresh');
  if (btn) btn.classList.add('spinning');

  try {
    const res = await fetch('/admin/stats?days=' + days);
    if (res.status === 401) return location.replace('/admin');
    const d = await res.json();
    lastData = d;

    const range = d.range || { days: 1, to: 'Today', from: 'Today' };
    const server = d.server || { uptimeSec: 0, node: 'v20', version: '1.47.13', memoryMb: 0 };

    document.getElementById('stamp').textContent =
      (range.days === 1 ? range.to + ' (Today)' : (range.days === 0 || range.isAll ? 'All Time (' + range.from + ' to ' + range.to + ')' : range.from + ' to ' + range.to))
      + ' · Uptime: ' + Math.floor(server.uptimeSec / 3600) + 'h ' + Math.floor((server.uptimeSec % 3600) / 60) + 'm'
      + ' · Node ' + server.node;

    document.getElementById('side-ver').textContent = 'v' + server.version;
    document.getElementById('side-mem').textContent = server.memoryMb + ' MB RSS';
    if (document.getElementById('side-db')) {
      document.getElementById('side-db').textContent = (server.dbInfo?.dbSizeMb || 0) + ' MB DB';
    }
    document.getElementById('side-up').textContent = Math.floor(server.uptimeSec / 3600) + 'h up';

    const p = d.people || {};
    const fmtBadge = (num) => {
      const n = Number(num) || 0;
      if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
      if (n >= 10000) return (n / 1000).toFixed(1) + 'k';
      return String(n);
    };
    document.getElementById('cnt-watching').textContent = fmtBadge(d.tracker?.watching || 0);
    document.getElementById('cnt-sessions').textContent = fmtBadge(p.sessions || 0);
    document.getElementById('cnt-apilogs').textContent = fmtBadge(d.apiLogs?.total || 0);
    document.getElementById('cnt-community').textContent = fmtBadge(d.community?.reports || 0);
    document.getElementById('cnt-stations').textContent = fmtBadge(d.stations?.total || 0);

    renderCurrentView();
  } catch (err) {
    console.error('Failed to load admin stats:', err);
  } finally {
    if (btn) btn.classList.remove('spinning');
  }
}

let adminMapInstance = null;
let adminGpsMapInstance = null;

function destroyAdminMap() {
  if (adminMapInstance) {
    try { adminMapInstance.remove(); } catch {}
    adminMapInstance = null;
  }
}

function destroyAdminGpsMap() {
  if (adminGpsMapInstance) {
    try { adminGpsMapInstance.remove(); } catch {}
    adminGpsMapInstance = null;
  }
}

function initAdminFleetMap(buses) {
  destroyAdminMap();
  const el = document.getElementById('admin-fleet-map');
  if (!el || typeof L === 'undefined') return;
  if (el._leaflet_id) el._leaflet_id = null;
  el.innerHTML = '';

  try {
    adminMapInstance = L.map(el, {
      zoomControl: true,
      attributionControl: false,
    }).setView([22.4, 71.8], 7);

    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 16,
    }).addTo(adminMapInstance);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 16,
    }).addTo(adminMapInstance);

    const coords = [];
    (buses || []).forEach((b) => {
      const lat = Number(b.lat);
      const lng = Number(b.lng);
      if (!lat || !lng || isNaN(lat) || isNaN(lng)) return;
      coords.push([lat, lng]);
      const speed = Number(b.speed) || 0;
      const col = speed > 35 ? cssVar('--good') : (speed > 5 ? cssVar('--brand') : cssVar('--warn'));

      const html = '<div style="background:' + col + ';width:14px;height:14px;border-radius:50%;border:2px solid #070b12;box-shadow:0 0 10px ' + col + '"></div>';
      const markerIcon = L.divIcon({ html, className: 'bus-marker-dot', iconSize: [14, 14], iconAnchor: [7, 7] });

      const marker = L.marker([lat, lng], { icon: markerIcon }).addTo(adminMapInstance);
      marker.bindTooltip('<b>' + esc(b.plate) + '</b><br>' + speed + ' km/h · ' + esc(b.nextStop || 'Running'), {
        direction: 'top',
        className: 'admin-map-tooltip',
      });
      marker.on('click', () => inspectPlate(b.plate));
    });

    if (coords.length > 1) {
      try { adminMapInstance.fitBounds(L.latLngBounds(coords), { padding: [30, 30], maxZoom: 12 }); } catch {}
    } else if (coords.length === 1) {
      try { adminMapInstance.setView(coords[0], 10); } catch {}
    }
    setTimeout(() => { try { adminMapInstance?.invalidateSize(); } catch {} }, 150);
  } catch (err) {
    console.error('Failed to init fleet map:', err);
  }
}

function initAdminHeatmap(points) {
  destroyAdminMap();
  const el = document.getElementById('admin-demand-map');
  if (!el || typeof L === 'undefined') return;
  if (el._leaflet_id) el._leaflet_id = null;
  el.innerHTML = '';

  try {
    adminMapInstance = L.map(el, {
      zoomControl: true,
      attributionControl: false,
    }).setView([22.4, 71.8], 7);

    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 16,
    }).addTo(adminMapInstance);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 16,
    }).addTo(adminMapInstance);

    const coords = [];
    (points || []).forEach((pt) => {
      const lat = Number(pt.lat);
      const lng = Number(pt.lng);
      if (!lat || !lng || isNaN(lat) || isNaN(lng)) return;
      coords.push([lat, lng]);
      const count = Number(pt.count) || 1;
      const r = Math.min(24, Math.max(6, Math.round(Math.log2(count + 1) * 3.5)));

      // Translucent soft glow
      L.circleMarker([lat, lng], {
        radius: r * 1.6,
        fillColor: '#ec4899',
        fillOpacity: 0.18,
        stroke: false,
      }).addTo(adminMapInstance);

      // Primary core density circle
      const circle = L.circleMarker([lat, lng], {
        radius: r,
        fillColor: '#f43f5e',
        fillOpacity: 0.6,
        color: '#fda4af',
        weight: 1.5,
      }).addTo(adminMapInstance);

      // Pinpoint white center
      L.circleMarker([lat, lng], {
        radius: 2.5,
        fillColor: '#ffffff',
        fillOpacity: 0.95,
        stroke: false,
      }).addTo(adminMapInstance);

      circle.bindTooltip('<b>' + esc(pt.city || 'Gujarat') + '</b><br>' + count + ' rider location queries<br><span style="font-size:10px;color:#94a3b8">' + lat.toFixed(4) + ', ' + lng.toFixed(4) + '</span>', {
        direction: 'top',
        className: 'admin-map-tooltip',
      });
    });

    if (coords.length > 1) {
      try { adminMapInstance.fitBounds(L.latLngBounds(coords), { padding: [35, 35], maxZoom: 12 }); } catch {}
    } else if (coords.length === 1) {
      try { adminMapInstance.setView(coords[0], 10); } catch {}
    }
    setTimeout(() => { try { adminMapInstance?.invalidateSize(); } catch {} }, 150);
  } catch (err) {
    console.error('Failed to init demand heatmap:', err);
  }
}

function drawGpsTrailMap(rows) {
  destroyAdminGpsMap();
  const el = document.getElementById('admin-gps-trail-map');
  if (!el || typeof L === 'undefined') return;
  el.style.display = 'block';

  const firstValid = rows.find((r) => r.lat && r.lng);
  const initialCenter = firstValid ? [firstValid.lat, firstValid.lng] : [22.4, 71.8];
  const initialZoom = firstValid ? 13 : 7;

  adminGpsMapInstance = L.map(el, {
    zoomControl: true,
    attributionControl: false,
  }).setView(initialCenter, initialZoom);

  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 16,
  }).addTo(adminGpsMapInstance);
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 16,
  }).addTo(adminGpsMapInstance);

  const latLngs = [];
  rows.forEach((r, idx) => {
    if (!r.lat || !r.lng) return;
    latLngs.push([r.lat, r.lng]);
    const isStart = idx === rows.length - 1;
    const isLatest = idx === 0;
    if (isStart || isLatest || idx % 5 === 0 || rows.length <= 10) {
      const col = isLatest ? cssVar('--good') : (isStart ? cssVar('--brand') : cssVar('--purple'));
      const size = (isLatest || isStart) ? 14 : 9;
      const html = '<div style="background:' + col + ';width:' + size + 'px;height:' + size + 'px;border-radius:50%;border:2px solid #070b12;box-shadow:0 0 8px ' + col + '"></div>';
      const markerIcon = L.divIcon({ html, className: 'bus-marker-dot', iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
      const marker = L.marker([r.lat, r.lng], { icon: markerIcon }).addTo(adminGpsMapInstance);
      marker.bindTooltip((isLatest ? '<b>Latest Fix:</b> ' : (isStart ? '<b>Start:</b> ' : '')) + esc(r.ist_time) + '<br>' + r.speed + ' km/h · ' + esc(r.next_stop || '—'), {
        direction: 'top',
        className: 'admin-map-tooltip',
      });
    }
  });

  if (latLngs.length > 1) {
    L.polyline(latLngs, { color: cssVar('--brand'), weight: 3.5, opacity: 0.85, dashArray: '6, 6' }).addTo(adminGpsMapInstance);
    try { adminGpsMapInstance.fitBounds(L.latLngBounds(latLngs), { padding: [30, 30], maxZoom: 14 }); } catch {}
  } else if (latLngs.length === 1) {
    adminGpsMapInstance.setView(latLngs[0], 13);
  }
  setTimeout(() => { try { adminGpsMapInstance?.invalidateSize(); } catch {} }, 150);
}

function renderRadarMap(buses) {
  return '<div id="admin-fleet-map" style="height:440px;width:100%;border-radius:10px;overflow:hidden;border:1px solid var(--line);background:#09101d;"></div>';
}

function renderUserLocationsMap(points) {
  return '<div id="admin-demand-map" style="height:480px;width:100%;border-radius:10px;overflow:hidden;border:1px solid var(--line);background:#09101d;"></div>';
}

async function loadGpsTrail(plate) {
  const targetPlate = plate || document.getElementById('gps-plate-input')?.value || '';
  if (!targetPlate) return showAdminToast('Please enter a bus plate number', 'warn');
  const area = document.getElementById('gps-results-area');
  if (area) area.innerHTML = '<div class="empty">Loading GPS trail for <b>' + esc(targetPlate) + '</b>…</div>';
  try {
    const cleanPlate = targetPlate.trim().toUpperCase();
    // Stripped to A-Z0-9 the same way inspectSession() strips its id before splicing into SQL —
    // a plate is never legitimately anything else, and this is spliced into the query string
    // below rather than bound as a parameter.
    const cleanAlphanum = cleanPlate.replace(/[^A-Z0-9]/g, '');
    const res = await fetch('/admin/sql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: "SELECT id, plate, lat, lng, speed, heading, next_stop, datetime(at/1000, 'unixepoch', '+5 hours', '+30 minutes') AS ist_time FROM bus_positions WHERE UPPER(plate) LIKE '%" + cleanAlphanum + "%' OR REPLACE(REPLACE(UPPER(plate), '-', ''), ' ', '') LIKE '%" + cleanAlphanum + "%' ORDER BY at DESC LIMIT 100",
      }),
    });
    const data = await res.json();
    let rows = data.rows || [];

    // If no historical points in SQLite yet, query live telemetry from GSRTC
    if (!rows.length) {
      if (area) area.innerHTML = '<div class="empty">No historical points in database. Fetching live GPS telemetry for <b>' + esc(cleanPlate) + '</b> from GSRTC…</div>';
      try {
        const probeRes = await fetch('/admin/probe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ target: 'plate', plate: cleanPlate }),
        });
        const probeData = await probeRes.json();
        if (probeData.ok && probeData.response && probeData.response.length) {
          const liveRow = probeData.response[0];
          const lat = parseFloat(liveRow.Latitude);
          const lng = parseFloat(liveRow.Longitude);
          if (isFinite(lat) && isFinite(lng)) {
            rows = [{
              id: 'live',
              plate: cleanPlate,
              lat,
              lng,
              speed: parseFloat(liveRow.Speed) || 0,
              heading: parseFloat(liveRow.Heading) || 0,
              next_stop: liveRow.NextLocation || liveRow.LastBusStation || 'Live Now',
              ist_time: new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' (Live GSRTC Fix)',
            }];
          }
        }
      } catch {}
    }

    if (!rows.length) {
      if (area) area.innerHTML = '<div class="empty">No GPS coordinate points found for plate <b>' + esc(targetPlate) + '</b> (not currently active or tracked).</div>';
      destroyAdminGpsMap();
      const el = document.getElementById('admin-gps-trail-map');
      if (el) el.style.display = 'none';
      return;
    }

    drawGpsTrailMap(rows);
    let html = '<div style="margin-bottom:8px;font-size:12px;color:var(--ink-3)">Found <b>' + rows.length + '</b> coordinate point' + (rows.length === 1 ? '' : 's') + ':</div>';
    html += '<table class="upstream-table"><thead><tr><th>Time (IST)</th><th>Plate</th><th>Coordinates</th><th>Speed</th><th>Heading</th><th>Next Stop</th></tr></thead><tbody>';
    rows.forEach((r) => {
      html += '<tr>'
        + '<td><span class="badge neutral">' + esc(r.ist_time) + '</span></td>'
        + '<td><b>' + esc(r.plate) + '</b></td>'
        + '<td>' + esc(r.lat) + ', ' + esc(r.lng) + '</td>'
        + '<td><span class="badge ' + (r.speed > 35 ? 'good' : (r.speed > 0 ? 'brand' : 'warn')) + '">' + r.speed + ' km/h</span></td>'
        + '<td>' + r.heading + '°</td>'
        + '<td>' + esc(r.next_stop || '—') + '</td>'
        + '</tr>';
    });
    html += '</tbody></table>';
    if (area) area.innerHTML = html;
  } catch (err) {
    if (area) area.innerHTML = '<div class="empty" style="color:var(--bad)">Failed to load GPS trail: ' + esc(err.message) + '</div>';
  }
}

function switchRawTable(tableName) {
  activeRawTable = tableName;
  rawPage = 1;
  rawSearch = '';
  document.querySelectorAll('.db-tab').forEach((t) => t.classList.toggle('active', t.textContent.trim() === tableName));
  loadRawTable(tableName, 1);
}

async function exportFullSnapshot() {
  if (!lastData) return showAdminToast('Data not loaded yet', 'warn');
  const full = { exported_at: new Date().toISOString(), stats: lastData };
  const blob = new Blob([JSON.stringify(full, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'st-tracker-full-export-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
  showAdminToast('Full database snapshot exported!', 'good');
}

function renderUpstreamTable(list) {
  if (!list || !list.length) return '<div class="empty">No upstream GSRTC telemetry recorded.</div>';
  return '<table class="upstream-table">'
    + '<thead><tr>'
    + '<th>Service / Method</th>'
    + '<th>Status</th>'
    + '<th>Total Calls</th>'
    + '<th>Data Errors</th>'
    + '<th>Median Latency</th>'
    + '<th>Recent Probes</th>'
    + '</tr></thead><tbody>'
    + list.map((u) => {
      const stateBadge = u.state === 'ok' ? '<span class="badge good">Operational</span>'
        : (u.state === 'degraded' ? '<span class="badge warn">Degraded</span>'
          : '<span class="badge bad">Down</span>');
      return '<tr>'
        + '<td><b>' + esc(u.name) + '</b><div style="font-size:11px;color:var(--ink-3);font-family:var(--font-mono)">' + esc(u.id) + '</div></td>'
        + '<td>' + stateBadge + '</td>'
        + '<td><b>' + u.calls + '</b></td>'
        + '<td>' + (u.dataErrors ? '<span class="badge bad">' + u.dataErrors + ' bad</span>' : '<span style="color:var(--ink-3)">0</span>') + '</td>'
        + '<td>' + (u.medianMs != null ? '<b>' + u.medianMs + ' ms</b>' : '<span style="color:var(--ink-3)">—</span>') + '</td>'
        + '<td><div class="beats-row">'
        + Array.from({ length: 16 }).map(() => '<span class="beat ' + (u.state === 'ok' ? 'ok' : (u.state === 'degraded' ? 'slow' : 'fail')) + '"></span>').join('')
        + '</div></td>'
        + '</tr>';
    }).join('')
    + '</tbody></table>';
}

function renderWatchedFleetTable(list) {
  if (!list || !list.length) return '<div class="empty">No fleet vehicles currently watched in memory.</div>';
  return table(
    ['Plate', 'Fixes Count', 'Speed', 'Failures', 'Next Location', 'Coordinates', 'Last Polled'],
    list.map((w) => [
      '<span class="badge brand"' + plateAttrs(w.plate) + '>' + esc(w.plate) + '</span>',
      '<span class="badge neutral">' + w.fixes + ' fixes</span>',
      w.speed > 0 ? '<span class="badge good">' + w.speed + ' km/h</span>' : '<span style="color:var(--ink-3)">0 km/h</span>',
      // Consecutive poll failures before this plate is backed off — an early warning for a
      // single flaky bus (or, if many rows climb together, the whole upstream going bad).
      w.failures > 0 ? '<span class="badge warn">' + w.failures + '</span>' : '<span style="color:var(--ink-3)">0</span>',
      esc(w.nextLocation || '—'),
      w.lat ? w.lat.toFixed(4) + ', ' + w.lng.toFixed(4) : '<span style="color:var(--ink-3)">—</span>',
      w.lastPolled ? Math.round((Date.now() - w.lastPolled) / 1000) + 's ago' : '—',
    ]),
    'watchedfleet',
    { colTemplate: '130px 100px 90px 90px 1fr 140px 100px' }
  );
}

function renderCohortMatrix(cohorts) {
  if (!cohorts || !cohorts.length) return '<div class="empty">Cohort analysis requires at least two days of user activity.</div>';
  return '<table class="cohort-grid">'
    + '<thead><tr><th>First Seen Day</th><th>Total Devices</th><th>Returned Later</th><th>Retention Rate</th></tr></thead>'
    + '<tbody>'
    + cohorts.map((c) => {
      const pct = c.devices ? Math.round((c.returned / c.devices) * 100) : 0;
      const cellBg = pct > 40 ? 'var(--good-bg);color:var(--good)' : (pct > 15 ? 'var(--warn-bg);color:var(--warn)' : 'var(--panel-2);color:var(--ink-2)');
      return '<tr>'
        + '<td><b>' + esc(c.day) + '</b></td>'
        + '<td>' + c.devices + '</td>'
        + '<td>' + c.returned + '</td>'
        + '<td><span class="cohort-cell" style="background:' + cellBg + '">' + pct + '%</span></td>'
        + '</tr>';
    }).join('')
    + '</tbody></table>';
}

// Live table search
document.addEventListener('input', (e) => {
  const filterId = e.target.dataset?.filter;
  if (!filterId) return;
  const q = e.target.value.trim().toLowerCase();
  const rows = [...document.querySelectorAll('#t-' + filterId + ' .tr[data-k]')];
  let visible = 0;
  rows.forEach((row) => {
    const match = row.dataset.k.includes(q);
    row.style.display = match ? '' : 'none';
    if (match) visible += 1;
  });
  const countEl = document.getElementById('count-' + filterId);
  if (countEl) countEl.textContent = 'Showing ' + visible + ' of ' + rows.length + ' records';
});

// Table column sorting
// Plate buttons, wherever a view drew them — see plateAttrs(). Delegated because the views
// re-render wholesale on every load(), so anything bound to an individual element would be
// thrown away with it.
document.addEventListener('click', (e) => {
  const el = e.target.closest('.js-plate[data-plate]');
  if (el) inspectPlate(el.dataset.plate);
});

document.addEventListener('click', (e) => {
  const h = e.target.closest('[data-sort]');
  if (!h) return;
  const tbl = h.closest('.tbl');
  if (!tbl) return;
  const i = Number(h.dataset.sort);
  const asc = tbl.dataset.asc === String(i);
  tbl.dataset.asc = asc ? '' : String(i);

  tbl.querySelectorAll('.tr.th span').forEach((span, idx) => {
    const text = span.textContent.replace(' ⇕', '').replace(' ▲', '').replace(' ▼', '').trim();
    span.textContent = text + (idx === i ? (asc ? ' ▲' : ' ▼') : ' ⇕');
  });

  const rows = [...tbl.querySelectorAll('.tr[data-k]')];
  rows.sort((a, b) => {
    const x = a.children[i].textContent.trim();
    const y = b.children[i].textContent.trim();
    const nx = Number(x.replace(/[^0-9.-]+/g, ''));
    const ny = Number(y.replace(/[^0-9.-]+/g, ''));
    const isNum = !Number.isNaN(nx) && !Number.isNaN(ny) && x !== '' && y !== '';
    return asc ? (isNum ? nx - ny : x.localeCompare(y)) : (isNum ? ny - nx : y.localeCompare(x));
  });
  rows.forEach((r) => tbl.appendChild(r));
});

// Mobile menu drawer open/close
function openMobileMenu() {
  document.getElementById('side-nav')?.classList.add('open');
  document.getElementById('side-backdrop')?.classList.add('open');
  document.body.style.overflow = 'hidden';
}
function closeMobileMenu() {
  document.getElementById('side-nav')?.classList.remove('open');
  document.getElementById('side-backdrop')?.classList.remove('open');
  document.body.style.overflow = '';
}
document.getElementById('mobile-menu-btn')?.addEventListener('click', openMobileMenu);
document.getElementById('mobile-menu-close')?.addEventListener('click', closeMobileMenu);
document.getElementById('side-backdrop')?.addEventListener('click', closeMobileMenu);

// Navigation tab click
document.getElementById('nav').addEventListener('click', (e) => {
  const b = e.target.closest('[data-view]');
  if (!b) return;
  const next = b.dataset.view;
  closeMobileMenu();
  // Setting location.hash fires 'hashchange', which renders — unless the hash isn't actually
  // changing (re-clicking the tab you're already on), in which case that event never fires and
  // this is the only render. Doing both unconditionally double-rendered (and double-fetched)
  // every ordinary nav click.
  const changed = view !== next;
  view = next;
  location.hash = view;
  if (!changed) { if (lastData) renderCurrentView(); else load(); }
});

// Hash change listener (Back/Forward / Direct links)
window.addEventListener('hashchange', () => {
  view = getActiveViewKey();
  closeMobileMenu();
  if (lastData) renderCurrentView();
  else load();
});

// Window resize handler (invalidate Leaflet map dimensions)
let resizeDebounce = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeDebounce);
  resizeDebounce = setTimeout(() => {
    if (adminMapInstance) { try { adminMapInstance.invalidateSize(); } catch {} }
    if (adminGpsMapInstance) { try { adminGpsMapInstance.invalidateSize(); } catch {} }
  }, 200);
});

// Time range click
document.getElementById('range').addEventListener('click', (e) => {
  const b = e.target.closest('[data-days]');
  if (!b) return;
  days = Number(b.dataset.days);
  document.querySelectorAll('#range button').forEach((x) => x.classList.toggle('on', x === b));
  load();
});

// Live auto-refresh toggle
document.getElementById('live-toggle').addEventListener('click', () => {
  autoRefresh = !autoRefresh;
  const pill = document.getElementById('live-toggle');
  pill.classList.toggle('active', autoRefresh);
  document.getElementById('live-text').textContent = autoRefresh ? 'LIVE (20s)' : 'PAUSED';
});

// Manual refresh button
document.getElementById('btn-refresh').addEventListener('click', () => {
  load();
});

// Station click inspection
document.addEventListener('click', (e) => {
  const el = e.target.closest('.js-station[data-station]');
  if (el) inspectStation(el.dataset.station);
});

// Command Palette Logic
const COMMANDS = [
  { id: 'overview', title: 'Overview', icon: '📊', sub: 'KPIs, growth curves & live fleet status', key: '1' },
  { id: 'health', title: 'Telemetry & Radar', icon: '🛰️', sub: 'Live GPS fleet map & upstream state', key: '2' },
  { id: 'apilogs', title: 'API Traffic & Probe', icon: '⚡', sub: 'Instant GSRTC endpoint diagnostic probe', key: '3' },
  { id: 'people', title: 'Audience & Riders', icon: '👥', sub: 'Device cohorts, retention & technology', key: '4' },
  { id: 'sessions', title: 'Journeys & Sessions', icon: '🧭', sub: 'Live rider user journey stream', key: '5' },
  { id: 'buses', title: 'Buses & Timetables', icon: '🚌', sub: 'Active vehicle lookups & timetable catalog', key: '6' },
  { id: 'community', title: 'Reports & Alerts', icon: '🔔', sub: 'Crowdsourced reports & push alerts', key: '7' },
  { id: 'stations', title: 'Stations & Gazetteer', icon: '🚏', sub: 'Gujarat bus stands & coordinate gazetteer', key: '8' },
  { id: 'userflows', title: 'User Flows & Drops', icon: '📈', sub: 'Funnel stages & screen navigation drops', key: '9' },
  { id: 'riderdemand', title: 'Rider Heatmap', icon: '🔥', sub: 'Commuter density & station origin demand', key: '0' },
  { id: 'gpstracks', title: 'GPS Tracks Archive', icon: '🗺️', sub: 'Historical vehicle movement breadcrumbs', key: 'G' },
  { id: 'searchintel', title: 'Search Intel & Crashes', icon: '🔍', sub: 'Zero-result queries & client crash logs', key: 'C' },
  { id: 'sqlstudio', title: 'SQL Query Studio', icon: '💻', sub: 'Execute direct SQL against SQLite engine', key: 'S' },
  { id: 'rawdata', title: 'All Data Explorer', icon: '💾', sub: 'Inspect raw tables with CSV export', key: 'D' },
];

let cmdSelectedIndex = 0;
let cmdCurrentList = [];

function openCmdPalette() {
  const overlay = document.getElementById('cmd-overlay');
  const pal = document.getElementById('cmd-palette');
  const input = document.getElementById('cmd-input');
  if (!overlay || !pal || !input) return;
  overlay.classList.add('open');
  pal.classList.add('open');
  input.value = '';
  renderCmdList('');
  setTimeout(() => input.focus(), 50);
}

function closeCmdPalette() {
  document.getElementById('cmd-overlay')?.classList.remove('open');
  document.getElementById('cmd-palette')?.classList.remove('open');
}

function renderCmdList(query) {
  const listEl = document.getElementById('cmd-list');
  if (!listEl) return;
  const q = (query || '').trim().toLowerCase();
  
  let items = [];
  if (!q) {
    items = COMMANDS.map((c) => ({
      type: 'view',
      id: c.id,
      title: c.title,
      icon: c.icon,
      sub: c.sub,
      badge: c.key,
      action: () => { location.hash = c.id; closeCmdPalette(); }
    }));
  } else {
    // Check if query looks like a bus plate
    const isPlate = /^[a-z0-9-]+$/i.test(q) && (q.length >= 3 || /^\d{4}$/.test(q));
    if (isPlate) {
      const cleanQ = q.toUpperCase();
      items.push({
        type: 'bus',
        title: 'Inspect Bus ' + cleanQ,
        icon: '🚌',
        sub: 'Open vehicle telemetry & live tracker',
        badge: 'BUS',
        action: () => { inspectPlate(cleanQ); closeCmdPalette(); }
      });
      items.push({
        type: 'gps',
        title: 'Load GPS Trail for ' + cleanQ,
        icon: '🛰️',
        sub: 'Plot movement breadcrumbs on map',
        badge: 'GPS',
        action: () => {
          location.hash = 'gpstracks';
          closeCmdPalette();
          setTimeout(() => {
            const inp = document.getElementById('gps-plate-input');
            if (inp) { inp.value = cleanQ; loadGpsTrail(cleanQ); }
          }, 150);
        }
      });
    }

    // Match views
    COMMANDS.forEach((c) => {
      if (c.title.toLowerCase().includes(q) || c.sub.toLowerCase().includes(q) || c.id.toLowerCase().includes(q)) {
        items.push({
          type: 'view',
          id: c.id,
          title: c.title,
          icon: c.icon,
          sub: c.sub,
          badge: c.key,
          action: () => { location.hash = c.id; closeCmdPalette(); }
        });
      }
    });

    // Check station matches
    if (q.length >= 2) {
      items.push({
        type: 'station',
        title: 'Inspect Station: ' + query.trim(),
        icon: '🚏',
        sub: 'View transit node details',
        badge: 'STATION',
        action: () => { inspectStation(query.trim()); closeCmdPalette(); }
      });
    }
  }

  cmdCurrentList = items;
  cmdSelectedIndex = 0;

  if (!items.length) {
    listEl.innerHTML = '<div class="empty" style="padding:24px">No matching commands, vehicles, or stations found.</div>';
    return;
  }

  listEl.innerHTML = items.map((item, idx) => {
    const isSel = idx === cmdSelectedIndex;
    return '<div class="cmd-item' + (isSel ? ' selected' : '') + '" data-cmd-idx="' + idx + '">'
      + '  <div class="cmd-item-left">'
      + '    <span class="cmd-item-icon">' + item.icon + '</span>'
      + '    <span class="cmd-item-title">' + esc(item.title) + '</span>'
      + '    <span class="cmd-item-sub">' + esc(item.sub || '') + '</span>'
      + '  </div>'
      + '  <span class="cmd-badge">' + esc(item.badge || '↵') + '</span>'
      + '</div>';
  }).join('');
}

document.getElementById('btn-cmd-palette')?.addEventListener('click', openCmdPalette);
document.getElementById('cmd-overlay')?.addEventListener('click', closeCmdPalette);
document.getElementById('cmd-input')?.addEventListener('input', (e) => renderCmdList(e.target.value));
document.getElementById('cmd-input')?.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (cmdCurrentList.length) {
      cmdSelectedIndex = (cmdSelectedIndex + 1) % cmdCurrentList.length;
      updateCmdSelection();
    }
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    if (cmdCurrentList.length) {
      cmdSelectedIndex = (cmdSelectedIndex - 1 + cmdCurrentList.length) % cmdCurrentList.length;
      updateCmdSelection();
    }
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (cmdCurrentList[cmdSelectedIndex]) {
      cmdCurrentList[cmdSelectedIndex].action();
    }
  } else if (e.key === 'Escape') {
    closeCmdPalette();
  }
});

function updateCmdSelection() {
  document.querySelectorAll('.cmd-item').forEach((el, idx) => {
    el.classList.toggle('selected', idx === cmdSelectedIndex);
    if (idx === cmdSelectedIndex) el.scrollIntoView({ block: 'nearest' });
  });
}

document.getElementById('cmd-list')?.addEventListener('click', (e) => {
  const itemEl = e.target.closest('.cmd-item[data-cmd-idx]');
  if (!itemEl) return;
  const idx = Number(itemEl.dataset.cmdIdx);
  if (cmdCurrentList[idx]) cmdCurrentList[idx].action();
});

// Global keyboard shortcuts: ⌘K or '/' opens palette, 'Escape' closes modals
window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openCmdPalette();
  } else if (e.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
    e.preventDefault();
    openCmdPalette();
  } else if (e.key === 'Escape') {
    closeCmdPalette();
    closeDrawer();
  }
});

// Sign out button
document.getElementById('out')?.addEventListener('click', async () => {
  await fetch('/admin/logout', { method: 'POST' });
  location.replace('/admin');
});

load();
refreshTimer = setInterval(() => {
  if (autoRefresh) load();
}, 20000);
</script>
</body></html>`;
}
