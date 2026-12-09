import React from 'react'
import { C, timeline } from '../config'
import { Box, Geo } from '../config/layout'
import { font } from '../../../shared/brand/tokens'
import { brandEase, clamp, inOut, lerp } from '../../../shared/motion/motion'

/**
 * IP addressing → subnetting (official day 1, second half of station 01).
 * 192.168.1.0/24 = one block of 256 addresses; on «وتقسيم» the block splits into four /26 subnets of 64 addresses
 * (62 usable hosts each): .0–.63, .64–.127, .128–.191, .192–.255. The arithmetic is exact, not decorative.
 */
const SUBNETS = [
  { net: '192.168.1.0/26', range: '.0 – .63' },
  { net: '192.168.1.64/26', range: '.64 – .127' },
  { net: '192.168.1.128/26', range: '.128 – .191' },
  { net: '192.168.1.192/26', range: '.192 – .255' },
]
const TINT = ['#C59BEF', '#A98AF0', '#8A6BE8', '#E9E3F5']

export const IPSubnetting: React.FC<{ t: number; g: Geo; box: Box }> = ({ t, g, box }) => {
  const D = timeline.day1
  const a = brandEase(clamp((t - D.ip) / 0.5))
  if (a <= 0) return null
  const wide = box.w > 1200
  const W = box.w, PAD = 0
  const big = wide ? 84 : box.w > 805 ? 76 : 70
  const split = inOut(clamp((t - D.split) / 0.55))
  // layout
  const titleY = big * 0.62
  const barY = titleY + big * 0.9, barH = wide ? 30 : 28
  const gap = lerp(0, wide ? 26 : 18, split)
  const segW = (W - 2 * PAD - 3 * gap) / 4
  const labY = barY + barH + (wide ? 56 : 52)
  // the /24 title dims once the four /26 take over
  const titleDim = 1 - 0.45 * split
  // address reveal: the 4 octets drop in one after another
  const octs = ['192', '.168', '.1', '.0', '/24']
  return (
    <div style={{ position: 'absolute', left: box.x, top: box.y, width: W, height: box.h, opacity: a }}>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 0, textAlign: 'center', fontFamily: font.code, fontWeight: 700, fontSize: big, color: C.paper, direction: 'ltr', whiteSpace: 'nowrap', opacity: titleDim, lineHeight: `${big * 1.2}px` }}>
        {octs.map((o, i) => {
          const p = brandEase(clamp((t - D.ip - i * 0.07) / 0.45))
          return <span key={i} style={{ display: 'inline-block', transform: `translateY(${(1 - p) * 30}px)`, opacity: p, color: i === 4 ? C.lavender : C.paper }}>{o}</span>
        })}
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, top: titleY + big * 0.5, textAlign: 'center', fontFamily: font.code, fontWeight: 500, fontSize: wide ? 20 : 19, letterSpacing: '0.16em', color: 'rgba(197,155,239,.75)', direction: 'ltr', opacity: brandEase(clamp((t - D.ip - 0.35) / 0.4)) * (1 - split) }}>
        256 ADDRESSES · ONE NETWORK
      </div>
      {/* the address block: 256 ticks; splits into four /26 */}
      {SUBNETS.map((s, i) => {
        const x = PAD + i * (segW + gap)
        const grow = brandEase(clamp((t - D.ip - 0.2) / 0.6))
        const ra = brandEase(clamp((t - D.ranges - i * 0.09) / 0.4))
        const ticks = 16
        return (
          <React.Fragment key={i}>
            <div style={{ position: 'absolute', left: x, top: barY + titleY * 0.0 + 18, width: segW * grow, height: barH, borderRadius: 6, overflow: 'hidden',
              background: split > 0.01 ? `linear-gradient(90deg, ${TINT[i]}${'55'} 0%, ${TINT[i]}${'2a'} 100%)` : 'rgba(197,155,239,.2)', border: `1.5px solid ${split > 0.5 ? TINT[i] : 'rgba(197,155,239,.55)'}` }}>
              {Array.from({ length: ticks - 1 }, (_, j) => <div key={j} style={{ position: 'absolute', left: `${((j + 1) / ticks) * 100}%`, top: '30%', bottom: '30%', width: 1, background: 'rgba(246,243,237,.22)' }} />)}
            </div>
            <div style={{ position: 'absolute', left: x, width: segW, top: labY + 18, textAlign: 'center', direction: 'ltr', opacity: split, transform: `translateY(${(1 - split) * 16}px)` }}>
              <div style={{ fontFamily: font.code, fontWeight: 700, fontSize: wide ? 40 : 36, color: TINT[i], lineHeight: 1 }}>/26</div>
            </div>
            <div style={{ position: 'absolute', left: x, width: segW, top: labY + (wide ? 70 : 64), textAlign: 'center', direction: 'ltr', opacity: ra, transform: `translateY(${(1 - ra) * 12}px)`, fontFamily: font.code }}>
              <div style={{ fontWeight: 500, fontSize: wide ? 21 : 19, color: C.paper, whiteSpace: 'nowrap' }}>{s.range}</div>
              <div style={{ fontWeight: 500, fontSize: wide ? 16 : 15, color: 'rgba(197,155,239,.75)', marginTop: 8, letterSpacing: '0.08em', whiteSpace: 'nowrap' }}>62 HOSTS</div>
            </div>
          </React.Fragment>
        )
      })}
    </div>
  )
}
