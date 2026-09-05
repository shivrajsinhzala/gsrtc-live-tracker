/* Google AdSense integration with zero-void unfilled collapse and ad-blocker resilience.
 *
 * Three rules here are load-bearing, and getting any of them wrong silently earns nothing:
 *
 * 1. **Only the visible screen's slot is initialised.** The slots live on Home and Track, and
 *    the hidden screen is `display: none`, so its `<ins>` measures 0 wide. AdSense refuses a
 *    zero-width slot, so initialising both at once burned the hidden one.
 * 2. **A slot is only marked requested once `push()` has actually happened.** Marking it up
 *    front meant a slot that was 0-wide at that moment could never be retried — the rider
 *    navigated to it later, `initAds` ran again, and the early return skipped it for good.
 * 3. **The blocker/no-fill timer starts after the push, not beside it.** Started earlier it
 *    fired against a slot that had never asked for an ad and hid the wrapper permanently.
 */

import { t } from './i18n.js';
import { $ } from './ui.js';

/** How long to wait for an iframe before assuming a blocker or a no-fill and collapsing. */
const FILL_TIMEOUT_MS = 3500;
/** rAFs to wait for a slot to be laid out before giving up *without* marking it requested. */
const SIZE_ATTEMPTS = 5;
/** Narrower than this and AdSense has no creative to fit; pushing anyway just burns the slot. */
const MIN_SLOT_WIDTH = 120;
/** Remembered for the session only: a dismissal should not outlive the visit it was made in. */
const ANCHOR_DISMISSED = 'st.anchor.dismissed';

/** Every slot's "Advertisement" label, in the rider's language. */
export function updateAdLabels() {
  const label = t('adLabel');
  document.querySelectorAll('.ad-slot-wrap .ad-label').forEach((el) => { el.textContent = label; });
}

function collapse(wrap) {
  if (!wrap) return;
  wrap.hidden = true;
  wrap.classList.add('ad-unfilled');
  wrap.style.display = 'none';
}

/** Watches one slot for AdSense's verdict, and collapses the wrapper if nothing arrives. */
function watchOutcome(slot, wrap) {
  if (!window.MutationObserver) return;

  let settled = false;
  const observer = new window.MutationObserver(() => {
    const status = slot.getAttribute('data-ad-status');
    if (status === 'unfilled') {
      settled = true;
      collapse(wrap);
      observer.disconnect();
    } else if (status === 'filled') {
      settled = true;
      if (wrap) wrap.classList.add('ad-filled');
      observer.disconnect();
    }
  });
  observer.observe(slot, { attributes: true, attributeFilter: ['data-ad-status'] });

  setTimeout(() => {
    if (settled) return;
    if (!slot.querySelector('iframe') && slot.getAttribute('data-ad-status') !== 'filled') {
      collapse(wrap);
    }
    observer.disconnect();
  }, FILL_TIMEOUT_MS);
}

/**
 * Requests ads for the slots on the screen being shown.
 *
 * @param {string} [screen] The screen id, e.g. 'home'. Omitted means "whichever slots are
 *   laid out", which is what a caller outside the router wants.
 */
export function initAds(screen) {
  const root = screen ? document.getElementById(`s-${screen}`) : document;
  // A screen with no slot (Settings) or a shell too old to have one: nothing to do.
  if (!root) return;

  root.querySelectorAll('ins.adsbygoogle[data-ad-slot]').forEach((slot) => {
    if (slot.dataset.adsenseRequested === '1') return;
    const wrap = slot.closest('.ad-slot-wrap');

    // AdSense needs a real width. Wait for layout, and if it never arrives leave the slot
    // untouched so a later visit to this screen can try again.
    const pushWhenSized = (attemptsLeft) => {
      if (slot.dataset.adsenseRequested === '1') return;
      // Not just "has width" — the wrapper must not have been collapsed by an earlier
      // no-fill, and the slot needs a width AdSense will actually accept. Pushing a slot it
      // measures at zero is answered with "No slot size for availableWidth=0", which burns
      // the slot: it is marked done and never retried.
      const usable = wrap && !wrap.hidden && wrap.style.display !== 'none'
        && slot.getBoundingClientRect().width >= MIN_SLOT_WIDTH;
      if (usable) {
        slot.dataset.adsenseRequested = '1';
        try {
          (window.adsbygoogle = window.adsbygoogle || []).push({});
        } catch {
          // The loader is missing (blocked) — nothing will ever fill this slot.
          collapse(wrap);
          return;
        }
        watchOutcome(slot, wrap);
      } else if (attemptsLeft > 0) {
        requestAnimationFrame(() => pushWhenSized(attemptsLeft - 1));
      }
    };
    requestAnimationFrame(() => requestAnimationFrame(() => pushWhenSized(SIZE_ATTEMPTS)));
  });
}


