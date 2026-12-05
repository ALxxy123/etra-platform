import React from 'react'
import { AbsoluteFill } from 'remotion'
import { campaign } from '../config/campaign'
import timeline from '../config/timeline.json'
import { color, font, radius } from '../brand/tokens'
import { brandEase, clamp, hash, inOut, lerp, ramp, win } from '../animations/motion'
import { Eyebrow, KineticText, NightBackground, pick, useFormat, useT } from '../components/core'

const B = timeline.build
type Dev = { id: string; layer: 'core' | 'dist' | 'access' | 'host'; u: number; label: string; vlan?: number }
// 2 core · 2 distribution · 3 access · 6 hosts (VLAN 10/20/30) — the bootcamp's Three-Tier final project, simplified
const DEVS: Dev[] = [
  { id: 'c1', layer: 'core', u: 0.36, label: 'CORE-1' }, { id: 'c2', layer: 'core', u: 0.64, label: 'CORE-2' },
  { id: 'd1', layer: 'dist', u: 0.27, label: 'DIST-1' }, { id: 'd2', layer: 'dist', u: 0.73, label: 'DIST-2' },
  { id: 'a1', layer: 'access', u: 0.14, label: 'ACC-1' }, { id: 'a2', layer: 'access', u: 0.5, label: 'ACC-2' }, { id: 'a3', layer: 'access', u: 0.86, label: 'ACC-3' },
  ...[0.06, 0.22, 0.42, 0.58, 0.78, 0.94].map((u, i) => ({ id: `h${i}`, layer: 'host' as const, u, label: `VLAN ${[10, 20, 30][i % 3]}`, vlan: [10, 20, 30][i % 3] })),
]
const LINKS: [string, string][] = [['c1', 'c2'], ['c1', 'd1'], ['c1', 'd2'], ['c2', 'd1'], ['c2', 'd2'], ['d1', 'd2'],
  ['d1', 'a1'], ['d1', 'a2'], ['d2', 'a2'], ['d2', 'a3'], ['a1', 'h0'], ['a1', 'h1'], ['a2', 'h2'], ['a2', 'h3'], ['a3', 'h4'], ['a3', 'h5']]
const VLAN_C: Record<number, string> = { 10: color.lavender, 20: '#8E7BEF', 30: '#E7DAF8' }
const APPEAR: Record<Dev['layer'], number> = { core: B.core, dist: B.dist, access: B.access, host: B.hosts }

