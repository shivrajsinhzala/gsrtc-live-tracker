/* Google AdSense integration with zero-void unfilled collapse and ad-blocker resilience.
 *
 * Modeled after the production-tested implementation on gsrtc.shivrajsinh.in:
 * 1. Instantly collapses the wrapper if AdSense returns data-ad-status="unfilled".
 * 2. 3.5s fallback cleans up the wrapper if an ad blocker or network error stops the iframe from loading.
 * 3. Measures container width before calling adsbygoogle.push({}) so AdSense receives accurate geometry.
 */

import { t } from './i18n.js';
import { $ } from './ui.js';

export function updateAdLabels() {
  const label = t('adLabel');
  const homeLabel = $('#home-ad-label');
  if (homeLabel) homeLabel.textContent = label;
  const trackLabel = $('#track-ad-label');
  if (trackLabel) trackLabel.textContent = label;
}

export function initAds() {
  const slots = document.querySelectorAll('ins.adsbygoogle[data-ad-slot]');
  slots.forEach((slot) => {
    const wrap = slot.closest('.ad-slot-wrap');

    // 1. Instantly collapse container if AdSense reports unfilled
    if (window.MutationObserver) {
      const observer = new window.MutationObserver(() => {
        const status = slot.getAttribute('data-ad-status');
        if (status === 'unfilled') {
          if (wrap) {
            wrap.hidden = true;
            wrap.classList.add('ad-unfilled');
            wrap.style.display = 'none';
          }
          observer.disconnect();
        } else if (status === 'filled') {
          if (wrap) wrap.classList.add('ad-filled');
          observer.disconnect();
        }
      });
      observer.observe(slot, { attributes: true, attributeFilter: ['data-ad-status'] });

      // 2. Fallback check: if ad blocker or no iframe loads within 3.5s, clean up wrapper
      setTimeout(() => {
        if (!slot.querySelector('iframe') && slot.getAttribute('data-ad-status') !== 'filled') {
          if (wrap) {
            wrap.hidden = true;
            wrap.classList.add('ad-unfilled');
            wrap.style.display = 'none';
          }
        }
        observer.disconnect();
      }, 3500);
    }

    if (slot.dataset.adsenseRequested === '1') return;
    slot.dataset.adsenseRequested = '1';

    // 3. Measure width before pushing to AdSense
    const pushWhenSized = (attemptsLeft) => {
      if (slot.getBoundingClientRect().width > 0) {
        try {
          (window.adsbygoogle = window.adsbygoogle || []).push({});
        } catch {}
      } else if (attemptsLeft > 0) {
        requestAnimationFrame(() => pushWhenSized(attemptsLeft - 1));
      }
    };
    requestAnimationFrame(() => requestAnimationFrame(() => pushWhenSized(5)));
  });
}
