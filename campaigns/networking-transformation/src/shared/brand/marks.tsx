import React from 'react'
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion'
import { clamp } from '../motion/motion'

/** official ETRA logotype (vector from apps/web/public/ETRA-logo.pdf). `reveal` 0→1 wipes it in along the brand's 115° cut */
export const Logo: React.FC<{ width: number; x: number; y: number; reveal?: number; white?: boolean; anchor?: 'center' | 'right' | 'left' }> = ({ width, x, y, reveal = 1, white = false, anchor = 'center' }) => {
  const h = width * 121.07 / 488.49
  const r = clamp(reveal) * 140 - 20
  const left = anchor === 'center' ? x - width / 2 : anchor === 'right' ? x - width : x
  return (
    <div style={{ position: 'absolute', left, top: y - h / 2, width, height: h,
      WebkitMaskImage: `linear-gradient(115deg, #000 ${r - 18}%, transparent ${r}%)`, maskImage: `linear-gradient(115deg, #000 ${r - 18}%, transparent ${r}%)` }}>
      <Img src={staticFile(white ? 'assets/etra/brand/etra-logo-white.svg' : 'assets/etra/brand/etra-logo.svg')} style={{ width: '100%', height: '100%' }} />
    </div>
  )
}

/** official Saudi Riyal symbol (apps/web/public/saudi-riyal-symbol.svg), recoloured with a mask */
export const Riyal: React.FC<{ size: number; c: string; style?: React.CSSProperties }> = ({ size, c, style }) => (
  <span style={{ display: 'inline-block', width: size * 1124.14 / 1256.39, height: size, background: c, WebkitMaskImage: `url(${staticFile('assets/etra/brand/saudi-riyal-symbol.svg')})`, maskImage: `url(${staticFile('assets/etra/brand/saudi-riyal-symbol.svg')})`, WebkitMaskSize: 'contain', maskSize: 'contain', WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat', ...style }} />
)

/** deterministic film grain (seed advances every 2 frames) */
export const Grain: React.FC<{ opacity?: number }> = ({ opacity = 0.05 }) => {
  const f = useCurrentFrame()
  return (
    <AbsoluteFill style={{ opacity, mixBlendMode: 'overlay', pointerEvents: 'none' }}>
      <svg width="100%" height="100%"><filter id={`g${f}`}><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed={Math.floor(f / 2) % 24} stitchTiles="stitch" /></filter><rect width="100%" height="100%" filter={`url(#g${f})`} /></svg>
    </AbsoluteFill>
  )
}
