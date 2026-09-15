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
/** rAFs to wait for a position to be laid out before giving up without marking it used. */
const SIZE_ATTEMPTS = 8;
/** Narrower than this and AdSense has no creative to fit; pushing anyway just burns the slot. */
const MIN_SLOT_WIDTH = 120;
/** How long a slot ahead of us may sit unprocessed before we treat it as stuck and drop it. */
const STUCK_MS = 4000;

const CLIENT = 'ca-pub-7164999486301748';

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
  const ours = [...document.querySelectorAll('ins.adsbygoogle[data-st-slot]')];
  const next = ours.find((n) => !n.getAttribute('data-adsbygoogle-status'));

  const retry = () => {
    if (attemptsLeft > 0) requestAnimationFrame(() => pushInOrder(ins, wrap, attemptsLeft - 1));
    else { ins.remove(); collapse(wrap); }
  };

  if (next !== ins) {
    // Something ahead of us in document order is stuck — the loader is blocked, or that slot
    // was pushed while its screen was being navigated away from. It will never be processed,
    // and because binding is by document order it would block this slot and every later one
    // for the rest of the visit. Evict the blocker rather than sacrificing ourselves to it.
    if (next && Date.now() - Number(next.dataset.stBuiltAt || 0) > STUCK_MS) {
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
    else if (status === 'filled') { settled = true; wrap?.classList.add('ad-filled'); observer.disconnect(); }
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
  const slot = wrap.dataset.adSlot;
  if (!slot) return;
  wrap.dataset.adBuilt = '1';

  const ins = document.createElement('ins');
  ins.className = 'adsbygoogle ad-slot';
  ins.dataset.stSlot = '1';                    // marks it ours, not one Google injected itself
  ins.dataset.stBuiltAt = String(Date.now());
  const height = wrap.dataset.adHeight;
  ins.style.cssText = height
    ? `display:block;width:100%;height:${parseInt(height, 10)}px`
    : 'display:block';
  ins.setAttribute('data-ad-client', CLIENT);
  ins.setAttribute('data-ad-slot', slot);
  ins.setAttribute('data-ad-format', wrap.dataset.adFormat || 'auto');
  if (wrap.dataset.adFullWidth === '1') ins.setAttribute('data-full-width-responsive', 'true');
  wrap.appendChild(ins);

  requestAnimationFrame(() => requestAnimationFrame(() => pushInOrder(ins, wrap, SIZE_ATTEMPTS)));
}

/**
 * Requests the ads for the screen being shown.
 *
 * @param {string} [screen] The screen id, e.g. 'home'. Omitted means every position currently
 *   laid out.
 */
export function initAds(screen) {
  if (screen === 'settings') return;
  const root = screen ? document.getElementById(`s-${screen}`) : document;
  if (!root) return;
  root.querySelectorAll('.ad-slot-wrap[data-ad-slot]').forEach(fillPosition);
}

/* ------------------------------------------------------------------ anchor (retired) */

/** Floating anchor ad retired to keep bottom navigation and content completely unobstructed. */
export function initAnchor() {}

export function setAnchorScreen() {}

/* -------------------------------------------------- auto-ads runtime shield */

// Evict any auto-injected ad elements, anchor banners, or ads inside settings / above selectors
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const isAutoAd = (el) => {
    if (!el || el.nodeType !== 1) return false;
    // Anything explicitly inside our bottom-of-screen ad wrapper is legitimate
    if (el.closest?.('.ad-slot-wrap')) return false;
    if (el.classList?.contains('google-auto-placed')) return true;
    if (el.tagName === 'INS' && el.classList?.contains('adsbygoogle') && !el.dataset?.stSlot) return true;
    if (typeof el.id === 'string' && (el.id.includes('anchor') || el.id.includes('aswift'))) return true;
    if (el.classList?.contains('adsbygoogle-anchor') || el.classList?.contains('adsbygoogle-anchor-container')) return true;
    if (el.closest?.('#s-settings')) return true;
    if (el.closest?.('.screen') || el.closest?.('.wrap') || el.closest?.('.topbar') || el.closest?.('.tabbar')) return true;
    return false;
  };

  const purge = (root = document) => {
    root.querySelectorAll?.(
      '.google-auto-placed, ins.adsbygoogle:not([data-st-slot]), [id*="anchor"], [id*="aswift"]:not(.ad-slot-wrap *), .adsbygoogle-anchor, .adsbygoogle-anchor-container, #s-settings ins, #s-settings iframe, #s-settings .ad-slot-wrap'
    ).forEach((node) => {
      if (!node.closest?.('.ad-slot-wrap')) {
        try { node.remove(); } catch { node.style.display = 'none'; }
      }
    });
    document.querySelectorAll?.('.screen > *:not(.ad-slot-wrap), .wrap > *:not(.screen):not(.brandmark):not(#status-dot)').forEach((parent) => {
      parent.querySelectorAll?.('ins.adsbygoogle:not([data-st-slot]), .google-auto-placed, iframe[id*="aswift"]').forEach((node) => {
        if (!node.closest?.('.ad-slot-wrap')) {
          try { node.remove(); } catch { node.style.display = 'none'; }
        }
      });
    });
  };

  if (window.MutationObserver) {
    const autoObserver = new window.MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (isAutoAd(node)) {
            try { node.remove(); } catch { node.style.display = 'none'; }
          } else if (node.querySelectorAll) {
            purge(node);
          }
        }
      }
    });
    autoObserver.observe(document.documentElement, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => purge());
  } else {
    purge();
  }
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