export const Build: React.FC = () => {
  const t = useT(); const f = useFormat()
  const [s0, s1] = timeline.scenes.build
  if (t < s0 - 0.2 || t > s1 + 0.6) return null
  const box = pick(f, { x: 70, y: 600, w: 940, h: 780 }, { x: 110, y: 170, w: 1080, h: 760 }, { x: 70, y: 250, w: 940, h: 560 })
  const LY: Record<Dev['layer'], number> = { core: 0.06, dist: 0.36, access: 0.66, host: 0.94 }
  const pos = (d: Dev) => [box.x + d.u * box.w, box.y + LY[d.layer] * box.h]
  const P = Object.fromEntries(DEVS.map(d => [d.id, pos(d)])) as Record<string, number[]>
  const enter = brandEase(clamp((t - s0) / 0.5))
  // finale: everything converges into one point → the brand
  const conv = inOut(clamp((t - B.converge) / 0.45))
  const center = [pick(f, 540, 960, 540), pick(f, 980, 540, 540)]
  const cv = (p: number[]) => [lerp(p[0], center[0], conv), lerp(p[1], center[1], conv)]
  const live = ramp(t, B.alive, 0.6)
  const fault = t > 17.05 && t < 17.45   // Troubleshooting beat: a link drops and is restored
  const tilt = lerp(16, 8, ramp(t, s0, 5))
  return (
    <AbsoluteFill style={{ opacity: enter * (1 - clamp((t - (s1 + 0.05)) / 0.3)) }}>
      <NightBackground glow={0.8 + 0.5 * live} cy={pick(f, 55, 50, 52)} gridA={0.05} />
      {/* the architecture, on a slightly tilted drafting plane */}
      <AbsoluteFill style={{ perspective: 1800 }}>
        <AbsoluteFill style={{ transform: `rotateX(${tilt * (1 - conv)}deg)`, transformOrigin: `50% ${pick(f, 70, 60, 60)}%` }}>
          <svg width="100%" height="100%" style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
            <defs><radialGradient id="pk"><stop offset="0" stopColor="#fff" /><stop offset="0.35" stopColor={color.lavender} stopOpacity=".8" /><stop offset="1" stopColor={color.lavender} stopOpacity="0" /></radialGradient></defs>
            {/* layer guides */}
            {(['core', 'dist', 'access'] as const).map((L, i) => {
              const y = box.y + LY[L] * box.h, a = win(t, APPEAR[L] - 0.1, B.converge, 0.4, 0.3) * 0.5
              return <line key={L} x1={box.x - 30} x2={box.x + box.w + 30} y1={y} y2={y} stroke={color.lavender} strokeOpacity={a * 0.35} strokeDasharray="2 10" />
            })}
            {LINKS.map(([a, b], i) => {
              const da = DEVS.find(d => d.id === a)!, db = DEVS.find(d => d.id === b)!
              const k = brandEase(clamp((t - Math.max(APPEAR[da.layer], APPEAR[db.layer]) - 0.15 - i * 0.02) / 0.45))
              if (k <= 0) return null
              const p = cv(P[a]), q = cv(P[b]); const host = db.layer === 'host'
              const broken = fault && a === 'd2' && b === 'a3'
              const c = broken ? color.fault : host ? VLAN_C[db.vlan!] : color.lavender
              return <line key={i} x1={p[0]} y1={p[1]} x2={lerp(p[0], q[0], k)} y2={lerp(p[1], q[1], k)} stroke={c} strokeWidth={host ? 1.6 : 2.2} strokeOpacity={(0.45 + 0.35 * live) * (1 - conv * 0.5)} strokeDasharray={broken ? '5 6' : undefined} />
            })}
            {/* traffic */}
            {live > 0 && conv < 1 && LINKS.map(([a, b], i) => {
              if (fault && a === 'd2' && b === 'a3') return null
              const p = cv(P[a]), q = cv(P[b])
              const u = (t * (0.5 + hash(i) * 0.4) + hash(i * 7)) % 1, dir = hash(i * 3) > 0.5
              const x = lerp(p[0], q[0], dir ? u : 1 - u), y = lerp(p[1], q[1], dir ? u : 1 - u)
              return <circle key={i} cx={x} cy={y} r={9} fill="url(#pk)" opacity={live} />
            })}
          </svg>
          {DEVS.map(d => {
            const s = brandEase(clamp((t - APPEAR[d.layer] - (d.u * 0.25)) / 0.5)); if (s <= 0) return null
            const [x, y] = cv(P[d.id]); const host = d.layer === 'host'
            const w = host ? pick(f, 92, 96, 84) : pick(f, 150, 158, 132), h = host ? pick(f, 56, 58, 50) : pick(f, 60, 62, 54)
            return (
              <div key={d.id} style={{ position: 'absolute', left: x - w / 2, top: y - h / 2, width: w, height: h, transform: `translateY(${(1 - s) * 26}px) scale(${lerp(0.85, 1, s) * (1 - conv * 0.6)})`, opacity: s * (1 - conv),
                borderRadius: host ? 12 : 14, background: host ? 'rgba(22,19,31,.9)' : 'linear-gradient(180deg, #1E1A2B 0%, #15121F 100%)', border: `1px solid ${host ? VLAN_C[d.vlan!] + '88' : 'rgba(197,155,239,.45)'}`,
                boxShadow: `0 10px 30px rgba(0,0,0,.45)${live > 0 ? `, 0 0 ${24 * live}px rgba(158,89,205,${0.25 * live})` : ''}`, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', gap: 5, direction: 'ltr' }}>
                <div style={{ fontFamily: font.code, fontWeight: 700, fontSize: host ? 14 : 17, color: host ? VLAN_C[d.vlan!] : color.white, letterSpacing: '0.06em' }}>{d.label}</div>
                {!host && <div style={{ display: 'flex', gap: 5 }}>{Array.from({ length: 6 }, (_, i) => <i key={i} style={{ width: 6, height: 6, borderRadius: 2, display: 'block', background: Math.sin(t * (4 + i) + i * 2 + d.u * 9) > -0.3 ? color.ok : '#24402f', opacity: 0.5 + 0.5 * s }} />)}</div>}
              </div>
            )
          })}
          {/* layer labels */}
          {campaign.build.layers.map((L, i) => {
            const id = (['core', 'dist', 'access'] as const)[i], a = win(t, APPEAR[id] + 0.1, B.converge, 0.4, 0.3)
            const y = box.y + LY[id] * box.h
            return <Eyebrow key={L.id} text={L.en.toUpperCase()} x={pick(f, box.x + box.w / 2, box.x + box.w / 2, box.x + box.w / 2)} y={y - pick(f, 58, 60, 50)} a={a * 0.85} size={pick(f, 18, 17, 15)} />
          })}
        </AbsoluteFill>
      </AbsoluteFill>
      {/* the numbers */}
      <Stat t={t} at={B.days} num="5" label="أيام" x={pick(f, 760, 1700, 760)} y={pick(f, 250, 300, 120)} />
      <Stat t={t} at={B.hours} num="15" label="ساعة تدريبية" x={pick(f, 330, 1430, 320)} y={pick(f, 250, 300, 120)} />
      <Eyebrow text={campaign.build.eyebrow.toUpperCase()} x={pick(f, 540, 1565, 540)} y={pick(f, 1455, 560, 860)} a={win(t, B.project - 0.1, B.converge, 0.4, 0.3)} size={pick(f, 20, 17, 16)} c={color.lavender} />
      <KineticText text={campaign.build.project} t={t} at={[15.62, 16.08, 16.5, 17.2]} out={B.converge - 0.1} size={pick(f, 76, 60, 56)} weight={900}
        x={pick(f, 540, 1565, 540)} y={pick(f, 1545, 660, 940)} width={pick(f, 1000, 640, 1000)} />
      {/* curriculum micro-labels: one at a time, never all at once */}
      {timeline.concepts.map(([label, at], i) => {
        const next = i + 1 < timeline.concepts.length ? (timeline.concepts[i + 1][1] as number) : (B.converge - 0.05)
        const a = win(t, at as number, next + 0.05, 0.22, 0.2); if (a <= 0) return null
        return (
          <div key={label as string} style={{ position: 'absolute', left: pick(f, 540, 1565, 540), top: pick(f, 1700, 790, 1020), transform: `translate(-50%,-50%) translateY(${(1 - a) * 12}px)`, opacity: a,
            display: 'flex', alignItems: 'center', gap: 12, padding: '12px 24px', borderRadius: radius.pill, background: 'rgba(22,19,31,.8)', border: '1px solid rgba(197,155,239,.35)', direction: 'ltr' }}>
            <span style={{ fontFamily: font.code, fontSize: pick(f, 17, 15, 14), color: color.muted }}>{String(i + 1).padStart(2, '0')}</span>
            <span style={{ fontFamily: font.code, fontWeight: 700, fontSize: pick(f, 28, 24, 22), color: color.white }}>{label}</span>
          </div>
        )
      })}
      {/* converge flash */}
      {conv > 0 && <AbsoluteFill style={{ background: `radial-gradient(circle at ${center[0]}px ${center[1]}px, rgba(197,155,239,${0.9 * Math.sin(conv * Math.PI)}) 0%, rgba(82,52,183,${0.4 * Math.sin(conv * Math.PI)}) 12%, rgba(11,9,18,0) 30%)` }} />}
    </AbsoluteFill>
  )
}

const Stat: React.FC<{ t: number; at: number; num: string; label: string; x: number; y: number }> = ({ t, at, num, label, x, y }) => {
  const f = useFormat(); const p = brandEase(clamp((t - at) / 0.6)), q = inOut(clamp((t - (timeline.build.converge - 0.15)) / 0.35))
  if (p <= 0 || q >= 1) return null
  return (
    <div dir="rtl" style={{ position: 'absolute', left: x, top: y, transform: `translate(-50%,-50%) translateY(${(1 - p) * 30}px)`, opacity: p * (1 - q), textAlign: 'center', fontFamily: font.ui }}>
      <div style={{ fontWeight: 900, fontSize: pick(f, 150, 120, 100), lineHeight: 1, backgroundImage: `linear-gradient(180deg, #FFFFFF 0%, ${color.lavender} 100%)`, WebkitBackgroundClip: 'text', color: 'transparent', padding: '0.1em 0.05em' }}>{num}</div>
      <div style={{ fontWeight: 700, fontSize: pick(f, 40, 34, 30), color: color.white, marginTop: 4 }}>{label}</div>
    </div>
  )
}
