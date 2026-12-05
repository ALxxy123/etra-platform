import React from 'react'
import { AbsoluteFill } from 'remotion'
import statesH from '../../public/ui/h/states.json'
import statesV from '../../public/ui/v/states.json'
import { campaign } from '../config/campaign'
import timeline from '../config/timeline.json'
import { color, font, radius } from '../brand/tokens'
import { brandEase, clamp, inOut, keyed, lerp, ramp, win } from '../animations/motion'
import { KineticText, NightBackground, pick, useFormat, useT } from '../components/core'
import { BrowserWindow, LabScreen, labState, STATES, STEP_TIMES } from '../components/LabScreen'
import { BREAK, EDGES, useHookGeometry } from './Hook'

const termH = (statesH as any).states.find((s: any) => s.name === 'ws0').terminal

export const Lab: React.FC = () => {
  const t = useT(); const f = useFormat(); const g = useHookGeometry()
  const [s0, s1] = timeline.scenes.lab
  if (t < s0 - 0.4 || t > s1 + 0.5) return null
  const set = f === 'v' ? 'v' : 'h'
  // window geometry per format (recomposed, not cropped)
  const geo = pick(f,
    { x: 60, y: 300, w: 960, h: 1340, chrome: 58 },
    { x: 70, y: 150, w: 1160, h: 780, chrome: 48 },
    { x: 40, y: 190, w: 1000, h: 740, chrome: 46 })
  // the window grows out of the broken link of the hook
  const a = g.pos(EDGES[BREAK][0]), b = g.pos(EDGES[BREAK][1]), bx = (a[0] + b[0]) / 2, by = (a[1] + b[1]) / 2
  const open = brandEase(clamp((t - (s0 - 0.32)) / 0.8))
  const leave = inOut(clamp((t - (s1 - 0.35)) / 0.5))
  const cx = geo.x + geo.w / 2, cy = geo.y + geo.h / 2
  const sc = lerp(0.08, 1, open) * lerp(1, 0.86, leave)
  const tx = lerp(bx - cx, 0, open), ty = lerp(by - cy, 0, open) + lerp(0, -40, leave)
  // inner camera: focus the console while commands run, pull back for the topology at the end
  const viewW = set === 'h' ? 1440 : 430
  const contentW = geo.w
  const S0 = STEP_TIMES[0]
  let zoom = 1, panX = 0, panY = 0, scroll = 0
  if (set === 'h') {
    const z = f === 's' ? 1.62 : 1.32
    zoom = keyed([[s0, 1], [S0.t0 - 0.35, 1], [S0.t0 + 0.1, z], [timeline.lab.ping - 0.2, z], [timeline.lab.ping + 0.25, f === 's' ? 1.05 : 1], [s1, f === 's' ? 1.05 : 1]], t)
    const k = contentW / viewW
    // console centre (capture px) → keep it in the middle of the window
    const fx = termH.x + termH.w / 2, fy = termH.y - (statesH as any).states.find((s: any) => s.name === 'ws0').scroll.y + termH.h / 2 + 40
    const zf = clamp((zoom - 1) / (z - 1))
    panX = lerp(0, contentW / 2 - fx * k * zoom, zf) + lerp(0, 0, 0)
    panY = lerp(0, (geo.h - geo.chrome) / 2 - fy * k * zoom, zf)
    if (zf <= 0) { panX = (contentW - viewW * k) / 2; panY = 0 }
  } else {
    // phone layout: the console is at the top of the page; the topology map is further down
    // keep the real input (where the command is typed) just above the window's bottom edge
    const visH = (geo.h - geo.chrome) / (contentW / viewW)
    const target = (name: string) => { const st = STATES.v[name]; const r = name === 'graded' && st.status ? st.status : st.input; return r ? Math.max(0, r.y + r.h + 26 - visH) : 0 }
    const now = labState(t).name
    scroll = keyed([[s0, 0], [S0.t0 - 0.45, 0], [S0.t0 - 0.05, target('type0')]], t)
    if (t >= S0.t0 - 0.05) scroll = target(now === 'ws0' ? 'type0' : now)
  }
  const capA = (a1: number, b1: number) => win(t, a1, b1, 0.35, 0.3)
  return (
    <AbsoluteFill>
      <NightBackground glow={1} cy={pick(f, 50, 50, 55)} />
      <AbsoluteFill style={{ opacity: 1 - leave * 0.9 }}>
        <BrowserWindow x={geo.x} y={geo.y} w={geo.w} h={geo.h} url={campaign.lab.url} chrome={geo.chrome}
          style={{ transform: `translate(${tx}px, ${ty}px) scale(${sc})`, transformOrigin: 'center', opacity: clamp(open * 2.5), filter: leave > 0 ? `blur(${leave * 8}px)` : undefined }}>
          <div style={{ position: 'absolute', left: 0, top: 0, width: contentW, height: geo.h - geo.chrome, transform: `translate(${panX}px, ${panY}px) scale(${zoom})`, transformOrigin: '0 0' }}>
            <LabScreen t={t} set={set} scroll={scroll} width={contentW} />
          </div>
        </BrowserWindow>
      </AbsoluteFill>
      {/* copy */}
      {f === 'h' ? (
        <>
          <KineticText text={'مختبرات إترا\n{التفاعلية}'} t={t} at={[7.0, 7.15, 7.6]} out={s1 - 0.35} size={84} weight={900} x={1580} y={380} width={620} align="right" />
          <Chip t={t} at={9.3} out={s1 - 0.35} x={1840} y={560} align="right" />
          <KineticText text={campaign.lab.line} t={t} at={[9.95, 10.75, 10.9]} out={s1 - 0.35} size={56} weight={700} x={1580} y={680} width={620} align="right" />
        </>
      ) : (
        <>
          <KineticText text={campaign.lab.title} t={t} at={[7.0, 7.15, 7.6]} out={9.85} size={pick(f, 76, 0, 64)} weight={900} x={540} y={pick(f, 170, 0, 105)} />
          <Chip t={t} at={9.3} out={s1 - 0.35} x={540} y={pick(f, 1735, 0, 975)} align="center" />
          <KineticText text={campaign.lab.line} t={t} at={[9.95, 10.75, 10.9]} out={s1 - 0.35} size={pick(f, 76, 0, 64)} weight={900} x={540} y={pick(f, 170, 0, 105)} />
        </>
      )}
    </AbsoluteFill>
  )
}

