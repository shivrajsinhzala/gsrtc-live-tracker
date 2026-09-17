import puppeteer from 'puppeteer';
import fs from 'node:fs';

const BASE = process.argv[2] || 'https://tracker.shivrajsinh.in';
const OUT_DIR = '/home/user/gsrtc-live-tracker/.visual';
fs.mkdirSync(OUT_DIR, { recursive: true });

const browser = await puppeteer.launch({
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
});

const take = async (page, name) => {
  const path = `${OUT_DIR}/${name}.png`;
  await page.screenshot({ path, fullPage: true });
  console.log(`saved ${path}`);
  return path;
};

async function auditDesktop() {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  page.on('console', msg => {
    if (msg.type() === 'error') console.log('console error:', msg.text());
  });
  console.log(`Opening ${BASE}`);
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 30000 });
  await new Promise(r => setTimeout(r, 3000));

  await take(page, '01-home-desktop');

  // Go to Track
  await page.click('.tabbar button[data-screen="track"]');
  await new Promise(r => setTimeout(r, 1000));
  await take(page, '02-track-empty-desktop');

  // Routes
  await page.click('.tabbar button[data-screen="routes"]');
  await new Promise(r => setTimeout(r, 1000));
  await take(page, '03-routes-empty-desktop');

  // Nearby
  await page.click('.tabbar button[data-screen="nearby"]');
  await new Promise(r => setTimeout(r, 1000));
  await take(page, '04-nearby-desktop');

  // Settings
  await page.evaluate(() => document.querySelector('#settings-btn')?.click());
  await new Promise(r => setTimeout(r, 1000));
  await take(page, '05-settings-desktop');

  await page.close();
}

async function auditMobile() {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 30000 });
  await new Promise(r => setTimeout(r, 3000));

  await take(page, '01-home-mobile');

  await page.click('.tabbar button[data-screen="track"]');
  await new Promise(r => setTimeout(r, 1000));
  await take(page, '02-track-empty-mobile');

  await page.click('.tabbar button[data-screen="routes"]');
  await new Promise(r => setTimeout(r, 1000));
  await take(page, '03-routes-empty-mobile');

  // Try filling route search Ahmedabad -> Rajkot
  try {
    await page.evaluate(() => {
      const f = document.querySelector('#from');
      const t = document.querySelector('#to');
      if (f && t) {
        f.value = 'Ahmedabad'; f.dataset.val = '464'; f.dataset.en = 'Ahmedabad';
        t.value = 'Rajkot'; t.dataset.val = '470'; t.dataset.en = 'Rajkot';
      }
    });
    await page.click('#find');
    await new Promise(r => setTimeout(r, 3500));
    await take(page, '03b-routes-results-mobile');
  } catch (e) { console.log('routes fill failed', e.message); }

  await page.click('.tabbar button[data-screen="nearby"]');
  await new Promise(r => setTimeout(r, 1000));
  await take(page, '04-nearby-mobile');

  await page.evaluate(() => document.querySelector('#settings-btn')?.click());
  await new Promise(r => setTimeout(r, 1000));
  await take(page, '05-settings-mobile');

  await page.close();
}

async function auditTrackLive() {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  // Try a known active plate from QA - GJ-18-ZT-2586 or generic
  const url = `${BASE}/?plate=GJ-18-ZT-2586`;
  await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
  await new Promise(r => setTimeout(r, 5000));
  await take(page, '06-track-live-mobile');

  // desktop live
  await page.setViewport({ width: 1280, height: 900 });
  await new Promise(r => setTimeout(r, 2000));
  await take(page, '06-track-live-desktop');

  await page.close();
}

await auditDesktop();
await auditMobile();
await auditTrackLive();

await browser.close();
console.log('Done');
