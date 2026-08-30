#!/usr/bin/env node
/**
 * Generates the landing site's keyword guide/route/city pages from landing/pages.data.mjs.
 *
 * Not a build step for the site itself — the output is committed, static HTML, same as every
 * other file in landing/. This exists purely so 20+ pages share one head/header/footer instead
 * of hand-copying ~80 lines of identical boilerplate into each one, which is how a stray typo in
 * one page's CSP-relevant <script> tag would otherwise go unnoticed 20 times over.
 *
 * Re-run after editing landing/pages.data.mjs: `node scripts/build-landing-pages.mjs`.
 * It only ever writes the files listed in PAGES — it will not delete a page removed from the
 * data file, so retiring a page still means deleting its .html by hand (and its sitemap entry).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGES } from '../landing/pages.data.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'landing');
const SITE = 'https://gsrtc.shivrajsinh.in';
const STYLE_V = 8;
const APP_JS_V = 8;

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
<meta name="google-adsense-account" content="ca-pub-7164999486301748">
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-7164999486301748" crossorigin="anonymous"></script>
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

<link rel="preconnect" href="https://tracker.shivrajsinh.in">
<link rel="dns-prefetch" href="https://tracker.shivrajsinh.in">
<link rel="stylesheet" href="styles.css?v=${STYLE_V}">
<script src="analytics.js?v=2" async></script>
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
    <input id="plate" name="plate" type="text" inputmode="latin" autocomplete="off" placeholder="GJ-18-ZT-1028">
    <button class="btn primary" type="submit">Track</button>
  </form>`}
  <!-- The way in for the reader who has no plate, which is nearly everyone arriving from a
       search for a timetable or a route. Without it the only call to action on the page sat
       below the whole article and the FAQ. -->
  <p class="cta-alt">
    <a class="btn ghost lg" href="https://tracker.shivrajsinh.in">Open the app</a>
    <span>Free, no account. Search by route if you do not have a bus number.</span>
  </p>
</section>

<section class="wrap section narrow">
${p.body}
${relatedHtml(p.related)}
</section>
${faqSectionHtml(p.faq)}
<section class="wrap section closer">
  <h2>${p.closerH || 'Track your bus now'}</h2>
  <p class="sub">Type a plate, or search a route. Free, no account.</p>
  <a class="btn primary lg" href="https://tracker.shivrajsinh.in">Open ST Tracker</a>
</section>

</main>

<footer class="foot">
  <div class="wrap foot-grid">
    <p><b>ST Tracker</b><br><span>Live tracking for Gujarat ST (GSRTC) buses.</span></p>
    <nav aria-label="Footer">
      <a href="https://tracker.shivrajsinh.in">Open the app</a>
      <a href="/">Home</a>
      <a href="gsrtc-tracker.html">GSRTC tracker</a>
      <a href="gsrtc-live-bus-tracking.html">GSRTC live bus tracking</a>
      <a href="st-bus-tracking.html">ST bus tracking</a>
      <a href="st-bus-live-location.html">ST bus live location</a>
      <a href="/privacy.html">Privacy</a>
    </nav>
    <p class="fine">An independent project, not affiliated with or endorsed by GSRTC or the Government of Gujarat.</p>
  </div>
</footer>

<script src="app.js?v=${APP_JS_V}" defer></script>
</body>
</html>
`;
}

let written = 0;
for (const p of PAGES) {
  const file = path.join(OUT, `${p.slug}.html`);
  fs.writeFileSync(file, page(p));
  written++;
}
console.log(`Wrote ${written} page(s).`);
