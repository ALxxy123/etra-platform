// Review helper: node scripts/stills.mjs <9x16|16x9|1x1> t1,t2,... [outDir]
import { bundle } from '@remotion/bundler'
import { renderStill, selectComposition } from '@remotion/renderer'
import path from 'node:path'
import { mkdirSync } from 'node:fs'
const [fmt = '9x16', times = '1', out = 'work/stills'] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
const browserExecutable = process.env.REMOTION_BROWSER ?? '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell'
const serveUrl = await bundle({ entryPoint: path.resolve('src/index.ts'), publicDir: path.resolve('public') })
const comp = await selectComposition({ serveUrl, id: `Ad-${fmt}`, browserExecutable, chromiumOptions: { gl: 'swangle' } })
for (const t of times.split(',').map(Number)) {
  const output = `${out}/${fmt}-${t.toFixed(2).padStart(5, '0')}.png`
  await renderStill({ serveUrl, composition: comp, frame: Math.min(comp.durationInFrames - 1, Math.round(t * comp.fps)), output, browserExecutable, chromiumOptions: { gl: 'swangle' } })
  console.log(output)
}
