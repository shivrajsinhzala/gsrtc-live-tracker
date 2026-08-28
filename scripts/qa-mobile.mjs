import fs from 'node:fs';
import path from 'node:path';

const LANDING_DIR = path.resolve('./landing');
const styles = fs.readFileSync(path.join(LANDING_DIR, 'styles.css'), 'utf8');

console.log('--- Deep Mobile Layout & CSS Analysis ---');

// 1. Check for fixed widths greater than 320px in CSS
const fixedWidths = [...styles.matchAll(/(?:width|min-width|flex-basis)\s*:\s*([0-9]+)px/gi)]
  .map(m => ({ full: m[0], px: parseInt(m[1], 10) }))
  .filter(m => m.px > 300);

console.log('Fixed width declarations > 300px in styles.css:');
console.table(fixedWidths);

// 2. Check touch targets min-height/min-width in CSS
console.log('\nTouch target variables & interactive selectors:');
console.log('  --tap:', styles.match(/--tap:\s*([^;]+);/)?.[1] || 'NOT DEFINED');

// 3. Check for input font size (must be >= 16px to prevent iOS Safari auto-zoom)
console.log('\nChecking Input Font Size for iOS Zoom Prevention:');
const inputRules = [...styles.matchAll(/input[^{]*\{([^}]+)\}/gi)];
for (const [rule, body] of inputRules) {
  console.log(`  Rule: ${rule.trim()}`);
  const fontMatch = body.match(/font(?:-size)?\s*:\s*([^;]+);/i);
  console.log(`    Font/Font-Size: ${fontMatch ? fontMatch[1] : 'inherited (body is 16px)'}`);
}

// 4. Check Viewport declarations across all HTML files
const htmlFiles = fs.readdirSync(LANDING_DIR).filter(f => f.endsWith('.html'));
const viewports = new Set();
for (const file of htmlFiles) {
  const content = fs.readFileSync(path.join(LANDING_DIR, file), 'utf8');
  const vp = content.match(/<meta\s+name=["']viewport["']\s+content=["']([^"']+)["']/i);
  if (vp) viewports.add(vp[1]);
}
console.log('\nViewport meta tags found in HTML files:');
console.log(Array.from(viewports));

// 5. Check CSS Safe Area Inset usage
console.log('\nSafe Area Insets in CSS:');
const safeAreas = [...styles.matchAll(/env\(safe-area-inset-[^)]+\)/g)].map(m => m[0]);
console.log(safeAreas);
