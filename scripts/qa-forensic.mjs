import fs from 'node:fs';
import path from 'node:path';

const LANDING_DIR = path.resolve('./landing');
const allHtmlFiles = fs.readdirSync(LANDING_DIR).filter(f => f.endsWith('.html'));

console.log('--- 1. Checking data-i18n completeness in index.html vs app.js STRINGS ---');

const indexHtml = fs.readFileSync(path.join(LANDING_DIR, 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(LANDING_DIR, 'app.js'), 'utf8');

const i18nKeysInHtml = [...indexHtml.matchAll(/data-i18n=["']([^"']+)["']/g)].map(m => m[1]);
console.log(`Found ${i18nKeysInHtml.length} data-i18n elements in index.html`);

// Extract gu strings from app.js
const stringsMatch = appJs.match(/const STRINGS = (\{[\s\S]*?\n\};)/);
let STRINGS = {};
if (stringsMatch) {
  try {
    const fn = new Function(`return ${stringsMatch[1]};`);
    STRINGS = fn();
  } catch (e) {
    console.error('Failed to parse STRINGS:', e.message);
  }
}
const guKeysInJs = Object.keys(STRINGS.gu || {});
console.log(`Found ${guKeysInJs.length} Gujarati translation keys in app.js`);

const missingInGu = i18nKeysInHtml.filter(k => !guKeysInJs.includes(k));
if (missingInGu.length > 0) {
  console.log('⚠ Missing Gujarati translation keys for HTML elements:', missingInGu);
} else {
  console.log('✓ All data-i18n keys in index.html have matching translations in app.js!');
}

const unusedInGu = guKeysInJs.filter(k => !i18nKeysInHtml.includes(k));
if (unusedInGu.length > 0) {
  console.log('Note: Keys in app.js not in index.html data-i18n (might be for meta or future use):', unusedInGu);
}

console.log('\n--- 2. Checking Script & Theme Consistency Across All Pages ---');
for (const file of allHtmlFiles) {
  const content = fs.readFileSync(path.join(LANDING_DIR, file), 'utf8');
  const hasThemeBtn = content.includes('id="theme-btn"');
  const hasAppJs = content.includes('src="app.js') || content.includes('src="/app.js');
  const hasAnalytics = content.includes('analytics.js');
  const hasStyle = content.includes('styles.css');

  if (hasThemeBtn && !hasAppJs) {
    console.log(`⚠ ${file} has #theme-btn but does NOT load app.js! Theme button won't work on this page.`);
  }
  if (!hasAnalytics) {
    console.log(`⚠ ${file} is missing analytics.js`);
  }
  if (!hasStyle) {
    console.log(`⚠ ${file} is missing styles.css`);
  }
}

console.log('\n--- 3. Checking Schema Markup in privacy.html and 404.html ---');
const privacyHtml = fs.readFileSync(path.join(LANDING_DIR, 'privacy.html'), 'utf8');
if (!privacyHtml.includes('application/ld+json')) {
  console.log('⚠ privacy.html has no JSON-LD structured data (could add BreadcrumbList or WebPage schema)');
}

console.log('\n--- 4. Checking Asset Paths Consistency (leading slashes vs relative) ---');
for (const file of allHtmlFiles) {
  const content = fs.readFileSync(path.join(LANDING_DIR, file), 'utf8');
  const iconSrcs = [...content.matchAll(/(?:src|href)=["']([^"']*icons\/[^"']*)["']/g)].map(m => m[1]);
  const hasLeadingSlash = iconSrcs.some(s => s.startsWith('/icons/'));
  const hasRelative = iconSrcs.some(s => s.startsWith('icons/'));
  if (hasLeadingSlash && hasRelative) {
    console.log(`⚠ ${file} has mixed leading slash and relative icon paths:`, iconSrcs);
  }
}
