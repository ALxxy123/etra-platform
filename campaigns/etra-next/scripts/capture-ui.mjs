#!/usr/bin/env node
/**
 * Captures the REAL etra.sa screens used inside the phone (no mock UI).
 * iPhone-class viewport 390×844 @3x, Arabic locale.
 *
 *   node scripts/capture-ui.mjs   → src/assets/ui/*.png + capture-log.json
 */
import { createRequire } from 'node:module'
import { writeFile, mkdir } from 'node:fs/promises'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'assets', 'ui')
await mkdir(OUT, { recursive: true })

const browser = await chromium.launch()
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'ar-SA',
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
})
const page = await ctx.newPage()
const log = []
async function shot(name, url, opts = {}) {
  await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 })
  await page.waitForTimeout(1500)
  // hide floating support/chat widgets and cookie bars so only the product UI shows
  await page.addStyleTag({ content: '[class*="PublicChatWidget"],[class*="chat-widget"],[class*="public-chat"],.cookie-banner{display:none!important}' })
  if (opts.scrollTo) { await page.locator(opts.scrollTo).first().scrollIntoViewIfNeeded(); await page.evaluate(o => window.scrollBy(0, o), opts.offset ?? -90); await page.waitForTimeout(900) }
  if (opts.full) await page.screenshot({ path: join(OUT, name + '.png'), fullPage: true })
  else await page.screenshot({ path: join(OUT, name + '.png') })
  log.push({ name, url, at: new Date().toISOString(), title: await page.title() })
  console.log('✓', name, '—', await page.title())
}
await shot('home', 'https://etra.sa/')
await shot('gifts-hero', 'https://etra.sa/gifts')
await shot('gifts-catalogue', 'https://etra.sa/gifts', { scrollTo: '#gift-catalogue' })
await shot('gifts-steps', 'https://etra.sa/gifts', { scrollTo: '#gift-how-title' })
await shot('gifts-full', 'https://etra.sa/gifts', { full: true })
await shot('bootcamp-gift', 'https://etra.sa/bootcamps/graphic-design-bootcamp', { scrollTo: '#bootcamp-gift-title' })
await shot('install-app', 'https://etra.sa/install-app')
await writeFile(join(OUT, 'capture-log.json'), JSON.stringify(log, null, 2))
await browser.close()
