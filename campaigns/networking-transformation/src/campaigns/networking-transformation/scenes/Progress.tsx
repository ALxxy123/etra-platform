import React from 'react'
import { AbsoluteFill } from 'remotion'
import { campaign, timeline } from '../config'
import { color, font } from '../../../shared/brand/tokens'
import { brandEase, clamp, inOut, keyed, lerp, ramp } from '../../../shared/motion/motion'
import { Format, pick, SIZE, useFormat, useT } from '../../../shared/format/format'
import { Label, SwissText } from '../../../shared/typography/SwissText'
import { D, Network } from '../components/Topology'
import { ProgressIndicator } from '../components/ProgressIndicator'

/**
 * SCENE 03 — FIVE DAYS OF PROGRESS (≈11–16.5s). One network grows in five learning stages (the curriculum's own five
 * units), while the camera pulls back from a single switch to the complete Three-Tier enterprise network.
 */
const P = timeline.progress
export const stageAt = (n: number) => P.stages[n - 1]

/** where the network sits in each format, and the camera at time t (unit-space centre, zoom, screen anchor) */
export function camera(f: Format, t: number) {
  const area = pick(f, { x: 540, y: 935, s: 0.98 }, { x: 620, y: 500, s: 0.8 }, { x: 540, y: 640, s: 0.78 })
  const first = pick(f, { x: 540, y: 1000 }, { x: 620, y: 610 }, { x: 540, y: 700 })   // where the lab window lands
  const st = P.stages, [pb0, pb1] = P.pullback
  const ease = inOut
  const cx = keyed([[st[0] - 0.9, D.ASW1.x], [st[0], D.ASW1.x], [st[0] + 0.45, 245], [st[1] + 0.45, 500], [st[2] + 0.45, 500]], t, ease)
  const cy = keyed([[st[0] - 0.9, D.ASW1.y], [st[0], D.ASW1.y], [st[0] + 0.45, 470], [st[1] + 0.45, 420], [st[2] + 0.45, 330], [pb0, 320], [pb1, 330]], t, ease)
  const zoom = keyed([[st[0] - 0.9, 2.6], [st[0], 2.4], [st[0] + 0.45, 1.7], [st[1] + 0.45, 1.22], [st[2] + 0.45, 1.04], [st[3] + 0.45, 1.0], [pb0, 1.0], [pb1, 0.9]], t, ease)
  const anc = clamp((t - st[0]) / 0.45)
  const ax = lerp(first.x, area.x, inOut(anc)), ay = lerp(first.y, area.y, inOut(anc))
  const scale = area.s * zoom
  return { cx, cy, scale, ax, ay, toScreen: (x: number, y: number) => [ax + (x - cx) * scale, ay + (y - cy) * scale] as [number, number] }
}

