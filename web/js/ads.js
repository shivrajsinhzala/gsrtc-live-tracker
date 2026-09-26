/* Google AdSense.
 *
 * The one thing that governs the whole design of this file:
 *
 *   `adsbygoogle.push({})` is ANONYMOUS. It does not fill the slot you are standing next to.
 *   It fills the next `<ins class="adsbygoogle">` in DOCUMENT ORDER that has no
 *   `data-adsbygoogle-status` yet.
 *
 * That is why the previous version served nothing. Slots for all five screens sat in the
 * markup and only the visible screen's were pushed — so a push meant for Home was answered by
 * binding Track's hidden, zero-width `<ins>`, which AdSense marked done and left unfilled.
 * Measured on production: Track's banner carried `data-adsbygoogle-status="done"` without ever
 * having been pushed, while the anchor had been pushed and never processed. Every request
 * after the first was landing on the wrong element.
 *
 * So there are no `<ins>` elements in the HTML. Each position is an empty wrapper carrying its
 * configuration as data attributes, and the `<ins>` is built the moment that position is on
 * screen and measurable — at which point it is the only unprocessed one in the document and
 * DOM order resolves to it by construction. `pushInOrder` asserts that before every push
 * rather than trusting it.
 */

import { t } from './i18n.js';

/** How long to wait for an iframe before assuming a blocker or a no-fill and collapsing. */
const FILL_TIMEOUT_MS = 3500;
/** Hard ceiling on how long reserved-but-empty space may sit on screen, whatever went wrong. */
const RESERVE_TIMEOUT_MS = 5000;
/**
 * Frames to wait for a slot to be laid out, and for anything ahead of it to be processed.
 *
 * Eight frames (~130ms) was enough when the only slots on the page were ours and the wait was
 * purely for layout. It is not enough to outlast Google processing an Auto Ads slot above us,
 * which is now the common case — so the manual slot gave up before its turn came round. About
 * two seconds at 60fps, comfortably inside RESERVE_TIMEOUT_MS so the space is still returned.
 */
const SIZE_ATTEMPTS = 120;
/** Narrower than this and AdSense has no creative to fit; pushing anyway just burns the slot. */
const MIN_SLOT_WIDTH = 120;
/** How long a slot ahead of us may sit unprocessed before we treat it as stuck and drop it. */
const STUCK_MS = 4000;

const CLIENT = 'ca-pub-7164999486301748';

/*
 * Refresh policy.
 *
 * This app is a hash-routed SPA, so AdSense counts one page view per app load no matter how
 * many screens the rider walks through. Measured over nine days on production: 101,868 screen
 * views produced 14,588 impressions — one ad per seven screens — because every position filled
 * once on first sight and then sat there for the rest of the visit. Track alone is 69,460 of
 * those screen views.
 *
 * A screen change here is a genuine content change driven by a tap, which is the only kind of
 * refresh AdSense permits. The numbers below are what keeps it that way, and they are
 * deliberately conservative — the downside of refreshing too eagerly is not a smaller cheque,
 * it is losing the account:
 *
 *   - only ever on navigation the rider initiated (`initAds(screen, { refresh: true })`);
 *   - never on a timer, and never while the tab is hidden;
 *   - a floor of MIN_REFRESH_MS on screen for the unit being replaced;
 *   - a per-position ceiling per visit, so a rider flipping between two tabs cannot spin it.
 *
 * Anything that cannot satisfy all four is left exactly as it is.
 */
const MIN_REFRESH_MS = 45_000;
const MAX_REFRESHES = 5;

/**
 * One AdSense ad unit per placement.
 *
 * Every slot currently shares a single unit id, which works — a unit may be used in more than
 * one place — but it makes the reporting useless: AdSense can only tell you what "the ad unit"
 * earned, never which placement earned it, so there is no way to answer "is the in-content one
 * on Home worth more than the one at the bottom" and therefore no way to decide anything.
 *
 * Create a Display → Responsive unit per row in the AdSense dashboard, paste its id here, and
 * that placement starts reporting separately. Anything left blank keeps using DEFAULT_UNIT, so
 * this can be filled in one row at a time with nothing breaking in between.
 */
