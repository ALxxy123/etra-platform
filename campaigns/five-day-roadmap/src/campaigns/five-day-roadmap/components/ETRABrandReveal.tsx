import React from 'react'
import { staticFile } from 'remotion'
import { C, timeline } from '../config'
import { Logo } from '../../../shared/brand/marks'
import { brandEase, clamp, inOut } from '../../../shared/motion/motion'

/**
 * ETRABrandReveal — the official logotype wipes in along the brand's 115° cut; on «إترا» the visual signature plays:
 * a light sheen crosses the logo (masked to its own letterforms) while five points under it light in turn — the
 * five days, struck in time with the five-bell sonic signature (audio/score.py).
 */
export const ETRABrandReveal: React.FC<{ t: number; x: number; y: number; width: number }> = ({ t, x, y, width }) => {
  const E = timeline.end
  const reveal = inOut(clamp((t - E.logo) / 0.9))
  const h = width * 121.07 / 488.49
  const sheen = clamp((t - E.sign) / 0.9)
  const pos = -40 + 180 * inOut(sheen)
  return (
    <>
      <Logo width={width} x={x} y={y} reveal={reveal} white />
      {sheen > 0 && sheen < 1 && (
        <div style={{ position: 'absolute', left: x - width / 2, top: y - h / 2, width, height: h,
          WebkitMaskImage: `url(${staticFile('assets/etra/brand/etra-logo-white.svg')})`, maskImage: `url(${staticFile('assets/etra/brand/etra-logo-white.svg')})`, WebkitMaskSize: '100% 100%', maskSize: '100% 100%',
          background: `linear-gradient(115deg, transparent ${pos - 14}%, rgba(255,255,255,0) ${pos - 10}%, ${C.lavender} ${pos}%, rgba(255,255,255,0) ${pos + 10}%, transparent ${pos + 14}%)`, opacity: 0.95 }} />
      )}
      <svg style={{ position: 'absolute', left: x - 60, top: y + h / 2 + 18, overflow: 'visible' }} width={120} height={12}>
        {[0, 1, 2, 3, 4].map(i => {
          const on = brandEase(clamp((t - E.sign - i * 0.09) / 0.18))
          const settle = clamp((t - E.sign - 0.9) / 0.6)
          const seen = brandEase(clamp((t - E.logo - 0.6 - i * 0.04) / 0.4))
          return <circle key={i} cx={12 + (4 - i) * 24} cy={6} r={3.6 + 1.6 * on * (1 - settle)} opacity={seen} fill={on > 0.02 ? (settle > 0.5 ? C.lavender : C.progressSoft) : 'rgba(197,155,239,.35)'} />
        })}
      </svg>
    </>
  )
}
