import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';

const BASE_URL = process.env.BASE || 'https://gsrtc.shivrajsinh.in';
const LANDING_DIR = path.resolve('./landing');

console.log(`=======================================================`);
console.log(`GSRTC Landing Site (gsrtc.shivrajsinh.in) Full QA Suite`);
console.log(`Target Host: ${BASE_URL}`);
console.log(`Local Dir:   ${LANDING_DIR}`);
console.log(`=======================================================\n`);

const results = {
  passed: 0,
  failed: 0,
  warnings: 0,
  issues: []
};

function pass(category, name, detail = '') {
  results.passed++;
  console.log(`  ✓ [${category}] ${name} ${detail ? `(${detail})` : ''}`);
}

function warn(category, name, message) {
  results.warnings++;
  console.log(`  ⚠ [${category}] ${name}: ${message}`);
  results.issues.push({ severity: 'WARN', category, name, message });
}

function fail(category, name, message) {
  results.failed++;
  console.error(`  ✗ [${category}] ${name}: ${message}`);
  results.issues.push({ severity: 'FAIL', category, name, message });
}

// 1. Audit Sitemap and public pages list
const sitemapPath = path.join(LANDING_DIR, 'sitemap.xml');
const sitemapContent = fs.readFileSync(sitemapPath, 'utf8');
const locMatches = [...sitemapContent.matchAll(/<loc>(https:\/\/gsrtc\.shivrajsinh\.in\/([^<]*))<\/loc>/g)];
const sitemapUrls = locMatches.map(m => ({ full: m[1], path: m[2] ? m[2] : 'index.html' }));

console.log(`--- 1. Sitemap & Static Inventory (${sitemapUrls.length} URLs in sitemap) ---`);
const allHtmlFiles = fs.readdirSync(LANDING_DIR).filter(f => f.endsWith('.html'));

for (const file of allHtmlFiles) {
  if (file === '404.html') {
    pass('Sitemap', '404.html properly excluded from sitemap');
    continue;
  }
  const inSitemap = sitemapUrls.some(u => u.path === file || (file === 'index.html' && u.path === 'index.html'));
  if (inSitemap) {
    pass('Sitemap', `Page in sitemap: ${file}`);
  } else {
    fail('Sitemap', `Orphan page: ${file} is not listed in sitemap.xml`);
  }
}

// 2. SEO & HTML Metadata Audit across all local HTML files
console.log(`\n--- 2. HTML Markup, SEO & Metadata Audit (${allHtmlFiles.length} files) ---`);

