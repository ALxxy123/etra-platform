import React from 'react'
import { C } from '../config'
import { font } from '../../../shared/brand/tokens'
import { clamp, inOut } from '../../../shared/motion/motion'

export type Pt = [number, number]

/** point at fraction p (0…1, by arc length) of a polyline */
export function along(path: Pt[], p: number): Pt {
  const seg = path.slice(1).map((b, i) => Math.hypot(b[0] - path[i][0], b[1] - path[i][1]))
  const L = seg.reduce((a, b) => a + b, 0)
  let d = clamp(p) * L
  for (let i = 0; i < seg.length; i++) {
    if (d <= seg[i] || i === seg.length - 1) {
      const k = seg[i] ? d / seg[i] : 0, a = path[i], b = path[i + 1]
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]
    }
    d -= seg[i]
  }
  return path[path.length - 1]
}

/**
 * DataPacketAnimation — one data unit travelling a path: a solid core with a short fading tail (no glow, no neon).
 * `t0`/`dur` place it in time; `repeat` re-sends it every `repeat` s (deterministic: a pure function of t).
 * Optional `tag` (e.g. 802.1Q «10») rides with the packet on the segment [tagFrom, tagTo].
 */
export const Packet: React.FC<{ t: number; path: Pt[]; t0: number; dur: number; color?: string; r?: number; repeat?: number; until?: number; tag?: string; tagRange?: [number, number] }> = ({ t, path, t0, dur, color = C.lavender, r = 7, repeat = 0, until = 1e9, tag, tagRange = [0, 1] }) => {
  if (t < t0 || t > until) return null
  let tt = t - t0
  if (repeat > 0) tt = tt % repeat
  if (tt > dur) return null
  const p = inOut(clamp(tt / dur))
  const head = along(path, p)
  const tail = [0.035, 0.07, 0.105].map(d => along(path, Math.max(0, p - d)))
  const fade = Math.min(clamp(tt / 0.08), clamp((dur - tt) / 0.1))
  const showTag = tag && p >= tagRange[0] && p <= tagRange[1]
  return (
    <g opacity={fade}>
      {tail.map((q, i) => <circle key={i} cx={q[0]} cy={q[1]} r={r * (0.78 - i * 0.2)} fill={color} opacity={0.45 - i * 0.13} />)}
      <circle cx={head[0]} cy={head[1]} r={r} fill={color} />
      <circle cx={head[0]} cy={head[1]} r={r * 0.42} fill="#fff" />
      {showTag && (
        <g transform={`translate(${head[0]} ${head[1] - r - 22})`}>
          <rect x={-28} y={-14} width={56} height={26} rx={6} fill={C.navy} stroke={color} strokeWidth={1.4} />
          <text x={0} y={5} textAnchor="middle" fontFamily={font.code} fontSize={14} fontWeight={700} fill={color}>{tag}</text>
        </g>
      )}
    </g>
  )
}
