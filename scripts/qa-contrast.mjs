import fs from 'node:fs';
import path from 'node:path';

function hexToRgb(hex) {
  const clean = hex.replace('#', '').trim();
  const bigint = parseInt(clean, 16);
  return [ (bigint >> 16) & 255, (bigint >> 8) & 255, bigint & 255 ];
}

function luminance([r, g, b]) {
  const a = [r, g, b].map(v => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return a[0] * 0.2126 + a[1] * 0.7152 + a[2] * 0.0722;
}

function contrast(hex1, hex2) {
  const lum1 = luminance(hexToRgb(hex1));
  const lum2 = luminance(hexToRgb(hex2));
  const brightest = Math.max(lum1, lum2);
  const darkest = Math.min(lum1, lum2);
  return (brightest + 0.05) / (darkest + 0.05);
}

const styles = fs.readFileSync(path.resolve('./landing/styles.css'), 'utf8');

function extractToken(css, varName) {
  const match = css.match(new RegExp(`${varName}\\s*:\\s*(#[0-9a-fA-F]{3,8})`));
  return match ? match[1] : null;
}

const lightTokens = {
  bg: extractToken(styles, '--bg') || '#f5f7fa',
  surface: extractToken(styles, '--surface') || '#ffffff',
  surface2: extractToken(styles, '--surface-2') || '#f1f3f8',
  ink: extractToken(styles, '--ink') || '#0f172a',
  ink2: extractToken(styles, '--ink-2') || '#4a5568',
  ink3: extractToken(styles, '--ink-3') || '#5e6a82',
  brand: extractToken(styles, '--brand') || '#1b3c77',
  brandInk: extractToken(styles, '--brand-ink') || '#ffffff',
  brandSoft: extractToken(styles, '--brand-soft') || '#e9eff9',
  brandSoftInk: extractToken(styles, '--brand-soft-ink') || '#1b3c77',
  live: extractToken(styles, '--live') || '#05704a',
  liveSoft: extractToken(styles, '--live-soft') || '#e2f5ec',
  danger: extractToken(styles, '--danger') || '#a52218',
  dangerSoft: extractToken(styles, '--danger-soft') || '#fdecea'
};

console.log('--- Light Mode Contrast Audits (Dynamically Loaded from styles.css) ---');
const lightChecks = [
  { name: 'Body Text (ink on bg)', fg: lightTokens.ink, bg: lightTokens.bg },
  { name: 'Secondary Text (ink2 on bg)', fg: lightTokens.ink2, bg: lightTokens.bg },
  { name: 'Muted Text (ink3 on bg)', fg: lightTokens.ink3, bg: lightTokens.bg },
  { name: 'Card Text (ink on surface)', fg: lightTokens.ink, bg: lightTokens.surface },
  { name: 'Card Subtext (ink2 on surface)', fg: lightTokens.ink2, bg: lightTokens.surface },
  { name: 'Card Muted (ink3 on surface)', fg: lightTokens.ink3, bg: lightTokens.surface },
  { name: 'Primary Button (brandInk on brand)', fg: lightTokens.brandInk, bg: lightTokens.brand },
  { name: 'Eyebrow Badge (brand on brandSoft)', fg: lightTokens.brand, bg: lightTokens.brandSoft },
  { name: 'Live Status Badge (live on liveSoft)', fg: lightTokens.live, bg: lightTokens.liveSoft },
  { name: 'Danger Status Badge (danger on dangerSoft)', fg: lightTokens.danger, bg: lightTokens.dangerSoft },
];

for (const c of lightChecks) {
  const cr = contrast(c.fg, c.bg);
  const aaSmall = cr >= 4.5 ? 'PASS' : 'FAIL';
  const aaLarge = cr >= 3.0 ? 'PASS' : 'FAIL';
  console.log(`  ${c.name.padEnd(45)}: ${cr.toFixed(2)}:1 [Small: ${aaSmall}, Large: ${aaLarge}]`);
}

const darkSection = styles.match(/:root\[data-theme="dark"\]\s*\{([\s\S]*?)\}/)?.[1] || '';

const darkTokens = {
  bg: extractToken(darkSection, '--bg') || '#0e1013',
  surface: extractToken(darkSection, '--surface') || '#17191d',
  surface2: extractToken(darkSection, '--surface-2') || '#1e2126',
  ink: extractToken(darkSection, '--ink') || '#edeef0',
  ink2: extractToken(darkSection, '--ink-2') || '#a8abb2',
  ink3: extractToken(darkSection, '--ink-3') || '#8d919a',
  brand: extractToken(darkSection, '--brand') || '#7ea6f0',
  brandInk: extractToken(darkSection, '--brand-ink') || '#10131a',
  brandSoft: extractToken(darkSection, '--brand-soft') || '#1e2530',
  brandSoftInk: extractToken(darkSection, '--brand-soft-ink') || '#b3caf5',
  live: extractToken(darkSection, '--live') || '#3ddda4',
  liveSoft: extractToken(darkSection, '--live-soft') || '#14241d',
  danger: extractToken(darkSection, '--danger') || '#ff8f85',
  dangerSoft: extractToken(darkSection, '--danger-soft') || '#2b1a18'
};

console.log('\n--- Dark Mode Contrast Audits (Dynamically Loaded from styles.css) ---');
const darkChecks = [
  { name: 'Body Text (ink on bg)', fg: darkTokens.ink, bg: darkTokens.bg },
  { name: 'Secondary Text (ink2 on bg)', fg: darkTokens.ink2, bg: darkTokens.bg },
  { name: 'Muted Text (ink3 on bg)', fg: darkTokens.ink3, bg: darkTokens.bg },
  { name: 'Card Text (ink on surface)', fg: darkTokens.ink, bg: darkTokens.surface },
  { name: 'Card Subtext (ink2 on surface)', fg: darkTokens.ink2, bg: darkTokens.surface },
  { name: 'Card Muted (ink3 on surface)', fg: darkTokens.ink3, bg: darkTokens.surface },
  { name: 'Primary Button (brandInk on brand)', fg: darkTokens.brandInk, bg: darkTokens.brand },
  { name: 'Eyebrow Badge (brandSoftInk on brandSoft)', fg: darkTokens.brandSoftInk, bg: darkTokens.brandSoft },
  { name: 'Live Status Badge (live on liveSoft)', fg: darkTokens.live, bg: darkTokens.liveSoft },
  { name: 'Danger Status Badge (danger on dangerSoft)', fg: darkTokens.danger, bg: darkTokens.dangerSoft },
];

for (const c of darkChecks) {
  const cr = contrast(c.fg, c.bg);
  const aaSmall = cr >= 4.5 ? 'PASS' : 'FAIL';
  const aaLarge = cr >= 3.0 ? 'PASS' : 'FAIL';
  console.log(`  ${c.name.padEnd(45)}: ${cr.toFixed(2)}:1 [Small: ${aaSmall}, Large: ${aaLarge}]`);
}
