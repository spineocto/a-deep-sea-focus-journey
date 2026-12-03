// Screenshots of the long break beside the wreck, in a shallow zone and in
// zone 5, desktop and phone.
//
//   node scripts/capture-wreck.mjs            # writes to /tmp/wreck/
//   OUT_DIR=/some/dir node scripts/capture-wreck.mjs
//
// Needs Chrome and puppeteer-core (not a project dependency), like
// scripts/capture-previews.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const puppeteer = (await import('puppeteer-core')).default;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = process.env.OUT_DIR ?? '/tmp/wreck';
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(outDir, { recursive: true });

const server = await createServer({ root, server: { port: 5231, strictPort: false }, logLevel: 'error' });
await server.listen();
const base = `http://localhost:${server.config.server.port}`;
const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: 'new',
  args: ['--no-sandbox', '--hide-scrollbars'],
});

const views = [
  ['desktop', { width: 1440, height: 900 }],
  ['phone', { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
];
const zones = (process.env.ZONES ?? '1,5').split(',');

for (const [label, viewport] of views) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  page.on('pageerror', (e) => console.error('page error:', e.message));
  for (const zone of zones) {
    await page.goto(`${base}/?debug=1&zone=${zone}&wreck=1`, { waitUntil: 'domcontentloaded' });
    await sleep(11500); // zone title fades out, wreck fades in
    await page.evaluate(() => document.getElementById('debug-panel')?.classList.add('hidden'));
    await sleep(300);
    const file = path.join(outDir, `long-break-zone${zone}-${label}.png`);
    await page.screenshot({ path: file });
    console.log('wrote', file);
  }
  await page.close();
}

await browser.close();
await server.close();
