/* Shared UI plumbing: escaping, formatting, toasts, the bottom sheet, and the
   keyboard-accessible autocomplete used by both the plate and station fields. */

import { icon } from './icons.js';
import { t, getLang } from './i18n.js';
import * as haptics from './haptics.js';
import { istNowMinutes } from './insight.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Everything from the upstream API is untrusted text — always escape before innerHTML. */
export function esc(v) {
  if (v == null) return '';
  return String(v).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Upstream uses the literal string "N/A" for missing values. */
export const clean = (v) => {
  const s = (v ?? '').toString().trim();
  return !s || s === 'N/A' || s === 'null' || s === '0' ? '' : s;
};
export const dash = (v) => clean(v) || '—';

/* ------------------------------------------------------------------ format */
const nf = (opts) => new Intl.NumberFormat(getLang() === 'gu' ? 'gu-IN' : 'en-IN', opts);

export const num = (n, d = 0) => nf({ minimumFractionDigits: d, maximumFractionDigits: d }).format(n);

export function distance(km) {
  if (!isFinite(km)) return '';
  return km < 1 ? `${num(Math.round(km * 1000))} m` : `${num(km, km < 10 ? 1 : 0)} ${t('km')}`;
}

export function clockTime(d = new Date()) {
  return d.toLocaleTimeString(getLang() === 'gu' ? 'gu-IN' : 'en-IN',
    { hour: '2-digit', minute: '2-digit' });
}

export function since(ts) {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 10) return t('justNow');
  if (s < 60) return t('secsAgo', { n: s });
  return t('minsAgo', { n: Math.round(s / 60) });
}

/** "04:15:00" -> "4h 15m"; "00:29" -> "29m" */
export function duration(hms) {
  const s = clean(hms);
  if (!s) return '';
  const p = s.split(':').map(Number);
  if (p.some(Number.isNaN)) return '';
  const [h, m] = p.length >= 3 ? p : [p[0], p[1] || 0];
  if (!h && !m) return '';
  return h ? `${h}h${m ? ` ${m}m` : ''}` : `${m}m`;
}

/** "12:30 AM" or "14:30" -> minutes since midnight, for sorting. */
export function timeToMinutes(str) {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i.exec(clean(str));
  if (!m) return Number.MAX_SAFE_INTEGER;
  let h = +m[1];
  if (m[3]) {
    h = h % 12;
    if (/pm/i.test(m[3])) h += 12;
  }
  return h * 60 + +m[2];
}

/**
 * A timetable time against the clock right now: "in 12 min", "due now", "left 4 min ago".
 * Returns null when the time cannot be read. `minutes` is signed — negative means it has gone.
 * Accounts for midnight wrap-around and operates in Indian Standard Time (IST).
 */
export function untilDeparture(clockValue, now = new Date()) {
  const target = timeToMinutes(clockValue);
  if (target === Number.MAX_SAFE_INTEGER) return null;
  const current = istNowMinutes(now);
  let diff = target - current;
  if (diff < -720) diff += 1440;
  else if (diff > 720) diff -= 1440;

  // Past a certain point "left 713 min ago" is noise — the clock time already says it.
  if (diff <= -90) return { minutes: diff, label: '', state: 'gone' };
  if (diff <= -6) return { minutes: diff, label: t('alreadyLeft', { n: Math.abs(diff) }), state: 'gone' };
  if (diff <= 1) return { minutes: diff, label: t('dueNow'), state: 'soon' };
  if (diff < 60) return { minutes: diff, label: t('inMinutes', { n: diff }), state: diff <= 20 ? 'soon' : 'ok' };
  return {
    minutes: diff,
    label: t('inHours', { h: Math.floor(diff / 60), m: diff % 60 }),
    state: 'ok',
  };
}

const IST_YMD = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
});

export const ymd = (d = new Date()) => {
  try {
    return IST_YMD.format(d);
  } catch {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
};

export function parseDateMs(raw) {
  const s = clean(raw);
  if (!s) return null;
  const dmyMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})[T ](\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s);
  const isoMatch = dmyMatch ? null : /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s);
  const parts = dmyMatch
    ? { yr: dmyMatch[3], mo: dmyMatch[2], da: dmyMatch[1], hr: dmyMatch[4], mn: dmyMatch[5], sc: dmyMatch[6] || 0 }
    : isoMatch
      ? { yr: isoMatch[1], mo: isoMatch[2], da: isoMatch[3], hr: isoMatch[4], mn: isoMatch[5], sc: isoMatch[6] || 0 }
      : null;
  if (!parts) return null;
  const d = new Date(+parts.yr, +parts.mo - 1, +parts.da, +parts.hr, +parts.mn, +parts.sc);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

