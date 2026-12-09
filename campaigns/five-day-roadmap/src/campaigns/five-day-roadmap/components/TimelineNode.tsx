import React from 'react'
import { C } from '../config'
import { font } from '../../../shared/brand/tokens'
import { brandEase, clamp, springAt } from '../../../shared/motion/motion'

export type NodeState = 'upcoming' | 'active' | 'completed'
/** state of station i at time t (from timeline.nodes) */
export const nodeState = (t: number, n: { active: number; done: number }): NodeState => (t >= n.done ? 'completed' : t >= n.active ? 'active' : 'upcoming')

/**
 * ETRARoadmapTimeline node — three states:
 *  Upcoming: hollow ring, muted.  Active: brand violet core, halo + a slow pulse ring.  Completed: progress green + check.
 * Drawn in world space (SVG units = world px), centred on (x, y).
 */
export const TimelineNode: React.FC<{ t: number; x: number; y: number; n: { active: number; done: number }; label: string; fps: number; s?: number }> = ({ t, x, y, n, label, fps, s = 1 }) => {
  const st = nodeState(t, n)
  const pa = springAt(t, n.active, fps, { damping: 12, stiffness: 170 })         // activation pop
  const pd = springAt(t, n.done, fps, { damping: 13, stiffness: 190 })           // completion pop
  const r = 12 * s
  // pulse ring while active (period 1.1 s, deterministic)
  const ph = st === 'active' ? ((t - n.active) % 1.1) / 1.1 : 0
  const check = brandEase(clamp((t - n.done - 0.05) / 0.28))
  const coreR = st === 'upcoming' ? 0 : r * (st === 'active' ? 0.55 + 0.45 * pa : 1)
  const fill = st === 'completed' ? C.progress : C.violet
  return (
    <g transform={`translate(${x} ${y})`}>
      {st === 'active' && <circle r={r * (1.3 + 1.5 * ph)} fill="none" stroke={C.lavender} strokeWidth={1.5 * s} opacity={0.55 * (1 - ph)} />}
      {st !== 'upcoming' && <circle r={r * (1.0 + 0.9 * (st === 'active' ? pa : 1 - 0.25 * pd))} fill={st === 'completed' ? C.progress : C.violet} opacity={st === 'completed' ? 0.16 : 0.22} />}
      <circle r={r} fill={C.navy} stroke={st === 'upcoming' ? 'rgba(197,155,239,.42)' : st === 'completed' ? C.progress : C.lavender} strokeWidth={2 * s} />
      {coreR > 0 && <circle r={coreR * (st === 'completed' ? 0.85 + 0.15 * pd : 1)} fill={fill} />}
      {st === 'active' && <circle r={r * 0.28} fill="#fff" opacity={pa} />}
      {st === 'completed' && <path d={`M${-r * 0.42} ${0} L${-r * 0.1} ${r * 0.32} L${r * 0.46} ${-r * 0.34}`} fill="none" stroke="#fff" strokeWidth={2.4 * s} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - check} />}
      <text x={r + 16 * s} y={6 * s} fontFamily={font.code} fontWeight={500} fontSize={17 * s} letterSpacing="0.08em"
        fill={st === 'upcoming' ? 'rgba(197,155,239,.45)' : st === 'completed' ? C.progressSoft : C.lavender}>{label}</text>
    </g>
  )
}