const DEFAULT_UNIT = '8460038937';
// Only the bottom position on each screen serves now. The in-content inline units (home-inline,
// routes-inline) were removed to keep the content unobstructed — ads sit at the end of a screen,
// never in the middle of what a rider came to read.
const AD_UNITS = {
  'home-top': '8460038937',        // Home — top compact horizontal banner
  'routes-top': '8460038937',      // Routes — top compact horizontal banner
  'home-bottom': '6237686340',      // Home — below the saved/recent sections
  'track-bottom': '4042767848',     // Track — under the live status card
  'routes-bottom': '1274326246',    // Routes — under the timetable results
  'nearby-bottom': '4782326418',    // Nearby — under the stations/radar list
  'services-bottom': '2729686170',  // Services — under the directory
};

/** Every position's "Advertisement" label, in the rider's language. */
export function updateAdLabels() {
  const label = t('adLabel');
  document.querySelectorAll('.ad-label').forEach((el) => { el.textContent = label; });
}

function collapse(wrap) {
  if (!wrap) return;
  wrap.hidden = true;
  wrap.classList.add('ad-unfilled');
  wrap.style.display = 'none';
}

/**
 * Pushes `ins`, but only once it is genuinely the next one AdSense will bind.
 *
 * Anything else means a slot built earlier has not been processed yet, and pushing now would
 * hand this request to that one instead — the exact fault this file exists to prevent. Waiting
 * is always correct: the earlier slot resolves within a frame or two, or it is removed, and
 * either way this retries.
 */
function pushInOrder(ins, wrap, attemptsLeft) {
  /*
   * Every unprocessed <ins> counts, not only ours.
   *
   * This looked at `[data-st-slot]` alone, which was right while we were the only source of
   * ad slots on the page. With Auto Ads unblocked, Google injects its own <ins> elements into
   * the same document — and `push({})` binds to the next unprocessed one in document order
   * regardless of who created it. So a push meant for a manual slot was being answered by an
   * auto slot sitting above it: the auto unit filled, ours never got a status, and the reserve
   * timer collapsed it. Observed live — three auto units placed and filled while both manual
   * Home slots ended `ad-unfilled` with their <ins> removed.
   *
   * Waiting for Google's own slot to be processed costs a few frames and lets both coexist.
   */
  const all = [...document.querySelectorAll('ins.adsbygoogle')];
  const next = all.find((n) => !n.getAttribute('data-adsbygoogle-status'));

  const retry = () => {
    if (attemptsLeft > 0) requestAnimationFrame(() => pushInOrder(ins, wrap, attemptsLeft - 1));
    else { ins.remove(); collapse(wrap); }
  };

  if (next !== ins) {
    // Something ahead of us in document order is stuck — the loader is blocked, or that slot
    // was pushed while its screen was being navigated away from. It will never be processed,
    // and because binding is by document order it would block this slot and every later one
    // for the rest of the visit. Evict the blocker rather than sacrificing ourselves to it —
    // but only ever one of ours. Removing an auto slot would delete a unit Google is about to
    // fill, which is the revenue this is all for.
    const isOurs = Boolean(next?.dataset?.stSlot);
    if (isOurs && Date.now() - Number(next.dataset.stBuiltAt || 0) > STUCK_MS) {
      const stuckWrap = next.closest('.ad-slot-wrap');
      next.remove();
      collapse(stuckWrap);
      return pushInOrder(ins, wrap, attemptsLeft);
    }
    return retry();
  }

  if (!wrap || !wrap.isConnected || wrap.hidden || wrap.classList.contains('ad-unfilled')) {
    ins.remove();
    collapse(wrap);
    return;
  }

  // If the rider already navigated to another screen before this slot could be pushed,
  // abort cleanly rather than pushing an offscreen slot that AdSense measures at 0 width.
  const activeScreen = document.querySelector('.screen.on');
  if (!activeScreen || !wrap.closest(`#${activeScreen.id}`)) {
    ins.remove();
    collapse(wrap);
    return;
  }

  // AdSense answers a zero-width push with "No slot size for availableWidth=0" and marks the
  // slot done, which burns it for the rest of the visit.
  const wrapRect = wrap.getBoundingClientRect();
  const insRect = ins.getBoundingClientRect();
  const availableWidth = Math.min(insRect.width, wrapRect.width, wrap.clientWidth || wrapRect.width);
  if (availableWidth < MIN_SLOT_WIDTH || wrap.offsetParent === null || ins.offsetParent === null) {
    return retry();
  }

  try {
    (window.adsbygoogle = window.adsbygoogle || []).push({});
  } catch {
    // Loader blocked. Remove it, or it stays unprocessed and blocks every later push behind it.
    ins.remove();
    collapse(wrap);
    return;
  }
  watchOutcome(ins, wrap);
}

