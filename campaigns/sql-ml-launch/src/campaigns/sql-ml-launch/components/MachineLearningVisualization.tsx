import React from 'react'
import { C, timeline } from '../config'
import { cloud, tgt } from '../config/dataset'
import { add3, v3 } from '../animations/projection'
import { brandEase, clamp, inOut } from '../../../shared/motion/motion'
import { useCam, useProject } from './CinematicCamera'

const NX = 13, NZ = 11, X0 = -420, X1 = 420, Z0 = -330, Z1 = 330, FLOOR = 230
/**
 * A generic supervised-learning picture (the bootcamp does not name a model type): rows are points in feature space,
 * held-out rows are kept aside (TEST), a model learns a smooth function of the features (the mesh), and the test rows
 * are compared with it (EVALUATE). No accuracy figures are shown — none are published.
 */
export const MachineLearningVisualization: React.FC<{ fade: number }> = ({ fade }) => {
  const { t, g } = useCam(); const P = useProject(); const S = timeline.s4
  if (t < timeline.s3.cloud || fade <= 0) return null
  const Cz = g.Cz
  const floorA = brandEase(clamp((t - timeline.s3.cloud - 0.3) / 0.8))
  const fit = inOut(clamp((t - S.fit) / 1.4))
  const meshA = brandEase(clamp((t - S.fit + 0.15) / 0.5))
  const yAt = (x: number, z: number) => { const n = Math.max(0.5, x / 120 + 3.5), avg = Math.max(40, z / 2.1 + 180); return -tgt(n, avg) * fit + -40 * (1 - fit) }
  const W = (x: number, y: number, z: number) => P(add3(Cz, v3(x, y, z)))
  const line = (pts: { x: number; y: number }[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
  const floor: string[] = []
  for (let i = 0; i <= 6; i++) { const x = X0 + (X1 - X0) * i / 6; floor.push(line([W(x, FLOOR, Z0), W(x, FLOOR, Z1)])) }
  for (let j = 0; j <= 6; j++) { const z = Z0 + (Z1 - Z0) * j / 6; floor.push(line([W(X0, FLOOR, z), W(X1, FLOOR, z)])) }
  const mesh: { d: string; k: number }[] = []
  for (let i = 0; i < NX; i++) { const x = X0 + (X1 - X0) * i / (NX - 1); mesh.push({ d: line(Array.from({ length: NZ * 2 }, (_, j) => { const z = Z0 + (Z1 - Z0) * j / (NZ * 2 - 1); return W(x, yAt(x, z), z) })), k: i / NX }) }
  for (let j = 0; j < NZ; j++) { const z = Z0 + (Z1 - Z0) * j / (NZ - 1); mesh.push({ d: line(Array.from({ length: NX * 2 }, (_, i) => { const x = X0 + (X1 - X0) * i / (NX * 2 - 1); return W(x, yAt(x, z), z) })), k: j / NZ }) }
  const evalA = clamp((t - S.eval) / 0.6)
  const tag = (text: string, x: number, y: number, z: number, a: number, col: string = C.lavender) => {
    const p = W(x, y, z); if (a <= 0 || !p.visible) return null
    return <text x={p.x} y={p.y} fill={col} opacity={a} fontFamily="JetBrains Mono" fontSize={Math.max(13, 17 * Math.min(1.3, p.s * 1.3))} letterSpacing="2" textAnchor="middle">{text}</text>
  }
  const near = 1 - clamp((t - S.pull - 0.3) / 0.8)   // in-world tags give way to the journey labels on the pull-back
  return (
    <g opacity={fade}>
      <g opacity={0.5 * floorA} stroke="rgba(197,155,239,.45)" strokeWidth={1} fill="none">{floor.map((d, i) => <path key={i} d={d} />)}</g>
      {/* axes from the near corner */}
      <g opacity={floorA * 0.9} stroke={C.lavender} strokeWidth={1.6}>
        <path d={line([W(X0, FLOOR, Z1), W(X1 + 60, FLOOR, Z1)])} /><path d={line([W(X0, FLOOR, Z1), W(X0, FLOOR, Z0 - 60)])} /><path d={line([W(X0, FLOOR, Z1), W(X0, -420, Z1)])} />
      </g>
      {meshA > 0 && <g fill="none" stroke={C.lavender} strokeWidth={1.4}>{mesh.map((m, i) => <path key={i} d={m.d} opacity={meshA * 0.5 * clamp((t - S.fit + 0.1 - m.k * 0.5) / 0.4)} />)}</g>}
      {evalA > 0 && cloud.map((pt, i) => {
        if (!pt.test) return null
        const a = W(pt.x, pt.y, pt.z), b = W(pt.x, yAt(pt.x, pt.z), pt.z), k = clamp((t - S.eval - (i % 30) * 0.012) / 0.35)
        return <path key={i} d={`M${a.x} ${a.y} L${a.x + (b.x - a.x) * k} ${a.y + (b.y - a.y) * k}`} stroke={C.greenSoft} strokeWidth={2} opacity={0.85 * near} />
      })}
      {tag('FEATURES', 0, FLOOR + 70, Z1 + 40, floorA * near)}
      {tag('TRAIN · TEST', -120, -470, 0, brandEase(clamp((t - S.split) / 0.5)) * near * (1 - clamp((t - S.fit) / 0.4)), C.greenSoft)}
      {tag('MODEL', 0, -470, 0, brandEase(clamp((t - S.fit) / 0.5)) * near * (1 - clamp((t - S.eval) / 0.4)))}
      {tag('EVALUATE', 0, -470, 0, brandEase(clamp((t - S.eval) / 0.5)) * near, C.greenSoft)}
    </g>
  )
}
