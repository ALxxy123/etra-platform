import React from 'react'
import { color, font } from '../../../shared/brand/tokens'
import { brandEase, clamp, inOut, lerp } from '../../../shared/motion/motion'

/**
 * The bootcamp's final project, drawn as it is specified on the bootcamp page (FAQ «ما هو المشروع النهائي»):
 * 2 core routers (R1, R2) · 2 distribution L3 switches (DSW1, DSW2) · 2 access L2 switches (ASW1, ASW2) ·
 * 12 PCs on VLAN 10 / 20 / 30 (trunks carry native VLAN 99). Units: a 1000 × 700 drawing space.
 * `stage` says in which of the five learning stages a device / link appears.
 */
export type Kind = 'router' | 'l3' | 'l2' | 'pc'
export type Dev = { id: string; kind: Kind; x: number; y: number; stage: number; vlan?: 10 | 20 | 30; ip?: string }
const VL: (10 | 20 | 30)[] = [10, 10, 20, 20, 30, 30]
export const DEVS: Dev[] = [
  { id: 'R1', kind: 'router', x: 360, y: 40, stage: 3 }, { id: 'R2', kind: 'router', x: 640, y: 40, stage: 3 },
  { id: 'DSW1', kind: 'l3', x: 250, y: 215, stage: 2 }, { id: 'DSW2', kind: 'l3', x: 750, y: 215, stage: 2 },
  { id: 'ASW1', kind: 'l2', x: 235, y: 395, stage: 0 }, { id: 'ASW2', kind: 'l2', x: 765, y: 395, stage: 2 },
  ...Array.from({ length: 12 }, (_, i) => {
    const vlan = VL[i % 6], host = 11 + Math.floor((i % 6) % 2) + (i >= 6 ? 2 : 0)
    return { id: `PC${i + 1}`, kind: 'pc' as const, x: 40 + i * 80 + (i >= 6 ? 40 : 0), y: 590, stage: i < 6 ? 1 : 2, vlan, ip: `10.10.${vlan}.${host}` }
  }),
]
export const D = Object.fromEntries(DEVS.map(d => [d.id, d])) as Record<string, Dev>
export type Link = { a: string; b: string; stage: number; kind: 'edge' | 'trunk' | 'route' | 'redundant'; blocked?: boolean }
export const LINKS: Link[] = [
  ...Array.from({ length: 12 }, (_, i) => ({ a: i < 6 ? 'ASW1' : 'ASW2', b: `PC${i + 1}`, stage: i < 6 ? 1 : 2, kind: 'edge' as const })),
  { a: 'DSW1', b: 'ASW1', stage: 2, kind: 'trunk' }, { a: 'DSW2', b: 'ASW2', stage: 2, kind: 'trunk' },
  { a: 'R1', b: 'R2', stage: 3, kind: 'route' }, { a: 'R1', b: 'DSW1', stage: 3, kind: 'route' }, { a: 'R2', b: 'DSW2', stage: 3, kind: 'route' },
  { a: 'R1', b: 'DSW2', stage: 3, kind: 'route' }, { a: 'R2', b: 'DSW1', stage: 3, kind: 'route' },
  { a: 'DSW1', b: 'DSW2', stage: 4, kind: 'redundant' }, { a: 'DSW1', b: 'ASW2', stage: 4, kind: 'redundant' },
  { a: 'DSW2', b: 'ASW1', stage: 4, kind: 'redundant', blocked: true },
]
export const VLAN_TINT: Record<10 | 20 | 30, string> = { 10: '#C59BEF', 20: '#8E6AE6', 30: '#EDE6F8' }
/** traffic that makes technical sense for each stage */
export const FLOWS: { path: string[]; stage: number; speed: number; phase: number }[] = [
  { path: ['PC1', 'ASW1', 'PC2'], stage: 1, speed: 0.9, phase: 0 },                                    // same subnet
  { path: ['PC7', 'ASW2', 'PC8'], stage: 2, speed: 0.9, phase: 0.3 },
  { path: ['ASW1', 'DSW1'], stage: 2, speed: 1.4, phase: 0.6 },                                         // 802.1Q trunk
  { path: ['PC1', 'ASW1', 'DSW1', 'ASW1', 'PC3'], stage: 3, speed: 0.55, phase: 0 },                    // inter-VLAN via SVI
  { path: ['PC10', 'ASW2', 'DSW2', 'R2', 'R1', 'DSW1', 'ASW1', 'PC5'], stage: 3, speed: 0.32, phase: 0.2 }, // routed (OSPF)
  { path: ['PC12', 'ASW2', 'DSW1', 'R1'], stage: 4, speed: 0.5, phase: 0.5 },
  { path: ['PC4', 'ASW1', 'DSW1', 'DSW2', 'ASW2', 'PC9'], stage: 5, speed: 0.4, phase: 0.1 },
  { path: ['PC6', 'ASW1', 'DSW1', 'R1', 'R2', 'DSW2', 'ASW2', 'PC11'], stage: 5, speed: 0.3, phase: 0.6 },
]