/** Collapses the wrapper when AdSense says unfilled, or when nothing arrives at all. */
function watchOutcome(ins, wrap) {
  if (!window.MutationObserver) return;
  let settled = false;

  const observer = new window.MutationObserver(() => {
    const status = ins.getAttribute('data-ad-status');
    if (status === 'unfilled') { settled = true; collapse(wrap); observer.disconnect(); }
    else if (status === 'filled') {
      settled = true;
      wrap?.classList.add('ad-filled');
      // When this unit started being on screen. refreshPosition measures from here, so a slot
      // that filled a moment ago is never swapped out from under a rider still looking at it.
      if (wrap) wrap.dataset.adFilledAt = String(Date.now());
      observer.disconnect();
    }
  });
  observer.observe(ins, { attributes: true, attributeFilter: ['data-ad-status'] });

  setTimeout(() => {
    if (!settled && !ins.querySelector('iframe')) collapse(wrap);
    observer.disconnect();
  }, FILL_TIMEOUT_MS);
}

/** Builds the `<ins>` for a position from the configuration on its wrapper. */
function fillPosition(wrap) {
  if (wrap.dataset.adBuilt === '1' || wrap.classList.contains('ad-unfilled')) return;
  const slot = AD_UNITS[wrap.dataset.adName || ''] || wrap.dataset.adSlot || DEFAULT_UNIT;
  if (!slot) return;
  // An inline position arrives newly built every time its list re-renders, so the dwell floor
  // that protects the fixed positions has to be applied to the request itself.
  if (wrap.classList.contains('ad-inline-wrap') && !inlineRequestAllowed(wrap.dataset.adName || '')) {
    collapse(wrap);
    return;
  }
  wrap.dataset.adBuilt = '1';

  const ins = document.createElement('ins');
  ins.className = 'adsbygoogle ad-slot';
  ins.dataset.stSlot = '1';                    // marks it ours, not one Google injected itself
  ins.dataset.stBuiltAt = String(Date.now());
  const height = wrap.dataset.adHeight;
  const isHorizontal = wrap.dataset.adFormat === 'horizontal' || Boolean(height);

  // A reserved minimum matters: AdSense measures the element it is asked to fill, and a
  // zero-height box is declined rather than filled.
  ins.style.cssText = height
    ? `display:block;width:100%;height:${parseInt(height, 10)}px;max-height:${parseInt(height, 10)}px`
    : 'display:block;width:100%;min-height:100px';
  ins.setAttribute('data-ad-client', CLIENT);
  ins.setAttribute('data-ad-slot', slot);

  // According to Google AdSense guidelines (answer/9183363): for fixed-height / horizontal
  // responsive units, data-ad-format="auto" and data-full-width-responsive="true" MUST be deleted,
  // otherwise AdSense on mobile expands to an unconstrained full-screen/300x250 square creative.
  if (wrap.dataset.adFormat && wrap.dataset.adFormat !== 'auto') {
    ins.setAttribute('data-ad-format', wrap.dataset.adFormat);
  } else if (!isHorizontal) {
    ins.setAttribute('data-ad-format', 'auto');
  }

  if (wrap.dataset.adFullWidth === '1' && !isHorizontal) {
    ins.setAttribute('data-full-width-responsive', 'true');
  }
  wrap.appendChild(ins);

  // A single safety net over the whole lifecycle, not just the part after a successful push.
  // Reserving height means an unanswered slot is now a visible empty box rather than a 0px one,
  // so every path that can end without an ad has to end with the space given back — including
  // the ones that never reach `watchOutcome`: a blocked loader, a push that is silently ignored
  // (AdSense does not answer at all on an unregistered origin), or retries that run out.
  setTimeout(() => {
    if (!wrap.isConnected || wrap.classList.contains('ad-filled')) return;
    if (ins.querySelector('iframe') || ins.getAttribute('data-ad-status') === 'filled') return;
    collapse(wrap);
  }, RESERVE_TIMEOUT_MS);

  requestAnimationFrame(() => requestAnimationFrame(() => pushInOrder(ins, wrap, SIZE_ATTEMPTS)));
}

