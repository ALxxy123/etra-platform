#!/usr/bin/env node
/**
 * Frame-accurate renderer for the ETRA Networking Bootcamp spot.
 *
 *   node scripts/render.mjs --format h --cut 68 --dpr 2 --out work/video/h68.mp4      (3840×2160, 60 fps)
 *   node scripts/render.mjs --format v --cut 68 --out work/video/v68.mp4              (1080×1920, 60 fps)
 *   node scripts/render.mjs --format h --cut 68 --stills 3,15,22 --out work/stills
 *   node scripts/render.mjs --cut 68 --export-cues work/cues-68.json                  (sound cue sheet)
 *
 * Every frame comes from window.renderAt(t): nothing depends on wall-clock time,
 * so a render is reproducible frame for frame. --sub N renders N sub-frames per
 * frame and averages them (a real shutter, not a blur filter).
 */
import { createServer } from 'node:http'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { extname, join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')   // campaign root (v2 page loads ../../src assets)
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true])
  return acc
}, []))
const FORMAT = args.format || 'h'
const CUT = String(args.cut || '68')
const FPS = Number(args.fps || 60)
const SUB = Number(args.sub || 1)
const DPR = Number(args.dpr || 1)
const OUT = resolve(args.out || `work/video/${FORMAT}${CUT}.mp4`)
const FROM = Number(args.from || 0), TO = args.to != null ? Number(args.to) : null

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
const server = createServer(async (req, res) => {
  try {
    const p = join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname))
    if (!p.startsWith(ROOT)) throw new Error('outside')
    res.writeHead(200, { 'content-type': MIME[extname(p)] || 'application/octet-stream' }); res.end(await readFile(p))
  } catch { res.writeHead(404); res.end() }
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const port = server.address().port

const { chromium } = require('playwright')
const browser = await chromium.launch({ args: ['--force-color-profile=srgb', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const W = FORMAT === 'v' ? 1080 : 1920, H = FORMAT === 'v' ? 1920 : 1080
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: DPR })
page.on('pageerror', e => { console.error('PAGE ERROR', e); process.exitCode = 1 })
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.error('console:', m.text()) })
await page.goto(`http://127.0.0.1:${port}/v2/src/index.html?format=${FORMAT}&cut=${CUT}`)
await page.evaluate(() => window.READY)
const meta = await page.evaluate(() => window.META)
const cdp = await page.context().newCDPSession(page)

async function shot(t) {
  await page.evaluate(tt => window.renderAt(tt), t)
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, clip: { x: 0, y: 0, width: W, height: H, scale: DPR } })
  return Buffer.from(data, 'base64')
}

if (args['export-cues']) {
  const cues = await page.evaluate(() => window.CUES())
  await mkdir(dirname(resolve(args['export-cues'])), { recursive: true })
  await writeFile(resolve(args['export-cues']), JSON.stringify(cues, null, 1))
  console.log(`cues (${cues.sfx.length}) →`, args['export-cues'])
} else if (args.stills) {
  await mkdir(OUT, { recursive: true })
  for (const t of String(args.stills).split(',').map(Number)) {
    const buf = await shot(t)
    const file = join(OUT, `${CUT}-${FORMAT}-${t.toFixed(2).padStart(5, '0')}.png`)
    await writeFile(file, buf); console.log(file)
  }
} else {
  await mkdir(dirname(OUT), { recursive: true })
  const f0 = Math.round(FROM * FPS), f1 = Math.round((TO ?? meta.duration) * FPS)
  const vf = SUB > 1 ? `tmix=frames=${SUB}:weights='${Array(SUB).fill(1).join(' ')}',select='eq(mod(n\\,${SUB})\\,${SUB - 1})',setpts=N/(${FPS}*TB),` : ''
  const ff = spawn('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'image2pipe', '-framerate', String(FPS * SUB), '-c:v', 'png', '-i', '-',
    '-vf', `${vf}format=yuv420p`, '-r', String(FPS),
    '-c:v', 'libx264', '-preset', 'medium', '-crf', W * DPR > 2000 ? '16' : '15', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
    '-x264-params', `keyint=${FPS * 2}:min-keyint=${FPS}`,
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-movflags', '+faststart', OUT], { stdio: ['pipe', 'inherit', 'inherit'] })
  const started = Date.now()
  for (let fr = f0; fr < f1; fr++) {
    for (let s = 0; s < SUB; s++) {
      const t = (fr + (s - (SUB - 1) / 2) / SUB) / FPS
      const buf = await shot(Math.max(0, t))
      if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r))
    }
    if (fr % 60 === 0) {
      const el = (Date.now() - started) / 1000
      process.stdout.write(`\r${CUT}s ${FORMAT}: frame ${fr}/${f1}  ${((fr - f0) / Math.max(el, 0.01)).toFixed(1)} fps`)
    }
  }
  ff.stdin.end()
  await new Promise((r, j) => ff.on('close', c => c === 0 ? r() : j(new Error('ffmpeg ' + c))))
  console.log(`\n→ ${OUT}  (${((Date.now() - started) / 1000).toFixed(0)} s)`)
}
await browser.close(); server.close()
