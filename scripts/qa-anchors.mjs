import fs from 'node:fs';
import path from 'node:path';

const LANDING_DIR = path.resolve('./landing');
const allHtmlFiles = fs.readdirSync(LANDING_DIR).filter(f => f.endsWith('.html'));

console.log('--- Checking All Internal Anchor Links Across All HTML Files ---');

const errors = [];
const checked = new Set();

for (const file of allHtmlFiles) {
  const content = fs.readFileSync(path.join(LANDING_DIR, file), 'utf8');
  const links = [...content.matchAll(/href=["']([^"']+)["']/gi)].map(m => m[1]);

  for (const href of links) {
    if (href.startsWith('http://') || href.startsWith('https://') || href.startsWith('mailto:') || href.startsWith('tel:')) {
      continue;
    }

    // Anchor on the same page
    if (href.startsWith('#')) {
      const anchorId = href.slice(1);
      if (!anchorId) continue;
      const hasAnchor = content.includes(`id="${anchorId}"`) || content.includes(`name="${anchorId}"`);
      if (!hasAnchor) {
        errors.push({ file, href, reason: `Target anchor #${anchorId} not found in ${file}` });
      }
      continue;
    }

    // Relative link to another file / route
    const [pathWithQuery, anchorPart] = href.split('#');
    const pathPart = pathWithQuery.split('?')[0];
    const targetFileName = pathPart.replace(/^\//, '') || 'index.html';
    const targetFilePath = path.join(LANDING_DIR, targetFileName);

    if (!fs.existsSync(targetFilePath)) {
      errors.push({ file, href, reason: `Target file ${targetFileName} does not exist on disk` });
    } else if (anchorPart) {
      const targetContent = fs.readFileSync(targetFilePath, 'utf8');
      const hasAnchor = targetContent.includes(`id="${anchorPart}"`) || targetContent.includes(`name="${anchorPart}"`);
      if (!hasAnchor) {
        errors.push({ file, href, reason: `Target anchor #${anchorPart} not found in ${targetFileName}` });
      }
    }
  }
}

if (errors.length === 0) {
  console.log('✓ All internal links and anchor hashes (#features, #how, #routes, #guides, #faq, #main) resolve perfectly!');
} else {
  console.log(`Found ${errors.length} broken links:`);
  console.table(errors);
}
