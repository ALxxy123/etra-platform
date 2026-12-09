import React from 'react'
import { AbsoluteFill, useVideoConfig } from 'remotion'
import { C, timeline } from '../config'
import { GEO } from '../config/layout'
import { cameraAt } from '../animations/camera'
import { useFormat, useT } from '../../../shared/format/format'
import { brandEase, clamp, lerp } from '../../../shared/motion/motion'
import { CinematicCamera } from './CinematicCamera'
import { RoadmapTimeline } from './RoadmapTimeline'
import { DayIndicator } from './DayIndicator'
import { CampaignEndCard } from './CampaignEndCard'
import { Hook } from '../scenes/Hook'
import { Day01Foundations } from '../scenes/Day01Foundations'
import { Day03VLAN } from '../scenes/Day03VLAN'
import { Day04RoutingSecurity } from '../scenes/Day04RoutingSecurity'
import { Day05EnterpriseNetwork } from '../scenes/Day05EnterpriseNetwork'

/**
 * RoadmapWorld — the single continuous world of the film: navy space with a survey grid (two parallax depths), the
 * road with its five stations, the camera that travels it, the day HUD, and finally the pull-back that turns the
 * journey into the faded map behind the end card.
 */
export const RoadmapWorld: React.FC = () => {
  const t = useT(), f = useFormat(), g = GEO[f]
  const { fps } = useVideoConfig()
  const cam = cameraAt(t, g)
  const E = timeline.end
  const mapFade = brandEase(clamp((t - E.fade) / 0.9))
  const worldOp = lerp(1, 0.2, mapFade)
  // stations: dimmed by distance from the camera focus (depth), all lit on the pull-back
  const near = (ys: number[]) => {
    const d = Math.min(...ys.map(y => Math.abs(y - cam.y)))
    return lerp(lerp(1, 0.26, clamp((d - 380) / 520)), 1, cam.pull)
  }
  const span = (a: number, b: number) => { const top = cam.y - g.FY / cam.z - 200, bot = cam.y + (g.H - g.FY) / cam.z + 200; return b > top && a < bot }
  const F = g.focus
  const st = g.st
  const S = (i: number) => st[i].title.y
  const stations = [
    { show: span(S(0) - 100, (st[0].box2?.y ?? 0) + (st[0].box2?.h ?? 0) + 100), a: near([F.s1, F.s1b]), el: <Day01Foundations t={t} g={g} /> },
    { show: span(S(1) - 100, st[1].box.y + st[1].box.h + 80), a: near([F.s2]), el: <Day03VLAN t={t} g={g} /> },
    { show: span(S(2) - 100, st[2].box.y + st[2].box.h + 80), a: near([F.s3]), el: <Day04RoutingSecurity t={t} g={g} part="routing" /> },
    { show: span(S(3) - 100, st[3].box.y + st[3].box.h + 80), a: near([F.s4]), el: <Day04RoutingSecurity t={t} g={g} part="security" /> },
    { show: span(S(4) - 100, st[4].box.y + st[4].box.h + 80), a: near([F.s5]), el: <Day05EnterpriseNetwork t={t} g={g} /> },
  ]
  const hookA = near([F.hook]) * (1 - mapFade)   // the big «5» must not read through the end card
  // survey grid in world space (moves with the camera), plus a farther, slower layer for depth
  const gx = g.W / 2 - cam.x * cam.z, gy = g.FY - cam.y * cam.z
  const s1 = 96 * cam.z, s2 = 96 * 5 * cam.z
  const far = 0.55, fz = 1 + (cam.z - 1) * far
  return (
    <AbsoluteFill style={{ background: C.navy, overflow: 'hidden' }}>
      <AbsoluteFill style={{ background: `radial-gradient(ellipse 70% 55% at 42% ${(g.FY / g.H) * 100}%, rgba(82,52,183,.30) 0%, rgba(82,52,183,.08) 50%, rgba(9,11,29,0) 78%)` }} />
      <AbsoluteFill style={{ opacity: 0.9,
        backgroundImage: `radial-gradient(circle, rgba(197,155,239,.22) 1.2px, transparent 1.6px)`, backgroundSize: `${180 * fz}px ${180 * fz}px`,
        backgroundPosition: `${g.W / 2 - cam.x * fz * far}px ${g.FY - cam.y * fz * far}px` }} />
      <AbsoluteFill style={{ opacity: worldOp,
        backgroundImage: `linear-gradient(rgba(197,155,239,.045) 1px, transparent 1px), linear-gradient(90deg, rgba(197,155,239,.045) 1px, transparent 1px), linear-gradient(rgba(197,155,239,.07) 1px, transparent 1px), linear-gradient(90deg, rgba(197,155,239,.07) 1px, transparent 1px)`,
        backgroundSize: `${s1}px ${s1}px, ${s1}px ${s1}px, ${s2}px ${s2}px, ${s2}px ${s2}px`, backgroundPosition: `${gx}px ${gy}px, ${gx}px ${gy}px, ${gx}px ${gy}px, ${gx}px ${gy}px` }} />
      <CinematicCamera cam={cam} g={g} opacity={worldOp}>
        <div style={{ opacity: hookA }}><Hook t={t} g={g} /></div>
        <RoadmapTimeline t={t} g={g} fps={fps} zoom={cam.z} />
        {stations.map((s, i) => s.show ? <div key={i} style={{ position: 'absolute', left: 0, top: 0, opacity: s.a * (1 - (i === 0 ? 0.8 : 0.35) * mapFade) }}>{s.el}</div> : null)}
      </CinematicCamera>
      {/* end card scrim keeps text legible over the map */}
      {mapFade > 0 && <AbsoluteFill style={{ opacity: mapFade, background: 'radial-gradient(ellipse 75% 65% at 50% 50%, rgba(5,6,15,.7) 0%, rgba(5,6,15,.25) 60%, rgba(5,6,15,0) 90%)' }} />}
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse 120% 90% at 50% 50%, rgba(0,0,0,0) 60%, rgba(3,4,12,.55) 100%)' }} />
      {/* scrim under the HUD so passing content never collides with the day indicator */}
      <div style={{ position: 'absolute', left: 0, top: 0, width: g.W, height: g.hud.y + (f === 'v' ? 170 : 110), background: `linear-gradient(180deg, ${C.navy} 0px, rgba(9,11,29,.97) ${g.hud.y + 34}px, rgba(9,11,29,0) 100%)`, opacity: 1 - mapFade }} />
      <DayIndicator t={t} g={g} s={f === 'v' ? 1.15 : 1} />
      <CampaignEndCard t={t} f={f} />
    </AbsoluteFill>
  )
}
