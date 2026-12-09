import React from 'react'
import { C } from '../config'
import { font } from '../../../shared/brand/tokens'
import { brandEase, clamp } from '../../../shared/motion/motion'

/**
 * Flat network glyphs for the 2D stations (days 2–4) — one language for every device:
 * switch = rounded slab with a port row; L3 switch = the same slab with an «L3» notch; router = disc with routing
 * cross; PC = small screen. Line weight and palette are shared with the isometric day-5 devices.
 */
export const VLAN_C: Record<number, string> = { 10: '#C59BEF', 20: '#8A6BE8', 30: '#E9E3F5' }

const rise = (t: number, at: number) => brandEase(clamp((t - at) / 0.45))

export const Switch: React.FC<{ t: number; at: number; x: number; y: number; label: string; l3?: boolean; w?: number; hl?: number; ports?: (string | null)[] }> = ({ t, at, x, y, label, l3 = false, w = 170, hl = 0, ports }) => {
  const a = rise(t, at); if (a <= 0) return null
  const h = 58
  const P = ports ?? Array(8).fill(null)
  return (
    <g transform={`translate(${x} ${y + (1 - a) * 18})`} opacity={a}>
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={12} fill="#11132B" stroke={hl > 0 ? C.lavender : 'rgba(197,155,239,.5)'} strokeWidth={1.6 + hl} />
      <text x={-w / 2 + 16} y={-3} fontFamily={font.code} fontWeight={700} fontSize={19} fill={C.paper}>{label}</text>
      {l3 && <g transform={`translate(${w / 2 - 34} ${-h / 2 + 15})`}><rect x={-17} y={-10} width={34} height={20} rx={5} fill={C.violet} /><text x={0} y={5} textAnchor="middle" fontFamily={font.code} fontWeight={700} fontSize={12} fill="#fff">L3</text></g>}
      {P.map((c, i) => <rect key={i} x={-w / 2 + 16 + i * ((w - 32) / P.length)} y={12} width={(w - 32) / P.length - 5} height={7} rx={2} fill={c ?? 'rgba(197,155,239,.22)'} />)}
    </g>
  )
}

export const Router: React.FC<{ t: number; at: number; x: number; y: number; label: string; hl?: number }> = ({ t, at, x, y, label, hl = 0 }) => {
  const a = rise(t, at); if (a <= 0) return null
  const r = 34
  return (
    <g transform={`translate(${x} ${y + (1 - a) * 18})`} opacity={a}>
      <circle r={r} fill="#11132B" stroke={hl > 0 ? C.lavender : 'rgba(197,155,239,.5)'} strokeWidth={1.6 + hl} />
      {[0, 90, 180, 270].map(d => <path key={d} transform={`rotate(${d})`} d="M0 -7 L0 -21 M-5 -16 L0 -21 L5 -16" stroke={C.lavender} strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" />)}
      <text x={0} y={r + 26} textAnchor="middle" fontFamily={font.code} fontWeight={700} fontSize={19} fill={C.paper}>{label}</text>
    </g>
  )
}

export const PC: React.FC<{ t: number; at: number; x: number; y: number; c: string; on?: number; label?: string; dim?: number }> = ({ t, at, x, y, c, on = 0, label, dim = 0 }) => {
  const a = rise(t, at); if (a <= 0) return null
  return (
    <g transform={`translate(${x} ${y + (1 - a) * 14})`} opacity={a * (1 - 0.55 * dim)}>
      <rect x={-30} y={-22} width={60} height={40} rx={7} fill={on > 0 ? c : '#11132B'} fillOpacity={on > 0 ? 0.25 + 0.55 * on : 1} stroke={c} strokeWidth={1.8} />
      <rect x={-12} y={22} width={24} height={4} rx={2} fill={c} opacity={0.7} />
      {label && <text x={0} y={52} textAnchor="middle" fontFamily={font.code} fontWeight={500} fontSize={15} letterSpacing="0.04em" fill={c}>{label}</text>}
    </g>
  )
}

/** a link that draws itself from a to b */
export const Wire: React.FC<{ t: number; at: number; a: [number, number]; b: [number, number]; c?: string; w?: number; dash?: string; op?: number; d?: number }> = ({ t, at, a, b, c = 'rgba(197,155,239,.55)', w = 2, dash, op = 1, d = 0.45 }) => {
  const p = brandEase(clamp((t - at) / d)); if (p <= 0) return null
  return <line x1={a[0]} y1={a[1]} x2={a[0] + (b[0] - a[0]) * p} y2={a[1] + (b[1] - a[1]) * p} stroke={c} strokeWidth={w} strokeDasharray={dash} opacity={op} strokeLinecap="round" />
}

/** small mono annotation chip */
export const Chip: React.FC<{ t: number; at: number; x: number; y: number; text: string; c?: string; fill?: string; size?: number; anchor?: 'middle' | 'start' | 'end' }> = ({ t, at, x, y, text, c = C.lavender, fill = C.navy, size = 15, anchor = 'middle' }) => {
  const a = brandEase(clamp((t - at) / 0.35)); if (a <= 0) return null
  const w = text.length * size * 0.62 + 22, h = size + 14
  const x0 = anchor === 'middle' ? -w / 2 : anchor === 'start' ? 0 : -w
  return (
    <g transform={`translate(${x} ${y + (1 - a) * 8})`} opacity={a}>
      <rect x={x0} y={-h / 2} width={w} height={h} rx={h / 2} fill={fill} stroke={c} strokeWidth={1.3} />
      <text x={x0 + w / 2} y={size * 0.36} textAnchor="middle" fontFamily={font.code} fontWeight={700} fontSize={size} letterSpacing="0.05em" fill={c}>{text}</text>
    </g>
  )
}