/**
 * Requests the ads for the screen being shown.
 *
 * @param {string} [screen] The screen id, e.g. 'home'. Omitted means every position currently
 *   laid out.
 */
/**
 * The Founders Edition carries no ads at all.
 *
 * The server already strips the AdSense loader from that shell, so nothing would fill anyway —
 * but the slots would still be built, reserve their 100px, and collapse a few seconds later,
 * which is a visible shrug on every screen. Bailing here means the markup is simply inert.
 */
const isFoundersEdition = () => typeof document !== 'undefined'
  && document.documentElement.dataset.edition === 'founders';

/**
 * Replaces a unit that has already had its turn, so returning to a screen requests a new one.
 *
 * Every condition here is a reason *not* to refresh, and they are checked before anything is
 * torn down: a position that fails any of them is left exactly as the rider last saw it. See
 * the note beside MIN_REFRESH_MS for why this is the shape it is.
 *
 * @returns {boolean} true when this position was reset and re-requested.
 */
function refreshPosition(wrap) {
  // Never built, or built and declined: an ordinary fill is the right answer, not a refresh.
  if (wrap.dataset.adBuilt !== '1' || !wrap.classList.contains('ad-filled')) return false;
  // A tab in the background is not a rider looking at an ad.
  if (document.visibilityState !== 'visible') return false;

  const filledAt = Number(wrap.dataset.adFilledAt || 0);
  if (!filledAt || Date.now() - filledAt < MIN_REFRESH_MS) return false;

  const done = Number(wrap.dataset.adRefreshes || 0);
  if (done >= MAX_REFRESHES) return false;

  wrap.dataset.adRefreshes = String(done + 1);
  // The old <ins> has to go, not be re-pushed: a processed element keeps its
  // `data-adsbygoogle-status`, and pushInOrder resolves the next *unprocessed* one in document
  // order — leaving this one in place would send the new request to somebody else's slot.
  wrap.querySelectorAll('ins.adsbygoogle').forEach((n) => n.remove());
  delete wrap.dataset.adBuilt;
  delete wrap.dataset.adFilledAt;
  wrap.classList.remove('ad-filled', 'ad-unfilled');
  wrap.hidden = false;
  wrap.style.display = '';
  fillPosition(wrap);
  return true;
}

/**
 * Markup for a position a screen renders inline, rather than one that sits in index.html.
 *
 * A screen that rebuilds its own list with innerHTML would wipe a wrapper that had been moved
 * into it, so the ones that live inside a result list are emitted by that list's own template
 * and requested straight after it is written.
 */
export function adSlotHtml(name, { label = 'Advertisement' } = {}) {
  return `<section class="ad-slot-wrap ad-inline-wrap" aria-label="Advertisement"
    data-ad-name="${name}" data-ad-slot="${DEFAULT_UNIT}" data-ad-format="auto" data-ad-full-width="1">
    <p class="ad-label">${label}</p>
  </section>`;
}

/*
 * When each inline position was last *requested*, and how many times this visit.
 *
 * A list that rebuilds itself destroys its inline wrapper and creates a new one, and a brand new
 * wrapper carries no fill history — so without this, re-running a search would mint a fresh
 * impression every time and a rider drumming on "Find buses" would be one ad request per tap.
 * That is exactly what MIN_REFRESH_MS exists to prevent, so an inline position answers to it too.
 *
 * This is counted at the request, not at the markup. A template that produces a list may be
 * evaluated more than once for a single visible render — output that is built and then replaced
 * — and gating inside the HTML builder meant a discarded render could spend the budget and the
 * one the rider actually saw came back empty. Only an ad that is really asked for counts.
 */
const inlineAt = new Map();
const inlineCount = new Map();

/**
 * How long after a grant a rebuild still counts as the same placement.
 *
 * A results list can be written more than once for a single search — rendered, then re-rendered
 * a moment later as filters settle — and each pass destroys the wrapper and builds a new one.
 * Without this window the first pass took the grant and the DOM the rider actually ended up
 * looking at was refused, so the position was spent and invisible at the same time.
 *
 * The grant time is deliberately not moved forward inside the window: re-rendering repeatedly
 * cannot hold it open, so tapping search over and over still lands on the floor below.
 */
const INLINE_RERENDER_MS = 3000;