const Chip: React.FC<{ t: number; at: number; out: number; x: number; y: number; align: 'right' | 'center' }> = ({ t, at, out, x, y, align }) => {
  const f = useFormat(); const p = brandEase(clamp((t - at) / 0.55)), q = inOut(clamp((t - out) / 0.4))
  if (p <= 0 || q >= 1) return null
  return (
    <div style={{ position: 'absolute', left: x, top: y, whiteSpace: 'nowrap', width: 'max-content', transform: `translate(${align === 'right' ? '-100%' : '-50%'}, -50%) scale(${0.9 + 0.1 * p})`, transformOrigin: align === 'right' ? 'right center' : 'center', opacity: p * (1 - q),
      display: 'flex', alignItems: 'center', gap: 14, padding: pick(f, '16px 30px', '14px 26px', '12px 24px'), borderRadius: radius.pill, background: 'rgba(22,19,31,.78)', border: `1px solid rgba(197,155,239,.38)`, direction: 'ltr' }}>
      <span style={{ width: 10, height: 10, borderRadius: 5, background: color.ok, boxShadow: `0 0 14px ${color.ok}` }} />
      <span style={{ fontFamily: font.code, fontWeight: 700, fontSize: pick(f, 34, 30, 28), color: color.white, letterSpacing: '0.04em' }}>{campaign.lab.chip}</span>
      <span style={{ fontFamily: font.ui, fontWeight: 500, fontSize: pick(f, 28, 24, 24), color: color.lavender, direction: 'rtl' }}>أنظمة Cisco الفعلية</span>
    </div>
  )
}
