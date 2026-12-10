import React from 'react'
import { AbsoluteFill, staticFile } from 'remotion'
import { C, timeline } from '../config'
import type { Format } from '../../../shared/format/format'
import { clamp, inOut } from '../../../shared/motion/motion'
import { TITLE } from './BootcampLaunchTitle'

/**
 * The transition into the launch: the data line becomes the brand's 115° cut — three strokes sweep through the frame
 * and wipe the world away (geometric mask). At the very end, the sonic signature: a sheen over the logo and the data
 * line drawing beneath it.
 */
/** the part of the frame the leading 115° stroke has not reached yet, as a clip-path polygon — the world is wiped behind it */
export function sweepClip(t: number, W: number, H: number) {
  const p = inOut(clamp((clamp((t - timeline.s5.collapse) / 1.3)) / 0.7))
  const diag = Math.hypot(W, H), off = (p - 0.5) * diag * 1.2 - 26
  const n = { x: Math.sin(65 * Math.PI / 180), y: Math.cos(65 * Math.PI / 180) }   // stroke normal (same as rotate(-65))
  const corners = [[0, 0], [W, 0], [W, H], [0, H]]
  const side = (q: number[]) => (q[0] - W / 2) * n.x + (q[1] - H / 2) * n.y - off
  const poly: number[][] = []
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4], sa = side(a), sb = side(b)
    if (sa >= 0) poly.push(a)
    if ((sa >= 0) !== (sb >= 0)) { const k = sa / (sa - sb); poly.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]) }
  }
  if (poly.length < 3) return 'polygon(0 0, 0 0, 0 0)'
  return `polygon(${poly.map(q => `${q[0].toFixed(1)}px ${q[1].toFixed(1)}px`).join(', ')})`
}
export const ETRABrandReveal: React.FC<{ t: number; f: Format; W: number; H: number }> = ({ t, f, W, H }) => {
  const S = timeline.s5, E = timeline.s6
  const k = clamp((t - S.collapse) / 1.3)
  const diag = Math.hypot(W, H)
  const strokes = [0, 0.12, 0.24].map((d, i) => {
    const p = inOut(clamp((k - d) / 0.7))
    return { p, c: i === 1 ? C.greenSoft : C.lavender, w: i === 1 ? 5 : 2.5 }
  })
  const sig = clamp((t - E.sign) / 1.1)
  const L = TITLE[f].end
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      {k > 0 && k < 1 && (
        <svg width={W} height={H} style={{ position: 'absolute', inset: 0 }}>
          <g transform={`translate(${W / 2} ${H / 2}) rotate(-65)`}>
            {strokes.map((s, i) => s.p > 0 && s.p < 1 ? (
              <line key={i} x1={-diag} x2={diag} y1={(s.p - 0.5) * diag * 1.2 + (i - 1) * 26} y2={(s.p - 0.5) * diag * 1.2 + (i - 1) * 26} stroke={s.c} strokeWidth={s.w} opacity={Math.sin(Math.PI * s.p)} style={{ filter: `drop-shadow(0 0 10px ${s.c})` }} />
            ) : null)}
          </g>
        </svg>
      )}
      {sig > 0 && sig < 1 && (
        <div style={{ position: 'absolute', left: L.logo.x - L.logo.w / 2, top: L.logo.y - L.logo.w * 0.16, width: L.logo.w, height: L.logo.w * 0.32, overflow: 'hidden',
          WebkitMaskImage: `url(${staticFile('assets/etra/brand/etra-logo-white.svg')})`, WebkitMaskSize: 'contain', WebkitMaskRepeat: 'no-repeat', WebkitMaskPosition: 'center' }}>
          <div style={{ position: 'absolute', top: 0, bottom: 0, width: '40%', left: `${-40 + 140 * inOut(sig)}%`, background: 'linear-gradient(105deg, rgba(255,255,255,0), rgba(255,255,255,.95), rgba(255,255,255,0))' }} />
        </div>
      )}
      {t > E.sign && (
        <div style={{ position: 'absolute', left: L.logo.x + L.logo.w / 2, top: L.logo.y + L.logo.w * 0.2, height: 2, width: L.logo.w * inOut(clamp(sig * 1.4)), transform: 'translateX(-100%)',
          background: `linear-gradient(270deg, ${C.greenSoft}, rgba(74,222,128,0))` }} />
      )}
    </AbsoluteFill>
  )
}
