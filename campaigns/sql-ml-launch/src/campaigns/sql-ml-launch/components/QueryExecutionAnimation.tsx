import React from 'react'
import { C, timeline } from '../config'
import { result } from '../config/dataset'
import { tableGeom } from '../animations/tableGeom'
import { add3, v3, type V3 } from '../animations/projection'
import { brandEase, clamp, inOut } from '../../../shared/motion/motion'
import { Plane } from './CinematicCamera'
import { DataCell } from './DataCell'

export const FLY = 1.05
export const flyStart = (r: number) => timeline.s2.rows + r * 0.08
/** the 5 aggregated rows leave the joined tables and travel to the result table in zone B */
export const QueryExecutionAnimation: React.FC<{ t: number; from: V3; to: V3 }> = ({ t, from, to }) => {
  const g = tableGeom(result)
  return (
    <>
      {result.rows.map((row, r) => {
        const p = clamp((t - flyStart(r)) / FLY)
        if (p <= 0 || p >= 1) return null
        const e = inOut(p), ez = brandEase(p)   // depth arrives early, so rows settle in front of the lens, not past it
        const end = add3(to, v3(0, g.rowY(r), 0))
        const start = add3(from, v3(0, (r - 2) * 72, 260))
        const pos = v3(start.x + (end.x - start.x) * e, start.y + (end.y - start.y) * e - Math.sin(Math.PI * e) * 90, start.z + (end.z - start.z) * ez)
        return (
          <Plane key={r} p={pos} focus={false} op={brandEase(clamp(p * 5))}>
            <div style={{ position: 'relative', width: g.w, height: 52 }}>
              {row.map((v, c) => <DataCell key={c} w={g.widths[c]} x={g.colX(c)} y={0} value={v} fx={{ a: 1, hl: 1 - e * 0.6 }} />)}
              <div style={{ position: 'absolute', left: -40, top: 25, width: 30, height: 2, background: C.greenSoft, opacity: 0.6 }} />
            </div>
          </Plane>
        )
      })}
    </>
  )
}