/** device glyph — one consistent 2px line style for all four kinds */
const Glyph: React.FC<{ d: Dev; s: number; lit: number; tint?: string }> = ({ d, s, lit, tint }) => {
  const stroke = tint ?? color.lavender, fill = color.nightRaised
  const sw = 2.2
  if (d.kind === 'router') return (
    <g>
      <circle r={26} fill={fill} stroke={stroke} strokeWidth={sw} />
      {[0, 90, 180, 270].map(a => <g key={a} transform={`rotate(${a})`}><path d="M5 0 H17 M12 -4 L17 0 L12 4" fill="none" stroke={stroke} strokeWidth={sw * 0.85} strokeLinecap="round" strokeLinejoin="round" /></g>)}
    </g>
  )
  if (d.kind === 'l3') return (
    <g>
      <rect x={-30} y={-24} width={60} height={48} rx={10} fill={fill} stroke={stroke} strokeWidth={sw} />
      <path d="M-16 -7 H14 M9 -12 L14 -7 L9 -2 M16 7 H-14 M-9 2 L-14 7 L-9 12" fill="none" stroke={stroke} strokeWidth={sw * 0.85} strokeLinecap="round" strokeLinejoin="round" />
      <rect x={-30} y={-24} width={60} height={48} rx={10} fill="none" stroke={color.white} strokeOpacity={0.5 * lit} strokeWidth={1} />
    </g>
  )
  if (d.kind === 'l2') return (
    <g>
      <rect x={-34} y={-18} width={68} height={36} rx={9} fill={fill} stroke={stroke} strokeWidth={sw} />
      <path d="M-18 -5 H14 M9 -10 L14 -5 L9 0 M18 5 H-14 M-9 0 L-14 5 L-9 10" fill="none" stroke={stroke} strokeWidth={sw * 0.85} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  )
  return (
    <g>
      <rect x={-17} y={-14} width={34} height={23} rx={4} fill={fill} stroke={stroke} strokeWidth={sw * 0.9} />
      <path d="M-7 15 H7 M0 9 V15" stroke={stroke} strokeWidth={sw * 0.9} strokeLinecap="round" />
    </g>
  )
}

const pos = (id: string) => [D[id].x, D[id].y] as [number, number]
const along = (path: string[], u: number): [number, number] => {
  const seg = path.length - 1, k = Math.min(seg - 1e-6, u * seg), i = Math.floor(k), v = k - i
  const a = pos(path[i]), b = pos(path[i + 1]); return [lerp(a[0], b[0], v), lerp(a[1], b[1], v)]
}

/**
 * The network at time t. `stageAt(n)` = start time of stage n (1…5); `collapse` 0→1 turns every link into a
 * parallel stroke at the ETRA logo's cut angle (used for the hand-off to the brand).
 */
