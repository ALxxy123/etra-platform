import React from 'react'
import { useVideoConfig } from 'remotion'
import { C, campaign, timeline } from '../config'
import { Geo } from '../config/layout'
import { font } from '../../../shared/brand/tokens'
import { SwissText } from '../../../shared/typography/SwissText'
import { brandEase, clamp, springAt } from '../../../shared/motion/motion'

/**
 * SCENE 01 · HOOK (0 → 4.3 s) — at the top of the road.
 * The line draws down (see RoadmapTimeline.revealY), the «5» rises out of its mask with «أيام», the promise line
 * follows, and on «خمسة أيام» a five-stop preview lights in sequence while the pulse runs down the road ahead.
 */
export const Hook: React.FC<{ t: number; g: Geo }> = ({ t, g }) => {
  const { fps } = useVideoConfig()
  const H = timeline.hook, h = g.hook, cp = campaign.copy
  const five = brandEase(clamp((t - H.five) / 0.8))
  const fiveS = springAt(t, H.five, fps, { damping: 16, stiffness: 90 })
  const unit = brandEase(clamp((t - H.unit) / 0.6))
  const rowY = h.y - h.five * 0.1
  const subY = h.y + h.five * 0.52
  const mY = subY + h.line * 1.7
  // the «خمسة» accent: the 5 breathes once
  const acc = Math.sin(Math.PI * clamp((t - H.days[0]) / 0.5))
  return (
    <>
      <div dir="rtl" style={{ position: 'absolute', left: h.x, top: rowY, transform: 'translate(-50%, -50%)', display: 'flex', alignItems: 'baseline', gap: h.five * 0.07, whiteSpace: 'nowrap' }}>
        <div style={{ overflow: 'hidden', padding: '0 0.04em', lineHeight: 1 }}>
          <div style={{ fontFamily: font.ui, fontWeight: 900, fontSize: h.five, lineHeight: 0.98, transform: `translateY(${(1 - five) * 100}%) scale(${(0.9 + 0.1 * fiveS) * (1 + 0.025 * acc)})`, transformOrigin: '50% 80%',
            backgroundImage: `linear-gradient(180deg, #FFFFFF 8%, ${C.lavender} 58%, ${C.violetSoft} 100%)`, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>{cp.openNumber}</div>
        </div>
        <div style={{ overflow: 'hidden', padding: '0.1em 0.05em 0.3em', margin: '-0.1em -0.05em -0.3em' }}>
          <div style={{ fontFamily: font.ui, fontWeight: 800, fontSize: h.unit, color: C.paper, transform: `translateY(${(1 - unit) * 110}%)`, opacity: unit }}>{cp.openUnit}</div>
        </div>
      </div>
      <SwissText lines={[cp.openLine]} t={t} at={H.sub} x={h.x} y={subY} size={h.line} weight={700} c={C.paper} />
      {/* five-stop preview of the road */}
      <svg style={{ position: 'absolute', left: h.x - h.line * 4, top: mY - h.line * 0.6, overflow: 'visible' }} width={h.line * 8} height={h.line * 1.2}>
        {[0, 1, 2, 3, 4].map(i => {
          const step = h.line * 6.8 / 4, x = h.line * 0.6 + (4 - i) * step, y = h.line * 0.42   // RTL: day 01 on the right
          const on = brandEase(clamp((t - H.days[0] - i * 0.085) / 0.25))
          const seen = brandEase(clamp((t - H.sub - 0.3 - i * 0.05) / 0.4))
          return (
            <g key={i} opacity={seen}>
              {i < 4 && <line x1={x - 9} y1={y} x2={x - step + 9} y2={y} stroke="rgba(197,155,239,.3)" strokeWidth={1.5} />}
              <circle cx={x} cy={y} r={6.5} fill={on > 0.5 ? C.lavender : C.navy} stroke={C.lavender} strokeOpacity={0.5 + 0.5 * on} strokeWidth={1.6} />
              <text x={x} y={y + h.line * 0.72} textAnchor="middle" fontFamily={font.code} fontWeight={500} fontSize={h.line * 0.3} fill={on > 0.5 ? C.lavender : 'rgba(197,155,239,.5)'} letterSpacing="0.06em">{`0${i + 1}`}</text>
            </g>
          )
        })}
      </svg>
    </>
  )
}
