// Capture the codex drawer (all unlocked / mixed) at desktop and phone sizes
// into docs/preview/. Needs Chrome and puppeteer-core (not a dependency):
//   npm i --no-save puppeteer-core
//   node scripts/capture-codex.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const puppeteer = (await import('puppeteer-core')).default;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'docs', 'preview');
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(outDir, { recursive: true });

const server = await createServer({ root, server: { port: 5198, strictPort: false }, logLevel: 'error' });
await server.listen();
const base = `http://localhost:${server.config.server.port}`;
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--no-sandbox', '--hide-scrollbars'] });

const sizes = [
  ['desktop', { width: 1440, height: 900 }],
  ['phone', { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
];
for (const [label, viewport] of sizes) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.setViewport(viewport);
  for (const mode of ['all', 'mixed']) {
    await page.goto(`${base}/?debug=1&codex=${mode}`, { waitUntil: 'networkidle0' });
    await sleep(1800);
    await page.evaluate(() => document.getElementById('debug-panel')?.classList.add('hidden'));
    const overflow = await page.evaluate(() => {
      const l = document.getElementById('codex-display');
      return l ? { scroll: l.scrollHeight, client: l.clientHeight, items: l.children.length } : null;
    });
    const file = `codex10-${label}-${mode}.png`;
    await page.screenshot({ path: path.join(outDir, file) });
    console.log('wrote', file, JSON.stringify(overflow));
  }
  await page.close();
}
await browser.close();
await server.close();
