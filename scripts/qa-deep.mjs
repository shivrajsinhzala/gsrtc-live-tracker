import fs from 'node:fs';
import path from 'node:path';

const LANDING_DIR = path.resolve('./landing');
const allHtmlFiles = fs.readdirSync(LANDING_DIR).filter(f => f.endsWith('.html'));

console.log(`Starting Deep SEO, Mobile & Markup QA for ${allHtmlFiles.length} HTML files...\n`);

const auditData = {
  pages: {},
  linkGraph: {},
  stats: {
    totalPages: allHtmlFiles.length,
    totalHeadings: 0,
    totalLinks: 0,
    totalImages: 0,
    totalFaqs: 0,
    totalJsonLd: 0,
  }
};

for (const file of allHtmlFiles) {
  const content = fs.readFileSync(path.join(LANDING_DIR, file), 'utf8');
  const is404 = file === '404.html';
  const pageData = {
    file,
    title: '',
    titleLength: 0,
    description: '',
    descriptionLength: 0,
    canonical: '',
    robots: '',
    og: {},
    twitter: {},
    h1: [],
    h2: [],
    h3: [],
    jsonLd: [],
    images: [],
    internalLinks: [],
    externalLinks: [],
    wordCount: 0,
    hasPlateForm: false,
    hasThemeButton: false,
    hasLangToggle: false,
    hasStickyCta: false,
    hasSkipLink: false,
  };

  // Title
  const titleMatch = content.match(/<title>([^<]+)<\/title>/i);
  if (titleMatch) {
    pageData.title = titleMatch[1].trim();
    pageData.titleLength = pageData.title.length;
  }

  // Description
  const descMatch = content.match(/<meta\s+name=["']description["']\s+content=["']([^"']+)["']/i) ||
                    content.match(/<meta\s+content=["']([^"']+)["']\s+name=["']description["']/i);
  if (descMatch) {
    pageData.description = descMatch[1].trim();
    pageData.descriptionLength = pageData.description.length;
  }

  // Canonical
  const canonMatch = content.match(/<link\s+rel=["']canonical["']\s+href=["']([^"']+)["']/i);
  if (canonMatch) pageData.canonical = canonMatch[1];

  // Robots
  const robotsMatch = content.match(/<meta\s+name=["']robots["']\s+content=["']([^"']+)["']/i);
  if (robotsMatch) pageData.robots = robotsMatch[1];

  // OG Tags
  const ogMatches = [...content.matchAll(/<meta\s+property=["'](og:[^"']+)["']\s+content=["']([^"']+)["']/gi)];
  for (const m of ogMatches) pageData.og[m[1]] = m[2];

  // Twitter Tags
  const twMatches = [...content.matchAll(/<meta\s+name=["'](twitter:[^"']+)["']\s+content=["']([^"']+)["']/gi)];
  for (const m of twMatches) pageData.twitter[m[1]] = m[2];

  // Headings
  pageData.h1 = [...content.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)].map(m => m[1].replace(/<[^>]+>/g, '').trim());
  pageData.h2 = [...content.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)].map(m => m[1].replace(/<[^>]+>/g, '').trim());
  pageData.h3 = [...content.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/gi)].map(m => m[1].replace(/<[^>]+>/g, '').trim());

  auditData.stats.totalHeadings += (pageData.h1.length + pageData.h2.length + pageData.h3.length);

  // JSON-LD
  const jsonLdMatches = [...content.matchAll(/<script\s+type=["']application\/ld\+json["']>([\s\S]*?)<\/script>/gi)];
  for (const m of jsonLdMatches) {
    try {
      const parsed = JSON.parse(m[1].trim());
      pageData.jsonLd.push(parsed);
      auditData.stats.totalJsonLd++;
      if (parsed['@type'] === 'FAQPage' && parsed.mainEntity) {
        auditData.stats.totalFaqs += parsed.mainEntity.length;
      }
    } catch (e) {
      pageData.jsonLd.push({ error: e.message, raw: m[1] });
    }
  }

  // Images
  const imgMatches = [...content.matchAll(/<img\s+([^>]+)>/gi)];
  for (const m of imgMatches) {
    const src = (m[1].match(/src=["']([^"']+)["']/i) || [])[1];
    const alt = (m[1].match(/alt=["']([^"']*)["']/i) || [])[1];
    const width = (m[1].match(/width=["']([^"']+)["']/i) || [])[1];
    const height = (m[1].match(/height=["']([^"']+)["']/i) || [])[1];
    pageData.images.push({ src, alt, width, height });
    auditData.stats.totalImages++;
  }

  // Links
  const linkMatches = [...content.matchAll(/<a\s+([^>]+)>/gi)];
  for (const m of linkMatches) {
    const href = (m[1].match(/href=["']([^"']+)["']/i) || [])[1];
    if (!href) continue;
    auditData.stats.totalLinks++;
    if (href.startsWith('http://') || href.startsWith('https://')) {
      pageData.externalLinks.push(href);
    } else {
      pageData.internalLinks.push(href);
      // Link graph calculation
      const target = href.replace(/^\//, '').split('#')[0].split('?')[0] || 'index.html';
      const source = file;
      if (!auditData.linkGraph[target]) auditData.linkGraph[target] = new Set();
      auditData.linkGraph[target].add(source);
    }
  }

  // UI checks
  pageData.hasPlateForm = content.includes('id="plate-form"') || content.includes('id="plate"');
  pageData.hasThemeButton = content.includes('id="theme-btn"');
  pageData.hasLangToggle = content.includes('class="lang"');
  pageData.hasStickyCta = content.includes('id="sticky-cta"');
  pageData.hasSkipLink = content.includes('class="skip"');

  // Word count estimation (stripped body text)
  const bodyMatch = content.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch) {
    const plainText = bodyMatch[1].replace(/<script[\s\S]*?<\/script>/gi, '')
                                  .replace(/<style[\s\S]*?<\/style>/gi, '')
                                  .replace(/<[^>]+>/g, ' ')
                                  .replace(/\s+/g, ' ')
                                  .trim();
    pageData.wordCount = plainText.split(' ').length;
  }

  auditData.pages[file] = pageData;
}

// Convert Set to Array in linkGraph for display
const inDegrees = {};
for (const [target, sources] of Object.entries(auditData.linkGraph)) {
  inDegrees[target] = sources.size;
}

console.log('--- Summary Statistics ---');
console.log(`Total Pages: ${auditData.stats.totalPages}`);
console.log(`Total Headings: ${auditData.stats.totalHeadings}`);
console.log(`Total JSON-LD schemas: ${auditData.stats.totalJsonLd}`);
console.log(`Total FAQ entities: ${auditData.stats.totalFaqs}`);
console.log(`Total Images: ${auditData.stats.totalImages}`);
console.log(`Total Links evaluated: ${auditData.stats.totalLinks}`);

console.log('\n--- In-Degree (Internal Links Inbound) Top 10 ---');
console.table(Object.entries(inDegrees).sort((a, b) => b[1] - a[1]).slice(0, 15));

// Check for pages with 0 internal inbound links
const unlinkedPages = allHtmlFiles.filter(f => f !== 'index.html' && f !== '404.html' && !(inDegrees[f] > 0));
console.log('\n--- Orphan Pages Check ---');
if (unlinkedPages.length === 0) {
  console.log('✓ No orphan pages found! Every landing page has internal incoming links.');
} else {
  console.log('⚠ Orphan pages detected:', unlinkedPages);
}

// Check Schema Types across pages
console.log('\n--- Structured Data Schema Types Breakdown ---');
const schemaTypes = {};
for (const [file, data] of Object.entries(auditData.pages)) {
  for (const s of data.jsonLd) {
    const type = s['@type'] || 'Unknown';
    schemaTypes[type] = (schemaTypes[type] || 0) + 1;
  }
}
console.table(schemaTypes);

// Output issues
console.log('\n--- Specific Findings & Observations ---');
for (const [file, data] of Object.entries(auditData.pages)) {
  const issues = [];
  if (data.h1.length !== 1) issues.push(`h1 count is ${data.h1.length}`);
  if (!data.og['og:title']) issues.push('missing og:title');
  if (!data.og['og:description']) issues.push('missing og:description');
  if (!data.og['og:image']) issues.push('missing og:image');
  if (!data.twitter['twitter:card']) issues.push('missing twitter:card');
  if (!data.twitter['twitter:title']) issues.push('missing twitter:title');
  if (!data.twitter['twitter:description']) issues.push('missing twitter:description');
  if (!data.twitter['twitter:image']) issues.push('missing twitter:image');
  if (!data.hasSkipLink && file !== '404.html') issues.push('missing skip-to-content link');
  if (data.wordCount < 100 && file !== '404.html') issues.push(`thin content (${data.wordCount} words)`);

  if (issues.length > 0) {
    console.log(`- ${file}: ${issues.join(', ')}`);
  }
}
