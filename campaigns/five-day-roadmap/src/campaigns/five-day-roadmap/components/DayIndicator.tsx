import React from 'react'
import { C, timeline } from '../config'
import { Geo } from '../config/layout'
import { font } from '../../../shared/brand/tokens'
import { Logo } from '../../../shared/brand/marks'
import { brandEase, clamp, inOut } from '../../../shared/motion/motion'
import { nodeState } from './TimelineNode'

/**
 * Screen-space HUD: the day indicator (DAY 0X / 05 + five segments: upcoming / active / completed); the logo holds the corner during the hook.
 * It belongs to the journey, so it leaves when the end card takes over.
 */
export const DayIndicator: React.FC<{ t: number; g: Geo; s: number }> = ({ t, g, s }) => {
  const N = timeline.nodes
  const inA = brandEase(clamp((t - (N[0].active - 0.4)) / 0.5))
  const out = inOut(clamp((t - timeline.end.fade) / 0.45))
  const a = inA * (1 - out)
  let cur = 0
  N.forEach((n, i) => { if (t >= n.active) cur = i })
  // the number flips on activation
  const flip = brandEase(clamp((t - N[cur].active) / 0.35))
  const segW = 34 * s, gap = 6 * s
  // the logo opens the film in the same corner, then hands the corner to the day indicator
  const logoA = brandEase(clamp((t - 0.2) / 0.6)) * (1 - inOut(clamp((t - timeline.hook.leave + 0.1) / 0.35)))
  return (
    <>
      {a > 0.001 && (
        <div style={{ position: 'absolute', left: g.hud.x0, top: g.hud.y, transform: `translateY(-50%) translateY(${(1 - inA) * 12}px)`, opacity: a, direction: 'ltr' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 * s, fontFamily: font.code, color: C.paper }}>
            <span style={{ fontSize: 16 * s, letterSpacing: '0.2em', color: C.lavender, fontWeight: 500 }}>DAY</span>
            <span style={{ display: 'inline-block', overflow: 'hidden', height: 34 * s, lineHeight: `${34 * s}px` }}>
              <span style={{ display: 'inline-block', transform: `translateY(${(1 - flip) * 100}%)`, fontSize: 32 * s, fontWeight: 700 }}>{`0${cur + 1}`}</span>
            </span>
            <span style={{ fontSize: 16 * s, color: 'rgba(246,243,237,.5)', fontWeight: 500 }}>/ 05</span>
          </div>
          <div style={{ display: 'flex', gap, marginTop: 10 * s }}>
            {N.map((n, i) => {
              const st = nodeState(t, n)
              const fill = st === 'completed' ? 1 : st === 'active' ? brandEase(clamp((t - n.active) / 0.4)) : 0
              return (
                <div key={i} style={{ width: segW, height: 4 * s, borderRadius: 2, background: 'rgba(197,155,239,.2)', overflow: 'hidden' }}>
                  <div style={{ width: `${fill * 100}%`, height: '100%', background: st === 'completed' ? C.progress : C.lavender }} />
                </div>
              )
            })}
          </div>
        </div>
      )}
      {logoA > 0.001 && <div style={{ opacity: logoA }}><Logo width={g.hud.logo} x={g.hud.x0} y={g.hud.y} white anchor="left" /></div>}
    </>
  )
}