/* ------------------------------------------------------------------ anchor */

const anchorDismissed = () => {
  try { return sessionStorage.getItem(ANCHOR_DISMISSED) === '1'; } catch { return false; }
};

/**
 * The pinned unit above the tab bar.
 *
 * Separate from initAds() because it belongs to the app rather than to a screen: it is
 * requested once, stays put while the rider moves around, and is only hidden where an ad has
 * no business being — Settings — rather than being torn down and re-requested per screen,
 * which would burn a fresh impression on every tab tap.
 */
export function initAnchor() {
  const el = $('#anchor-ad');
  if (!el || anchorDismissed()) return;
  // Someone can land straight on Settings from a deep link or a notification, in which case
  // boot must not put an ad there — setAnchorScreen picks it up when they navigate away.
  if (currentScreen() === 'settings') return;

  $('#anchor-x')?.addEventListener('click', () => {
    try { sessionStorage.setItem(ANCHOR_DISMISSED, '1'); } catch { /* private mode */ }
    el.hidden = true;
    document.body.classList.remove('has-anchor');
  });

  const slot = el.querySelector('ins.adsbygoogle');
  if (!slot || slot.dataset.adsenseRequested === '1') return;

  // Shown before the push, because AdSense cannot measure a slot inside a `hidden` element —
  // that is the "availableWidth=0" failure. `has-anchor` reserves the page's bottom padding
  // at the same moment, so the fill does not shove the last row of content under the bar.
  el.hidden = false;
  document.body.classList.add('has-anchor');

  const push = (left) => {
    if (slot.getBoundingClientRect().width >= MIN_SLOT_WIDTH) {
      slot.dataset.adsenseRequested = '1';
      try {
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch {
        collapseAnchor(el);
        return;
      }
      watchAnchor(slot, el);
    } else if (left > 0) {
      requestAnimationFrame(() => push(left - 1));
    } else {
      collapseAnchor(el);
    }
  };
  requestAnimationFrame(() => requestAnimationFrame(() => push(SIZE_ATTEMPTS)));
}

function collapseAnchor(el) {
  el.hidden = true;
  document.body.classList.remove('has-anchor');
}

function watchAnchor(slot, el) {
  if (!window.MutationObserver) return;
  let settled = false;
  const obs = new window.MutationObserver(() => {
    const status = slot.getAttribute('data-ad-status');
    if (status === 'unfilled') { settled = true; collapseAnchor(el); obs.disconnect(); }
    else if (status === 'filled') { settled = true; obs.disconnect(); }
  });
  obs.observe(slot, { attributes: true, attributeFilter: ['data-ad-status'] });
  setTimeout(() => {
    if (!settled && !slot.querySelector('iframe')) collapseAnchor(el);
    obs.disconnect();
  }, FILL_TIMEOUT_MS);
}

const currentScreen = () =>
  (document.querySelector('.screen.on')?.id || '').replace(/^s-/, '');

/** Settings is the one screen it must not appear on. */
export function setAnchorScreen(screen) {
  const el = $('#anchor-ad');
  if (!el || anchorDismissed()) return;
  // Not requested yet because boot happened on Settings: this is the first chance to ask.
  const ins = el.querySelector('ins.adsbygoogle');
  if (screen !== 'settings' && ins && !ins.dataset.adsenseRequested) return initAnchor();
  const slot = el.querySelector('ins.adsbygoogle');
  // Never un-hide a slot that came back unfilled or was never requested.
  const live = slot?.dataset.adsenseRequested === '1'
    && slot.getAttribute('data-ad-status') !== 'unfilled';
  const show = live && screen !== 'settings';
  el.hidden = !show;
  document.body.classList.toggle('has-anchor', show);
}
