// Renders scripts/og/live-card.html to public/og/live.png (1200×630) in a real browser.
// Usage (from the repo root):  node apps/web/scripts/render-og-live.mjs
// The PNG is committed; the API's SEO injection serves it as og:image for live links.
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, 'og', 'live-card.html');
const target = join(here, '..', 'public', 'og', 'live.png');

async function launch() {
  try {
    return await chromium.launch();
  } catch {
    // Machines with only Edge installed (no bundled Chromium download).
    return chromium.launch({ channel: 'msedge' });
  }
}

const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(source).href);
  await page.evaluate(() => document.fonts.ready);
  mkdirSync(dirname(target), { recursive: true });
  await page.screenshot({ path: target, type: 'png' });
  console.log(`wrote ${target}`);
} finally {
  await browser.close();
}
