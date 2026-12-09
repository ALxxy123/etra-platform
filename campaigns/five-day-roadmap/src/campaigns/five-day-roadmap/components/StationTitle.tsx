import React from 'react'
import { C, campaign } from '../config'
import { Geo } from '../config/layout'
import { font } from '../../../shared/brand/tokens'
import { SwissText } from '../../../shared/typography/SwissText'
import { brandEase, clamp } from '../../../shared/motion/motion'

/**
 * Title block that sits left of each node (RTL): «DAY 0N · اليوم …» eyebrow aligned with the node, the official
 * day title, then the day's tags. Texts come from campaign.copy.days (the official daily plan).
 */
export const StationTitle: React.FC<{ t: number; g: Geo; i: number; at: number }> = ({ t, g, i, at }) => {
  const d = campaign.copy.days[i], p = g.st[i].title, T = g.title
  const a = brandEase(clamp((t - at) / 0.45))
  if (a <= 0) return null
  const lines = T.lines ? d.titleLines : [d.title]
  const LH = T.size * 1.12, top = p.y + T.eyebrow * 0.9
  const titleY = top + (lines.length * LH) / 2
  const tagsY = top + lines.length * LH + 12 + (T.tag * 1.6 + 2) / 2
  return (
    <>
      <div dir="rtl" style={{ position: 'absolute', left: p.x, top: p.y, transform: `translate(-100%, -50%) translateX(${(1 - a) * 24}px)`, opacity: a, display: 'flex', alignItems: 'baseline', gap: 14, whiteSpace: 'nowrap' }}>
        <span style={{ fontFamily: font.code, fontWeight: 700, fontSize: T.eyebrow, letterSpacing: '0.14em', color: C.lavender, direction: 'ltr' }}>{`DAY ${d.n}`}</span>
        <span style={{ fontFamily: font.ui, fontWeight: 500, fontSize: T.eyebrow * 1.08, color: 'rgba(246,243,237,.62)' }}>{d.label}</span>
      </div>
      <SwissText lines={lines} t={t} at={at + 0.08} x={p.x} y={titleY} anchor="right" size={T.size} weight={800} c={C.paper} stagger={0.08} lineHeight={1.12} />
      <div dir="rtl" style={{ position: 'absolute', left: p.x, top: tagsY, transform: `translate(-100%, ${-(T.tag * 1.6 + 2) / 2}px)`, display: 'flex', gap: 10, flexWrap: T.lines ? 'wrap' : 'nowrap', justifyContent: 'flex-start', width: T.lines ? 470 : undefined, whiteSpace: 'nowrap' }}>
        {d.tags.map((tag, j) => {
          const b = brandEase(clamp((t - at - 0.3 - j * 0.08) / 0.4))
          return (
            <span key={tag} style={{ opacity: b, transform: `translateY(${(1 - b) * 10}px)`, fontFamily: font.code, fontWeight: 500, fontSize: T.tag, letterSpacing: '0.04em', color: C.lavender, direction: 'ltr',
              padding: `${T.tag * 0.3}px ${T.tag * 0.7}px`, borderRadius: 999, border: '1px solid rgba(197,155,239,.38)', background: 'rgba(82,52,183,.14)' }}>{tag}</span>
          )
        })}
      </div>
    </>
  )
}
