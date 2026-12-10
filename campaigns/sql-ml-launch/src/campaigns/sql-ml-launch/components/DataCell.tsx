import React from 'react'
import { C } from '../config'
import { font } from '../../../shared/brand/tokens'
import { CH } from '../animations/tableGeom'

export type CellFx = { a: number; dx?: number; dy?: number; dz?: number; blur?: number; hl?: number; flag?: number; dim?: number; text?: string | null; glow?: number; swap?: number; swapText?: string }
const isAr = (s: string) => /[؀-ۿ]/.test(s)
/** one data cell: a glass tile, mono value (Arabic values in Thmanyah), green when selected, lavender when flagged */
export const DataCell: React.FC<{ w: number; x: number; y: number; value: string | null; fx: CellFx; size?: number }> = ({ w, x, y, value, fx, size = 23 }) => {
  if (fx.a <= 0.002) return null
  const hl = fx.hl ?? 0, flag = fx.flag ?? 0, dim = fx.dim ?? 0, glow = fx.glow ?? 0, swap = fx.swap ?? 0
  const txt = value === null ? 'NULL' : value
  const tc = value === null ? C.lavender : C.paper
  const border = flag > 0.01 ? `rgba(197,155,239,${0.35 + 0.6 * flag})` : hl > 0.01 ? `rgba(74,222,128,${0.28 + 0.62 * hl})` : `rgba(197,155,239,${0.2 + 0.25 * glow})`
  const bg = hl > 0.01 ? `rgba(22,163,74,${0.08 + 0.2 * hl})` : `rgba(197,155,239,${0.045 + 0.1 * glow})`
  const face = (s: string, c: string, o: number) => (
    <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: o, color: c,
      fontFamily: isAr(s) ? font.ui : font.code, fontWeight: isAr(s) ? 500 : 500, fontSize: isAr(s) ? size * 1.02 : size, letterSpacing: isAr(s) ? 0 : '0.02em', direction: isAr(s) ? 'rtl' : 'ltr' }}>{s}</span>
  )
  return (
    <div style={{ position: 'absolute', left: x, top: y, width: w, height: CH, borderRadius: 7, boxSizing: 'border-box',
      transform: `translate3d(${fx.dx ?? 0}px, ${fx.dy ?? 0}px, ${fx.dz ?? 0}px) scale(${0.6 + 0.4 * fx.a})`, opacity: Math.min(1, fx.a * 1.3) * (1 - 0.72 * dim),
      border: `1.5px ${flag > 0.01 && value === null ? 'dashed' : 'solid'} ${border}`, background: bg,
      boxShadow: glow > 0.01 ? `0 0 ${40 * glow}px rgba(197,155,239,${0.22 * glow})` : hl > 0.4 ? `0 0 24px rgba(74,222,128,${0.16 * hl})` : undefined,
      filter: fx.blur && fx.blur > 0.3 ? `blur(${fx.blur.toFixed(2)}px)` : undefined }}>
      {face(txt, hl > 0.5 ? '#FFFFFF' : tc, 1 - swap)}
      {swap > 0 && fx.swapText && face(fx.swapText, C.greenSoft, swap)}
    </div>
  )
}
