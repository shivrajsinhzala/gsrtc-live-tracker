#!/usr/bin/env node
/**
 * Generates the landing site's keyword guide/route/city pages from landing/pages.data.mjs.
 * Also generates landing/sitemap.xml ensuring 100% Google Search index coverage.
 *
 * Re-run after editing landing/pages.data.mjs: `node scripts/build-landing-pages.mjs`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGES } from '../landing/pages.data.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'landing');
const SITE = 'https://gsrtc.shivrajsinh.in';
const STYLE_V = 10;
const APP_JS_V = 11;
const TODAY = new Date().toISOString().split('T')[0];
const AD_CLIENT = 'ca-pub-7164999486301748';
const AD_SLOTS = Object.freeze({ inContent: '8460038937', afterFaq: '4425907657' });

function faqJsonLd(faq) {
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faq.map(({ q, a }) => ({
      '@type': 'Question',
      name: q,
      acceptedAnswer: { '@type': 'Answer', text: a },
    })),
  }, null, 2);
}

function breadcrumbJsonLd(crumbLabel, slug) {
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'ST Tracker', item: `${SITE}/` },
      { '@type': 'ListItem', position: 2, name: crumbLabel, item: `${SITE}/${slug}.html` },
    ],
  }, null, 2);
}

function relatedHtml(related) {
  if (!related?.length) return '';
  const items = related.map((r) => `<li><a href="${r.href}">${r.label}</a></li>`).join('\n      ');
  return `
  <h2 class="reveal">Related</h2>
  <ul class="reveal">
      ${items}
  </ul>`;
}

function faqSectionHtml(faq) {
  if (!faq?.length) return '';
  const items = faq.map(({ q, a }) => (
    `      <details class="reveal" name="faq"><summary>${q}</summary>\n        <p>${a}</p></details>`
  )).join('\n');
  return `
<section id="faq" class="band">
  <div class="wrap section narrow">
    <h2>Questions people ask</h2>
    <div class="faq">
${items}
    </div>
  </div>
</section>
`;
}

function adHtml(slot, label) {
  return `<section class="wrap ad-slot-wrap" aria-label="Advertisement">
  <p class="ad-label">Advertisement</p>
  <ins class="adsbygoogle ad-slot"
       style="display:block"
       data-ad-client="${AD_CLIENT}"
       data-ad-slot="${slot}"
       data-ad-format="auto"
       data-full-width-responsive="true"></ins>
</section>`;
}

function page(p) {
  const canonical = `${SITE}/${p.slug}.html`;
  const jsonLd = [breadcrumbJsonLd(p.crumbLabel, p.slug)];
  if (p.howTo) jsonLd.push(JSON.stringify(p.howTo, null, 2));
  if (p.faq?.length) jsonLd.push(faqJsonLd(p.faq));

  return `<!doctype html>
<html lang="en-IN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">

<title>${p.title}</title>
<meta name="google-adsense-account" content="${AD_CLIENT}">
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${AD_CLIENT}" crossorigin="anonymous"></script>
<meta name="description" content="${p.description}">

<link rel="canonical" href="${canonical}">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">

<meta property="og:type" content="article">
<meta property="og:site_name" content="ST Tracker">
<meta property="og:url" content="${canonical}">
<meta property="og:title" content="${p.ogTitle || p.title}">
<meta property="og:description" content="${p.ogDescription || p.description}">
<meta property="og:image" content="${SITE}/icons/og-image.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${p.ogTitle || p.title}">
<meta name="twitter:description" content="${p.ogDescription || p.description}">
<meta name="twitter:image" content="${SITE}/icons/og-image.png">

<meta name="theme-color" content="#12203a" media="(prefers-color-scheme: dark)">
<meta name="theme-color" content="#f7f8fb" media="(prefers-color-scheme: light)">
<link rel="icon" href="icons/icon.svg" type="image/svg+xml">
<link rel="icon" href="icons/favicon.png" sizes="32x32">
<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">

<link rel="alternate" type="application/rss+xml" title="ST Tracker Updates" href="https://gsrtc.shivrajsinh.in/rss.xml">
<link rel="preconnect" href="https://tracker.shivrajsinh.in">
<link rel="dns-prefetch" href="https://tracker.shivrajsinh.in">
<link rel="stylesheet" href="styles.css?v=${STYLE_V}">
<script src="analytics.js?v=3" async></script>
${jsonLd.map((j) => `<script type="application/ld+json">\n${j}\n</script>`).join('\n')}
</head>
<body>

<a class="skip" href="#main">Skip to content</a>

<header class="bar">
  <a class="brand" href="/" aria-label="ST Tracker home">
    <img src="icons/icon.svg" alt="" width="30" height="30" decoding="async">
    <span><b>ST Tracker</b><small>Gujarat ST buses, live</small></span>
  </a>
  <nav class="bar-nav" aria-label="Sections">
    <a href="/#features">Features</a>
    <a href="/#guides">Guides</a>
    <a href="/#faq">FAQ</a>
  </nav>
  <div class="bar-end">
    <button type="button" class="theme-btn" id="theme-btn" aria-label="Change theme" title="Theme">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
           stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
        <circle class="t-sun" cx="12" cy="12" r="4.2"/>
        <g class="t-sun"><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></g>
        <path class="t-moon" d="M20 14.5A8.2 8.2 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/>
      </svg>
    </button>
    <a class="btn primary sm" href="https://tracker.shivrajsinh.in">Open the app</a>
  </div>
</header>

<main id="main">

<section class="wrap section narrow">
  <p class="eyebrow">${p.eyebrow || 'Guide'}</p>
  <h1>${p.h1}</h1>
  <p class="lede">${p.lede}</p>
${p.plateForm === false ? '' : `
  <form class="plate" id="plate-form" style="margin-top:1.5rem">
    <label class="sr" for="plate">Bus number plate</label>
    <svg class="plate-search-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>
    <input id="plate" name="plate" type="text" inputmode="latin" autocomplete="off" placeholder="GJ-18-ZT-1028">
    <button class="btn primary" type="submit">Track</button>
  </form>`}
  <p class="cta-alt">
    <a class="btn ghost lg" href="https://tracker.shivrajsinh.in">Open the app</a>
    <span>Free, no account. Search by route if you do not have a bus number.</span>
  </p>
</section>

<section class="wrap section narrow">
${p.body}
${adHtml(AD_SLOTS.inContent, 'In-content advertisement')}
${relatedHtml(p.related)}
</section>
${faqSectionHtml(p.faq)}
${adHtml(AD_SLOTS.afterFaq, 'Advertisement after questions')}
<section class="wrap section-closer">
  <div class="closer">
    <h2>${p.closerH || 'Track your bus now'}</h2>
    <p class="sub">Type a plate, or search a route. Free, no account.</p>
    <a class="btn primary lg" href="https://tracker.shivrajsinh.in">Open ST Tracker</a>
  </div>
</section>

</main>

<footer class="foot">
  <div class="wrap foot-top">
    <div class="foot-col foot-brand">
      <a class="brand" href="/" aria-label="ST Tracker home">
        <img src="icons/icon.svg" alt="ST Tracker logo" width="36" height="36" decoding="async">
        <span><b>ST Tracker</b><small>Gujarat ST buses, live</small></span>
      </a>
      <p class="foot-desc">Live GPS bus tracking utility for Gujarat ST (GSRTC) commuters. Track any bus on a map, search timetables across 19,000+ stations, and get arrival alerts.</p>
      <div class="foot-status-badge">
        <span class="live-dot-pulse"></span>
        <span>Live GPS Network Active</span>
      </div>
    </div>

    <div class="foot-col">
      <h4 class="foot-title">Live Tracker</h4>
      <ul class="foot-links">
        <li><a href="https://tracker.shivrajsinh.in">Open Live Map</a></li>
        <li><a href="https://tracker.shivrajsinh.in/#s-routes">Timetables &amp; Routes</a></li>
        <li><a href="https://tracker.shivrajsinh.in/#s-nearby">Nearby Bus Stands</a></li>
        <li><a href="gsrtc-bus-arrival-alerts.html">Arrival Alerts</a></li>
        <li><a href="gsrtc-tracking-app.html">PWA App Install</a></li>
      </ul>
    </div>

    <div class="foot-col">
      <h4 class="foot-title">Popular Corridors</h4>
      <ul class="foot-links">
        <li><a href="ahmedabad-vadodara-bus.html">Ahmedabad ↔ Vadodara</a></li>
        <li><a href="ahmedabad-rajkot-bus.html">Ahmedabad ↔ Rajkot</a></li>
        <li><a href="vadodara-surat-bus.html">Vadodara ↔ Surat</a></li>
        <li><a href="rajkot-morbi-bus.html">Rajkot ↔ Morbi</a></li>
        <li><a href="ahmedabad-surat-bus.html">Ahmedabad ↔ Surat</a></li>
        <li><a href="rajkot-jamnagar-bus.html">Rajkot ↔ Jamnagar</a></li>
        <li><a href="ahmedabad-bhuj-bus.html">Ahmedabad ↔ Bhuj</a></li>
      </ul>
    </div>

    <div class="foot-col">
      <h4 class="foot-title">Guides &amp; Info</h4>
      <ul class="foot-links">
        <li><a href="gsrtc-tracker.html">GSRTC Tracker Guide</a></li>
        <li><a href="gsrtc-live-bus-tracking.html">How GPS Tracking Works</a></li>
        <li><a href="st-bus-live-location.html">Find Bus Live Location</a></li>
        <li><a href="gsrtc-bus-number-plate-format.html">Number Plate Guide</a></li>
        <li><a href="gsrtc-online-booking-pnr-tracking.html">Track by PNR</a></li>
        <li><a href="gsrtc-bus-stand-helpline-numbers.html">Depot Helplines</a></li>
        <li><a href="privacy.html">Privacy Policy</a></li>
      </ul>
    </div>
  </div>

  <div class="wrap foot-bottom">
    <div class="foot-bottom-left">
      <p class="foot-copy">© 2026 ST Tracker · Designed &amp; Developed by <a href="https://shivrajsinh.in" target="_blank" rel="noopener">Shivrajsinh Zala</a></p>
      <p class="fine">An independent project, not affiliated with or endorsed by GSRTC or the Government of Gujarat.</p>
    </div>
    <div class="foot-bottom-right">
      <a class="coffee-pill" href="https://buymeacoffee.com/shivrajsinh.sh" target="_blank" rel="noopener noreferrer">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/><line x1="6" y1="1" x2="6" y2="4"/><line x1="10" y1="1" x2="10" y2="4"/><line x1="14" y1="1" x2="14" y2="4"/></svg>
        <span>Buy me a coffee</span>
      </a>
    </div>
  </div>
</footer>

<script src="app.js?v=${APP_JS_V}" defer></script>
</body>
</html>
`;
}

// 1. Write HTML pages
let written = 0;
for (const p of PAGES) {
  const file = path.join(OUT, `${p.slug}.html`);
  fs.writeFileSync(file, page(p));
  written++;
}
console.log(`Wrote ${written} subpage(s).`);

// 2. Generate sitemap.xml
const sitemapEntries = [
  { loc: `${SITE}/`, priority: '1.0', changefreq: 'daily' },
  { loc: `${SITE}/gsrtc-tracker.html`, priority: '0.9', changefreq: 'weekly' },
  { loc: `${SITE}/gsrtc-live-bus-tracking.html`, priority: '0.9', changefreq: 'weekly' },
  { loc: `${SITE}/st-bus-live-location.html`, priority: '0.9', changefreq: 'weekly' },
  { loc: `${SITE}/st-bus-tracking.html`, priority: '0.9', changefreq: 'weekly' },
  { loc: `${SITE}/privacy.html`, priority: '0.3', changefreq: 'monthly' },
  ...PAGES.map((p) => {
    let priority = '0.8';
    if (p.slug.endsWith('-bus')) priority = '0.9';
    else if (p.slug.endsWith('-st-bus-tracker')) priority = '0.85';
    return {
      loc: `${SITE}/${p.slug}.html`,
      priority,
      changefreq: 'weekly',
    };
  }),
];

const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapEntries.map((e) => `  <url>
    <loc>${e.loc}</loc>
    <lastmod>${TODAY}</lastmod>
    <changefreq>${e.changefreq}</changefreq>
    <priority>${e.priority}</priority>
  </url>`).join('\n')}
</urlset>
`;

fs.writeFileSync(path.join(OUT, 'sitemap.xml'), sitemapXml);
console.log(`Wrote sitemap.xml with ${sitemapEntries.length} URL entries.`);
