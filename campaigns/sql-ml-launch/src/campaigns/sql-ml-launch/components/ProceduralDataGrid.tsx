import React from 'react'
import { useVideoConfig } from 'remotion'
import { timeline } from '../config'
import { HERO, orders } from '../config/dataset'
import { tableGeom } from '../animations/tableGeom'
import { brandEase, clamp, hash, springAt } from '../../../shared/motion/motion'
import { RelationalTable } from './RelationalTable'
import type { CellFx } from './DataCell'

/** scene 01: one cell divides — row by row, column by column — into the orders table; then it is queried in scene 02 */
export const ProceduralDataGrid: React.FC<{ t: number }> = ({ t }) => {
  const { fps } = useVideoConfig()
  const S1 = timeline.s1, S2 = timeline.s2
  const g = tableGeom(orders), hc = g.cell(HERO.row, HERO.col)
  const settle = clamp((t - S1.grid) / 2.2)
  const cell = (r: number, c: number): CellFx => {
    const d = Math.abs(r - HERO.row) + Math.abs(c - HERO.col)
    const hl = brandEase(clamp((t - S2.run - 0.12 - r * 0.05) / 0.3)) * (1 - clamp((t - timeline.s3.null) / 0.8))
    if (d === 0) {
      const a = brandEase(clamp((t - S1.cell) / 0.7))
      return { a, glow: 1 - clamp((t - S1.settle + 0.4) / 1.4), hl }
    }
    const start = S1.split + d * 0.105 + hash(r * 7 + c) * 0.05
    const p = springAt(t, start, fps, { damping: 17, stiffness: 150, mass: 0.6 })
    if (p <= 0.001) return { a: 0 }
    const sc = g.cell(r, c)
    return { a: clamp(p), dx: (hc.x - sc.x) * (1 - p), dy: (hc.y - sc.y) * (1 - p), dz: (1 - clamp(p)) * 90,
      blur: d * 0.75 * (1 - settle), dim: 0.55 * clamp(d / 6) * (1 - settle), hl }
  }
  return <RelationalTable tb={orders} fx={{ cell, head: c => brandEase(clamp((t - S1.grid - 1.0 - c * 0.07) / 0.5)), name: brandEase(clamp((t - S1.settle + 0.6) / 0.6)),
    tags: t > S2.rel ? { 1: 'FK', 2: 'FK' } : undefined }} />
}
