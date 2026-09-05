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

/** How long to wait for an iframe before assuming a blocker or a no-fill and collapsing. */
const FILL_TIMEOUT_MS = 3500;
/** rAFs to wait for a slot to be laid out before giving up *without* marking it requested. */
const SIZE_ATTEMPTS = 5;
/** Narrower than this and AdSense has no creative to fit; pushing anyway just burns the slot. */
const MIN_SLOT_WIDTH = 120;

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
