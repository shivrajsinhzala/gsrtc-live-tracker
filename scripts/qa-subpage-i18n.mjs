import fs from 'node:fs';
import path from 'node:path';

// Let's analyze what happens when app.js runs on a subpage
console.log('--- Analyzing Language Switching on Subpages ---');

const appJs = fs.readFileSync('./landing/app.js', 'utf8');

// Check what META contains in app.js
console.log('app.js META dictionary:');
const metaMatch = appJs.match(/const META = \{[\s\S]*?\};/);
console.log(metaMatch ? metaMatch[0] : 'Not found');

// Check if any subpage contains data-i18n attributes
const landingDir = path.resolve('./landing');
const subpages = fs.readdirSync(landingDir).filter(f => f.endsWith('.html') && f !== 'index.html');

let subpagesWithI18n = 0;
for (const sp of subpages) {
  const content = fs.readFileSync(path.join(landingDir, sp), 'utf8');
  if (content.includes('data-i18n')) {
    subpagesWithI18n++;
    console.log(`Subpage with data-i18n: ${sp}`);
  }
}

console.log(`Total subpages: ${subpages.length}, Subpages with data-i18n: ${subpagesWithI18n}`);
