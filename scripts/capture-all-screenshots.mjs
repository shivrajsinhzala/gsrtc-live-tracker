import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT_DIR = '/Users/shivrajsinh/.gemini/antigravity/brain/c5a7daae-0249-4ce2-a18b-882fa33d2362/screenshots';
fs.mkdirSync(OUT_DIR, { recursive: true });

const TARGET_URL = 'https://tracker.shivrajsinh.in';

async function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function run() {
  console.log('Starting screenshot capture suite...');
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: 'new',
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-web-security',
      '--disable-features=IsolateOrigins,site-per-process',
    ],
  });

  // -------------------------------------------------------------
  // 1. MOBILE SUITE (393 x 852, iPhone 14 / modern Android)
  // -------------------------------------------------------------
  console.log('\n--- Capturing Mobile Screenshots ---');
  const mobilePage = await browser.newPage();
  await mobilePage.setViewport({
    width: 393,
    height: 852,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });

  // Grant geolocation permission & set Morbi coordinates
  const context = browser.defaultBrowserContext();
  await context.overridePermissions(TARGET_URL, ['geolocation']);
  await mobilePage.setGeolocation({ latitude: 22.8173, longitude: 70.8370 });

  // 1.1 Home Light
  await mobilePage.goto(TARGET_URL + '/#home', { waitUntil: 'networkidle2' });
  await wait(1000);
  await mobilePage.screenshot({ path: path.join(OUT_DIR, '01_mobile_home_light.png'), fullPage: false });
  console.log('✓ 01_mobile_home_light.png');

  // 1.2 Settings Light
  await mobilePage.goto(TARGET_URL + '/#settings', { waitUntil: 'networkidle2' });
  await wait(800);
  await mobilePage.screenshot({ path: path.join(OUT_DIR, '02_mobile_settings_light.png'), fullPage: false });
  console.log('✓ 02_mobile_settings_light.png');

  // 1.3 Switch to Dark Mode
  await mobilePage.evaluate(() => {
    // Set theme to dark
    const darkBtn = document.querySelector('[data-set="theme"][data-value="dark"]');
    if (darkBtn) darkBtn.click();
  });
  await wait(800);
  await mobilePage.screenshot({ path: path.join(OUT_DIR, '03_mobile_settings_dark.png'), fullPage: false });
  console.log('✓ 03_mobile_settings_dark.png');

  // 1.4 Home Dark
  await mobilePage.goto(TARGET_URL + '/#home', { waitUntil: 'networkidle2' });
  await wait(800);
  await mobilePage.screenshot({ path: path.join(OUT_DIR, '04_mobile_home_dark.png'), fullPage: false });
  console.log('✓ 04_mobile_home_dark.png');

  // Switch back to Light theme for remaining tests
  await mobilePage.goto(TARGET_URL + '/#settings', { waitUntil: 'networkidle2' });
  await mobilePage.evaluate(() => {
    const lightBtn = document.querySelector('[data-set="theme"][data-value="light"]');
    if (lightBtn) lightBtn.click();
  });
  await wait(500);

  // 1.5 Track Screen Initial State
  await mobilePage.goto(TARGET_URL + '/#track', { waitUntil: 'networkidle2' });
  await wait(800);
  await mobilePage.screenshot({ path: path.join(OUT_DIR, '05_mobile_track_initial.png'), fullPage: false });
  console.log('✓ 05_mobile_track_initial.png');

  // 1.6 Track Screen PNR Tab
  await mobilePage.evaluate(() => {
    const pnrTab = document.querySelector('#track-mode-pnr');
    if (pnrTab) pnrTab.click();
  });
  await wait(500);
  await mobilePage.screenshot({ path: path.join(OUT_DIR, '06_mobile_track_pnr.png'), fullPage: false });
  console.log('✓ 06_mobile_track_pnr.png');

  // 1.7 Routes Search & Results
  await mobilePage.goto(TARGET_URL + '/#routes', { waitUntil: 'networkidle2' });
  await wait(800);
  await mobilePage.screenshot({ path: path.join(OUT_DIR, '07_mobile_routes_search.png'), fullPage: false });
  console.log('✓ 07_mobile_routes_search.png');

  // Trigger route query (Ahmedabad -> Rajkot)
  await mobilePage.evaluate(async () => {
    location.hash = '#routes?from=464&to=470';
  });
  await wait(2500);
  await mobilePage.screenshot({ path: path.join(OUT_DIR, '08_mobile_routes_results.png'), fullPage: false });
  console.log('✓ 08_mobile_routes_results.png');

  // 1.8 Routes Map View
  await mobilePage.evaluate(() => {
    const mapTab = document.querySelector('[data-view="map"]');
    if (mapTab) mapTab.click();
  });
  await wait(1500);
  await mobilePage.screenshot({ path: path.join(OUT_DIR, '09_mobile_routes_map.png'), fullPage: false });
  console.log('✓ 09_mobile_routes_map.png');

  // 1.9 Nearby Screen
  await mobilePage.goto(TARGET_URL + '/#nearby', { waitUntil: 'networkidle2' });
  await wait(2000);
  await mobilePage.screenshot({ path: path.join(OUT_DIR, '10_mobile_nearby.png'), fullPage: false });
  console.log('✓ 10_mobile_nearby.png');

  // 1.10 Services Screen
  await mobilePage.goto(TARGET_URL + '/#services', { waitUntil: 'networkidle2' });
  await wait(800);
  await mobilePage.screenshot({ path: path.join(OUT_DIR, '11_mobile_services.png'), fullPage: false });
  console.log('✓ 11_mobile_services.png');

  // 1.11 Feedback Modal
  await mobilePage.goto(TARGET_URL + '/#home', { waitUntil: 'networkidle2' });
  await mobilePage.evaluate(() => {
    const fbBtn = document.querySelector('[data-act="feedback"]');
    if (fbBtn) fbBtn.click();
  });
  await wait(600);
  await mobilePage.screenshot({ path: path.join(OUT_DIR, '12_mobile_feedback_modal.png'), fullPage: false });
  console.log('✓ 12_mobile_feedback_modal.png');

  await mobilePage.close();

  // -------------------------------------------------------------
  // 2. DESKTOP SUITE (1366 x 800)
  // -------------------------------------------------------------
  console.log('\n--- Capturing Desktop Screenshots ---');
  const desktopPage = await browser.newPage();
  await desktopPage.setViewport({
    width: 1366,
    height: 800,
    deviceScaleFactor: 2,
  });

  // 2.1 Desktop Home Light
  await desktopPage.goto(TARGET_URL + '/#home', { waitUntil: 'networkidle2' });
  await wait(800);
  await desktopPage.screenshot({ path: path.join(OUT_DIR, '13_desktop_home_light.png'), fullPage: false });
  console.log('✓ 13_desktop_home_light.png');

  // 2.2 Desktop Home Dark
  await desktopPage.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await wait(600);
  await desktopPage.screenshot({ path: path.join(OUT_DIR, '14_desktop_home_dark.png'), fullPage: false });
  console.log('✓ 14_desktop_home_dark.png');

  // Switch back to light
  await desktopPage.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });

  // 2.3 Desktop Track Screen
  await desktopPage.goto(TARGET_URL + '/#track', { waitUntil: 'networkidle2' });
  await wait(800);
  await desktopPage.screenshot({ path: path.join(OUT_DIR, '15_desktop_track.png'), fullPage: false });
  console.log('✓ 15_desktop_track.png');

  // 2.4 Desktop Routes Results
  await desktopPage.goto(TARGET_URL + '/#routes?from=464&to=470', { waitUntil: 'networkidle2' });
  await wait(2500);
  await desktopPage.screenshot({ path: path.join(OUT_DIR, '16_desktop_routes_results.png'), fullPage: false });
  console.log('✓ 16_desktop_routes_results.png');

  // 2.5 Desktop Routes Map View
  await desktopPage.evaluate(() => {
    const mapTab = document.querySelector('[data-view="map"]');
    if (mapTab) mapTab.click();
  });
  await wait(1500);
  await desktopPage.screenshot({ path: path.join(OUT_DIR, '17_desktop_routes_map.png'), fullPage: false });
  console.log('✓ 17_desktop_routes_map.png');

  // 2.6 Desktop Nearby Screen
  await desktopPage.setGeolocation({ latitude: 22.8173, longitude: 70.8370 });
  await desktopPage.goto(TARGET_URL + '/#nearby', { waitUntil: 'networkidle2' });
  await wait(2000);
  await desktopPage.screenshot({ path: path.join(OUT_DIR, '18_desktop_nearby.png'), fullPage: false });
  console.log('✓ 18_desktop_nearby.png');

  // 2.7 Desktop Services
  await desktopPage.goto(TARGET_URL + '/#services', { waitUntil: 'networkidle2' });
  await wait(800);
  await desktopPage.screenshot({ path: path.join(OUT_DIR, '19_desktop_services.png'), fullPage: false });
  console.log('✓ 19_desktop_services.png');

  // 2.8 Desktop Settings
  await desktopPage.goto(TARGET_URL + '/#settings', { waitUntil: 'networkidle2' });
  await wait(800);
  await desktopPage.screenshot({ path: path.join(OUT_DIR, '20_desktop_settings.png'), fullPage: false });
  console.log('✓ 20_desktop_settings.png');

  await desktopPage.close();
  await browser.close();
  console.log('\nAll 20 screenshots captured successfully in:', OUT_DIR);
}

run().catch((e) => {
  console.error('Screenshot capture failed:', e);
  process.exit(1);
});
