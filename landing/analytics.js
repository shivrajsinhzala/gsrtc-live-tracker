/* ST Tracker — landing page analytics loader (Google Tag Manager).
   Deliberately its own file rather than an inline snippet in every page's <head>: this is a
   *marketing* site with no privacy promise against third-party tools (unlike the app itself —
   see web/privacy.html, which explicitly rules this out for tracker.shivrajsinh.in). Loading GTM
   from a same-origin script keeps the CSP at `script-src 'self' https://www.googletagmanager.com`
   instead of needing 'unsafe-inline' for Google's own inline bootstrap snippet.

   GTM_ID is a placeholder until a real container exists. Every page includes this file
   unconditionally, so the placeholder check below is what stops a phantom container ID from
   ever being requested — swap it for the real one and every page picks it up from this single
   place, without touching each page's markup. */

const GTM_ID = 'GTM-XXXXXXX';

if (!/^GTM-[A-Z0-9]+$/.test(GTM_ID) || GTM_ID === 'GTM-XXXXXXX') {
  // Not configured yet. No network request, no dataLayer — nothing to clean up later either.
} else {
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });

  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`;
  document.head.appendChild(s);
}
