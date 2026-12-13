/* Google Analytics 4 — added at the owner's explicit direction, on top of this app's own
 * first-party pseudonymous stats (stats.js). This is a real change from what earlier versions
 * of privacy.html and this Settings screen promised ("no third-party trackers"); both were
 * rewritten to disclose it. See privacy.html for what GA4 itself receives (IP address, device
 * and browser details, screen views) that this app's own analytics deliberately never collects.
 *
 * Screen views are sent manually, not via GA's automatic pageview: this is a single HTML
 * document that never navigates, so the one automatic pageview on load would never see the
 * Track/Routes/Nearby/Settings switches that make up nearly all real usage here.
 */

const GA_ID = 'G-01KB3Z78PW';

let ready = false;

export function init() {
  if (ready || !/^G-[A-Z0-9]+$/.test(GA_ID)) return;
  ready = true;

  window.dataLayer = window.dataLayer || [];
  // Must push the `arguments` object, not an array: gtag.js silently ignores arrays, so an
  // arrow function with rest args here sent nothing to GA4 from Aug to Dec 2026.
  // eslint-disable-next-line prefer-rest-params
  const gtag = function gtag() { window.dataLayer.push(arguments); };
  window.gtag = gtag;
  gtag('js', new Date());
  // send_page_view: false — the manual trackScreen() calls below are the real pageviews here.
  gtag('config', GA_ID, { send_page_view: false, anonymize_ip: true });

  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;
  document.head.appendChild(s);
}

export function trackScreen(name) {
  if (!ready || typeof window.gtag !== 'function') return;
  window.gtag('event', 'page_view', {
    page_title: name,
    page_location: `${location.origin}${location.pathname}#${name}`,
    page_path: `/#${name}`,
  });
}
