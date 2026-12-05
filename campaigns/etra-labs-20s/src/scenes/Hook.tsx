import React from 'react'
import { AbsoluteFill } from 'remotion'
import { campaign } from '../config/campaign'
import timeline from '../config/timeline.json'
import { color, font } from '../brand/tokens'
import { brandEase, clamp, hash, inOut, keyed, lerp, ramp, win } from '../animations/motion'
import { KineticText, NightBackground, pick, useFormat, useT } from '../components/core'

/** the learner's mental model: a tidy network — until one real fault stops the traffic */
export const NODES: [number, number][] = [[-0.86, -0.18], [-0.46, -0.62], [-0.42, 0.3], [-0.02, -0.12], [0.02, 0.66], [0.44, -0.58], [0.46, 0.28], [0.88, -0.06], [-0.04, -0.92]]
export const EDGES: [number, number][] = [[0, 1], [0, 2], [1, 3], [2, 3], [3, 5], [3, 6], [2, 4], [4, 6], [5, 7], [6, 7], [1, 8], [8, 5]]
export const BREAK = 5            // edge 3–6 fails
export const BREAK_AT = 4.05      // «مشكلة»

export function useHookGeometry() {
  const f = useFormat()
  const cx = pick(f, 540, 960, 540), cy = pick(f, 960, 560, 560)
  const rx = pick(f, 400, 560, 380), ry = pick(f, 420, 300, 300)
  return { cx, cy, rx, ry, pos: (i: number) => [cx + NODES[i][0] * rx, cy + NODES[i][1] * ry] as [number, number] }
}

