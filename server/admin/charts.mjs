/**
 * The admin dashboard's chart engine — hand-built, no dependency, matching this codebase's
 * consistent no-CDN convention (Leaflet is vendored locally; nothing here pulls from a CDN
 * either). Exported as a JS source string spliced into the dashboard's one inline <script>,
 * same technique the rest of server/admin uses.
 *
 * Line/area charts are canvas-based rather than SVG so they stay fast at any data size: above
 * a point-count threshold, series are downsampled (min/max-preserving bucket sampling) before
 * ever touching the canvas, so an "All time" range never renders or hit-tests thousands of raw
 * points. Every chart gets a real hover: a shared tooltip singleton, a ResizeObserver so charts
 * redraw correctly when their container's size changes (not just at first paint), and devicePixelRatio
 * scaling so they stay crisp on retina displays.
 */
export const CHARTS_JS = `
const Charts = (() => {
  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }
  // Canvas color parsing does not understand CSS var() references (unlike real CSS
  // properties, where the browser resolves them) — callers pass series colors as literal
  // 'var(--accent)' strings for readability, so resolve those to a real color value here
  // before they ever reach a canvas API like addColorStop/strokeStyle/fillStyle.
  function resolveColor(c) {
    const m = /^var\\((--[\\w-]+)\\)$/.exec(String(c || '').trim());
    return m ? cssVar(m[1]) : c;
  }

  // One shared tooltip element per chart container, created lazily and positioned absolutely
  // within it. Container must have position:relative (chart-canvas-wrap / bar-chart-wrap do).
  function tooltipFor(container) {
    let tt = container.querySelector(':scope > .chart-tooltip');
    if (!tt) {
      tt = document.createElement('div');
      tt.className = 'chart-tooltip';
      container.appendChild(tt);
    }
    return tt;
  }
  function showTooltip(tt, container, x, y, html) {
    tt.innerHTML = html;
    tt.style.left = x + 'px';
    tt.style.top = Math.max(28, y) + 'px';
    tt.classList.add('show');
  }
  function hideTooltip(tt) { tt.classList.remove('show'); }

  /** Downsamples to at most maxPoints, preserving local min/max so peaks are never smoothed away. */
  function downsample(points, maxPoints) {
    if (points.length <= maxPoints) return points;
    const bucketSize = Math.ceil(points.length / maxPoints);
    const out = [];
    for (let i = 0; i < points.length; i += bucketSize) {
      const bucket = points.slice(i, i + bucketSize);
      let lo = bucket[0], hi = bucket[0];
      for (const p of bucket) { if (p.y < lo.y) lo = p; if (p.y > hi.y) hi = p; }
      if (lo.x <= hi.x) { out.push(lo); if (hi !== lo) out.push(hi); } else { out.push(hi); if (lo !== hi) out.push(lo); }
    }
    return out;
  }

  function niceStep(rawStep) {
    const mag = Math.pow(10, Math.floor(Math.log10(Math.max(rawStep, 1e-9))));
    const norm = rawStep / mag;
    const step = norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10;
    return step * mag;
  }

  function resizeCanvas(canvas) {
    // A canvas with no parent yet, or one sized 0x0 (e.g. display:none), still needs a sane
    // fallback so drawing code never divides by zero.
    const rect = (canvas.parentElement && canvas.parentElement.getBoundingClientRect)
      ? canvas.parentElement.getBoundingClientRect() : { width: 0, height: 0 };
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  /**
   * Multi-series line/area chart. \`series\` = [{ label, color, points: [{x, y, xLabel}] }].
   * \`opts.formatY\` formats the axis + tooltip value. Handles 1 or 2 overlaid series (the
   * growth-trend chart needs both devices and sessions on one card).
   */
  function line(container, series, opts = {}) {
    container.innerHTML = '';
    const canvas = document.createElement('canvas');
    container.appendChild(canvas);
    const tt = tooltipFor(container);
    const formatY = opts.formatY || ((v) => Math.round(v).toLocaleString());
    const maxPoints = opts.maxPoints || 180;
    const sSeries = series.filter((s) => s.points && s.points.length).map((s) => ({
      ...s, points: downsample(s.points.map((p, i) => ({ ...p, i })), maxPoints),
    }));

    function draw() {
      const { ctx, w, h } = resizeCanvas(canvas);
      ctx.clearRect(0, 0, w, h);
      if (!sSeries.length || !sSeries[0].points.length) {
        ctx.fillStyle = cssVar('--ink-3'); ctx.font = '12px ' + cssVar('--font');
        ctx.fillText('No data in this range', 8, h / 2);
        return;
      }
      const padL = 34, padR = 8, padT = 10, padB = 18;
      const plotW = Math.max(1, w - padL - padR), plotH = Math.max(1, h - padT - padB);
      const allY = sSeries.flatMap((s) => s.points.map((p) => p.y));
      let maxY = Math.max(1, ...allY);
      const step = niceStep(maxY / 4);
      maxY = Math.ceil(maxY / step) * step || step;
      const n = sSeries[0].points.length;
      const xAt = (i) => padL + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
      const yAt = (v) => padT + plotH - (v / maxY) * plotH;

      // grid + y labels
      ctx.strokeStyle = cssVar('--border'); ctx.lineWidth = 1; ctx.font = '10px ' + cssVar('--font');
      ctx.fillStyle = cssVar('--ink-3');
      for (let gy = 0; gy <= maxY; gy += step) {
        const y = yAt(gy);
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
        ctx.fillText(formatY(gy), 2, y + 3);
      }

      sSeries.forEach((s, si) => {
        const color = resolveColor(s.color) || cssVar('--accent');
        // area
        ctx.beginPath();
        s.points.forEach((p, i) => { const x = xAt(i), y = yAt(p.y); i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); });
        ctx.lineTo(xAt(s.points.length - 1), yAt(0)); ctx.lineTo(xAt(0), yAt(0)); ctx.closePath();
        const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
        grad.addColorStop(0, color + '33'); grad.addColorStop(1, color + '02');
        ctx.fillStyle = grad; ctx.fill();
        // line
        ctx.beginPath();
        s.points.forEach((p, i) => { const x = xAt(i), y = yAt(p.y); i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); });
        ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
      });

      // x-axis: first/last label only, to stay legible at any width
      ctx.fillStyle = cssVar('--ink-3'); ctx.font = '10px ' + cssVar('--font');
      const first = sSeries[0].points[0], last = sSeries[0].points[sSeries[0].points.length - 1];
      if (first?.xLabel) ctx.fillText(first.xLabel, padL, h - 4);
      if (last?.xLabel) {
        const tw = ctx.measureText(last.xLabel).width;
        ctx.fillText(last.xLabel, Math.max(padL, w - padR - tw), h - 4);
      }
      canvas._plot = { padL, padR, padT, padB, plotW, plotH, xAt, yAt, n };
    }

    function onMove(e) {
      const plot = canvas._plot;
      if (!plot || !sSeries.length) return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const rel = (mx - plot.padL) / plot.plotW;
      const idx = Math.max(0, Math.min(plot.n - 1, Math.round(rel * (plot.n - 1))));
      if (mx < plot.padL - 10 || mx > rect.width - plot.padR + 10) { hideTooltip(tt); return; }
      const px = plot.xAt(idx);
      const lines = sSeries.map((s) => {
        const p = s.points[idx]; if (!p) return '';
        return '<div style="display:flex;align-items:center;gap:6px"><span style="width:7px;height:7px;border-radius:2px;background:' + (s.color || cssVar('--accent')) + ';display:inline-block"></span>' + esc(s.label) + ': <b>' + formatY(p.y) + '</b></div>';
      }).join('');
      const xLabel = sSeries[0].points[idx]?.xLabel || '';
      showTooltip(tt, container, px, plot.yAt(Math.max(...sSeries.map((s) => s.points[idx]?.y || 0))) - 8,
        '<div class="tt-sub">' + esc(xLabel) + '</div>' + lines);
    }
    canvas.addEventListener('mousemove', onMove);
    canvas.addEventListener('mouseleave', () => hideTooltip(tt));
    canvas.addEventListener('touchstart', (e) => { if (e.touches[0]) onMove({ clientX: e.touches[0].clientX }); }, { passive: true });

    draw();
    const ro = new ResizeObserver(() => draw());
    ro.observe(container);
    return { redraw: draw, stop: () => ro.disconnect() };
  }

  /** 24-hour histogram with hover. rows = [{hour:'00'..'23', n}]. */
  function hours(container, rows, opts = {}) {
    const byHour = new Map(rows.map((r) => [String(r.key ?? r.hour).padStart(2, '0'), r.n]));
    const max = Math.max(1, ...rows.map((r) => r.n));
    const peakHour = rows.reduce((a, b) => (b.n > (a?.n || 0) ? b : a), null)?.key;
    container.innerHTML = '<div class="hours"></div><div class="hours-axis"><span>12am</span><span>6am</span><span>12pm</span><span>6pm</span><span>11pm</span></div>';
    const wrap = container.querySelector('.hours');
    const tt = tooltipFor(container);
    for (let h = 0; h < 24; h++) {
      const hh = String(h).padStart(2, '0');
      const n = byHour.get(hh) || 0;
      const i = document.createElement('i');
      i.style.height = Math.max(2, (n / max) * 100) + '%';
      if (String(peakHour).padStart(2, '0') === hh) i.classList.add('peak');
      else if (n > max * 0.4) i.classList.add('busy');
      i.addEventListener('mouseenter', (e) => {
        const r = wrap.getBoundingClientRect(), ir = i.getBoundingClientRect();
        showTooltip(tt, container, ir.left - r.left + ir.width / 2, ir.top - r.top, '<b>' + n.toLocaleString() + '</b> events <div class="tt-sub">' + hh + ':00</div>');
      });
      i.addEventListener('mouseleave', () => hideTooltip(tt));
      wrap.appendChild(i);
    }
  }

  /** Horizontal bar list with hover tooltip + optional row click. rows = [{key, n}]. */
  function bars(container, rows, opts = {}) {
    if (!rows || !rows.length) { container.innerHTML = '<div class="empty">' + (opts.emptyText || 'No data yet') + '</div>'; return; }
    const cap = opts.cap || 8;
    let expanded = false;
    const max = Math.max(1, ...rows.map((r) => r.n));
    function render() {
      const visible = expanded ? rows : rows.slice(0, cap);
      container.innerHTML = visible.map((r) => {
        const pct = Math.max(2, Math.round((r.n / max) * 100));
        const clickable = opts.onClick ? ' clickable' : '';
        return '<div class="row' + clickable + '" data-key="' + esc(String(r.key)) + '" title="' + esc(String(r.key)) + ': ' + r.n.toLocaleString() + (r.sub ? ' · ' + esc(r.sub) : '') + '">' +
          '<span class="name">' + esc(String(r.key)) + (r.sub ? ' <span style="color:var(--ink-3);font-size:11px">' + esc(r.sub) + '</span>' : '') + '</span>' +
          '<span class="bar-bg"><span class="bar" style="width:' + pct + '%"></span></span>' +
          '<span class="n">' + r.n.toLocaleString() + '</span></div>';
      }).join('') + (rows.length > cap ? '<button class="show-more-btn" type="button">' + (expanded ? 'Show fewer' : 'Show all ' + rows.length) + '</button>' : '');
      const more = container.querySelector('.show-more-btn');
      if (more) more.addEventListener('click', () => { expanded = !expanded; render(); });
      if (opts.onClick) {
        container.querySelectorAll('.row.clickable').forEach((el) => {
          el.addEventListener('click', () => opts.onClick(el.dataset.key));
        });
      }
    }
    render();
  }

  /** Funnel steps: [{label, n}], first step is 100%. */
  function funnel(container, steps) {
    if (!steps.length || !steps[0].n) { container.innerHTML = '<div class="empty">No data yet</div>'; return; }
    const first = steps[0].n;
    container.innerHTML = steps.map((s, i) => {
      const pct = first ? Math.round((s.n / first) * 100) : 0;
      const prev = i > 0 ? steps[i - 1].n : s.n;
      const dropN = prev - s.n;
      const dropPct = prev ? Math.round((dropN / prev) * 100) : 0;
      return '<div class="step" title="' + esc(s.label) + ': ' + s.n.toLocaleString() + ' (' + pct + '% of step 1)">' +
        '<div class="step-top"><span>' + esc(s.label) + '</span><b>' + s.n.toLocaleString() + ' &middot; ' + pct + '%</b></div>' +
        '<div class="step-bar"><i style="width:' + Math.max(2, pct) + '%"></i></div>' +
        (i > 0 && dropN > 0 ? '<div class="step-drop">&minus;' + dropN.toLocaleString() + ' dropped off (' + dropPct + '%)</div>' : '') +
        '</div>';
    }).join('');
  }

  /** Donut chart with hover — for small category breakdowns (e.g. coordinate source). */
  function donut(container, rows, opts = {}) {
    container.innerHTML = '';
    const canvas = document.createElement('canvas');
    container.appendChild(canvas);
    const tt = tooltipFor(container);
    const palette = opts.colors || [cssVar('--accent'), cssVar('--good'), cssVar('--purple'), cssVar('--warn'), cssVar('--bad'), cssVar('--ink-muted')];
    const total = rows.reduce((a, r) => a + r.n, 0) || 1;
    let segs = [];
    function draw() {
      const { ctx, w, h } = resizeCanvas(canvas);
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2, rOuter = Math.min(w, h) / 2 - 4, rInner = rOuter * 0.62;
      let a0 = -Math.PI / 2;
      segs = [];
      rows.forEach((r, i) => {
        const a1 = a0 + (r.n / total) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(cx, cy, rOuter, a0, a1);
        ctx.arc(cx, cy, rInner, a1, a0, true);
        ctx.closePath();
        ctx.fillStyle = palette[i % palette.length];
        ctx.fill();
        segs.push({ a0, a1, r, color: palette[i % palette.length] });
        a0 = a1;
      });
      ctx.fillStyle = cssVar('--ink'); ctx.font = '700 15px ' + cssVar('--font'); ctx.textAlign = 'center';
      ctx.fillText(total.toLocaleString(), cx, cy + 5);
      ctx.textAlign = 'left';
      canvas._donut = { cx, cy, rOuter, rInner };
    }
    canvas.addEventListener('mousemove', (e) => {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
      const d = canvas._donut; if (!d) return;
      const dx = x - d.cx, dy = y - d.cy, dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < d.rInner || dist > d.rOuter) { hideTooltip(tt); return; }
      let ang = Math.atan2(dy, dx); if (ang < -Math.PI / 2) ang += Math.PI * 2;
      const seg = segs.find((s) => ang >= s.a0 && ang < s.a1);
      if (!seg) { hideTooltip(tt); return; }
      const pct = Math.round((seg.r.n / total) * 100);
      showTooltip(tt, container, x, y - 8, '<span style="color:' + seg.color + '">&#9679;</span> ' + esc(String(seg.r.key)) + ': <b>' + seg.r.n.toLocaleString() + '</b> (' + pct + '%)');
    });
    canvas.addEventListener('mouseleave', () => hideTooltip(tt));
    draw();
    const ro = new ResizeObserver(() => draw());
    ro.observe(container);
    return { redraw: draw, stop: () => ro.disconnect() };
  }

  return { line, hours, bars, funnel, donut, downsample };
})();
`;
