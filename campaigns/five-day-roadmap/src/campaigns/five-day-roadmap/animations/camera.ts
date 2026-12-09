import { timeline } from '../config'
import { Geo } from '../config/layout'
import { brandEase, clamp, inOut, lerp } from '../../../shared/motion/motion'

/**
 * CinematicCamera maths — frame-deterministic (a pure function of t).
 * The camera eases between the focus keys of timeline.cam (in-out between stations, so it slows into every
 * station), adds a slight push-in while it dwells, and finishes with the pull-back that reveals the whole map.
 */
export type Cam = { x: number; y: number; z: number; pull: number; vel: number }
const KEYS = timeline.cam as [number, string][]

const focusY = (g: Geo, k: string) => (k === 'map' ? g.map.y : g.focus[k as keyof Geo['focus']])

export function cameraAt(t: number, g: Geo): Cam {
  // find the active segment
  let i = 0
  while (i < KEYS.length - 1 && t > KEYS[i + 1][0]) i++
  const [t0, k0] = KEYS[i], [t1, k1] = KEYS[Math.min(i + 1, KEYS.length - 1)]
  const p = t1 > t0 ? clamp((t - t0) / (t1 - t0)) : 1
  const toMap = k1 === 'map' ? inOut(p) : k0 === 'map' ? 1 : 0
  const e = k1 === 'map' ? inOut(p) : inOut(p)
  const y0 = focusY(g, k0), y1 = focusY(g, k1)
  let y = lerp(y0, y1, e)
  // speed (world px / s) — drives motion streaks on the progress path and the light pulse
  const vel = t1 > t0 && k0 !== k1 ? Math.abs(y1 - y0) / (t1 - t0) * (1 - Math.abs(2 * p - 1)) : 0
  // gentle push-in while dwelling (z 1 → 1.035), released before each move
  let z = 1
  if (k0 === k1 && k0 !== 'map') {
    const dw = clamp((t - t0) / Math.max(0.5, t1 - t0))
    z = 1 + 0.035 * Math.sin(Math.PI * dw) * 0.9
  }
  // per-station framing (push-in on the lab, etc.), eased with the move
  const zf = (k: string) => (g.zf as Record<string, { z: number; x: number } | undefined>)[k] ?? { z: 1, x: g.W / 2 }
  const f0 = k0 === 'map' ? { z: 1, x: g.W / 2 } : zf(k0), f1 = k1 === 'map' ? zf('s5') : zf(k1)
  z *= lerp(f0.z, f1.z, e)
  let x = lerp(f0.x, f1.x, e)
  if (toMap > 0) {
    // pull-back: zoom out to the whole roadmap, centred
    const zz = lerp(1, g.map.z, brandEase(clamp(toMap * 1.05)))
    // keep the screen focus continuous while the zoom changes
    x = lerp(zf('s5').x, g.map.x, toMap)
    y = lerp(focusY(g, 's5'), g.map.y, toMap)
    z = zz
  }
  // after the pull-back the map keeps a slow drift (background of the end card)
  const after = t - KEYS[KEYS.length - 1][0]
  if (after > 0) { z = g.map.z * (1 + 0.035 * clamp(after / 6)); y = g.map.y + 40 * brandEase(clamp(after / 6)) }
  return { x, y, z, pull: toMap, vel }
}

/** world → screen */
export const toScreen = (c: Cam, g: Geo, wx: number, wy: number) => [(wx - c.x) * c.z + g.W / 2, (wy - c.y) * c.z + g.FY] as const
