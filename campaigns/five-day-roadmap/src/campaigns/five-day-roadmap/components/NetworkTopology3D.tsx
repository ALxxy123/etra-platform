import React from 'react'
import { C, campaign } from '../config'
import { font } from '../../../shared/brand/tokens'
import { brandEase, clamp, inOut } from '../../../shared/motion/motion'
import { Packet, Pt } from './DataPacketAnimation'
import { VLAN_C } from './Devices'

/**
 * NetworkTopology3D — the day-5 project (the bootcamp FAQ's final project) in true isometric projection:
 *   CORE  R1, R2 · DISTRIBUTION  DSW1, DSW2 (L3) · ACCESS  ASW1, ASW2 (L2) · 12 hosts on VLAN 10/20/30.
 * Three translucent planes stacked in z; devices are extruded boxes (three shaded faces); the network is built
 * tier by tier (plane → devices drop in → links draw), then traffic crosses the tiers.
 * Pure SVG + maths (no WebGL): deterministic and cheap to render at 60 fps.
 */
const COS = Math.cos(Math.PI / 6), SIN = 0.5
export const iso = (x: number, y: number, z: number): Pt => [(x - y) * COS, (x + y) * SIN - z]
const P = 230                       // plane half-size (plane units)
export const TIER_Z = { core: 380, dist: 190, access: 0 }
type Tier = keyof typeof TIER_Z
type Dev = { id: string; tier: Tier; x: number; y: number; kind: 'router' | 'l3' | 'l2' | 'pc'; vlan?: 10 | 20 | 30 }

const DEVS: Dev[] = [
  { id: 'R1', tier: 'core', x: -118, y: 58, kind: 'router' }, { id: 'R2', tier: 'core', x: 58, y: -118, kind: 'router' },
  { id: 'DSW1', tier: 'dist', x: -150, y: 80, kind: 'l3' }, { id: 'DSW2', tier: 'dist', x: 80, y: -150, kind: 'l3' },
  { id: 'ASW1', tier: 'access', x: -150, y: 80, kind: 'l2' }, { id: 'ASW2', tier: 'access', x: 80, y: -150, kind: 'l2' },
]
const VL: (10 | 20 | 30)[] = [10, 20, 30, 10, 20, 30]
;(['ASW1', 'ASW2'] as const).forEach((a, k) => {
  const s = DEVS.find(d => d.id === a)!
  ;[60, 104].forEach((dd, r) => [-42, 0, 42].forEach((e, c) => DEVS.push({ id: `PC${k * 6 + r * 3 + c + 1}`, tier: 'access', x: s.x + dd + e, y: s.y + dd - e, kind: 'pc', vlan: VL[r * 3 + c] })))
})
const DEV = Object.fromEntries(DEVS.map(d => [d.id, d])) as Record<string, Dev>
const SIZE: Record<Dev['kind'], [number, number, number]> = { router: [62, 62, 30], l3: [74, 46, 30], l2: [74, 46, 26], pc: [20, 20, 14] }

const top = (d: Dev, lift = 0): Pt => iso(d.x, d.y, TIER_Z[d.tier] + SIZE[d.kind][2] + lift)
const base = (d: Dev): Pt => iso(d.x, d.y, TIER_Z[d.tier])
const LINKS: [string, string][] = [['R1', 'R2'], ['R1', 'DSW1'], ['R2', 'DSW2'], ['R1', 'DSW2'], ['R2', 'DSW1'], ['DSW1', 'DSW2'], ['DSW1', 'ASW1'], ['DSW1', 'ASW2'], ['DSW2', 'ASW1'], ['DSW2', 'ASW2']]

export type Build = { core: number; dist: number; access: number; pcs: number; packets: number; complete: number }

