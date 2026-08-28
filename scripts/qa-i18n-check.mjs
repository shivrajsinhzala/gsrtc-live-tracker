import fs from 'node:fs';
import path from 'node:path';

const LANDING_DIR = path.resolve('./landing');
const indexHtml = fs.readFileSync(path.join(LANDING_DIR, 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(LANDING_DIR, 'app.js'), 'utf8');

// Parse STRINGS object by extracting the object code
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

const guKeys = Object.keys(STRINGS.gu || {});
console.log(`Successfully parsed ${guKeys.length} keys from STRINGS.gu in app.js:`, guKeys);

const htmlKeys = [...indexHtml.matchAll(/data-i18n=["']([^"']+)["']/g)].map(m => m[1]);
const uniqueHtmlKeys = Array.from(new Set(htmlKeys));
console.log(`Found ${uniqueHtmlKeys.length} unique data-i18n keys in index.html`);

const missing = uniqueHtmlKeys.filter(k => !(k in STRINGS.gu));
if (missing.length === 0) {
  console.log('✓ 100% PERFECT PARITY: Every single data-i18n key in index.html exists in STRINGS.gu!');
} else {
  console.log('⚠ Missing keys in STRINGS.gu:', missing);
}