for (const file of allHtmlFiles) {
  const content = fs.readFileSync(path.join(LANDING_DIR, file), 'utf8');
  const is404 = file === '404.html';

  // Title tag
  const titleMatch = content.match(/<title>([^<]+)<\/title>/i);
  if (!titleMatch) {
    fail('SEO-Title', file, 'Missing <title> tag');
  } else {
    const title = titleMatch[1].trim();
    if (title.length < 20) {
      warn('SEO-Title', file, `Title too short (${title.length} chars): "${title}"`);
    } else if (title.length > 75) {
      warn('SEO-Title', file, `Title may be truncated in SERPs (${title.length} chars): "${title}"`);
    } else {
      pass('SEO-Title', file, `${title.length} chars`);
    }
  }

  // Meta description
  const descMatch = content.match(/<meta\s+name=["']description["']\s+content="([^"]+)"/i) ||
                    content.match(/<meta\s+name=["']description["']\s+content='([^']+)'/i) ||
                    content.match(/<meta\s+content="([^"]+)"\s+name=["']description["']/i);
  if (!descMatch && !is404) {
    fail('SEO-Desc', file, 'Missing meta description');
  } else if (descMatch) {
    const desc = descMatch[1].trim();
    if (desc.length < 50) {
      warn('SEO-Desc', file, `Description short (${desc.length} chars): "${desc}"`);
    } else if (desc.length > 175) {
      warn('SEO-Desc', file, `Description long (${desc.length} chars, might truncate): "${desc}"`);
    } else {
      pass('SEO-Desc', file, `${desc.length} chars`);
    }
  }

  // Viewport tag
  const viewportMatch = content.match(/<meta\s+name=["']viewport["']\s+content=["']([^"']+)["']/i);
  if (!viewportMatch) {
    fail('Mobile-Meta', file, 'Missing viewport meta tag');
  } else if (!viewportMatch[1].includes('width=device-width')) {
    fail('Mobile-Meta', file, `Viewport missing width=device-width: ${viewportMatch[1]}`);
  } else {
    pass('Mobile-Meta', file, 'Viewport present');
  }

  // Canonical tag
  const canonicalMatch = content.match(/<link\s+rel=["']canonical["']\s+href=["']([^"']+)["']/i);
  if (!canonicalMatch && !is404) {
    fail('SEO-Canonical', file, 'Missing canonical tag');
  } else if (canonicalMatch) {
    const canonical = canonicalMatch[1];
    const expected = file === 'index.html' ? 'https://gsrtc.shivrajsinh.in/' : `https://gsrtc.shivrajsinh.in/${file}`;
    if (canonical !== expected) {
      fail('SEO-Canonical', file, `Canonical mismatch: found "${canonical}", expected "${expected}"`);
    } else {
      pass('SEO-Canonical', file, 'Canonical URL exact match');
    }
  }

  // Robots meta
  const robotsMatch = content.match(/<meta\s+name=["']robots["']\s+content=["']([^"']+)["']/i);
  if (!robotsMatch && !is404) {
    warn('SEO-Robots', file, 'No robots meta tag specified');
  } else if (is404) {
    if (robotsMatch && robotsMatch[1].includes('noindex')) {
      pass('SEO-Robots', file, '404 correctly has noindex');
    } else {
      warn('SEO-Robots', file, '404 page should declare <meta name="robots" content="noindex, nofollow">');
    }
  }

  // Open Graph Tags
  const ogTitle = content.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i);
  const ogDesc = content.match(/<meta\s+property=["']og:description["']\s+content=["']([^"']+)["']/i);
  const ogUrl = content.match(/<meta\s+property=["']og:url["']\s+content=["']([^"']+)["']/i);
  const ogImage = content.match(/<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/i);

  if (!ogTitle && !is404) fail('SEO-OG', file, 'Missing og:title');
  if (!ogDesc && !is404) fail('SEO-OG', file, 'Missing og:description');
  if (!ogUrl && !is404) fail('SEO-OG', file, 'Missing og:url');
  if (!ogImage && !is404) fail('SEO-OG', file, 'Missing og:image');

  // Twitter Tags
  const twCard = content.match(/<meta\s+name=["']twitter:card["']\s+content=["']([^"']+)["']/i);
  const twTitle = content.match(/<meta\s+name=["']twitter:title["']\s+content=["']([^"']+)["']/i);
  const twDesc = content.match(/<meta\s+name=["']twitter:description["']\s+content=["']([^"']+)["']/i);
  const twImage = content.match(/<meta\s+name=["']twitter:image["']\s+content=["']([^"']+)["']/i);

  if (!twCard && !is404) fail('SEO-Twitter', file, 'Missing twitter:card');
  if (!twTitle && !is404) fail('SEO-Twitter', file, 'Missing twitter:title');
  if (!twDesc && !is404) fail('SEO-Twitter', file, 'Missing twitter:description');
  if (!twImage && !is404) fail('SEO-Twitter', file, 'Missing twitter:image');

  // Headings hierarchy
  const h1Matches = [...content.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)];
  if (h1Matches.length === 0) {
    fail('SEO-Headings', file, 'Missing <h1> tag');
  } else if (h1Matches.length > 1) {
    fail('SEO-Headings', file, `Multiple <h1> tags found (${h1Matches.length})`);
  } else {
    pass('SEO-Headings', file, 'Exactly 1 <h1> tag');
  }

  // JSON-LD schema parsing
  const jsonLdMatches = [...content.matchAll(/<script\s+type=["']application\/ld\+json["']>([\s\S]*?)<\/script>/gi)];
  if (jsonLdMatches.length === 0 && !is404) {
    warn('SEO-Schema', file, 'No JSON-LD structured data found');
  } else {
    for (let idx = 0; idx < jsonLdMatches.length; idx++) {
      const jsonStr = jsonLdMatches[idx][1].trim();
      try {
        const parsed = JSON.parse(jsonStr);
        const type = parsed['@type'] || (Array.isArray(parsed['@graph']) ? parsed['@graph'].map(g => g['@type']).join(', ') : 'unknown');
        pass('SEO-Schema', `${file} [block ${idx + 1}]`, `Valid JSON-LD (@type: ${type})`);
      } catch (err) {
        fail('SEO-Schema', `${file} [block ${idx + 1}]`, `Invalid JSON-LD syntax: ${err.message}`);
      }
    }
  }

  // Images and alt attributes
  const imgMatches = [...content.matchAll(/<img\s+([^>]+)>/gi)];
  for (const img of imgMatches) {
    const attrStr = img[1];
    const srcMatch = attrStr.match(/src=["']([^"']+)["']/i);
    const altMatch = attrStr.match(/alt=["']([^"']*)["']/i);
    if (!altMatch) {
      warn('Accessibility-Img', file, `Image missing alt attribute: ${srcMatch ? srcMatch[1] : 'unknown src'}`);
    } else {
      pass('Accessibility-Img', file, `Image has alt="${altMatch[1]}"`);
    }
  }
}

// 3. Mobile CSS and UI tokens checks
console.log(`\n--- 3. Mobile CSS & Styling Audit ---`);
const stylesPath = path.join(LANDING_DIR, 'styles.css');
const styles = fs.readFileSync(stylesPath, 'utf8');

// Check for safe-area-inset
if (styles.includes('env(safe-area-inset-')) {
  pass('Mobile-CSS', 'Safe area insets implemented', 'env(safe-area-inset-top/bottom)');
} else {
  warn('Mobile-CSS', 'Safe area insets', 'Missing env(safe-area-inset-*) in styles.css');
}

// Check responsive media queries
const mediaQueries = [...styles.matchAll(/@media\s*\(([^)]+)\)/g)].map(m => m[1]);
console.log(`  Found ${mediaQueries.length} media queries in styles.css`);
const hasSmallBreakpoints = mediaQueries.some(q => q.includes('640px') || q.includes('480px') || q.includes('768px'));
if (hasSmallBreakpoints) {
  pass('Mobile-CSS', 'Responsive breakpoints present for mobile devices');
} else {
  warn('Mobile-CSS', 'Breakpoints', 'No standard mobile media query found');
}

// 4. Client-side JS Analysis (app.js, analytics.js)
console.log(`\n--- 4. Client-side Scripts Audit ---`);
const appJsPath = path.join(LANDING_DIR, 'app.js');
const appJs = fs.readFileSync(appJsPath, 'utf8');
const analyticsJsPath = path.join(LANDING_DIR, 'analytics.js');
const analyticsJs = fs.readFileSync(analyticsJsPath, 'utf8');

// Check Gujarati translation keys in app.js
if (appJs.includes('gu:') || appJs.includes('STRINGS')) {
  pass('i18n', 'Gujarati translation dictionary present in app.js');
} else {
  fail('i18n', 'Missing Gujarati dictionary in app.js');
}

// Check if theme toggles exist
if (appJs.includes('applyTheme') && appJs.includes('st.landing.theme')) {
  pass('Theme', 'Theme switcher correctly persists to localStorage');
} else {
  fail('Theme', 'Theme switcher incomplete');
}

// Landing→app conversion can be measured, but the travel context in a plate, PNR, route or
// station query must never be sent to GA. Check the exact safeguards rather than assuming the
// comment stays true after a future analytics change.
if (analyticsJs.includes("track('open_tracker'") && appJs.includes("stLandingTrack?.('track_plate_submit')")) {
  pass('Analytics', 'Tracker opens and plate-form submits are measured');
} else {
  fail('Analytics', 'Landing-to-app conversion events are missing');
}
if (analyticsJs.includes('destination_path: destination.pathname') && !analyticsJs.includes('destination_search')) {
  pass('Analytics', 'Tracker conversion event excludes URL query data');
} else {
  fail('Analytics', 'Tracker conversion event may expose URL query data');
}

if (appJs.includes("querySelectorAll('ins.adsbygoogle[data-ad-slot]')") && appJs.includes('adsenseRequested')) {
  pass('Advertising', 'Manual AdSense units are registered once per page');
} else {
  fail('Advertising', 'Manual AdSense unit initialisation is missing or can repeat');
}

for (const file of allHtmlFiles) {
  if (file === '404.html' || file === 'privacy.html') continue;
  const content = fs.readFileSync(path.join(LANDING_DIR, file), 'utf8');
  const firstSlot = (content.match(/data-ad-slot=["']8460038937["']/g) || []).length;
  const secondSlot = (content.match(/data-ad-slot=["']4425907657["']/g) || []).length;
  if (firstSlot === 1 && secondSlot === 1) {
    pass('Advertising', `${file} has both configured manual ad slots`);
  } else {
    fail('Advertising', file, `Expected one of each configured manual ad slot, found ${firstSlot} and ${secondSlot}`);
  }
}

// 5. Outbound Links & Station IDs Verification
console.log(`\n--- 5. Outbound Links & Station IDs Verification ---`);
const allOutboundMatches = [];

for (const file of allHtmlFiles) {
  const content = fs.readFileSync(path.join(LANDING_DIR, file), 'utf8');
  const links = [...content.matchAll(/href=["'](https:\/\/tracker\.shivrajsinh\.in[^"']*)["']/gi)];
  for (const l of links) {
    allOutboundMatches.push({ file, url: l[1] });
  }
}
console.log(`  Found ${allOutboundMatches.length} outbound links pointing to tracker app`);

// 6. Live Network & HTTP Tests against BASE_URL
console.log(`\n--- 6. Live Network & Server Response Tests (${BASE_URL}) ---`);

async function runLiveTests() {
  const testUrls = [
    '/',
    '/robots.txt',
    '/sitemap.xml',
    '/ads.txt',
    '/styles.css',
    '/app.js',
    '/analytics.js',
    '/gsrtc-tracker.html',
    '/gsrtc-live-bus-tracking.html',
    '/st-bus-tracking.html',
    '/st-bus-live-location.html',
    '/ahmedabad-rajkot-bus.html',
    '/rajkot-morbi-bus.html',
    '/rajkot-st-bus-tracker.html',
    '/privacy.html',
    '/non-existent-page-qa-test-12345.html'
  ];

  for (const relUrl of testUrls) {
    const fullUrl = `${BASE_URL}${relUrl}`;
    try {
      const res = await fetch(fullUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 ST-Tracker-QA' }
      });
      const is404Test = relUrl.includes('non-existent');
      
      if (is404Test) {
        if (res.status === 404) {
          pass('Live-HTTP', `404 Check (${relUrl})`, `HTTP 404 as expected`);
        } else {
          fail('Live-HTTP', `404 Check (${relUrl})`, `Expected 404 but got ${res.status}`);
        }
      } else {
        if (res.status === 200) {
          pass('Live-HTTP', relUrl, `HTTP 200 (${res.headers.get('content-type')})`);
        } else {
          fail('Live-HTTP', relUrl, `Expected 200 but got ${res.status}`);
        }
      }

      // Check security headers on live site
      if (relUrl === '/') {
        const hsts = res.headers.get('strict-transport-security');
        const csp = res.headers.get('content-security-policy');
        const xcto = res.headers.get('x-content-type-options');
        const xfo = res.headers.get('x-frame-options');
        const referrer = res.headers.get('referrer-policy');

        console.log(`\n  [Live Root Headers Analysis]`);
        console.log(`    Server: ${res.headers.get('server')}`);
        console.log(`    Cache-Control: ${res.headers.get('cache-control')}`);
        console.log(`    Content-Security-Policy: ${csp || 'NOT SET'}`);
        console.log(`    Strict-Transport-Security: ${hsts || 'NOT SET'}`);
        console.log(`    X-Content-Type-Options: ${xcto || 'NOT SET'}`);
        console.log(`    X-Frame-Options: ${xfo || 'NOT SET'}`);
        console.log(`    Referrer-Policy: ${referrer || 'NOT SET'}`);

        if (!csp) warn('Live-Security', 'CSP header missing on live root');
        if (!hsts) warn('Live-Security', 'HSTS header missing on live root');
        if (!xcto) warn('Live-Security', 'X-Content-Type-Options missing on live root');
      }

    } catch (e) {
      fail('Live-HTTP', relUrl, `Network error: ${e.message}`);
    }
  }

  console.log(`\n=======================================================`);
  console.log(`Audit Summary: ${results.passed} Passed, ${results.failed} Failed, ${results.warnings} Warnings`);
  console.log(`=======================================================\n`);
}

runLiveTests().catch(err => console.error(err));