export function formatDateTime(raw) {
  const s = clean(raw);
  if (!s) return '';
  if (/^\d{1,2}:\d{2}\s*(?:AM|PM)$/i.test(s)) return s;

  // The operator sends `DD/MM/YYYY HH:MM:SS`, which is the only datetime shape this app ever
  // actually receives — ETA, DepartureDateTime and LastArrivalDateTime all use it.
  const ms = parseDateMs(s);
  if (ms != null) {
    const d = new Date(ms);
    const now = new Date();
    const isToday = now.getFullYear() === d.getFullYear() &&
                    now.getMonth() === d.getMonth() &&
                    now.getDate() === d.getDate();
    // en-IN renders the meridiem lowercase ("1:30 pm"), but every other clock in the app —
    // the timetable rows, the trip sheet, Nearby — writes "1:30 PM". Uppercase it so the
    // same time does not read two ways on two screens. Gujarati has its own marker; leave it.
    const timeStr = d.toLocaleTimeString(getLang() === 'gu' ? 'gu-IN' : 'en-IN', {
      hour: 'numeric',
      minute: '2-digit',
    }).replace(/\b(am|pm)\b/g, (m) => m.toUpperCase());
    if (isToday) return timeStr;
    const dateStr = d.toLocaleDateString(getLang() === 'gu' ? 'gu-IN' : 'en-IN', {
      month: 'short',
      day: 'numeric',
    });
    return `${dateStr}, ${timeStr}`;
  }

  const timeMatch = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(s);
  if (timeMatch) {
    let h = +timeMatch[1];
    const m = timeMatch[2];
    const suffix = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return `${h}:${m} ${suffix}`;
  }

  return s;
}

export function formatStatus(raw) {
  const s = clean(raw);
  if (!s) return '';
  const key = s.toLowerCase().replace(/[\s_-]+/g, '');
  if (key === 'ontrip' || key === 'trip') return t('statusOnTrip');
  if (key === 'running') return t('statusRunning');
  if (key.includes('idle')) return t('statusIdle');
  if (key === 'halted') return t('statusHalted');
  if (key === 'breakdown') return t('statusBreakdown');
  return s;
}

/* ------------------------------------------------------------------ geo */
// Defined in insight.js so that module has no DOM dependency and the server can reuse it.
export { haversineKm } from './insight.js';

/**
 * Wraps geolocation in a promise with a sane timeout.
 *
 * `prime` routes a first-time request through the explanation sheet rather than firing the
 * native prompt cold; pass false where a prompt would be unwelcome (background refreshes).
 */
export async function locate({ timeout = 10000, highAccuracy = true, prime = true } = {}) {
  if (prime && navigator.geolocation) {
    const { ensure } = await import('./permissions.js');
    const state = await ensure('location');
    if (state === 'denied' || state === 'unsupported') throw new Error(state);
  }
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('unsupported'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      reject,
      { enableHighAccuracy: highAccuracy, timeout, maximumAge: 30000 },
    );
  });
}

/* ------------------------------------------------------------------ toast */
let toastTimer;
export function toast(message, iconName = null, action = null) {
  const el = $('#toast');
  // `action` is for something the rider may want to take back. A toast carrying one stays up
  // longer and accepts a tap, which the pointer-events:none default would otherwise swallow.
  el.innerHTML = (iconName ? icon(iconName, 'i i-sm') : '') + `<span>${esc(message)}</span>`
    + (action ? `<button type="button" class="toast-act">${esc(action.label)}</button>` : '');
  el.classList.toggle('has-act', Boolean(action));
  el.classList.add('on');
  clearTimeout(toastTimer);

  const dismiss = () => { el.classList.remove('on'); el.classList.remove('has-act'); };
  if (action) {
    el.querySelector('.toast-act')?.addEventListener('click', () => {
      clearTimeout(toastTimer);
      dismiss();
      action.onAction?.();
    }, { once: true });
  }
  toastTimer = setTimeout(dismiss, action ? (action.ms || 6000) : 2600);

  if (iconName === 'alert' || iconName === 'wifiOff') haptics.warning();
  else if (iconName === 'check' || iconName === 'star') haptics.success();
}

/* ------------------------------------------------------------------ sheet */
let sheetCloser = null;
let previousActiveElement = null;

