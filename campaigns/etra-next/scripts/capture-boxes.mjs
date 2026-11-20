#!/usr/bin/env node
// Element boxes on the REAL pages (CSS px, page coordinates) so taps in the ad land on real buttons.
import { createRequire } from 'node:module'; import { writeFile } from 'node:fs/promises'
const require = createRequire(import.meta.url); const { chromium } = require('playwright')
const b = await chromium.launch()
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'ar-SA' })
const p = await ctx.newPage(); const out = {}
const box = async (name, loc) => { const bb = await loc.first().boundingBox(); const sy = await p.evaluate(() => scrollY); out[name] = bb && { x: bb.x, y: bb.y + sy, w: bb.width, h: bb.height } }
await p.goto('https://etra.sa/gifts', { waitUntil: 'networkidle' }); await p.waitForSelector('#gift-catalogue a.campaign-button', { timeout: 45000 }); await p.waitForTimeout(1500)
for (let y = 0; y < 6000; y += 600) { await p.evaluate(v => scrollTo(0, v), y); await p.waitForTimeout(250) }
await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(800)
await p.addStyleTag({ content: '[class*="PublicChatWidget"],[class*="chat-widget"],[class*="public-chat"]{display:none!important}' })
await box('heroCta', p.getByText('شاهد خيارات الإهداء'))
await box('catalogue', p.locator('#gift-catalogue'))
await box('designGift', p.locator('#gift-catalogue li', { hasText: 'للتصميم الجرافيكي' }).locator('a.campaign-button'))
await box('designRow', p.locator('#gift-catalogue li', { hasText: 'للتصميم الجرافيكي' }))
await box('steps', p.locator('#gift-how-title'))
out.pageHeight = await p.evaluate(() => document.documentElement.scrollHeight)
await p.screenshot({ path: 'src/assets/ui/gifts-full.png', fullPage: true })
await p.goto('https://etra.sa/', { waitUntil: 'networkidle' }); await p.waitForTimeout(1500)
for (let y = 0; y < 3000; y += 400) { await p.evaluate(v => scrollTo(0, v), y); await p.waitForTimeout(300) }
await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(1200)
await p.addStyleTag({ content: '[class*="PublicChatWidget"],[class*="chat-widget"],[class*="public-chat"]{display:none!important}' })
await p.screenshot({ path: 'src/assets/ui/home.png' })
await p.goto('https://etra.sa/install-app', { waitUntil: 'networkidle' }); await p.waitForTimeout(1200)
await box('iosStep', p.getByText('على الآيفون'))
await box('androidStep', p.getByText('على أندرويد'))
await writeFile('src/assets/ui/boxes.json', JSON.stringify(out, null, 2)); console.log(JSON.stringify(out))
await b.close()
