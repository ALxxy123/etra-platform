import React from 'react'
import { AbsoluteFill } from 'remotion'
import { C, timeline } from '../config'
import { customers, products } from '../config/dataset'
import type { Geo } from '../config/layout'
import { add3, lerp3, v3, type Cam, type V3 } from '../animations/projection'
import { brandEase, clamp, hash, inOut } from '../../../shared/motion/motion'
import { CinematicCamera, Plane, useCam, useProject } from './CinematicCamera'
import { ProceduralDataGrid } from './ProceduralDataGrid'
import { RelationalTable } from './RelationalTable'
import { DatabaseRelationship } from './DatabaseRelationship'
import { EDITOR_H, SQLQueryEditor } from './SQLQueryEditor'
import { QueryExecutionAnimation } from './QueryExecutionAnimation'
import { DataTransformation } from './DataTransformation'
import { DataPointCloud } from './DataPointCloud'
import { MachineLearningVisualization } from './MachineLearningVisualization'
import { sweepClip } from './ETRABrandReveal'
import { journeyPoints, labelOffset, sqlStage } from '../animations/camera'

/** the whole film is one world: Database (A) → SQL → Prepared Data (B) → Machine Learning (C) */
export const DatabaseWorld: React.FC<{ t: number; g: Geo; cam: Cam }> = ({ t, g, cam }) => {
  const S2 = timeline.s2, S5 = timeline.s5, S4 = timeline.s4
  // zone A gives way while the result rows travel (the lens passes through it), then the whole journey returns on the pull-back
  const zoneA = (1 - inOut(clamp((t - S2.rows - 0.1) / 0.45))) + inOut(clamp((t - S4.pull) / 0.9))
  const back = inOut(clamp((t - S4.pull - 0.2) / 0.9))
  const fade = 1 - clamp((t - S5.collapse - 1.1) / 0.3)        // gone once the brand strokes have swept through
  const side = (tb: typeof customers, delay: number, use: boolean) => ({
    cell: (r: number) => {
      const a = brandEase(clamp((t - S2.pull - delay - r * 0.05) / 0.5))
      const run = clamp((t - S2.run - 0.2) / 0.3) * (1 - clamp((t - timeline.s3.null) / 0.8))
      const match = use && r < 5
      return { a, hl: match ? brandEase(clamp((t - S2.run - 0.25 - r * 0.05) / 0.3)) * (1 - clamp((t - timeline.s3.null) / 0.8)) : 0, dim: !match ? 0.55 * run : 0 }
    },
    head: (c: number) => brandEase(clamp((t - S2.pull - delay - 0.2 - c * 0.06) / 0.5)),
    name: brandEase(clamp((t - S2.pull - delay) / 0.5)),
    tags: t > S2.rel ? { 0: 'PK' } : undefined,
  })
  const ed = brandEase(clamp((t - S2.editor + 0.15) / 0.5)) * (1 - inOut(clamp((t - S2.rows - 0.1) / 0.5)))
  const edP = back > 0 ? lerp3(g.A.editor.p, sqlStage(g), back) : add3(g.A.editor.p, v3(0, (1 - ed) * 30, 0))
  const edS = 0.96 + 0.04 * Math.max(ed, back), edW = g.W === 1920 ? 980 : g.H === 1920 ? 830 : 880
  return (
    <AbsoluteFill style={t > S5.collapse ? { clipPath: sweepClip(t, g.W, g.H) } : undefined}>
    <CinematicCamera cam={cam} g={g} t={t} overlay={<WorldOverlay fade={fade} zoneA={zoneA} occ={{ p: edP, w: edW * edS, h: EDITOR_H * edS, op: Math.max(ed, back) * fade }} />}>
      {/* soft light pool behind the hero cell (scene 01) */}
      <Plane p={v3(0, 0, -60)} focus={false} op={(0.15 + 0.55 * clamp((t - timeline.s1.cell) / 2.5)) * (1 - clamp((t - S2.v2) / 1.2)) * fade}>
        <div style={{ width: 1400, height: 1400, borderRadius: '50%', background: 'radial-gradient(circle, rgba(82,52,183,.36) 0%, rgba(82,52,183,.08) 30%, rgba(82,52,183,0) 55%)' }} />
      </Plane>
      <Plane p={g.A.customers.p} ry={g.A.customers.ry} op={fade * zoneA}><RelationalTable tb={customers} fx={side(customers, 0.2, true)} /></Plane>
      <Plane p={g.A.products.p} ry={g.A.products.ry} op={fade * zoneA}><RelationalTable tb={products} fx={side(products, 0.45, false)} /></Plane>
      <Plane p={g.A.orders.p} ry={g.A.orders.ry} deep={t < timeline.s1.settle + 0.3} op={fade * zoneA}><ProceduralDataGrid t={t} /></Plane>
      <Plane p={edP} op={Math.max(ed, back) * fade} scale={edS}><SQLQueryEditor t={back > 0 ? timeline.s2.rows + 1 : t} w={edW} /></Plane>
      <QueryExecutionAnimation t={t} from={g.A.orders.p} to={g.B} />
      <Plane p={g.B} op={fade}><DataTransformation t={t} /></Plane>
      {back > 0 && <Plane p={g.B} op={back * fade}><DataTransformation t={timeline.s3.points - 0.05} /></Plane>}
    </CinematicCamera>
    </AbsoluteFill>
  )
}

