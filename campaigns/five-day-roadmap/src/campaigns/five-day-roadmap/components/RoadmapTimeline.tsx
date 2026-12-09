import React from 'react'
import { C, timeline } from '../config'
import { Geo } from '../config/layout'
import { TimelineNode } from './TimelineNode'
import { brandEase, clamp, keyed, lerp } from '../../../shared/motion/motion'

const NODES = timeline.nodes
const H = timeline.hook

/** y of the spine's revealed end (line reveal at the hook, then the five-day pulse lays out the road ahead) */
export const revealY = (t: number, g: Geo) => keyed([[0, g.hook.y - g.H * 0.62], [H.line[1], g.hook.y + g.hook.five * 0.95], [H.days[0], g.hook.y + g.hook.five * 0.95], [H.days[0] + 1.1, g.spine[1]]], t, brandEase)

/** head of the green progress path: it runs to each node as the station becomes active */
export const progressY = (t: number, g: Geo) => {
  const ys = g.st.map(s => s.title.y)
  const k: [number, number][] = [[H.leave - 0.05, g.hook.y + g.hook.five * 0.95]]
  NODES.forEach((n, i) => { k.push([n.active - 0.55, i === 0 ? g.hook.y + g.hook.five * 0.95 : ys[i - 1]]); k.push([n.active + 0.05, ys[i]]) })
  // after day 5 completes, the path runs on to the end of the road
  k.push([NODES[4].done, ys[4]]); k.push([NODES[4].done + 0.7, ys[4] + (g.spine[1] - ys[4]) * 0.82])
  k.sort((a, b) => a[0] - b[0])
  return keyed(k, t)
}

/**
 * ETRARoadmapTimeline — the spine of the world: the road (neutral), the progress path (green), the light pulse
 * travelling ahead of the camera, and the five station nodes (Upcoming / Active / Completed).
 * World-space SVG; scale `k` keeps strokes optically constant through the pull-back.
 */
export const RoadmapTimeline: React.FC<{ t: number; g: Geo; fps: number; zoom: number }> = ({ t, g, fps, zoom }) => {
  const k = 1 / Math.max(0.35, zoom)            // thicker in world units when zoomed out, so the road stays readable on the map
  const top = g.spine[0], rev = revealY(t, g), prog = progressY(t, g)
  const progTop = g.hook.y + g.hook.five * 0.95
  const showProg = t > H.leave - 0.05
  // light pulse: one sweep at «خمسة» (lays out the five days), then one per camera move, ahead of the progress head
  const sweeps: [number, number, number][] = [[H.days[0], g.hook.y, g.spine[1]]]
  NODES.forEach((n, i) => sweeps.push([n.active - 0.6, i === 0 ? progTop : g.st[i - 1].title.y, g.st[i].title.y + 60]))
  const pulses = sweeps.map(([t0, y0, y1], i) => {
    const d = i === 0 ? 1.1 : 0.75, p = clamp((t - t0) / d)
    if (p <= 0 || p >= 1) return null
    const y = lerp(y0, y1, brandEase(p)), len = 260 * k
    return <rect key={i} x={g.SX - 2.5 * k} y={y - len} width={5 * k} height={len} rx={2.5 * k} fill="url(#pulse)" opacity={Math.sin(Math.PI * p)} />
  })
  return (
    <svg style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }} width={1} height={1}>
      <defs>
        <linearGradient id="pulse" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity={0} />
          <stop offset="0.85" stopColor={C.lavender} stopOpacity={0.9} />
          <stop offset="1" stopColor="#fff" stopOpacity={1} />
        </linearGradient>
        <linearGradient id="prog" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={C.progress} stopOpacity={0.15} />
          <stop offset="0.12" stopColor={C.progress} stopOpacity={1} />
          <stop offset="1" stopColor={C.progressSoft} stopOpacity={1} />
        </linearGradient>
      </defs>
      {/* the road: fine ticks every 40 px (survey-line feel), revealed top→bottom */}
      <line x1={g.SX} y1={top} x2={g.SX} y2={rev} stroke="rgba(197,155,239,.28)" strokeWidth={1.5 * k} />
      <line x1={g.SX} y1={top} x2={g.SX} y2={rev} stroke="rgba(197,155,239,.22)" strokeWidth={8 * k} strokeDasharray={`${1.2 * k} ${40 - 1.2 * k}`} />
      {/* the progress path */}
      {showProg && prog > progTop + 1 && <line x1={g.SX} y1={progTop} x2={g.SX} y2={prog} stroke="url(#prog)" strokeWidth={3.2 * k} strokeLinecap="round" />}
      {showProg && prog > progTop + 1 && <circle cx={g.SX} cy={prog} r={4.5 * k} fill={C.progressSoft} opacity={0.9} />}
      {pulses}
      {g.st.map((s, i) => (s.title.y < rev + 30
        ? <TimelineNode key={i} t={t} x={g.SX} y={s.title.y} n={NODES[i]} label={`0${i + 1}`} fps={fps} s={Math.min(2.6, k)} />
        : null))}
    </svg>
  )
}
