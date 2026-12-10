import React from 'react'
import { C, timeline } from '../config'
import { cloud, result } from '../config/dataset'
import { tableGeom } from '../animations/tableGeom'
import { add3, v3, type V3 } from '../animations/projection'
import { brandEase, clamp, hash, inOut } from '../../../shared/motion/motion'
import { useCam, useProject } from './CinematicCamera'
import { collapseAt } from './DataTransformation'

/** where a point is at time t: rows of the prepared table travel into feature space and the dataset fills in */
export function pointPos(i: number, t: number, B: V3, Cz: V3): { p: V3; a: number } {
  const pt = cloud[i], S = timeline.s3
  const home = add3(Cz, v3(pt.x, pt.y, pt.z))
  const gR = tableGeom(result, [120])
  const start = pt.real ? add3(B, v3(0, gR.rowY(i), 0))
    : add3(B, v3((hash(i * 1.3) - 0.5) * gR.w, (hash(i * 2.9) - 0.5) * gR.h, (hash(i * 4.1) - 0.5) * 80))
  const t0 = pt.real ? collapseAt(i) + 0.25 : S.cloud + 0.15 + (i / cloud.length) * 0.9
  const p = inOut(clamp((t - t0) / (pt.real ? 1.35 : 1.15)))
  const a = pt.real ? clamp((t - t0 + 0.2) / 0.2) : clamp((t - t0) / 0.25)
  const lift = Math.sin(Math.PI * p) * (pt.real ? -320 : -160 - hash(i) * 200)
  return { p: v3(start.x + (home.x - start.x) * p, start.y + (home.y - start.y) * p + lift, start.z + (home.z - start.z) * p), a }
}
export const DataPointCloud: React.FC<{ fade: number }> = ({ fade }) => {
  const { t, g } = useCam(); const P = useProject(); const S4 = timeline.s4
  const split = brandEase(clamp((t - S4.split) / 0.5))
  if (t < timeline.s3.points || fade <= 0) return null
  const items = cloud.map((pt, i) => { const { p, a } = pointPos(i, t, g.B, g.Cz); return { pt, pr: P(p), a, i } })
    .filter(o => o.a > 0 && o.pr.visible).sort((a, b) => b.pr.d - a.pr.d)
  return (
    <g opacity={fade}>
      <defs><filter id="bokeh" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" /></filter></defs>
      {items.map(({ pt, pr, a, i }) => {
        const r = Math.max(1.6, (pt.real ? 9 : 6.5) * pr.s), bokeh = clamp((pr.s - 0.9) / 1.4)
        const test = pt.test ? split : 0
        const fill = test > 0.5 ? 'none' : pt.real ? '#FFFFFF' : C.lavender
        return (
          <g key={i} opacity={a * (0.55 + 0.45 * Math.min(1, pr.s * 1.6)) * (1 - 0.75 * bokeh)} filter={bokeh > 0.05 ? 'url(#bokeh)' : undefined}>
            {pt.real && <circle cx={pr.x} cy={pr.y} r={r * 2.6} fill="rgba(197,155,239,.18)" />}
            <circle cx={pr.x} cy={pr.y} r={r} fill={fill} stroke={test > 0 ? C.greenSoft : 'none'} strokeWidth={test * Math.max(1.4, 2.4 * pr.s)} />
          </g>
        )
      })}
    </g>
  )
}
