// Prints a Grafana dashboard to one tall PDF page, with every panel drawn and collapsed rows opened.
//   GRAFANA_TOKEN=glsa_... node print-dashboard.mjs "http://localhost:3000/d/client-service?from=now-1M/M&to=now-1M/M" report.pdf
import { chromium } from 'playwright';

const [address, file] = process.argv.slice(2);
const url = new URL(address);
url.searchParams.set('kiosk', '1');
url.searchParams.set('theme', 'light');
url.searchParams.set('refresh', '1d');  // a dashboard that reloads every few seconds is never finished

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

// The token goes to Grafana only, never to map tiles or pictures from other sites.
await page.route(target => target.origin === url.origin, route =>
  route.continue({ headers: { ...route.request().headers(), authorization: `Bearer ${process.env.GRAFANA_TOKEN}` } }));

// Resolves once no query has run for two seconds.
let running = 0;
let lastChange = Date.now();
const isQuery = request => request.url().includes('/api/ds/query');
page.on('request', r => { if (isQuery(r)) { running++; lastChange = Date.now(); } });
for (const end of ['requestfinished', 'requestfailed']) {
  page.on(end, r => { if (isQuery(r)) { running--; lastChange = Date.now(); } });
}
async function quiet() {
  const giveUp = Date.now() + 120000;
  lastChange = Date.now();
  while (running > 0 || Date.now() - lastChange < 2000) {
    if (Date.now() > giveUp) throw new Error('A query has been running for two minutes');
    await page.waitForTimeout(200);
  }
}

// Grafana draws only what is on screen, so the window is made as tall as the dashboard.
async function showAll() {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: 1280, height: Math.min(height, 14000) });
  await quiet();
  return page.evaluate(() => document.documentElement.scrollHeight);
}

await page.goto(url.href);
await page.locator('[data-viz-panel-key]').first().waitFor({ timeout: 60000 });
await showAll();

const collapsed = page.locator('[aria-label^="Expand row"]');
for (let left = await collapsed.count(); left > 0; left = await collapsed.count()) {
  await collapsed.first().click();
  await page.waitForTimeout(300);
  if (await collapsed.count() >= left) break;
}
await showAll();
const height = await showAll();

await page.emulateMedia({ media: 'screen' });
await page.pdf({ path: file, width: '1280px', height: `${height + 2}px`, printBackground: true });
await browser.close();
