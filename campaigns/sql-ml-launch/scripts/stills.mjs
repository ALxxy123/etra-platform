// Review helper: node scripts/stills.mjs <9x16|16x9|1x1|all> t1,t2,... [outDir] [compPrefix]
// Bundles once and renders the requested frames — used for style frames and frame-by-frame QA.
import { bundle } from '@remotion/bundler'
import { renderStill, selectComposition } from '@remotion/renderer'
import path from 'node:path'
import { mkdirSync } from 'node:fs'
const [fmtArg = '9x16', times = '1', out = 'work/stills', prefix = 'ETRA-SQL-ML-OfficialLaunch'] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
const browserExecutable = process.env.REMOTION_BROWSER ?? '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell'
const serveUrl = await bundle({ entryPoint: path.resolve('src/index.ts'), publicDir: path.resolve('public') })
for (const fmt of fmtArg === 'all' ? ['9x16', '16x9', '1x1'] : [fmtArg]) {
  const comp = await selectComposition({ serveUrl, id: fmt === '9x16' && prefix.startsWith('ETRA-') ? prefix : `${prefix}-${fmt}`, browserExecutable, chromiumOptions: { gl: 'swangle' } })
  for (const t of times.split(',').map(Number)) {
    const output = `${out}/${fmt}-${t.toFixed(2).padStart(5, '0')}.png`
    await renderStill({ serveUrl, composition: comp, frame: Math.min(comp.durationInFrames - 1, Math.round(t * comp.fps)), output, browserExecutable, chromiumOptions: { gl: 'swangle' }, scale: Number(process.env.SCALE ?? 0.5) })
    console.log(output)
  }
}