function onSheetKeyDown(e) {
  if (e.key !== 'Tab') return;
  const sheet = $('#sheet');
  if (!sheet) return;
  const focusables = Array.from(sheet.querySelectorAll(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )).filter((el) => el.offsetParent !== null || el === $('#sheet-close'));
  if (!focusables.length) {
    e.preventDefault();
    return;
  }
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

let currentCustomSheetClass = '';

/**
 * `compact` sizes the sheet to its content instead of the standing 640px.
 *
 * That fixed height is right for a route timeline or a depot list, which fill it. For a
 * three-element form it leaves most of the screen as empty panel below the last control, which
 * reads as something failing to load rather than as a short form.
 */
export function openSheet({ title, subtitle, body, onClose, compact = false, tall = false, sheetClass = '' }) {
  const backdrop = $('#sheet-backdrop');
  const sheet = $('#sheet');
  previousActiveElement = document.activeElement;

  /* Both of these are what actually isolates the page behind a sheet: `inert` takes the
     background out of the tab order and out of the accessibility tree in one step, which a
     manual focus trap cannot do. They are only as good as the selectors, though — these read
     `#main` and `nav.nav` for a long time, and `<main>` carried no id while the tab bar is
     `nav.tabbar`, so both lookups returned null and every sheet in the app opened with the
     whole page still tabbable behind it. Keep these in step with index.html. */
  const main = $('#main');
  const nav = $('nav.tabbar');
  if (main) main.inert = true;
  if (nav) nav.inert = true;

  sheet.classList.toggle('compact', compact);
  // For a sheet whose own content is the control — the alert sheet's zone map — where the
  // default 640px cap pushes the thing being adjusted below the fold.
  sheet.classList.toggle('tall', tall);

  if (currentCustomSheetClass) {
    sheet.classList.remove(currentCustomSheetClass);
    currentCustomSheetClass = '';
  }
  if (sheetClass) {
    sheet.classList.add(sheetClass);
    currentCustomSheetClass = sheetClass;
  }

  const titleEl = $('#sheet-title');
  const subEl = $('#sheet-subtitle');
  if (titleEl) titleEl.textContent = title || '';
  if (subEl) {
    subEl.textContent = subtitle || '';
    subEl.style.display = subtitle ? 'block' : 'none';
  }

  const bodyEl = $('#sheet-body');
  bodyEl.innerHTML = '';
  if (typeof body === 'string') bodyEl.innerHTML = body;
  else if (body) bodyEl.append(body);
  bodyEl.scrollTop = 0;
  backdrop.classList.add('on');
  sheet.classList.add('on');
  sheet.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  sheetCloser = onClose || null;

  document.removeEventListener('keydown', onSheetKeyDown);
  document.addEventListener('keydown', onSheetKeyDown);

  $('#sheet-close').focus({ preventScroll: true });
  return bodyEl;
}

export function closeSheet() {
  const backdrop = $('#sheet-backdrop');
  if (!backdrop.classList.contains('on')) return;
  backdrop.classList.remove('on');
  const sheet = $('#sheet');
  sheet.classList.remove('on');
  sheet.setAttribute('aria-hidden', 'true');
  if (currentCustomSheetClass) {
    sheet.classList.remove(currentCustomSheetClass);
    currentCustomSheetClass = '';
  }
  document.body.style.overflow = '';

  const main = $('#main');
  const nav = $('nav.tabbar');
  if (main) main.inert = false;
  if (nav) nav.inert = false;

  document.removeEventListener('keydown', onSheetKeyDown);

  if (previousActiveElement && typeof previousActiveElement.focus === 'function') {
    try { previousActiveElement.focus({ preventScroll: true }); } catch {}
    previousActiveElement = null;
  }

  const fn = sheetCloser; sheetCloser = null;
  fn?.();
}

export function isSheetOpen() { return $('#sheet-backdrop').classList.contains('on'); }

/* ------------------------------------------------------------------ states */
/**
 * Placeholder rows while something loads.
 *
 * Wrapped in a container that owns the gap between them. As bare siblings they sat flush
 * against each other, and two large rounded blocks touching read as one broken shape rather
 * than as two rows waiting to arrive.
 */
export function skeletons(n = 3) {
  return `<div class="skel-stack">${
    Array.from({ length: n }, () => '<div class="skel tile-skel"></div>').join('')}</div>`;
}

/**
 * `hint` is the example line: an empty screen that only says "no bus yet" tells someone what is
 * missing but not what to type, and the search above it accepts three different kinds of query.
 */
export function emptyState({ glyph = 'info', title, body, hint, action }) {
  return `<div class="empty">
    <div class="glyph">${icon(glyph, 'i i-lg')}</div>
    <div class="t1">${esc(title)}</div>
    ${body ? `<div class="t2">${esc(body)}</div>` : ''}
    ${hint ? `<div class="t3 empty-hint">${esc(hint)}</div>` : ''}
    ${action ? `<button class="btn ghost" data-act="${esc(action.act)}">${
  action.icon ? icon(action.icon, 'i i-sm') : ''}${esc(action.label)}</button>` : ''}
  </div>`;
}

export function errorState(err, retryAct = 'retry') {
  const kind = err?.kind;
  // 404 is not a fault, it is an answer: the thing asked for is not there. Saying "something
  // went wrong" and quoting a method name at someone who typed a plate of a parked bus is both
  // alarming and useless.
  const notFound = err?.status === 404;
  const msg = notFound ? t('errNotRunning')
    : kind === 'network' ? t('errNetwork')
      : kind === 'upstream' ? t('errUpstream') : t('errGeneric');
  const detail = notFound ? t('errNotRunningB') : (err?.message || '');
  return `<div class="empty">
    <div class="glyph">${icon(notFound ? 'bus' : 'alert', 'i i-lg')}</div>
    <div class="t1">${esc(msg)}</div>
    <div class="t2">${esc(detail)}</div>
    <button class="btn ghost" data-act="${esc(retryAct)}">${icon('refresh', 'i i-sm')}${esc(t('retry'))}</button>
  </div>`;
}

/* ------------------------------------------------------------------ autocomplete */
/**
 * Accessible combobox. `fetcher(query)` returns rows; `render(row)` returns the inner HTML
 * of one option; `onPick(row)` receives the chosen row.
 */
/**
 * Marks `.marquee-if-long` elements that actually overflow their box so only those scroll on
 * hover — styles.css's animation is keyed off `.marquee-active` plus a per-element
 * `--marquee-dist` custom property (how far to translate), since a fixed-duration scroll over
 * a name that already fits would either race past it or, worse, animate text that never needed
 * to move at all.
 */
export function fitMarquee(root) {
  if (!root) return;
  (root.matches?.('.marquee-if-long') ? [root] : [...root.querySelectorAll?.('.marquee-if-long') || []])
    .forEach((el) => {
      const inner = el.firstElementChild;
      const overflow = inner ? inner.scrollWidth - el.clientWidth : 0;
      el.classList.toggle('marquee-active', overflow > 2);
      if (overflow > 2) el.style.setProperty('--marquee-dist', `${overflow + 4}px`);
    });
}

/**
 * Slides a `.seg` control's pill indicator under its active button — the detail that reads as
 * an iOS segmented control rather than each button cross-fading its own background. `animate:
 * false` is for first paint (a new screen, a freshly re-rendered settings row): the pill should
 * appear already in place, not glide in from the left edge.
 */
/**
 * Keep the segmented control's selected state in the accessibility tree, not only in the pill.
 *
 * Every `.seg` in the app shipped as `role="group"` with plain buttons, so selection existed
 * purely as a `.on` class, a colour change and the sliding indicator — all of it invisible to a
 * screen reader. A rider using one heard "Bus number, button. Route, button. PNR, button." with
 * no way to tell which was active, across search mode on Home and Track, Nearby mode, and every
 * preference in Settings.
 *
 * A single-choice control is a radio group, so say so. This lives here rather than at the eight
 * call sites that toggle `.on`, because the observer below already fires on all of them and a
 * rule enforced in one place cannot drift out of step with a new one.
 */
let segLabelSeq = 0;
function syncSegAria(seg) {
  if (!seg) return;
  try {
    if (seg.getAttribute('role') === 'group') seg.setAttribute('role', 'radiogroup');
    seg.querySelectorAll(':scope > button').forEach((b) => {
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', b.classList.contains('on') ? 'true' : 'false');
    });
    /* The ten groups in Settings carry no label of their own — the visible one is a `.lbl`
       sibling in the same row, which a screen reader has no way to associate on its own. So a
       rider heard an unnamed radio group and three unexplained options where the screen plainly
       says "Language". Point at the label that is already there rather than duplicating it. */
    if (!seg.hasAttribute('aria-label') && !seg.hasAttribute('aria-labelledby')) {
      const lbl = seg.closest('.list-row')?.querySelector(':scope > .lbl');
      if (lbl) {
        if (!lbl.id) lbl.id = `seg-lbl-${(segLabelSeq += 1)}`;
        seg.setAttribute('aria-labelledby', lbl.id);
      }
    }
  } catch { /* never let labelling break the control */ }
}

export function positionSegIndicator(seg, { animate = true } = {}) {
  syncSegAria(seg);
  const indicator = seg?.querySelector(':scope > .seg-indicator');
  const active = seg?.querySelector('button.on');
  if (!indicator || !active) return;
  if (!animate) indicator.classList.add('no-anim');
  /* Written as custom properties, not as `left`/`width` directly: the stylesheet turns the
     offset into a `translate3d` so the slide runs on the compositor instead of doing layout on
     every mode switch. The measurement is identical; only what the browser does with it
     changes. */
  indicator.style.setProperty('--seg-x', `${active.offsetLeft}px`);
  indicator.style.setProperty('--seg-w', `${active.offsetWidth}px`);
  if (!animate) {
    // Force the no-transition style to apply before releasing it, or the browser can coalesce
    // both style writes into one frame and animate anyway.
    void indicator.offsetWidth;
    indicator.classList.remove('no-anim');
  }
}

/**
 * Wires every `.seg` control on the page — present now or added later (a re-rendered Settings
 * screen builds fresh ones) — so its pill follows the active button automatically. Callers keep
 * doing exactly what they already did (`classList.toggle('on', ...)` / re-render the markup);
 * nothing has to remember to call positionSegIndicator itself.
 */
export function initSegIndicators() {
  const ro = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver((entries) => {
        entries.forEach((e) => positionSegIndicator(e.target, { animate: false }));
      })
    : null;

  const settle = (seg) => {
    positionSegIndicator(seg, { animate: false });
    if (ro && seg) ro.observe(seg);
  };
  document.querySelectorAll('.seg').forEach(settle);

  const observer = new MutationObserver((mutations) => {
    const slide = new Set();  // a real mode switch on an already-visible control — animate it
    const snap = new Set();   // first paint, or a screen that just went from display:none to visible
    mutations.forEach((m) => {
      if (m.type === 'attributes') {
        const target = m.target;
        if (target.nodeType !== 1) return;
        const seg = target.closest?.('.seg');
        if (seg) slide.add(seg);
        // A screen's own `.on` toggle is how it goes from display:none to visible (styles.css,
        // `.screen{display:none} .screen.on{display:block}`) — a `.seg` inside it was measuring
        // a zero-size button the whole time it was hidden, so its pill needs a fresh measurement,
        // not an animated one; there is nothing honest to slide from.
        if (target.classList?.contains('screen')) {
          target.querySelectorAll?.('.seg').forEach((s) => snap.add(s));
        }
      } else if (m.type === 'childList') {
        m.addedNodes.forEach((node) => {
          if (node.nodeType !== 1) return;
          if (node.matches?.('.seg')) snap.add(node);
          node.querySelectorAll?.('.seg').forEach((seg) => snap.add(seg));
        });
      }
    });
    snap.forEach((seg) => {
      positionSegIndicator(seg, { animate: false });
      if (ro && seg) ro.observe(seg);
    });
    slide.forEach((seg) => {
      if (!snap.has(seg)) positionSegIndicator(seg, { animate: true });
      if (ro && seg) ro.observe(seg);
    });
  });
  observer.observe(document.body, { attributes: true, attributeFilter: ['class'], subtree: true, childList: true });

  // The pill is measured in pixels, so font changes, language changes, or viewport resize
  // must re-measure it.
  window.addEventListener('resize', () => document.querySelectorAll('.seg').forEach(settle));
  if (document.fonts?.ready) {
    document.fonts.ready.then(() => document.querySelectorAll('.seg').forEach(settle));
  }
  document.fonts?.addEventListener?.('loadingdone', () => document.querySelectorAll('.seg').forEach(settle));
}

/**
 * The horizontal chip rows fade their trailing edge to signal "there is more to scroll to".
 * That fade is only honest when it is true: painted unconditionally it also dimmed the last
 * chip of a row that already fitted, and the final chip once you had scrolled to the end —
 * reading as content clipped for no reason rather than as an affordance. So the mask lives on
 * `.chips.has-more` and this keeps that class in step with the actual scroll position.
 *
 * Wired globally like initSegIndicators: chip rows are built and discarded constantly by every
 * screen that renders a list, so nothing has to remember to call this.
 */
export function initChipFades() {
  const update = (el) => {
    // 1px of slack: fractional layout widths leave scrollWidth a hair above clientWidth on a
    // row that visually fits exactly, which would fade every row on the screen.
    el.classList.toggle('has-more', el.scrollWidth - el.clientWidth - el.scrollLeft > 1);
    el.classList.toggle('has-scrolled-left', el.scrollLeft > 2);
  };

  // A chip row built inside a screen that is still display:none measures zero on every axis,
  // so a one-shot pass at render time decides "nothing to scroll to" and is never revisited —
  // the same trap positionSegIndicator documents. A ResizeObserver is the honest answer rather
  // than guessing which class change made it visible: the box going from 0 to a real width is
  // itself the signal, and it covers screens, sheets and orientation changes alike.
  const ro = new ResizeObserver((entries) => entries.forEach((e) => update(e.target)));

  let raf = 0;
  const updateAll = () => {
    raf = 0;
    // Re-observing from scratch keeps the observer from holding on to the rows every list
    // re-render throws away. Toggling `has-more` cannot resize anything (a mask does not
    // affect layout), so this cannot feed itself.
    ro.disconnect();
    document.querySelectorAll('.chips').forEach((el) => { update(el); ro.observe(el); });
  };
  // Reading scrollWidth forces layout, and the screens re-render lists constantly, so every
  // trigger is coalesced into at most one measuring pass per frame.
  const schedule = () => { if (!raf) raf = requestAnimationFrame(updateAll); };

  // `scroll` does not bubble, so it is caught on the way down rather than bound per row —
  // there is no stable set of elements to bind to.
  document.addEventListener('scroll', (e) => {
    const el = e.target;
    if (el?.classList?.contains?.('chips')) update(el);
  }, true);

  // childList only: a row gaining or losing chips changes scrollWidth without changing its own
  // box, which is the one thing the ResizeObserver above cannot see.
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('resize', schedule);
  schedule();
}

export function autocomplete(input, pop, { fetcher, render, onPick, minLen = 2, delay = 200 }) {
  let timer, rows = [], sel = -1, seq = 0;

  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  pop.setAttribute('role', 'listbox');

  // The wrapping field is lifted above its siblings while the list is showing, so the next
  // input down the form cannot paint over the options.
  const field = input.closest('.field');
  // The card is clipped (`overflow: hidden`) so its rounded corners cut inner content, which
  // also cropped this dropdown to whatever was left of the card — 177 matches showing as two.
  // It is released only while a list is open, so the corners stay clipped the rest of the time.
  const card = input.closest('.card');

  const close = () => {
    pop.innerHTML = '';
    rows = []; sel = -1;
    input.setAttribute('aria-expanded', 'false');
    // `sel = -1` and a lingering aria-activedescendant is an impossible pair: the attribute
    // names an option that no longer exists. Screens gate their own Enter handler on this
    // attribute to tell "a suggestion is highlighted" from "a list is merely open", so leaving
    // it set here left the field pointing at a dead option and swallowed Enter for the rest of
    // the visit — every close path (Escape, blur, picking a row, retyping) went through here.
    input.removeAttribute('aria-activedescendant');
    field?.classList.remove('open');
    card?.classList.remove('has-open-list');
  };

  const open = (list) => {
    rows = list; sel = -1;
    if (!list.length) return close();
    // Same invariant as close(): a newly rendered list has no highlighted option yet, and the
    // ids below are regenerated, so any previous activedescendant is stale by definition.
    input.removeAttribute('aria-activedescendant');
    pop.innerHTML = list.map((r, i) =>
      `<button type="button" class="ac-item" role="option" id="${pop.id}-o${i}" aria-selected="false">${render(r)}</button>`).join('');
    [...pop.children].forEach((node, i) => {
      node.addEventListener('pointerdown', (e) => e.preventDefault());
      node.addEventListener('mousedown', (e) => e.preventDefault());
      node.addEventListener('click', () => pick(i));
    });
    input.setAttribute('aria-expanded', 'true');
    field?.classList.add('open');
    card?.classList.add('has-open-list');
    requestAnimationFrame(() => fitMarquee(pop));
  };

  const highlight = () => {
    [...pop.children].forEach((n, i) => n.setAttribute('aria-selected', String(i === sel)));
    if (sel >= 0) {
      pop.children[sel].scrollIntoView({ block: 'nearest' });
      input.setAttribute('aria-activedescendant', `${pop.id}-o${sel}`);
    } else input.removeAttribute('aria-activedescendant');
  };

  const pick = (i) => {
    const row = rows[i];
    if (!row) return;
    close();
    onPick(row, input);
  };

  // Fetches and shows suggestions for whatever is in the box. It never touches `dataset.val`: a
  // list can be re-opened (on focus) for text the rider already resolved to a station, and
  // wiping the resolved id there made a valid route look like "nothing picked".
  const refresh = () => {
    clearTimeout(timer);
    const query = input.value.trim();
    if (query.length < minLen) return close();
    const mine = ++seq;
    timer = setTimeout(async () => {
      try {
        const list = await fetcher(query);
        if (mine === seq) open(list || []);
      } catch { if (mine === seq) close(); }
    }, delay);
  };

  // Only a real edit invalidates a previously picked value.
  input.addEventListener('input', () => {
    input.dataset.val = '';
    refresh();
  });

  // Re-open suggestions when the rider comes back to a filled but unresolved field. A field that
  // already holds a picked station (`dataset.val`) is left alone, so tapping it does not pop a
  // list over a finished choice.
  input.addEventListener('focus', () => {
    if (input.dataset.val) return;
    if (input.value.trim().length >= minLen && !rows.length) refresh();
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return close();
    if (!rows.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = (sel + 1) % rows.length; highlight(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = (sel - 1 + rows.length) % rows.length; highlight(); }
    else if (e.key === 'Enter' && sel >= 0) { e.preventDefault(); pick(sel); }
  });

  input.addEventListener('blur', () => setTimeout(close, 200));

  return { close };
}

/**
 * Normalises a plate input string to standard uppercase format with dashes.
 * Handles all messy formats users type or paste:
 *   GJ18ZT1028 → GJ-18-ZT-1028
 *   GJ 18 ZT 1028 → GJ-18-ZT-1028
 *   gj-18-zt-1028 → GJ-18-ZT-1028
 *   GJ-18-Z8238 → GJ-18-Z-8238 (missing dash before serial)
 *   GJ18Z8238 → GJ-18-Z-8238
 *   18ZT1028 → GJ-18-ZT-1028
 *   1028 → 1028 (short number for home screen chips)
 */
export function normalisePlate(v) {
  if (!v) return '';
  // Keep purely numeric shortcuts (1028, 1255) as-is
  const trimmed = String(v).trim();
  if (/^\d{1,4}$/.test(trimmed)) return trimmed;

  // Strip and uppercase everything
  const clean = trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!clean) return '';

  // Match: optional GJ, 1-2 digit RTO, 1-3 letter series, 1-4 digit serial
  const m = clean.match(/^(?:GJ)?(\d{1,2})([A-Z]{1,3})(\d{1,4})$/);
  if (m) {
    const rto = m[1].length === 1 ? '0' + m[1] : m[1];
    return `GJ-${rto}-${m[2]}-${m[3]}`;
  }
  return trimmed.toUpperCase();
}

/**
 * Normalises a PNR (Passenger Name Record) reference:
 * GSRTC PNRs always start with 'G' followed by numbers (e.g. G231947929, G234049994).
 * If the user enters a long string of numbers (7 to 14 digits) without 'G', or prefixed
 * with 'GJ' out of vehicle plate habit, this normalises it to start with 'G'.
 */
export function normalisePnr(raw) {
  if (!raw) return '';
  let pnr = String(raw).trim().toUpperCase().replace(/[\s\-]/g, '');
  if (!pnr) return '';
  if (/^\d{7,14}$/.test(pnr)) {
    pnr = 'G' + pnr;
  } else if (/^GJ\d{7,14}$/i.test(pnr)) {
    pnr = 'G' + pnr.slice(2);
  }
  return pnr;
}

/**
 * Detects the query mode in real time as the user types in any search input.
 * Returns: 'pnr' | 'plate' | 'route' | 'station'
 */
export function detectQueryMode(raw) {
  const val = String(raw || '').trim();
  if (!val) return 'plate';

  const noSpace = val.replace(/[\s\-]/g, '');

  // 1. PNR: starts with G/g followed by 2 or more digits, or GJ followed by 8+ digits,
  // or a long string of numbers (8 to 14 digits)
  if (/^G\d{2,}/i.test(val) || /^GJ\d{8,14}$/i.test(noSpace) || /^\d{8,14}$/.test(noSpace)) return 'pnr';

  // 2. Explicit route indicators: "to", "->", "=>", " - ", "થી", "thi"
  if (/\s+(?:to|->|=>|–|—|થી|thi)\s+/i.test(val) || /\s+-\s+/.test(val)) {
    return 'route';
  }

  // 3. Check for standard plate patterns
  // Purely numeric digits (e.g. "1028", "1255")
  if (/^\d{1,7}$/.test(noSpace)) return 'plate';

  // GJ prefix followed by digits/letters (e.g. "GJ18", "GJ-18-ZT-1028", "GJ 18 ZT 1028")
  if (/^GJ\d{0,2}[A-Z]{0,3}\d{0,4}$/i.test(noSpace)) return 'plate';

  // RTO number + letters (e.g. "18ZT", "18ZT1028")
  if (/^\d{1,2}[A-Z]{1,3}\d{0,4}$/i.test(noSpace)) return 'plate';

  // 4. Multiple words separated by space (e.g. "Rajkot Morbi", "Jasoda Chokdi Gandhinagar")
  if (/\s+/.test(val)) {
    return 'route';
  }

  // 5. Single text word (e.g. "Rajkot", "Morbi", "Ahmedabad")
  return 'station';
}

/**
 * Real-time input formatter that auto-populates 'GJ-' and dashes as the user types a plate.
 * CRITICAL: NEVER strips spaces or modifies casing when typing cities, stations, or routes.
 */
export function formatPlateInput(inputVal) {
  if (!inputVal) return '';
  const val = String(inputVal);

  const mode = detectQueryMode(val);

  // If user is typing a station or route, NEVER format or modify the input!
  if (mode === 'station' || mode === 'route') {
    return val;
  }

  // If user is typing a PNR, uppercase and ensure leading G if a long string of numbers is entered
  if (mode === 'pnr') {
    return normalisePnr(val);
  }

  const raw = val.trim();
  if (!raw) return val;

  // 1. Purely digits (e.g. "1", "12", "125", "1255", "4065") -> keep as-is
  if (/^\d+$/.test(raw)) {
    return raw;
  }

  let clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!clean) return val;

  // 2. If it starts with RTO + letters (e.g. "18ZT1255" or "18Z4077") -> prepend "GJ"
  if (/^\d{1,2}[A-Z]/.test(clean)) {
    clean = 'GJ' + clean;
  }

  // 3. If it starts with GJ, format with dashes
  if (clean.startsWith('GJ')) {
    let rest = clean.slice(2);
    if (!rest) return 'GJ-';
    let rtoMatch = rest.match(/^(\d{1,2})(.*)$/);
    if (rtoMatch) {
      let rto = rtoMatch[1];
      let afterRto = rtoMatch[2];
      if (rto.length === 1 && /^[A-Z]/.test(afterRto)) rto = '0' + rto;
      if (!afterRto) return `GJ-${rto}${rto.length === 2 ? '-' : ''}`;
      let seriesMatch = afterRto.match(/^([A-Z]{1,3})(.*)$/);
      if (seriesMatch) {
        let series = seriesMatch[1];
        let num = seriesMatch[2].slice(0, 4);
        return `GJ-${rto}-${series}${num ? '-' + num : (afterRto.length >= 2 ? '-' : '')}`;
      }
      return `GJ-${rto}-${afterRto}`;
    }
    return `GJ-${rest}`;
  }

  return val;
}