export const Progress: React.FC = () => {
  const t = useT(); const f = useFormat(); const { w: W, h: H } = SIZE[f]
  const [s0, s1] = timeline.scenes.progress
  if (t < s0 || t > s1 + 0.05) return null
  const cam = camera(f, t)
  const collapse = clamp((t - (timeline.next.wipe[0] - 0.25)) / 0.6)
  const cur = [1, 2, 3, 4, 5].filter(n => t >= stageAt(n)).pop() ?? 0
  const stages = campaign.copy.stages
  // space opens up: the light widens with every stage
  const open = ramp(t, s0, 5.2)
  const R = pick(f, 1000, 1820, 1010), L = pick(f, 80, 100, 70)     // RTL editorial margins
  const big = 1 - inOut(clamp((t - P.compact) / 0.45))
  const head = clamp((t - P.headline[0]) / 0.3)
  return (
    <AbsoluteFill style={{ background: color.night }}>
      <AbsoluteFill style={{ background: `radial-gradient(ellipse ${lerp(50, 95, open)}% ${lerp(40, 75, open)}% at ${cam.ax / W * 100}% ${cam.ay / H * 100}%, rgba(82,52,183,${lerp(0.22, 0.42, open)}) 0%, rgba(82,52,183,0.08) 55%, rgba(11,9,18,0) 85%)` }} />
      {/* Swiss grid: thin measured lines that appear as the space widens */}
      <svg width={W} height={H} style={{ position: 'absolute', inset: 0 }}>
        {Array.from({ length: 13 }, (_, i) => { const x = (i / 12) * W; const a = clamp((t - s0 - 0.2 - i * 0.03) / 0.6) * 0.07 * (1 - collapse); return <line key={`v${i}`} x1={x} y1={0} x2={x} y2={H} stroke={color.lavender} strokeOpacity={a} strokeWidth={1} /> })}
        {Array.from({ length: 9 }, (_, i) => { const y = (i / 8) * H; const a = clamp((t - s0 - 0.3 - i * 0.03) / 0.6) * 0.05 * (1 - collapse); return <line key={`h${i}`} x1={0} y1={y} x2={W} y2={y} stroke={color.lavender} strokeOpacity={a} strokeWidth={1} /> })}
        {/* the three tiers, named once the whole network stands (stage 5) */}
        {campaign.copy.layers.map((name, i) => {
          const y = cam.toScreen(0, [40, 215, 395, 590][i])[1]
          const a = clamp((t - stageAt(5) - 0.1 - i * 0.1) / 0.4) * (1 - collapse)
          // END DEVICES sits above the BPDU-guard marks, clear of the PCs
          const kg = pick(f, 1.9, 1.35, 1.45) / Math.pow(cam.scale, 0.55)
          const ty = i === 3 ? cam.toScreen(0, 590 - 46 * kg)[1] - 8 : y - pick(f, 30, 26, 26)
          return a > 0 && (
            <g key={name} opacity={a}>
              <line x1={L - 20} x2={lerp(L - 20, W - L + 20, brandEase(a))} y1={y} y2={y} stroke={color.lavender} strokeOpacity={0.16} strokeWidth={1} strokeDasharray="3 7" />
              <text x={L - 20} y={ty} fontFamily={font.code} fontSize={pick(f, 19, 16, 16)} fontWeight={600} letterSpacing="0.18em" fill={color.lavender} fillOpacity={0.8}>{name}</text>
            </g>
          )
        })}
        <g transform={`translate(${cam.ax} ${cam.ay}) scale(${cam.scale}) translate(${-cam.cx} ${-cam.cy})`}>
          <Network t={t} stageAt={stageAt} collapse={collapse} labels={1} scale={cam.scale} px={pick(f, 1.9, 1.35, 1.45)} showIPs />
        </g>
      </svg>
      {/* 5 أيام · 15 ساعة: large first, then compact as the header of the scene */}
      {(() => {
        const a = ramp(t, P.days, 0.6), b = ramp(t, P.hours, 0.6)
        const out = 1 - clamp((t - P.headline[0] + 0.25) / 0.3)
        const bigX = pick(f, 540, R, 540), bigY = pick(f, 360, 330, 250)
        const smallX = R, smallY = pick(f, 215, 110, 80)
        const x = lerp(smallX, bigX, big), y = lerp(smallY, bigY, big)
        const sz = lerp(pick(f, 44, 40, 38), pick(f, 220, 200, 170), big)
        const anchor = big > 0.5 && f !== 'h' ? 'center' : 'right'
        return a > 0 && (
          <div dir="rtl" style={{ position: 'absolute', left: x, top: y, transform: `translate(${anchor === 'center' ? '-50%' : '-100%'}, -50%)`, display: 'flex', alignItems: 'baseline', gap: sz * 0.22, opacity: out,
            fontFamily: font.ui, color: color.white, whiteSpace: 'nowrap', flexDirection: big > 0.5 ? 'column' : 'row', ...(big > 0.5 ? { alignItems: anchor === 'center' ? 'center' : 'flex-end', gap: 0 } : {}) }}>
            <div style={{ fontSize: sz, fontWeight: 900, lineHeight: 1, opacity: a, transform: `translateY(${(1 - a) * 30}px)` }}>
              <span style={{ fontFamily: font.ui }}>{campaign.bootcamp.days}</span> <span style={{ fontSize: sz * (big > 0.5 ? 0.42 : 1), fontWeight: 700 }}>{campaign.copy.daysLabel}</span>
            </div>
            <div style={{ fontSize: big > 0.5 ? sz * 0.27 : sz, fontWeight: 500, color: color.lavender, opacity: b, transform: `translateY(${(1 - b) * 20}px)`, marginTop: big > 0.5 ? sz * 0.12 : 0 }}>
              {big > 0.5 ? '' : '· '}{campaign.bootcamp.hours} {campaign.copy.hoursLabel}
            </div>
          </div>
        )
      })()}
      {/* the current stage, Swiss-style: number + name + topic */}
      {stages.map((s, i) => {
        const a = stageAt(i + 1), b = i < 4 ? stageAt(i + 2) : P.headline[0] - 0.25
        const on = clamp((t - a) / 0.3) * (1 - clamp((t - b + 0.12) / 0.2))
        if (on <= 0) return null
        const y0 = pick(f, 300, 240, 175)
        return (
          <React.Fragment key={s.no}>
            <Label text={`${s.no} — ${s.name.toUpperCase()}`} x={R} y={y0} a={on} anchor="right" size={pick(f, 24, 20, 20)} spacing={0.16} />
            <div style={{ position: 'absolute', left: R, top: y0 + pick(f, 66, 58, 52), transform: `translate(-100%, -50%) translateX(${(1 - brandEase(clamp((t - a) / 0.5))) * 40}px)`, opacity: on,
              fontFamily: font.ui, fontWeight: 700, fontSize: pick(f, 60, 54, 46), color: color.white, whiteSpace: 'nowrap', direction: 'ltr' }}>{s.topic}</div>
          </React.Fragment>
        )
      })}
      {/* from one command… to a whole network */}
      <SwissText lines={campaign.copy.headline} t={t} at={P.headline} out={timeline.next.wipe[0] - 0.15} x={pick(f, 540, R, 540)} y={pick(f, 330, 260, 200)} anchor={f === 'h' ? 'right' : 'center'} size={pick(f, 92, 76, 74)} weight={900} lineHeight={1.12} />
      <ProgressIndicator t={t} stageAt={stageAt} done={P.pullback[0] + 0.5} out={timeline.next.wipe[0]}
        x={pick(f, 80, 140, 70)} y={pick(f, 1400, 925, 1000)} w={pick(f, 860, 1640, 940)} labels={stages.map(s => s.no)} current={cur} />
    </AbsoluteFill>
  )
}
