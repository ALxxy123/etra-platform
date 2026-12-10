import { timeline } from '../config'
import { HERO, orders } from '../config/dataset'
import type { Geo } from '../config/layout'
import { clamp, inOut, lerp } from '../../../shared/motion/motion'
import { add3, lerp3, project, v3, type Cam, type V3 } from './projection'
import { tableGeom } from './tableGeom'

type Key = [number, Cam]
/** the whole film is one continuous camera move through one data world */
export function cameraKeys(g: Geo): Key[] {
  const T = timeline, A = g.A, c = g.cam
  const hc = tableGeom(orders).cell(HERO.row, HERO.col)
  const hero = add3(A.orders.p, v3(hc.x, hc.y, 0))
  const mid = v3(0, 0, -120)
  const B = g.B, Cz = g.Cz
  const W0 = fitWide(g)
  const wideT = W0.t
  return [
    [0, { t: hero, dist: c.macro * 1.12, yaw: 0, pitch: 0 }],
    [T.s1.split, { t: hero, dist: c.macro, yaw: 0, pitch: 0 }],
    [T.s1.settle, { t: A.orders.p, dist: c.table, yaw: -5, pitch: 3 }],
    [T.s2.v2 - 0.2, { t: mid, dist: c.tables, yaw: -12, pitch: 7 }],
    [T.s2.editor - 0.35, { t: mid, dist: c.tables * 0.97, yaw: -9, pitch: 6 }],
    [T.s2.editor + 0.5, { t: A.editor.p, dist: c.editor, yaw: -3, pitch: 2 }],
    [T.s2.run, { t: A.editor.p, dist: c.editor * 0.95, yaw: -1, pitch: 1 }],
    [T.s2.rows + 0.2, { t: mid, dist: c.tables * 0.82, yaw: -8, pitch: 5 }],
    [T.s3.raw, { t: B, dist: c.zoneB, yaw: 9, pitch: 4 }],
    [T.s3.points, { t: B, dist: c.zoneB * 1.06, yaw: 5, pitch: 3 }],
    [T.s4.db, { t: Cz, dist: c.zoneC, yaw: c.cYaw[0], pitch: c.cPitch }],
    [T.s4.ml - 0.15, { t: Cz, dist: c.zoneC * 0.92, yaw: c.cYaw[1], pitch: c.cPitch + 4 }],
    [T.s4.drop, { t: wideT, dist: W0.dist, yaw: c.wideYaw, pitch: c.widePitch }],
    [T.s5.presents, { t: wideT, dist: W0.dist * 1.06, yaw: c.wideYaw + 2, pitch: c.widePitch + 1 }],
    [T.s6.card, { t: wideT, dist: W0.dist * 1.2, yaw: c.wideYaw + 6, pitch: c.widePitch + 4 }],
    [T.duration, { t: wideT, dist: W0.dist * 1.26, yaw: c.wideYaw + 9, pitch: c.widePitch + 5 }],
  ]
}
/** the stages and their labels, as seen on the pull-back */
export const sqlStage = (g: Geo): V3 => lerp3(g.A.orders.p, g.B, 0.42)
export const journeyPoints = (g: Geo): V3[] => [g.A.orders.p, sqlStage(g), g.B, add3(g.Cz, v3(0, -80, 0))]
export const labelOffset = (i: number) => v3(0, [-420, -330, -300, -470][i], 0)
const fitCache = new Map<Geo, { t: V3; dist: number }>()
/** centre and distance so every stage (with its label and a margin) fits the frame on the wide shot */
export function fitWide(g: Geo) {
  if (fitCache.has(g)) return fitCache.get(g)!
  const pts: V3[] = []
  journeyPoints(g).forEach((p, i) => { pts.push(add3(p, labelOffset(i)), add3(p, v3(-330, 260, 0)), add3(p, v3(330, 260, 0)), add3(p, v3(0, -260, 220))) })
  let t = g.B, dist = g.cam.wide
  for (let it = 0; it < 6; it++) {
    const cam: Cam = { t, dist, yaw: g.cam.wideYaw, pitch: g.cam.widePitch }
    const pr = pts.map(p => project(p, cam, g.F, g.W, g.H))
    const x0 = Math.min(...pr.map(p => p.x)), x1 = Math.max(...pr.map(p => p.x)), y0 = Math.min(...pr.map(p => p.y)), y1 = Math.max(...pr.map(p => p.y))
    const k = Math.max((x1 - x0) / (g.W * 0.84), (y1 - y0) / (g.H * (g.H > g.W ? 0.62 : 0.74)))
    // shift the target by the screen offset of the bounds' centre, converted back to world units at the target depth
    const s = g.F / dist, cx = (x0 + x1) / 2 - g.W / 2, cy = (y0 + y1) / 2 - g.H / 2 - (g.H > g.W ? -g.H * 0.08 : 0)
    const yaw = g.cam.wideYaw * Math.PI / 180, pitch = g.cam.widePitch * Math.PI / 180
    // screen-right and screen-down directions in world space for this yaw/pitch
    const a = cx / s, b = cy / s
    t = add3(t, v3(a * Math.cos(yaw) + b * Math.sin(yaw) * Math.sin(pitch), b * Math.cos(pitch), a * Math.sin(yaw) - b * Math.cos(yaw) * Math.sin(pitch)))
    dist *= k
  }
  const r = { t, dist }; fitCache.set(g, r); return r
}
export function cameraAt(t: number, g: Geo): Cam {
  const K = cameraKeys(g)
  let i = K.findIndex(k => k[0] > t)
  if (i === -1) return K[K.length - 1][1]
  if (i === 0) return K[0][1]
  const [t0, a] = K[i - 1], [t1, b] = K[i]
  const e = inOut(clamp((t - t0) / (t1 - t0)))
  // distance eases in log space, so a pull-back keeps a constant perceived speed
  const dist = Math.exp(lerp(Math.log(a.dist), Math.log(b.dist), e))
  const drift = Math.sin(t * 0.55) * 0.6
  return { t: lerp3(a.t, b.t, e), dist, yaw: lerp(a.yaw, b.yaw, e) + drift, pitch: lerp(a.pitch, b.pitch, e) + Math.cos(t * 0.43) * 0.35 }
}
