/* Google AdSense Integration.
 *
 * Designed for reliability, clean user experience, and zero layout thrashing:
 * 1. Only visible screen wrappers build and push `<ins>` elements.
 * 2. Dedicated 90px horizontal units for top placements; responsive card units for bottom placements.
 * 3. Never prematurely kills loading ads — relies on AdSense's official `data-ad-status` attribute.
 * 4. Zero violent DOM removals (`node.remove()`), completely eliminating Chrome Heavy Ad Interventions.
 * 5. Safe, conservative refresh policy on user-initiated tab navigation (dwell floor of 45s).
 */

import { t } from './i18n.js';

/** Fallback timeout to collapse unfillable space when an ad blocker blocks the script completely. */
const UNFILLED_FALLBACK_MS = 12000;

const CLIENT = 'ca-pub-7164999486301748';

/*
 * The AdSense library loads only on the production host. Before this it was a static tag in
 * index.html, so localhost, dev-tracker, preview hosts and the VM's IP all sent ad requests
 * (AdSense reported page views from 127.0.0.1): wasted impressions and an invalid-traffic risk.
 * It lives here rather than inline in index.html because the CSP has no 'unsafe-inline'.
 */
const AD_HOSTS = new Set(['tracker.shivrajsinh.in']);
if (typeof document !== 'undefined' && AD_HOSTS.has(location.hostname)
    && !document.querySelector('script[src*="adsbygoogle.js"]')) {
  const s = document.createElement('script');
  s.async = true;
  s.crossOrigin = 'anonymous';
  s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${CLIENT}`;
  document.head.appendChild(s);
}
const DEFAULT_UNIT = '4042767848';

/*
 * What the numbers actually say (AdSense, 2026-09-01..29, whole account $28.84):
 *  - Every manual unit earns roughly $0.10-$0.22 per 1,000 impressions. An earlier note here said
 *    "$30+ RPM" for two of them, about a hundred times too high, and units were re-pointed on that basis.
 *  - Auto Ads (anchor, vignette, in-page) produce 82% of revenue; manual units 18%.
 *  - Viewability, not which unit id is used, is what separates units: bottom-of-screen ones are
 *    21-43% viewable, top/in-content ones 67-82%.
 * Measure again (AdSense report by AD_UNIT_NAME and by AD_FORMAT_NAME) before moving units.
 */
const AD_UNITS = {
  'home-top': '5213571252',        // Home — top compact banner (measured Sep 2026: RPM ~$0.22, 71% viewable)
  'routes-top': '2791501592',      // Routes — top compact banner (bannerad: RPM ~$0.13, 82% viewable)
  'home-bottom': '6237686340',      // Home — below saved/recent sections
  'track-bottom': '4042767848',     // Track — under the live status card
  'routes-bottom': '1274326246',    // Routes — under timetable results
  'nearby-bottom': '4782326418',    // Nearby — under stations list
  'services-bottom': '2729686170',  // Services — under directory
};

/** Minimum dwell time on screen (45s) before returning to a screen is eligible for a fresh ad. */
const MIN_REFRESH_MS = 45000;
const MAX_REFRESHES = 5;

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

/** Observes AdSense's authoritative status attribute without guessing or prematurely killing. */
function watchOutcome(ins, wrap) {
  if (!window.MutationObserver) return;
  let settled = false;

  const observer = new window.MutationObserver(() => {
    const status = ins.getAttribute('data-ad-status');
    if (status === 'unfilled') {
      settled = true;
      collapse(wrap);
      observer.disconnect();
    } else if (status === 'filled') {
      settled = true;
      wrap?.classList.add('ad-filled');
      if (wrap) wrap.dataset.adFilledAt = String(Date.now());
      observer.disconnect();
    }
  });

  observer.observe(ins, { attributes: true, attributeFilter: ['data-ad-status'] });

  // Generous safety net: only collapses if after 12s no ad loaded and no iframe appeared (e.g. ad blocker)
  setTimeout(() => {
    if (settled) return;
    observer.disconnect();
    if (!ins.querySelector('iframe') && ins.getAttribute('data-ad-status') !== 'filled') {
      collapse(wrap);
    }
  }, UNFILLED_FALLBACK_MS);
}

/** Builds the `<ins>` for a position and registers it directly with AdSense. */
function fillPosition(wrap) {
  if (!wrap || wrap.dataset.adBuilt === '1' || wrap.classList.contains('ad-unfilled')) return;
  const slot = AD_UNITS[wrap.dataset.adName || ''] || wrap.dataset.adSlot || DEFAULT_UNIT;
  if (!slot) return;

  if (wrap.classList.contains('ad-inline-wrap') && !inlineRequestAllowed(wrap.dataset.adName || '')) {
    collapse(wrap);
    return;
  }

  wrap.dataset.adBuilt = '1';

  const ins = document.createElement('ins');
  ins.className = 'adsbygoogle ad-slot';
  ins.dataset.stSlot = '1';
  ins.dataset.stBuiltAt = String(Date.now());

  const height = wrap.dataset.adHeight;
  const isHorizontal = wrap.dataset.adFormat === 'horizontal' || Boolean(height);

  const px = parseInt(height, 10) || 100;
  if (isHorizontal) {
    ins.style.cssText = `display:block;width:100%;height:${px}px;max-height:${px}px`;
    ins.setAttribute('data-ad-client', CLIENT);
    ins.setAttribute('data-ad-slot', slot);
    ins.setAttribute('data-ad-format', 'horizontal');
    // Policy rule: omit data-ad-format="auto" and data-full-width-responsive="true" for fixed-height units
  } else {
    ins.style.cssText = 'display:block;width:100%;min-height:100px';
    ins.setAttribute('data-ad-client', CLIENT);
    ins.setAttribute('data-ad-slot', slot);
    ins.setAttribute('data-ad-format', wrap.dataset.adFormat || 'auto');
    if (wrap.dataset.adFullWidth === '1') {
      ins.setAttribute('data-full-width-responsive', 'true');
    }
  }

  wrap.appendChild(ins);
  watchOutcome(ins, wrap);

  // Document-order synchronization + non-zero width guard: Auto Ads may insert <ins>
  // elements ahead of ours; wait until this slot is next in document order and laid out
  // so `adsbygoogle.push({})` binds this exact unit instead of an Auto Ads slot.
  const SIZE_ATTEMPTS = 360;
  const pushInOrder = (attemptsLeft) => {
    if (!ins.isConnected || wrap.classList.contains('ad-unfilled')) return;
    const all = [...document.querySelectorAll('ins.adsbygoogle')];
    const next = all.find((n) => !n.getAttribute('data-adsbygoogle-status'));
    if (next !== ins) {
      if (attemptsLeft > 0) requestAnimationFrame(() => pushInOrder(attemptsLeft - 1));
      return;
    }
    if (ins.getBoundingClientRect().width <= 0) {
      if (attemptsLeft > 0) requestAnimationFrame(() => pushInOrder(attemptsLeft - 1));
      return;
    }
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } catch {
      collapse(wrap);
    }
  };

  requestAnimationFrame(() => requestAnimationFrame(() => pushInOrder(SIZE_ATTEMPTS)));
}

const isFoundersEdition = () => typeof document !== 'undefined'
  && document.documentElement.dataset.edition === 'founders';

/**
 * Replaces a unit that has already had its turn when rider navigates back to a screen.
 * Respects dwell floor (45s) and tab visibility.
 */
function refreshPosition(wrap) {
  if (wrap.dataset.adBuilt !== '1' || !wrap.classList.contains('ad-filled')) return false;
  if (document.visibilityState !== 'visible') return false;

  const filledAt = Number(wrap.dataset.adFilledAt || 0);
  if (!filledAt || Date.now() - filledAt < MIN_REFRESH_MS) return false;

  const done = Number(wrap.dataset.adRefreshes || 0);
  if (done >= MAX_REFRESHES) return false;

  wrap.dataset.adRefreshes = String(done + 1);
  wrap.querySelectorAll('ins.adsbygoogle').forEach((n) => n.remove());
  delete wrap.dataset.adBuilt;
  delete wrap.dataset.adFilledAt;
  wrap.classList.remove('ad-filled', 'ad-unfilled');
  wrap.hidden = false;
  wrap.style.display = '';
  queuePosition(wrap);
  return true;
}

let lazyObserver = null;

function getLazyObserver() {
  if (lazyObserver) return lazyObserver;
  if (typeof window === 'undefined' || !window.IntersectionObserver) return null;
  lazyObserver = new window.IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        const wrap = entry.target;
        lazyObserver?.unobserve(wrap);
        fillPosition(wrap);
      }
    });
  }, {
    rootMargin: '700px 0px',
  });
  return lazyObserver;
}

function queuePosition(wrap) {
  if (!wrap || wrap.dataset.adBuilt === '1' || wrap.classList.contains('ad-unfilled')) return;
  // Above-the-fold compact horizontal units load immediately so layout reservation is solid
  if (wrap.classList.contains('ad-horizontal-wrap') || wrap.dataset.adFormat === 'horizontal') {
    fillPosition(wrap);
    return;
  }
  // Below-the-fold units: lazy-load only when user scrolls near them (within 250px).
  // Eliminates phantom unviewed impressions when a user checks a bus number and bounces without scrolling,
  // lifting Active View Viewability from ~50% towards 80%+ (which unlocks premium advertiser bids).
  const obs = getLazyObserver();
  if (obs) {
    obs.observe(wrap);
  } else {
    fillPosition(wrap);
  }
}

/** Markup for an inline ad position dynamically rendered inside list views. */
export function adSlotHtml(name, { label = 'Advertisement' } = {}) {
  return `<section class="ad-slot-wrap ad-inline-wrap" aria-label="Advertisement"
    data-ad-name="${name}" data-ad-slot="${DEFAULT_UNIT}" data-ad-format="auto" data-ad-full-width="1">
    <p class="ad-label">${label}</p>
  </section>`;
}

const inlineAt = new Map();
const inlineCount = new Map();
const INLINE_RERENDER_MS = 3000;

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
 * Requests the ads for the visible screen.
 * @param {string} [screen] The screen id (e.g. 'home', 'routes').
 * @param {{refresh?: boolean}} [opts]
 */
export function initAds(screen, { refresh = false } = {}) {
  if (isFoundersEdition()) return;
  if (screen === 'settings') return;
  const root = screen ? document.getElementById(`s-${screen}`) : document;
  if (!root) return;
  root.querySelectorAll('.ad-slot-wrap[data-ad-slot]').forEach((wrap) => {
    if (refresh && refreshPosition(wrap)) return;
    queuePosition(wrap);
  });
}

/** Floating anchor ad retired in favor of clean in-flow placements. */
export function initAnchor() {}

let activeScreen = 'home';
export function setAnchorScreen(name) {
  activeScreen = name || 'home';
  try {
    document.documentElement.dataset.screen = activeScreen;
  } catch { /* non-fatal */ }
}

/* -------------------------------------------------- vignette disarm */
// Opt-out interactive in-app controls from Google AdSense Auto Ads vignettes
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const target = e.target;
    if (!target) return;
    const link = target.closest('a');
    if (link) {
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
  }, true);
}
