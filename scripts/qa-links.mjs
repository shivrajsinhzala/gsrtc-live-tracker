import fs from 'node:fs';
import path from 'node:path';

const LANDING_DIR = path.resolve('./landing');
const allHtmlFiles = fs.readdirSync(LANDING_DIR).filter(f => f.endsWith('.html'));

console.log('--- Outbound Links & Station IDs Audit ---');

const linkReport = [];

for (const file of allHtmlFiles) {
  const content = fs.readFileSync(path.join(LANDING_DIR, file), 'utf8');
  const links = [...content.matchAll(/href=["'](https:\/\/tracker\.shivrajsinh\.in[^"']*)["']/gi)];
  
  for (const match of links) {
    const urlStr = match[1];
    try {
      const u = new URL(urlStr);
      const from = u.searchParams.get('from');
      const to = u.searchParams.get('to');
      const plate = u.searchParams.get('plate');
      const station = u.searchParams.get('station');
      
      linkReport.push({
        file,
        url: urlStr,
        pathname: u.pathname,
        from,
        to,
        plate,
        station
      });
    } catch (e) {
      console.error(`Invalid URL in ${file}: ${urlStr}`);
    }
  }
}

console.log(`Total outbound links to tracker app: ${linkReport.length}`);

// Group by target pattern
const patterns = {};
for (const l of linkReport) {
  const key = l.from && l.to ? `Route: from=${l.from}&to=${l.to}`
            : l.plate ? `Plate: plate=${l.plate}`
            : l.station ? `Station: station=${l.station}`
            : `Root: ${l.pathname}`;
  patterns[key] = (patterns[key] || 0) + 1;
}

console.log('\nLink breakdown by destination query:');
console.table(patterns);

// Let's verify all station IDs against the live tracker API or local data
const stationIds = new Set();
for (const l of linkReport) {
  if (l.from) stationIds.add(l.from);
  if (l.to) stationIds.add(l.to);
  if (l.station) stationIds.add(l.station);
}

console.log('\nUnique Station IDs referenced in landing links:', Array.from(stationIds));

// Check pages.data.mjs station IDs
import('../landing/pages.data.mjs').then(async ({ CITY, PAGES }) => {
  console.log('\nCITY Map in pages.data.mjs:');
  console.table(CITY);

  // Test Station IDs against tracker API
  console.log('\nVerifying Station IDs against live tracker API...');
  for (const id of stationIds) {
    try {
      const res = await fetch(`https://tracker.shivrajsinh.in/api/timetable?from=${id}&to=470&date=${new Date().toISOString().slice(0, 10)}`);
      // We check if it responds with valid JSON
      if (res.status === 200) {
        console.log(`  ✓ Station ID ${id}: valid response (HTTP 200)`);
      } else {
        console.log(`  ⚠ Station ID ${id}: returned HTTP ${res.status}`);
      }
    } catch (e) {
      console.log(`  ✗ Station ID ${id}: fetch failed - ${e.message}`);
    }
  }
});