/** Whether this inline position may be requested now, recording it when the answer is yes. */
function inlineRequestAllowed(name) {
  const now = Date.now();
  const granted = inlineAt.get(name) || 0;
  if (granted && now - granted < INLINE_RERENDER_MS) return true;
  if (now - granted < MIN_REFRESH_MS) return false;
  if ((inlineCount.get(name) || 0) >= MAX_REFRESHES) return false;
  inlineAt.set(name, now);
  inlineCount.set(name, (inlineCount.get(name) || 0) + 1);
  return true;
}

/**
 * Requests every position on a screen.
 *
 * @param {string} [screen] The screen id, e.g. 'home'. Omitted means every position currently
 *   laid out.
 * @param {{refresh?: boolean}} [opts] `refresh` marks this as rider-initiated navigation, which
 *   is the only circumstance in which an already-filled position may be replaced.
 */
export function initAds(screen, { refresh = false } = {}) {
  if (isFoundersEdition()) return;
  if (screen === 'settings') return;
  const root = screen ? document.getElementById(`s-${screen}`) : document;
  if (!root) return;
  root.querySelectorAll('.ad-slot-wrap[data-ad-slot]').forEach((wrap) => {
    if (refresh && refreshPosition(wrap)) return;
    fillPosition(wrap);
  });
}

/* ------------------------------------------------------------------ anchor (retired) */

/** Floating anchor ad retired to keep bottom navigation and content completely unobstructed. */
export function initAnchor() {}

/*
 * The router calls this on every navigation. It used to do nothing, which is why the Settings
 * rule below could not work: the CSS and the sweep both asked "is this ad inside #s-settings?",
 * and the answer is always no — Auto Ads inject their containers as *siblings* of the screen
 * sections, in `main.wrap` or straight into `body`, never inside the section that happens to be
 * on. Scoping by ancestor can therefore never see them. Scoping by which screen is showing can.
 */
let activeScreen = 'home';
/* Assigned by the auto-ads shield below once the DOM exists; navigation re-sweeps because
   the Settings rule depends on which screen is showing, not on where the node sits. */
let purgeNow = null;
export function setAnchorScreen(name) {
  activeScreen = name || 'home';
  // Mirrored onto the root element so styles.css can express the same rule without JS timing.
  try { document.documentElement.dataset.screen = activeScreen; } catch { /* non-fatal */ }
  if (typeof purgeNow === 'function') purgeNow();
}

/* -------------------------------------------------- auto-ads runtime shield */

/*
 * Auto Ads are ON for this account, and this shield used to delete every one of them.
 *
 * The rules that removed them were written against a real problem — anchor pills over the tab
 * bar, ads wedged above the search selectors, ads on Settings — but they were written as "any
 * ad Google places itself", which is far wider than the problem. With Auto Ads enabled upstream
 * the result was that Google injected in-content units and a MutationObserver removed them a
 * frame later: no revenue from them, and an injected-then-removed unit can still be counted as
 * an impression nobody could see, which drags viewability down for every other unit too.
 *
 * So the block list is now the intrusive *formats* and the places ads must never appear, rather
 * than the mechanism. In-content auto ads in the normal content flow are left alone; anchors,
 * overlays, Settings, the map and the primary controls stay protected exactly as before.
 */

/**
 * Formats that are intrusive wherever they appear.
 *
 * `#google-anno-sa` is the side-rail / annotation unit. It is not an "anchor" by any of the
 * names below — it carries no `data-anchor-status`, its id contains neither "anchor__container"
 * nor "vignette" — so it walked straight through this list and rendered `position: fixed` at
 * `z-index: 1000` just above the tab bar. For scale: the highest z-index this app assigns
 * itself is `--z-offline: 400`, so it outranked every surface we own, sheets included. It also
 * ships `tabindex="0"` and its own `aria-live` region, which means an ad could take a keyboard
 * stop and interrupt a screen reader mid-task.
 *
 * Matching on names is what failed here, and it will fail again the next time Google renames a
 * format — so the geometric guard in `overlapsProtectedChrome` below is the real defence and
 * this list is only the cheap first pass.
 */
const INTRUSIVE = [
  '.adsbygoogle-anchor',
  '.adsbygoogle-anchor-container',
  'ins.adsbygoogle[data-anchor-status]',
  '[id*="anchor__container"]',
  '[id*="vignette"]',
  '#google-anno-sa',
  '[google-anchor-overlappable]',
  '[google-side-rail-overlap]',
].join(',');

