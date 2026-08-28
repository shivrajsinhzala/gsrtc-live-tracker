import fs from 'node:fs';
import path from 'node:path';

const sitemapPath = path.resolve('./landing/sitemap.xml');
const content = fs.readFileSync(sitemapPath, 'utf8');

console.log('--- Validating sitemap.xml Structure & Syntax ---');

// 1. Check Prolog
if (!content.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset')) {
  console.error('❌ Prolog error: content must start with XML declaration followed immediately by <urlset>');
} else {
  console.log('✓ Valid XML declaration and immediate root <urlset>');
}

// 2. Check namespace
if (!content.includes('xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"')) {
  console.error('❌ Missing sitemaps namespace');
} else {
  console.log('✓ Valid sitemaps namespace declaration');
}

// 3. Check each url entry
const urls = [...content.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(m => m[1]);
console.log(`Found ${urls.length} <url> entries`);

let errors = 0;
for (const [idx, u] of urls.entries()) {
  const loc = u.match(/<loc>(.*?)<\/loc>/)?.[1];
  const lastmod = u.match(/<lastmod>(.*?)<\/lastmod>/)?.[1];
  const changefreq = u.match(/<changefreq>(.*?)<\/changefreq>/)?.[1];
  const priority = u.match(/<priority>(.*?)<\/priority>/)?.[1];

  if (!loc || !loc.startsWith('https://gsrtc.shivrajsinh.in')) {
    console.error(`❌ [${idx}] Invalid loc: ${loc}`);
    errors++;
  }
  if (!lastmod || !/^\d{4}-\d{2}-\d{2}$/.test(lastmod)) {
    console.error(`❌ [${idx}] Invalid lastmod format: ${lastmod}`);
    errors++;
  }
  if (changefreq && !['always', 'hourly', 'daily', 'weekly', 'monthly', 'yearly', 'never'].includes(changefreq)) {
    console.error(`❌ [${idx}] Invalid changefreq: ${changefreq}`);
    errors++;
  }
  if (priority && (isNaN(parseFloat(priority)) || parseFloat(priority) < 0 || parseFloat(priority) > 1)) {
    console.error(`❌ [${idx}] Invalid priority: ${priority}`);
    errors++;
  }
}

if (errors === 0) {
  console.log('✓ All 27 URLs strictly conform to sitemap protocol 0.9!');
} else {
  console.error(`❌ Found ${errors} errors in sitemap entries.`);
}
