#!/usr/bin/env node
/**
 * Frame-accurate renderer for the ETRA Graphic Design Bootcamp spot (formats v | h | s).
 *
 *   node scripts/render.mjs --format v --cut 45 --out out/video-v45.mp4
 *   node scripts/render.mjs --format h --cut 45 --stills 2.5,15,22 --out work/stills
 *   node scripts/render.mjs --export-timeline work/timeline.json
 *
 * Every frame is produced by calling window.renderAt(t) — nothing depends on
 * wall-clock time, so a render is reproducible frame for frame. Motion blur:
 * frames are rendered at FPS × SUB sub-frames and averaged by ffmpeg (tmix),
 * i.e. a 180°-style shutter rather than a blur filter.
 */
import { createServer } from 'node:http'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { extname, join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = join(ROOT, 'src')

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true])
  return acc
}, []))

if (args['export-timeline']) {
  const tl = require(join(SRC, 'timeline.js'))
  await mkdir(dirname(resolve(args['export-timeline'])), { recursive: true })
  await writeFile(resolve(args['export-timeline']), JSON.stringify(tl, null, 2))
  console.log('timeline →', args['export-timeline'])
  process.exit(0)
}

const FORMAT = ['v', 'h', 's'].includes(args.format) ? args.format : 'v'
const CUT = String(args.cut || '45')
const FPS = Number(args.fps || 30)
const SUB = Number(args.sub || 2)
const OUT = resolve(args.out || `work/video/${FORMAT}${CUT}.mp4`)

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
const server = createServer(async (req, res) => {
  try {
    const p = join(SRC, decodeURIComponent(new URL(req.url, 'http://x').pathname))
    if (!p.startsWith(SRC)) throw new Error('outside')
    res.writeHead(200, { 'content-type': MIME[extname(p)] || 'application/octet-stream' }); res.end(await readFile(p))
  } catch { res.writeHead(404); res.end() }
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const port = server.address().port

const { chromium } = require('playwright')
const browser = await chromium.launch()
const W = FORMAT === 'h' ? 1920 : 1080, H = FORMAT === 'v' ? 1920 : 1080
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })
page.on('pageerror', e => { console.error('PAGE ERROR', e); process.exitCode = 1 })
page.on('console', m => { if (m.type() === 'error') console.error('console:', m.text()) })
await page.goto(`http://127.0.0.1:${port}/index.html?format=${FORMAT}&cut=${CUT}`)
await page.evaluate(() => window.READY)
const meta = await page.evaluate(() => window.META)
const cdp = await page.context().newCDPSession(page)

async function shot(t) {
  await page.evaluate(tt => window.renderAt(tt), t)
  // lossless PNG, fast zlib level — 4× quicker than page.screenshot()
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })
  return Buffer.from(data, 'base64')
}

if (args.stills) {
  await mkdir(OUT, { recursive: true })
  const times = String(args.stills).split(',').map(Number)
  for (const t of times) {
    const buf = await shot(t)
    const f = join(OUT, `${CUT}-${FORMAT}-${t.toFixed(2).padStart(5, '0')}.png`)
    await writeFile(f, buf); console.log(f)
  }
} else {
  await mkdir(dirname(OUT), { recursive: true })
  const total = Math.round(meta.duration * FPS)
  const rate = FPS * SUB
  const vf = SUB > 1 ? `tmix=frames=${SUB}:weights='${Array(SUB).fill(1).join(' ')}',select='eq(mod(n\\,${SUB})\\,${SUB - 1})',setpts=N/(${FPS}*TB)` : 'null'
  const ff = spawn('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'image2pipe', '-framerate', String(rate), '-c:v', 'png', '-i', '-',
    '-vf', `${vf},format=yuv420p`, '-r', String(FPS),
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-movflags', '+faststart', OUT], { stdio: ['pipe', 'inherit', 'inherit'] })
  const started = Date.now()
  for (let f = 0; f < total; f++) {
    for (let s = 0; s < SUB; s++) {
      // sub-frames straddle the frame time (shutter centred on it)
      const t = (f + (s - (SUB - 1) / 2) / SUB) / FPS
      const buf = await shot(Math.max(0, t))
      if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r))
    }
    if (f % 60 === 0) {
      const el = (Date.now() - started) / 1000
      process.stdout.write(`\r${CUT}s ${FORMAT}: frame ${f}/${total}  ${(f / Math.max(el, 0.01)).toFixed(1)} fps`)
    }
  }
  ff.stdin.end()
  await new Promise((r, j) => ff.on('close', c => c === 0 ? r() : j(new Error('ffmpeg ' + c))))
  console.log(`\n→ ${OUT}  (${((Date.now() - started) / 1000).toFixed(0)} s)`)
}
await browser.close(); server.close()
