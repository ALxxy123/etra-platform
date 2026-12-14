// Render review / ad frames: bundle once, render many stills.
// usage: node scripts/frames.mjs <outDir> <compositionId>:<frame>[,<frame>...] [...more]
// e.g.   node scripts/frames.mjs output/review ETRA-SQL-ML-PracticalJourney:100,400
import { bundle } from '@remotion/bundler';
import { renderStill, selectComposition } from '@remotion/renderer';
import path from 'node:path';
import fs from 'node:fs';

const [outDir, ...specs] = process.argv.slice(2);
const scale = Number(process.env.SCALE ?? 0.5);
fs.mkdirSync(outDir, { recursive: true });
const serveUrl = await bundle({ entryPoint: path.resolve('src/index.ts') });
for (const spec of specs) {
  const [id, framesStr] = spec.split(':');
  const inputProps = process.env.PROPS ? JSON.parse(process.env.PROPS) : {};
  const composition = await selectComposition({ serveUrl, id, inputProps });
  const frames = framesStr ? framesStr.split(',').map(Number) : [0];
  for (const frame of frames) {
    const output = path.join(outDir, `${id}_${String(frame).padStart(4, '0')}.png`);
    await renderStill({ serveUrl, composition, frame, output, scale, inputProps, chromiumOptions: { gl: 'swangle' } });
    console.log('wrote', output);
  }
}