const Box: React.FC<{ d: Dev; a: number; done: number }> = ({ d, a, done }) => {
  const [sx, sy, h] = SIZE[d.kind]
  const drop = (1 - a) * 90
  const z0 = TIER_Z[d.tier] + drop
  const x0 = d.x - sx / 2, x1 = d.x + sx / 2, y0 = d.y - sy / 2, y1 = d.y + sy / 2
  const pts = (q: [number, number, number][]) => q.map(([x, y, z]) => iso(x, y, z).join(',')).join(' ')
  const isPC = d.kind === 'pc'
  const vc = d.vlan ? VLAN_C[d.vlan] : C.lavender
  const topFill = isPC ? vc : d.kind === 'router' ? '#3A2D8C' : '#2E2775'
  return (
    <g opacity={clamp(a * 1.6)}>
      {!isPC && <ellipse cx={base(d)[0]} cy={base(d)[1] + 4} rx={sx * 0.95} ry={sx * 0.42} fill="#000" opacity={0.28 * a} />}
      <polygon points={pts([[x1, y0, z0], [x1, y1, z0], [x1, y1, z0 + h], [x1, y0, z0 + h]])} fill={isPC ? '#1E1A45' : '#1F1A52'} stroke="rgba(197,155,239,.45)" strokeWidth={1} />
      <polygon points={pts([[x0, y1, z0], [x1, y1, z0], [x1, y1, z0 + h], [x0, y1, z0 + h]])} fill={isPC ? '#161334' : '#17143D'} stroke="rgba(197,155,239,.45)" strokeWidth={1} />
      <polygon points={pts([[x0, y0, z0 + h], [x1, y0, z0 + h], [x1, y1, z0 + h], [x0, y1, z0 + h]])} fill={topFill} fillOpacity={isPC ? 0.55 + 0.3 * done : 1} stroke={done > 0 ? C.progressSoft : C.lavender} strokeOpacity={isPC ? 0.9 : 0.55 + 0.45 * done} strokeWidth={1.2} />
      {/* top-face markings: router cross / switch port row */}
      {d.kind === 'router' && (() => { const c = iso(d.x, d.y, z0 + h); return <g transform={`translate(${c[0]} ${c[1]}) scale(1 0.58)`}>{[0, 90, 180, 270].map(r => <path key={r} transform={`rotate(${r + 45})`} d="M0 -6 L0 -18 M-4 -14 L0 -18 L4 -14" stroke={C.lavender} strokeWidth={2} fill="none" strokeLinecap="round" />)}</g> })()}
      {(d.kind === 'l3' || d.kind === 'l2') && Array.from({ length: 6 }, (_, i) => {
        const px = x0 + 10 + i * ((sx - 20) / 6), q = pts([[px, y1 - 10, z0 + h], [px + 7, y1 - 10, z0 + h], [px + 7, y1 - 4, z0 + h], [px, y1 - 4, z0 + h]])
        return <polygon key={i} points={q} fill={C.lavender} opacity={0.65} />
      })}
    </g>
  )
}