/** SVG layer projected with the same camera: relationships, flow path, points, the model, dust */
type Occ = { p: V3; w: number; h: number; op: number }
/** lines that pass BEHIND the query card are masked by its projected outline (the overlay is otherwise always on top) */
const WorldOverlay: React.FC<{ fade: number; zoneA: number; occ: Occ }> = ({ fade, zoneA, occ }) => {
  const { g } = useCam(); const P = useProject()
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => P(add3(occ.p, v3(sx * occ.w / 2, sy * occ.h / 2, 0))))
  const masked = occ.op > 0.02 && corners.every(c => c.visible)
  return (
    <AbsoluteFill>
      <svg width={g.W} height={g.H} style={{ position: 'absolute', inset: 0 }}>
        {masked && <defs><mask id="occ" maskUnits="userSpaceOnUse" x={0} y={0} width={g.W} height={g.H}><rect width={g.W} height={g.H} fill="#fff" />
          <polygon points={corners.map(c => `${c.x},${c.y}`).join(' ')} fill="#000" fillOpacity={Math.min(1, occ.op * 1.2)} /></mask></defs>}
        <g mask={masked ? 'url(#occ)' : undefined}>
          <Dust />
          <DatabaseRelationship fade={fade * Math.min(1, zoneA)} />
        </g>
        <JourneyPath fade={fade} />
        <MachineLearningVisualization fade={fade} />
        <DataPointCloud fade={fade} />
      </svg>
    </AbsoluteFill>
  )
}

const DUST = Array.from({ length: 90 }, (_, i) => v3(-3200 + hash(i * 1.7) * 4800, -1800 + hash(i * 3.3) * 3600, -7200 + hash(i * 5.9) * 9000))
const Dust: React.FC = () => {
  const P = useProject()
  return <g>{DUST.map((p, i) => { const pr = P(p); if (!pr.visible) return null; const r = Math.min(6, 2.2 * pr.s); return <circle key={i} cx={pr.x} cy={pr.y} r={r} fill={C.lavender} opacity={Math.min(0.32, 0.5 * pr.s) * (0.6 + 0.4 * hash(i))} /> })}</g>
}

/** the journey revealed on the pull-back: one data line through the four stages, with their names */
const JourneyPath: React.FC<{ fade: number }> = ({ fade }) => {
  const { t, g } = useCam(); const P = useProject(); const S = timeline.s4
  const k = inOut(clamp((t - S.pull) / 1.2))
  if (k <= 0 || fade <= 0) return null
  const pts = journeyPoints(g)
  const curve: { x: number; y: number }[] = []
  for (let s = 0; s < pts.length - 1; s++) for (let u = 0; u < 1; u += 0.05) curve.push(P(lerp3(pts[s], pts[s + 1], u)))
  curve.push(P(pts[pts.length - 1]))
  const d = curve.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
  const labels = ['DATABASE', 'SQL', 'PREPARED DATA', 'MACHINE LEARNING'].map((text, i) => ({ text, p: add3(pts[i], labelOffset(i)) }))
  return (
    <g opacity={fade}>
      <path d={d} fill="none" stroke={C.greenSoft} strokeWidth={2.4} strokeOpacity={0.7} pathLength={1} strokeDasharray={`${k} 1`} />
      <path d={d} fill="none" stroke="#FFFFFF" strokeWidth={2.4} strokeOpacity={0.55 * k} pathLength={1} strokeDasharray="0.012 0.05" strokeDashoffset={-t * 0.09} />
      {pts.map((p, i) => { const pr = P(p); return <circle key={i} cx={pr.x} cy={pr.y} r={6} fill={C.greenSoft} opacity={clamp(k * 4 - i)} /> })}
      {labels.map((l, i) => {
        const pr = P(l.p), a = brandEase(clamp((t - S.pull - 0.25 - i * 0.22) / 0.5))
        return a > 0 ? <text key={i} x={pr.x} y={pr.y} fill={i === 3 ? C.greenSoft : C.lavender} opacity={a} fontFamily="JetBrains Mono" fontWeight={700} fontSize={g.W === 1080 && g.H === 1920 ? 26 : 22} letterSpacing="4" textAnchor="middle">{l.text}</text> : null
      })}
    </g>
  )
}