export const Network: React.FC<{ t: number; stageAt: (n: number) => number; collapse: number; labels: number; scale: number; px: number; showIPs: boolean }> = ({ t, stageAt, collapse, labels, scale, px, showIPs }) => {
  const appear = (stage: number, i: number) => brandEase(clamp((t - (stage === 0 ? stageAt(1) - 1.0 : stageAt(stage)) - 0.05 - i * 0.035) / 0.5))
  const cur = [1, 2, 3, 4, 5].filter(n => t >= stageAt(n)).pop() ?? 0
  const k = px / scale                      // text keeps one optical size while the camera moves
  const kg = px / Math.pow(scale, 0.55)      // glyphs and strokes grow a little with the camera (depth), not fully
  const vlanOn = clamp((t - stageAt(2) - 0.15) / 0.4)
  const stpOn = clamp((t - stageAt(4) - 0.35) / 0.35)
  const fade = 1 - collapse
  // collapse: link i → a slanted stroke (115°) laid out across the frame
  const slant = (i: number, n: number): [number, number, number, number] => {
    const x = -260 + (i / (n - 1)) * 1520, dy = 520
    return [x + Math.tan((25 * Math.PI) / 180) * dy, 350 - dy, x - Math.tan((25 * Math.PI) / 180) * dy, 350 + dy]
  }
  const cc = inOut(collapse)
  return (
    <g>
      {/* VLAN bands under the hosts (stage 2) */}
      {([10, 20, 30] as const).map(v => {
        const hosts = DEVS.filter(d => d.vlan === v)
        return hosts.map((h, j) => (
          <g key={`${v}-${j}`} opacity={vlanOn * fade * appear(h.stage, 0)}>
            <rect x={h.x - 30} y={h.y + 18 * kg} width={60} height={4 * kg} rx={2 * kg} fill={VLAN_TINT[v]} opacity={0.85} />
          </g>
        ))
      })}
      {/* links */}
      {LINKS.map((L, i) => {
        const a = appear(L.stage, i % 6); if (a <= 0) return null
        const [x1, y1] = pos(L.a), [x2, y2] = pos(L.b)
        const sl = slant(i, LINKS.length)
        const X1 = lerp(x1, sl[0], cc), Y1 = lerp(y1, sl[1], cc), X2 = lerp(lerp(x1, x2, a), sl[2], cc), Y2 = lerp(lerp(y1, y2, a), sl[3], cc)
        const blocked = L.blocked && stpOn > 0 && collapse < 0.05
        const w = (L.kind === 'trunk' ? 3.2 : L.kind === 'route' ? 2.6 : 2) * kg / px * 1.2
        const op = L.kind === 'edge' ? 0.42 : 0.6
        return (
          <g key={i}>
            <line x1={X1} y1={Y1} x2={X2} y2={Y2} stroke={collapse > 0 ? color.violetSoft : color.lavender} strokeOpacity={lerp(op, 0.9, cc)} strokeWidth={lerp(w, 10 * k, cc)}
              strokeDasharray={blocked ? `${8 * k} ${8 * k}` : undefined} strokeLinecap="round" />
            {L.kind === 'trunk' && collapse < 0.05 && <line x1={x1 + 6 * k} y1={y1} x2={lerp(x1, x2, a) + 6 * k} y2={lerp(y1, y2, a)} stroke={color.lavender} strokeOpacity={0.35} strokeWidth={1.4 * k} />}
            {blocked && (() => { const bx = lerp(x2, x1, 0.18), by = lerp(y2, y1, 0.18); return (
              <g opacity={stpOn} transform={`translate(${bx} ${by})`}>
                <rect x={-17 * k} y={-10 * k} width={34 * k} height={20 * k} rx={5 * k} fill={color.night} stroke={color.violetSoft} strokeWidth={1.4 * k} />
                <text textAnchor="middle" y={4.5 * k} fontFamily={font.code} fontSize={11.5 * k} fontWeight={700} fill={color.lavender}>BLK</text>
              </g>) })()}
          </g>
        )
      })}
      {/* trunk / routing annotations */}
      <g opacity={labels * fade}>
        {(() => { const a = clamp((t - stageAt(2) - 0.3) / 0.35); const [x1, y1] = pos('DSW1'), [x2, y2] = pos('ASW1'); return a > 0 && (
          <text x={(x1 + x2) / 2 - 16 * k} y={((y1 + 26 * kg) + (y2 - 30 * kg - 21 * k)) / 2 + 5 * k} textAnchor="end" fontFamily={font.code} fontSize={15 * k} fill={color.lavender} opacity={a * (cur === 2 ? 1 : 0.55)}>802.1Q</text>) })()}
        {(() => { const a = clamp((t - stageAt(3) - 0.35) / 0.35); return a > 0 && (
          <text x={500} y={40 - 34 * kg - 32 * k} textAnchor="middle" fontFamily={font.code} fontSize={15 * k} fill={color.lavender} opacity={a * (cur === 3 ? 1 : 0.55)}>OSPF · AREA 0</text>) })()}
        {(() => { const a = stpOn; const [x, y] = pos('DSW1'); return a > 0 && (
          <text x={x - 46 * k} y={y + 5 * k} textAnchor="end" fontFamily={font.code} fontSize={14 * k} fontWeight={700} fill={color.lavender} opacity={a * (cur === 4 ? 1 : 0.55)}>ROOT</text>) })()}
      </g>
      {/* traffic */}
      {FLOWS.map((F, i) => {
        const on = clamp((t - stageAt(F.stage) - 0.45) / 0.3) * fade; if (on <= 0) return null
        return [0, 0.5].map(o => {
          const u = ((t - stageAt(F.stage)) * F.speed + F.phase + o) % 1
          const [x, y] = along(F.path, u)
          return <g key={`${i}-${o}`} opacity={on}><circle cx={x} cy={y} r={10 * kg} fill="url(#pk)" /><circle cx={x} cy={y} r={3.6 * kg} fill={color.white} /></g>
        })
      })}
      {/* devices */}
      {DEVS.map((d, i) => {
        const a = appear(d.stage, d.kind === 'pc' ? i % 6 : 0); if (a <= 0) return null
        const sc = lerp(0.6, 1, a) * kg * (1 - cc)
        const tint = d.vlan && vlanOn > 0 ? VLAN_TINT[d.vlan] : undefined
        const portGuard = d.kind === 'pc' && stpOn > 0
        return (
          <g key={d.id} transform={`translate(${d.x} ${d.y})`} opacity={a}>
            <g transform={`scale(${sc})`}>
              <Glyph d={d} s={1} lit={cur >= 5 ? 1 : 0} tint={tint} />
              {portGuard && <rect x={-4} y={-38} width={8} height={8} rx={2} fill={color.violetSoft} opacity={stpOn * 0.9} transform="rotate(45 0 -34)" />}
            </g>
            <text y={(d.kind === 'pc' ? -26 : d.kind === 'router' ? -34 : -30) * kg - 6 * k} textAnchor="middle" fontFamily={font.code} fontSize={(d.kind === 'pc' ? 12 : 15) * k} fontWeight={600}
              fill={color.lavenderPale} opacity={labels * fade * (d.kind === 'pc' ? 0.55 : 0.9)}>{d.kind === 'pc' ? '' : d.id}</text>
            {showIPs && d.ip && d.kind === 'pc' && (
              <text y={26 * kg + 22 * k} textAnchor="middle" fontFamily={font.code} fontSize={11.5 * k} fill={color.lavender} opacity={clamp((t - stageAt(1) - 0.2 - (i % 6) * 0.05) / 0.3) * fade * (1 - clamp((t - stageAt(2)) / 0.3))}>{d.ip}</text>
            )}
          </g>
        )
      })}
      {/* VLAN legend under each band (stage 2) */}
      {vlanOn > 0 && ([10, 20, 30] as const).map(v => {
        const hs = DEVS.filter(d => d.vlan === v && d.id !== 'x')
        return [hs.slice(0, 2), hs.slice(2)].map((g, j) => (
          <text key={`${v}${j}`} x={(g[0].x + g[1].x) / 2} y={g[0].y + 26 * kg + 22 * k} textAnchor="middle" fontFamily={font.code} fontSize={12 * k} fontWeight={700} fill={VLAN_TINT[v]} opacity={vlanOn * fade * (cur === 2 ? 1 : 0.6)}>VLAN {v}</text>
        ))
      })}
      <defs>
        <radialGradient id="pk"><stop offset="0" stopColor={color.lavender} stopOpacity="0.6" /><stop offset="1" stopColor={color.lavender} stopOpacity="0" /></radialGradient>
      </defs>
    </g>
  )
}