export const Hook: React.FC = () => {
  const t = useT(); const f = useFormat(); const g = useHookGeometry()
  const [s0, s1] = timeline.scenes.hook
  if (t > s1 + 0.6) return null
  // camera: a slow push, then a dive into the broken link at the end of the scene
  const [bx, by] = (() => { const a = g.pos(EDGES[BREAK][0]), b = g.pos(EDGES[BREAK][1]); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] })()
  const dive = inOut(clamp((t - 5.95) / 0.6))
  const zoom = lerp(1, 1.08, ramp(t, 0, 6)) * lerp(1, 5.5, dive * dive)
  const ox = lerp(0, g.cx - bx, dive), oy = lerp(0, g.cy - by, dive)
  const fade = 1 - clamp((t - 6.35) / 0.25)
  const conv = (i: number) => brandEase(clamp((t - (0.85 + i * 0.045)) / 0.75))
  const broken = t >= BREAK_AT
  const bk = ramp(t, BREAK_AT, 0.45)
  const W = pick(f, 1080, 1920, 1080), H = pick(f, 1920, 1080, 1080)
  return (
    <AbsoluteFill style={{ opacity: fade }}>
      <NightBackground glow={0.9 + 0.3 * Math.sin(t * 0.8)} />
      <AbsoluteFill style={{ transform: `translate(${ox * zoom}px, ${oy * zoom}px) scale(${zoom})`, transformOrigin: `${bx}px ${by}px` }}>
        {/* floating terms that become the network */}
        {campaign.hookTerms.map((term, i) => {
          const depth = 0.45 + hash(i * 3.1) * 0.55
          const a0 = (i / campaign.hookTerms.length) * Math.PI * 2 + hash(i) * 0.6
          const sx = g.cx + Math.cos(a0) * g.rx * (1.05 + hash(i * 7) * 0.35) + Math.sin(t * 0.4 + i) * 10 * depth
          const sy = g.cy + Math.sin(a0) * g.ry * (1.15 + hash(i * 5) * 0.4) + Math.cos(t * 0.35 + i * 2) * 8 * depth
          const node = i < NODES.length ? g.pos(i) : null
          const k = node ? conv(i) : 0
          const x = node ? lerp(sx, node[0], k) : sx, y = node ? lerp(sy, node[1], k) : sy
          const appear = brandEase(clamp((t - (0.05 + i * 0.06)) / 0.5))
          const op = appear * (node ? 1 - clamp((k - 0.55) / 0.35) : 1 - clamp((t - 1.1) / 0.5))
          return op <= 0.01 ? null : (
            <div key={term} style={{ position: 'absolute', left: x, top: y, transform: `translate(-50%,-50%) scale(${lerp(1, 0.6, k)})`, opacity: op * (0.7 + 0.3 * depth),
              fontFamily: font.code, fontWeight: 500, fontSize: pick(f, 52, 44, 40) * (0.62 + 0.38 * depth), color: depth > 0.75 ? color.white : color.lavender, filter: `blur(${(1 - depth) * 2.2 + (1 - appear) * 6}px)`, whiteSpace: 'nowrap', direction: 'ltr' }}>{term}</div>
          )
        })}
        <svg width={W} height={H} style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
          <defs>
            <radialGradient id="nodeGlow"><stop offset="0" stopColor={color.lavender} stopOpacity="0.55" /><stop offset="1" stopColor={color.lavender} stopOpacity="0" /></radialGradient>
          </defs>
          {/* links: drawn after the terms arrive */}
          {EDGES.map(([a, b], i) => {
            const p = g.pos(a), q = g.pos(b), len = Math.hypot(q[0] - p[0], q[1] - p[1])
            const d = brandEase(clamp((t - (1.45 + i * 0.07)) / 0.55))
            if (d <= 0) return null
            if (i === BREAK && broken) {
              // the fault: the link splits open and goes cold
              const gap = lerp(0.02, 0.22, bk)
              const m1 = [lerp(p[0], q[0], 0.5 - gap / 2), lerp(p[1], q[1], 0.5 - gap / 2)], m2 = [lerp(p[0], q[0], 0.5 + gap / 2), lerp(p[1], q[1], 0.5 + gap / 2)]
              const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2, xs = 14 + 6 * bk
              return (
                <g key={i}>
                  <line x1={p[0]} y1={p[1]} x2={m1[0]} y2={m1[1]} stroke={color.fault} strokeWidth={2.2} strokeOpacity={0.85} strokeDasharray="6 7" />
                  <line x1={m2[0]} y1={m2[1]} x2={q[0]} y2={q[1]} stroke={color.fault} strokeWidth={2.2} strokeOpacity={0.85} strokeDasharray="6 7" />
                  <circle cx={mx} cy={my} r={34 * bk + 6} fill="none" stroke={color.fault} strokeOpacity={0.5 * (1 - clamp((t - BREAK_AT) / 0.9))} strokeWidth={2} />
                  <g opacity={bk} stroke={color.fault} strokeWidth={3.2} strokeLinecap="round"><line x1={mx - xs / 2} y1={my - xs / 2} x2={mx + xs / 2} y2={my + xs / 2} /><line x1={mx + xs / 2} y1={my - xs / 2} x2={mx - xs / 2} y2={my + xs / 2} /></g>
                </g>
              )
            }
            return <line key={i} x1={p[0]} y1={p[1]} x2={lerp(p[0], q[0], d)} y2={lerp(p[1], q[1], d)} stroke={color.lavender} strokeOpacity={0.42} strokeWidth={2} strokeDasharray={`${len} ${len}`} />
          })}
          {/* packets: steady traffic; on the failed link they stop at the gap and fade */}
          {EDGES.map(([a, b], i) => {
            const p = g.pos(a), q = g.pos(b)
            const live = clamp((t - (2.0 + i * 0.05)) / 0.3)
            return live <= 0 ? null : [0, 1].map(j => {
              let u = ((t * (0.42 + hash(i * 9 + j) * 0.25) + hash(i * 3 + j * 5)) % 1)
              let op = live
              if (i === BREAK && t >= BREAK_AT) { const frozen = ((BREAK_AT * (0.42 + hash(i * 9 + j) * 0.25) + hash(i * 3 + j * 5)) % 1); u = Math.min(frozen, 0.38 - j * 0.07); op *= 1 - clamp((t - BREAK_AT - 0.25) / 0.6) }
              if (i !== BREAK && (a === 6 || b === 6) && t >= BREAK_AT + 0.2) op *= 0.25 // traffic toward the cut-off side dries up
              const x = lerp(p[0], q[0], u), y = lerp(p[1], q[1], u)
              return <g key={`${i}-${j}`} opacity={op}><circle cx={x} cy={y} r={11} fill="url(#nodeGlow)" /><circle cx={x} cy={y} r={3.4} fill={color.white} /></g>
            })
          })}
          {/* nodes */}
          {NODES.map((_, i) => {
            const [x, y] = g.pos(i), k = clamp((conv(i) - 0.5) / 0.5)
            if (k <= 0) return null
            const cut = i === 6 && t > BREAK_AT ? 1 - 0.55 * bk : 1
            return (
              <g key={i} opacity={k * cut}>
                <circle cx={x} cy={y} r={30 * k} fill="url(#nodeGlow)" />
                <circle cx={x} cy={y} r={12 * k} fill={color.nightRaised} stroke={color.lavender} strokeWidth={2} />
                <circle cx={x} cy={y} r={4.5 * k} fill={i === 6 && t > BREAK_AT ? color.muted : color.white} />
              </g>
            )
          })}
        </svg>
        {/* the device's own words: a ping that never comes back */}
        {(() => { const a = win(t, 4.35, 6.2, 0.3, 0.3); if (a <= 0) return null
          const mx = (g.pos(3)[0] + g.pos(6)[0]) / 2, my = (g.pos(3)[1] + g.pos(6)[1]) / 2
          return <div style={{ position: 'absolute', left: mx, top: my + pick(f, 70, 62, 58), transform: 'translateX(-50%)', opacity: a, fontFamily: font.code, fontSize: pick(f, 24, 20, 20), color: color.fault, whiteSpace: 'nowrap', direction: 'ltr', letterSpacing: '0.02em' }}>
            <span style={{ letterSpacing: '0.3em' }}>.....</span>{'  '}Success rate is 0 percent (0/5)
          </div> })()}
      </AbsoluteFill>
      {/* copy (outside the camera) */}
      <KineticText text={campaign.hook.q1} t={t} at={[0.62, 1.2]} out={2.45} size={pick(f, 112, 96, 92)} weight={900}
        x={pick(f, 540, 960, 540)} y={pick(f, 360, 150, 150)} />
      <KineticText text={campaign.hook.q2} t={t} at={[5.2, 5.33, 5.62]} out={6.05} size={pick(f, 104, 90, 84)} weight={900}
        x={pick(f, 540, 960, 540)} y={pick(f, 1560, 945, 945)} />
    </AbsoluteFill>
  )
}