/**
 * Smart Universal Search Parser.
 * Determines whether a query is:
 * 1. A PNR / Ticket booking reference (e.g. G230921083, G12006883)
 * 2. A route corridor inquiry (e.g. "Rajkot to Morbi", "Morbi to Rajkot", "jasoda chokdi to gandhinagar", "મોરબી થી રાજકોટ")
 * 3. A bus registration plate (e.g. GJ-18-ZT-2996, 7837, GJ18ZT1255)
 * 4. A single station lookup (e.g. "Morbi", "Ahmedabad", "Rajkot")
 */
export function parseUniversalQuery(raw) {
  const q = String(raw || '').trim();
  if (!q) return null;

  const cleanQ = q.replace(/[\s\-]/g, '');

  // 1. Check for PNR / Online Booking reference first
  // Matches G followed by digits, GJ followed by 8+ digits, or a long string of digits (8 to 14 digits)
  if (/^G\d{6,14}$/i.test(cleanQ) || /^GJ\d{8,14}$/i.test(cleanQ) || /^\d{8,14}$/.test(cleanQ)) {
    return { type: 'pnr', pnr: normalisePnr(cleanQ), raw: q };
  }

  // 1b. Check for embedded plate in shared messages / SMS tickets (e.g. "GSRTC Ticket Bus No: GJ-18-ZT-0084 Seat 12")
  const embeddedPlate = q.match(/\b(GJ[-\s]?\d{1,2}[-\s]?[A-Za-z]{1,3}[-\s]?\d{1,4})\b/i);
  if (embeddedPlate) {
    return { type: 'plate', plate: normalisePlate(embeddedPlate[1]), raw: q };
  }

  // 1c. Check for embedded PNR in ticket SMS (e.g. "Ticket confirmed PNR: G230921083" or "PNR: 230921083")
  const embeddedPnr = q.match(/\b(G\d{7,14})\b/i) || q.match(/(?:PNR|booking|ticket)[:\s#]*([A-Za-z0-9]{7,14})/i);
  if (embeddedPnr) {
    return { type: 'pnr', pnr: normalisePnr(embeddedPnr[1] || embeddedPnr[0]), raw: q };
  }

  // 2. Check for corridor route separators: "to", "->", "=>", " - ", "થી", "thi"
  const sepMatch = q.match(/^(.*?)\s+(?:to|->|=>|–|—|થી|thi)\s+(.*)$/i)
    || q.match(/^(.*?)\s+[-]\s+(.*)$/);

  if (sepMatch && sepMatch[1]?.trim() && sepMatch[2]?.trim()) {
    return { type: 'route', from: sepMatch[1].trim(), to: sepMatch[2].trim(), raw: q };
  }

  // 3. Check for Plate format
  const isPlate = /^(?:GJ|G)[-\s]?\d{1,2}[-\s]?[A-Za-z]{0,3}[-\s]?\d{1,4}$/i.test(q)
    || /^\d{1,2}[A-Za-z]{1,3}\d{1,4}$/i.test(q)
    || /^\d{3,4}$/.test(q);

  if (isPlate) {
    return { type: 'plate', plate: normalisePlate(q), raw: q };
  }

  // 3b. Digits that matched neither the PNR nor the plate shape above are still a bus number
  // being typed, never a station — no GSRTC station is named with digits alone. Without this,
  // "12" fell through to the station default below and threw the rider onto the Routes screen
  // with "No station found matching 12", which is the opposite of helpful when the number they
  // were halfway through typing was a plate. Covers both gaps the shapes above leave: 1-2
  // digits, and 5-9 digits.
  if (/^\d+$/.test(q)) {
    return { type: 'plate', plate: normalisePlate(q), raw: q };
  }

  // 4. Check if string contains spaces and is not a single word (e.g. "Rajkot Morbi")
  if (/\s+/.test(q)) {
    const words = q.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      const mid = Math.floor(words.length / 2);
      return { type: 'route', from: words.slice(0, mid).join(' '), to: words.slice(mid).join(' '), raw: q };
    }
  }

  // 5. Default: Single station lookup
  return { type: 'station', station: q, raw: q };
}

/**
 * Triggers a restartable CSS micro-animation on an element.
 * Forces DOM reflow so repeated taps cleanly re-trigger the animation from keyframe 0%.
 */
export function animateIcon(el, className, duration = 650) {
  if (!el || typeof document === 'undefined') return;
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
  setTimeout(() => {
    if (el) el.classList.remove(className);
  }, duration);
}

// Global delegated tap listener: powers signature micro-animations across all screens
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('button, [role="button"], .iconbtn, .chip, .swap, .home-route-swap');
    if (!btn) return;
    const act = btn.dataset.act || btn.id;

    // Recenter crosshair -> Radar lock
    if (act === 'recentre' || act === 'recenter') {
      animateIcon(btn, 'locking', 600);
    }
    // Swap origin/destination -> Elastic orbit flip
    else if (act === 'flip' || act === 'swap' || act === 'swap-stations' || btn.classList.contains('swap') || btn.classList.contains('home-route-swap')) {
      animateIcon(btn, 'flipping', 550);
    }
    // Save / favorite -> Golden star burst
    else if (act === 'save' || btn.classList.contains('btn-save')) {
      animateIcon(btn, 'bursting', 650);
    }
    // Arrival alert -> Brass bell chime
    else if (act === 'alert' || btn.classList.contains('btn-primary-hero') || btn.classList.contains('nudge')) {
      animateIcon(btn, 'ringing', 750);
    }
    // Share / WhatsApp -> Paper plane lift & glide
    else if (act === 'share' || act === 'whatsapp' || btn.classList.contains('btn-share') || btn.classList.contains('btn-wa')) {
      animateIcon(btn, 'lifting', 600);
    }
    // Refresh / retry -> Turbo acceleration spin
    else if (act === 'retry' || act === 'refresh' || act === 'check-update' || act === 'refresh-radar' || btn.classList.contains('btn-refresh')) {
      animateIcon(btn, 'spinning', 650);
    }
  }, { passive: true });
}