/**
 * Regions an ad may never be placed in or over: the tab bar and sheets it would cover, the map
 * and its controls, the header, Settings, and the rows a rider is trying to type into or read
 * their next departure from.
 */
const NO_AD_ZONES = [
  '#s-settings', '#map', '.leaflet-container', '.tabbar', '.sheet', '.sheet-backdrop',
  '.appbar', 'header', '.seg', '.row', '#home-priority', '.commute', '.map-wrap',
  '.google-anno-skip',
].join(',');

/**
 * True when a fixed/sticky element's box overlaps chrome the rider must always be able to reach.
 *
 * This is the guard that actually holds. Every name-based rule above describes a format Google
 * has already shipped; this one describes the outcome we refuse — something pinned over the tab
 * bar or the header — and so it catches the next renamed unit without an edit.
 */
const PROTECTED_CHROME = '.tabbar, .app-header, .topbar';

function overlapsProtectedChrome(el) {
  try {
    const pos = getComputedStyle(el).position;
    if (pos !== 'fixed' && pos !== 'sticky') return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    return [...document.querySelectorAll(PROTECTED_CHROME)].some((chrome) => {
      const c = chrome.getBoundingClientRect();
      if (c.width <= 0 || c.height <= 0) return false;
      return r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top;
    });
  } catch { return false; }
}

/**
 * True when a fixed/sticky box is docked to the top or bottom edge of the viewport and spans most
 * of its width — the shape of an anchor banner, whatever Google names it. This is what a rider
 * means by "an ad stuck to the top of the screen": it catches the top anchor even when its class
 * matches nothing in INTRUSIVE and it overlaps no element we happened to label as chrome. Same
 * philosophy as overlapsProtectedChrome — describe the outcome we refuse, not the mechanism.
 */
