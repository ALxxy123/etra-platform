import React from 'react'
import { color, font } from '../brand/tokens'
import { brandEase, clamp, inOut } from '../motion/motion'

/**
 * Editorial line typography for RTL Arabic: each LINE rises out of its own mask (no per-letter tricks,
 * so Arabic joining is never broken). `{…}` marks the highlighted words (ETRA gradient).
 * `focus` 0…1 drives a depth-of-field blur + dim, for rack-focus shots.
 */
export type SwissProps = {
  lines: string[]
  t: number
  at: number | number[]          // start per line (or first line; others follow by `stagger`)
  out?: number
  x: number; y: number           // anchor
  anchor?: 'center' | 'right' | 'left'
  size: number
  weight?: number
  c?: string
  hl?: 'violet' | 'deep'
  stagger?: number
  lineHeight?: number
  focus?: number
  dir?: 'rtl' | 'ltr'
  family?: 'ui' | 'code'
  tracking?: number
  outMode?: 'rise' | 'fade'
}
export const SwissText: React.FC<SwissProps> = ({ lines, t, at, out = 1e9, x, y, anchor = 'center', size, weight = 700, c = color.white, hl = 'violet', stagger = 0.12, lineHeight = 1.16, focus = 1, dir = 'rtl', family = 'ui', tracking = 0, outMode = 'rise' }) => {
  const start = (i: number) => (Array.isArray(at) ? at[Math.min(i, at.length - 1)] : at + i * stagger)
  if (t < start(0) - 0.02 || t > out + 0.8) return null
  const grad = hl === 'violet'
    ? `linear-gradient(180deg, ${color.lavender} 0%, ${color.violetSoft} 100%)`
    : `linear-gradient(180deg, ${color.logoTop} 0%, ${color.logoBottom} 100%)`
  const tx = anchor === 'center' ? '-50%' : anchor === 'right' ? '-100%' : '0%'
  const blur = (1 - clamp(focus)) * 7
  return (
    <div dir={dir} style={{ position: 'absolute', left: x, top: y, transform: `translate(${tx}, -50%)`, textAlign: anchor === 'center' ? 'center' : anchor === 'right' ? (dir === 'rtl' ? 'right' : 'right') : 'left',
      fontFamily: family === 'ui' ? font.ui : font.code, fontWeight: weight, fontSize: size, lineHeight, color: c, letterSpacing: `${tracking}em`, whiteSpace: 'nowrap',
      filter: blur > 0.05 ? `blur(${blur}px)` : undefined, opacity: 0.38 + 0.62 * clamp(focus) }}>
      {lines.map((line, i) => {
        const p = brandEase(clamp((t - start(i)) / 0.7))
        const q = inOut(clamp((t - out - i * 0.05) / 0.45))
        // rise far enough that Arabic marks below the baseline (إ، ب) also leave the mask, and fade the tail
        const ty = outMode === 'rise' ? (1 - p) * 105 - q * 160 : (1 - p) * 105
        const op = outMode === 'fade' ? 1 - q : 1 - clamp((q - 0.25) / 0.4)
        const parts = line.split(/(\{[^}]*\})/).filter(Boolean)
        return (
          <div key={i} style={{ overflow: 'hidden', padding: '0.14em 0.05em 0.34em', margin: '-0.14em -0.05em -0.34em' }}>
            <div style={{ transform: `translateY(${ty}%)`, opacity: op * clamp(p * 1.4) }}>
              {parts.map((s, j) => s.startsWith('{')
                ? <span key={j} style={{ backgroundImage: grad, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent', padding: '0.14em 0.03em 0.22em', margin: '-0.14em -0.03em -0.22em' }}>{s.slice(1, -1)}</span>
                : <span key={j}>{s}</span>)}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** mono eyebrow / label (LTR technical text) */
export const Label: React.FC<{ text: string; x: number; y: number; a: number; size?: number; c?: string; spacing?: number; anchor?: 'center' | 'right' | 'left'; weight?: number }> = ({ text, x, y, a, size = 20, c = color.lavender, spacing = 0.2, anchor = 'center', weight = 500 }) => (
  a <= 0.001 ? null : <div style={{ position: 'absolute', left: x, top: y, transform: `translate(${anchor === 'center' ? '-50%' : anchor === 'right' ? '-100%' : '0'}, -50%) translateY(${(1 - a) * 10}px)`, opacity: a, fontFamily: font.code, fontWeight: weight, fontSize: size, letterSpacing: `${spacing}em`, color: c, whiteSpace: 'nowrap', direction: 'ltr' }}>{text}</div>
)
