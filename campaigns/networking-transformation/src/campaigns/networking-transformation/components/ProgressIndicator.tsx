import React from 'react'
import { color, font } from '../../../shared/brand/tokens'
import { brandEase, clamp, inOut } from '../../../shared/motion/motion'

/**
 * Five-stage progress indicator — not a loading bar: five parallelogram cells cut at the ETRA logo's 115° angle,
 * filled with the logo gradient as each stage completes, the live cell carrying a light edge.
 * Laid out right-to-left (stage 01 on the right), like the rest of the Arabic layout.
 */
export const ProgressIndicator: React.FC<{ t: number; stageAt: (n: number) => number; done: number; out: number; x: number; y: number; w: number; labels: string[]; current: number }> = ({ t, stageAt, done, out, x, y, w, labels, current }) => {
  const appear = brandEase(clamp((t - (stageAt(1) - 0.5)) / 0.6))
  const leave = inOut(clamp((t - out) / 0.35))
  if (appear <= 0 || leave >= 1) return null
  const n = 5, gap = 16, cw = (w - gap * (n - 1)) / n, h = 16, sk = Math.tan((25 * Math.PI) / 180) * h
  const fillOf = (i: number) => {
    const a = stageAt(i + 1), b = i < n - 1 ? stageAt(i + 2) : done
    return clamp((t - a) / (b - a))
  }
  const complete = clamp((t - done) / 0.4)
  return (
    <svg width={w + 40} height={80} style={{ position: 'absolute', left: x - 20, top: y - 50, opacity: appear * (1 - leave), overflow: 'visible' }}>
      <defs>
        <linearGradient id="pgf" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stopColor={color.logoTop} /><stop offset="1" stopColor={color.logoBottom} /></linearGradient>
      </defs>
      {Array.from({ length: n }, (_, i) => {
        const x0 = 20 + w - (i + 1) * cw - i * gap          // RTL: first stage on the right
        const k = fillOf(i), live = current === i + 1 && complete < 1
        const path = (wd: number, from: number) => `M${from + sk} ${50} L${from + wd} ${50} L${from + wd - sk} ${50 + h} L${from} ${50 + h} Z`
        return (
          <g key={i}>
            <path d={path(cw, x0)} fill="rgba(197,155,239,0.06)" stroke={color.lavender} strokeOpacity={0.3} strokeWidth={1.2} />
            {k > 0 && <path d={path(Math.max(sk + 1, cw * k), x0 + cw * (1 - k))} fill="url(#pgf)" />}
            {live && k > 0 && k < 1 && <rect x={x0 + cw * (1 - k) - 1} y={46} width={2} height={h + 8} fill={color.white} opacity={0.9} transform={`skewX(-25)`} style={{ transformOrigin: `${x0 + cw * (1 - k)}px 58px` }} />}
            <text x={x0 + cw - 2} y={34} textAnchor="end" fontFamily={font.code} fontSize={18} fontWeight={700} letterSpacing="0.12em"
              fill={current >= i + 1 ? color.white : color.lavender} fillOpacity={current >= i + 1 ? 1 : 0.45}>{labels[i]}</text>
          </g>
        )
      })}
      {complete > 0 && <path d={`M${20 - 4} ${58} h ${-14 * complete}`} stroke={color.lavender} strokeWidth={2} strokeLinecap="round" opacity={complete} />}
    </svg>
  )
}