function isViewportAnchor(el) {
  try {
    const pos = getComputedStyle(el).position;
    if (pos !== 'fixed' && pos !== 'sticky') return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const vw = window.innerWidth || document.documentElement.clientWidth || 0;
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    if (!vw || !vh) return false;
    const spansWidth = r.width >= vw * 0.6;      // a banner across the screen, not a small pill
    const atTop = r.top <= 4;
    const atBottom = r.bottom >= vh - 4;
    return spansWidth && (atTop || atBottom);
  } catch { return false; }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const isOurs = (el) => Boolean(el?.closest?.('.ad-slot-wrap'));

  const isAutoPlaced = (el) => el.classList?.contains('google-auto-placed')
    || (el.tagName === 'INS' && el.classList?.contains('adsbygoogle') && !el.dataset?.stSlot)
    || (el.tagName === 'IFRAME' && typeof el.id === 'string' && el.id.startsWith('aswift_'));

  const mustRemove = (el) => {
    if (!el || el.nodeType !== 1 || isOurs(el)) return false;
    if (el.matches?.(INTRUSIVE) || el.closest?.(INTRUSIVE)) return true;
    if (!isAutoPlaced(el)) return false;
    // An auto-placed unit is only a problem where it does not belong.
    if (el.closest?.(NO_AD_ZONES)) return true;
    if (overlapsProtectedChrome(el)) return true;
    if (isViewportAnchor(el)) return true;
    // Auto Ads must never insert above search cards or primary controls at the top of a screen.
    // That space belongs exclusively to our controlled, compact horizontal banner.
    if (el.parentElement?.matches?.('.screen') && el.nextElementSibling?.matches?.('.card, .seg, .row, #home-priority')) return true;
    if (el.parentElement?.id === 'main' && el.nextElementSibling?.matches?.('.screen, #sponsor-banner, #status-dot')) return true;
    /*
     * Settings is off-limits, and `closest('#s-settings')` can never prove it. Auto Ads attach
     * their containers as *siblings* of the screen sections — in `main.wrap`, in `.brandmark`,
     * or directly on `body` — so an ad sitting visibly in the middle of Settings has no
     * `#s-settings` ancestor and every descendant-scoped rule we had missed it. Ask which
     * screen is showing instead of where the node happens to hang.
     */
    if (activeScreen === 'settings') return true;
    /*
     * `.brandmark` is `aria-hidden="true"`. An ad placed inside it is hidden from assistive
     * technology entirely, which is its own problem regardless of where it sits.
     */
    if (el.closest?.('[aria-hidden="true"]')) return true;
    return false;
  };

  const purge = (root = document) => {
    if (!root?.querySelectorAll) return;
    try {
      root.querySelectorAll(`${INTRUSIVE}, .google-auto-placed, ins.adsbygoogle:not([data-st-slot]), iframe[id^="aswift_"]`)
        .forEach((node) => {
          if (!mustRemove(node)) return;
          try { node.remove(); } catch { node.style.display = 'none'; }
        });
      collapseDeadAutoUnits(root);
    } catch { /* never let the shield break the app */ }
  };

  purgeNow = () => purge(document);

  /*
   * Collapse auto-placed containers that were never filled.
   *
   * Our own slots already do this, because we request them and can watch `data-ad-status`
   * flip to `unfilled`. Auto-placed containers are not ours: measured on the live site, the
   * dead ones carry *no* `data-ad-status` attribute at all, so the stylesheet rule keyed on
   * `[data-ad-status="unfilled"]` matched none of them and each one held its reserved height
   * open — on Settings that was over a thousand pixels of black nothing between the rider and
   * the rows they came for.
   *
   * So do not ask what Google labelled the container. Ask whether it drew anything: a filled
   * unit has an iframe with real height inside it. Anything else, after a grace period long
   * enough for a slow fill on bad data, is a hole in the page.
   */
  function collapseDeadAutoUnits(root) {
    const units = root.querySelectorAll?.('.google-auto-placed, ins.adsbygoogle:not([data-st-slot])');
    if (!units) return;
    units.forEach((unit) => {
      if (isOurs(unit) || unit.dataset.stDeadwatch === '1') return;
      unit.dataset.stDeadwatch = '1';
      const check = () => {
        try {
          if (!unit.isConnected) return;
          const frame = unit.querySelector('iframe');
          const drew = frame && frame.getBoundingClientRect().height > 1;
          if (drew) { unit.classList.remove('ad-dead'); return; }
          if (unit.getBoundingClientRect().height > 1) unit.classList.add('ad-dead');
        } catch { /* non-fatal */ }
      };
      // Two passes: one after a normal fill, one after a slow one. Cheap, and it never
      // collapses a unit that simply arrived late.
      setTimeout(check, 2500);
      setTimeout(check, 8000);
    });
  }

  if (window.MutationObserver) {
    const observer = new window.MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (mustRemove(node)) {
            try { node.remove(); } catch { node.style.display = 'none'; }
          } else if (node.nodeType === 1 && node.querySelectorAll) {
            purge(node);
          }
        }
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => purge());
  } else {
    purge();
  }

  /*
   * The name-based rules fire the instant an anchor is inserted, but the geometric guards
   * (overlapsProtectedChrome, isViewportAnchor) can only judge a box once it has been laid out and
   * positioned — a frame or two later than the MutationObserver sees it. Auto Ads also inject the
   * top anchor several seconds after load, and re-dock it on rotation/resize. So sweep again on a
   * short schedule after load and whenever the viewport changes: cheap, and it closes the window in
   * which a renamed top banner would otherwise sit until the next navigation.
   */
  [1500, 4000, 8000].forEach((ms) => setTimeout(() => purgeNow(), ms));
  let resweep = null;
  const onViewportChange = () => {
    if (resweep) return;
    resweep = setTimeout(() => { resweep = null; purgeNow(); }, 250);
  };
  window.addEventListener('resize', onViewportChange, { passive: true });
  window.addEventListener('orientationchange', onViewportChange, { passive: true });
}

/* -------------------------------------------------- vignette disarm */

// Disarm Google AdSense Auto Ads Vignettes on all interactive controls (map zoom, tabs, buttons)
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const target = e.target;
    if (!target) return;
    const link = target.closest('a');
    if (link) {
      // Any link inside the map, or any in-page button-like link without an external href
      if (
        link.closest('#map')
        || link.closest('.leaflet-container')
        || link.classList.contains('leaflet-control-zoom-in')
        || link.classList.contains('leaflet-control-zoom-out')
        || !link.getAttribute('href')
        || link.getAttribute('href') === '#'
        || link.getAttribute('href')?.startsWith('javascript:')
      ) {
        link.setAttribute('data-google-vignette', 'false');
      }
    }
  }, true); // Capture phase: intercepts BEFORE AdSense document/window click listeners
}

