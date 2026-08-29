import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15',
  });
  const page = await context.newPage();

  console.log('Testing https://tracker.shivrajsinh.in ...');
  await page.goto('https://tracker.shivrajsinh.in', { waitUntil: 'networkidle' });

  // 1. Check popular corridor chips on home
  const popularChips = await page.$$eval('[data-act="quick-route"]', (els) => els.map((e) => e.textContent.trim()));
  console.log('Popular corridor chips on Home:', popularChips);

  // 2. Test typing "Morbi to Rajkot" in the plate box
  console.log('Typing "Morbi to Rajkot" into home search bar...');
  await page.fill('#home-plate', 'Morbi to Rajkot');
  await page.click('#home-track-go');
  await page.waitForTimeout(1500);

  const activeTab = await page.$eval('.tab.on', (el) => el.getAttribute('data-tab'));
  const fromVal = await page.$eval('#from', (el) => el.value);
  const toVal = await page.$eval('#to', (el) => el.value);
  console.log(`Navigated to tab: ${activeTab}, From: ${fromVal}, To: ${toVal}`);

  // 3. Test tracking a bus and checking WhatsApp share button
  console.log('Testing live track screen for WhatsApp share button...');
  await page.goto('https://tracker.shivrajsinh.in/?plate=GJ-18-ZT-2996', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);

  const hasWhatsAppBtn = await page.$eval('[data-act="whatsapp"]', (el) => Boolean(el)).catch(() => false);
  console.log('WhatsApp share button present:', hasWhatsAppBtn);

  await page.screenshot({ path: '/tmp/growth-features-test.png' });
  console.log('Saved screenshot to /tmp/growth-features-test.png');

  await browser.close();
}

main().catch(console.error);