export const NetworkTopology3D: React.FC<{ t: number; b: Build; labels?: number }> = ({ t, b, labels = 1 }) => {
  const at = (tier: Tier) => (tier === 'core' ? b.core : tier === 'dist' ? b.dist : b.access)
  const planeA = (tier: Tier) => brandEase(clamp((t - at(tier) + 0.1) / 0.5))
  const devA = (d: Dev) => d.kind === 'pc' ? brandEase(clamp((t - b.pcs - (+d.id.slice(2) - 1) * 0.025) / 0.4)) : clamp(inOut(clamp((t - at(d.tier) - 0.12 - (d.id.endsWith('2') ? 0.08 : 0)) / 0.45)))
  const linkA = (a: string, c: string) => {
    const lower = TIER_Z[DEV[a].tier] < TIER_Z[DEV[c].tier] ? DEV[a] : DEV[c]
    const t0 = DEV[a].tier === DEV[c].tier ? at(DEV[a].tier) + 0.45 : at(lower.tier) + 0.35
    return brandEase(clamp((t - t0) / 0.45))
  }
  // completion wave: core → access, links flash progress-green then settle
  const wave = (z: number) => clamp((t - b.complete - (1 - z / 380) * 0.35) / 0.5)
  const done = (d: Dev) => brandEase(clamp((t - b.complete - (1 - TIER_Z[d.tier] / 380) * 0.35) / 0.4))
  const planes: Tier[] = ['access', 'dist', 'core']
  const tierName: Record<Tier, string> = { core: campaign.copy.tiers[0], dist: campaign.copy.tiers[1], access: campaign.copy.tiers[2] }
  // traffic across the tiers once built
  const path = (...ids: string[]): Pt[] => ids.map(id => (DEV[id].kind === 'pc' ? top(DEV[id]) : top(DEV[id], -SIZE[DEV[id].kind][2] * 0.5)))
  const flows: { p: Pt[]; c: string; ph: number }[] = [
    { p: path('PC1', 'ASW1', 'DSW1', 'R1', 'R2', 'DSW2', 'ASW2', 'PC7'), c: VLAN_C[10], ph: 0 },
    { p: path('PC11', 'ASW2', 'DSW2', 'DSW1', 'ASW1', 'PC5'), c: VLAN_C[20], ph: 0.45 },
    { p: path('PC3', 'ASW1', 'DSW2', 'R2'), c: C.paper, ph: 0.9 },
  ]
  return (
    <g>
      {planes.map(tier => {
        const a = planeA(tier); if (a <= 0) return null
        const z = TIER_Z[tier]
        const corners = [iso(-P, -P, z), iso(P, -P, z), iso(P, P, z), iso(-P, P, z)]
        const grid = Array.from({ length: 7 }, (_, i) => -P + (i + 1) * (2 * P / 8))
        return (
          <g key={tier} opacity={a} transform={`translate(0 ${(1 - a) * 30})`}>
            <polygon points={corners.map(c => c.join(',')).join(' ')} fill="rgba(82,52,183,.10)" stroke="rgba(197,155,239,.42)" strokeWidth={1.3} />
            {grid.map(g => <g key={g}>
              <line x1={iso(g, -P, z)[0]} y1={iso(g, -P, z)[1]} x2={iso(g, P, z)[0]} y2={iso(g, P, z)[1]} stroke="rgba(197,155,239,.08)" />
              <line x1={iso(-P, g, z)[0]} y1={iso(-P, g, z)[1]} x2={iso(P, g, z)[0]} y2={iso(P, g, z)[1]} stroke="rgba(197,155,239,.08)" />
            </g>)}
            <g opacity={labels}>
              <circle cx={iso(-P, P, z)[0]} cy={iso(-P, P, z)[1]} r={3.5} fill={C.lavender} />
              <text x={iso(-P, P, z)[0] + 20} y={iso(-P, P, z)[1] - 12} fontFamily={font.code} fontWeight={700} fontSize={15} letterSpacing="0.12em" fill={C.lavender}>{tierName[tier]}</text>
            </g>
          </g>
        )
      })}
      {/* links (inter-tier and intra-tier), drawn under the devices of the upper tier */}
      {LINKS.map(([a, c]) => {
        const p = linkA(a, c); if (p <= 0) return null
        const A = DEV[a], B = DEV[c]
        const upper = TIER_Z[A.tier] >= TIER_Z[B.tier] ? A : B, lower = upper === A ? B : A
        const p0 = A.tier === B.tier ? top(A, -SIZE[A.kind][2] * 0.5) : base(upper)
        const p1 = A.tier === B.tier ? top(B, -SIZE[B.kind][2] * 0.5) : top(lower)
        const w = wave(TIER_Z[upper.tier])
        const flash = Math.sin(Math.PI * w)
        return <line key={a + c} x1={p0[0]} y1={p0[1]} x2={p0[0] + (p1[0] - p0[0]) * p} y2={p0[1] + (p1[1] - p0[1]) * p}
          stroke={flash > 0.02 ? C.progressSoft : 'rgba(197,155,239,.62)'} strokeOpacity={flash > 0.02 ? 0.5 + 0.5 * flash : 1} strokeWidth={1.8 + 1.2 * flash} strokeLinecap="round" />
      })}
      {/* access → host links on the access plane */}
      {DEVS.filter(d => d.kind === 'pc').map(d => {
        const s = +d.id.slice(2) <= 6 ? DEV.ASW1 : DEV.ASW2, a = devA(d); if (a <= 0) return null
        const p0 = base(s), p1 = base(d)
        return <line key={d.id + 'l'} x1={p0[0]} y1={p0[1]} x2={p0[0] + (p1[0] - p0[0]) * a} y2={p0[1] + (p1[1] - p0[1]) * a} stroke={VLAN_C[d.vlan!]} strokeOpacity={0.5} strokeWidth={1.2} />
      })}
      {/* devices back-to-front (painter's order by x+y, then z) */}
      {[...DEVS].sort((p, q) => TIER_Z[p.tier] - TIER_Z[q.tier] || (p.x + p.y) - (q.x + q.y)).map(d => {
        const a = devA(d); if (a <= 0) return null
        return <Box key={d.id} d={d} a={a} done={done(d)} />
      })}
      {/* device labels */}
      {DEVS.filter(d => d.kind !== 'pc').map(d => {
        const a = devA(d); if (a <= 0.05) return null
        const p = top(d, 22)
        return <text key={d.id + 't'} x={p[0]} y={p[1]} textAnchor="middle" fontFamily={font.code} fontWeight={700} fontSize={17} fill={C.paper} opacity={a * labels}>{d.id}</text>
      })}
      {flows.map((f, i) => <Packet key={i} t={t} path={f.p} t0={b.packets + f.ph} dur={1.5} repeat={2.2} color={f.c} r={6} />)}
    </g>
  )
}
