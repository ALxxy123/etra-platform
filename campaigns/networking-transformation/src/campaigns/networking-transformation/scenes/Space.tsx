import React from 'react'
import { AbsoluteFill } from 'remotion'
import { campaign, timeline } from '../config'
import { color, font, radius } from '../../../shared/brand/tokens'
import { brandEase, clamp, inOut, keyed, lerp, ramp } from '../../../shared/motion/motion'
import { pick, SIZE, useFormat, useT } from '../../../shared/format/format'
import { SwissText } from '../../../shared/typography/SwissText'
import { BrowserChrome, LabUI, UI, VIEW, labState } from '../components/LabUI'
import { cursorPoint, promptSize } from './FirstStep'
import { camera } from './Progress'
import { D } from '../components/Topology'

/**
 * SCENE 02 — YOUR SPACE TO LEARN (≈5–11s). The cursor's light path traces a browser frame; inside it the real ETRA
 * lab opens: the pointer presses «ابدأ اللاب», the lab boots its Cisco IOL devices, and two real commands run.
 * The camera pulls back into a wider, warmer space (perspective). At the end the window folds into the first node
 * of the network (shape morph → scene 3).
 */
const S = timeline.space
export const Space: React.FC = () => {
  const t = useT(); const f = useFormat(); const { w: W, h: H } = SIZE[f]
  const [s0, s1] = timeline.scenes.space
  if (t < timeline.first.stretch || t > s1 + 0.02) return null
  const set = f === 'v' ? 'v' : 'h'
  const geo = pick(f, { x: 70, y: 290, w: 940, h: 1060, chrome: 56 }, { x: 90, y: 130, w: 1100, h: 720, chrome: 46 }, { x: 70, y: 175, w: 940, h: 690, chrome: 46 })
  const cx = geo.x + geo.w / 2, cy = geo.y + geo.h / 2
  // --- light path: cursor block → horizontal line → traced frame
  const c = cursorPoint(f), cw = promptSize(f) * 0.6
  const st = timeline.first.stretch, [tr0, tr1] = S.trace
  const grow = brandEase(clamp((t - st) / (tr0 - st)))
  const lift = inOut(clamp((t - tr0 + 0.12) / 0.28))
  const trace = inOut(clamp((t - tr0 - 0.12) / (tr1 - tr0 - 0.12)))
  const reveal = brandEase(clamp((t - (tr1 - 0.25)) / 0.5))
  // --- camera: frontal & close while traced, then pulls back and turns into space
  const pull = inOut(clamp((t - (tr1 - 0.05)) / 1.9))
  const [m0, m1] = S.morph, morph = inOut(clamp((t - m0) / (m1 - m0)))
  const rotY = lerp(0, pick(f, -6, -9, -7), pull) * (1 - morph), rotX = lerp(0, pick(f, 5, 5, 5), pull) * (1 - morph)
  const S0 = pick(f, 1.03, 1.13, 1.13)               // 9:16 starts closer to final size so the title above stays clear
  const camS = lerp(S0, 1, pull)
  // morph target: ASW1 of the network at the moment scene 3 takes over
  const tgt = camera(f, m1).toScreen(D.ASW1.x, D.ASW1.y)
  const endS = pick(f, 0.075, 0.07, 0.08)
  const sc = camS * lerp(1, endS, morph)
  const tx = lerp(0, tgt[0] - cx, morph), ty = lerp(0, tgt[1] - cy, morph)
  const rad = lerp(22, Math.max(geo.w, geo.h) * 0.62, morph)
  // --- inner camera (what part of the real UI is framed)
  const ls = labState(t), view = VIEW[set]
  const k = geo.w / view.width, visH = (geo.h - geo.chrome) / k
  let zoom = 1, panX = 0, panY = 0, scroll = 0
  if (set === 'h') {
    const term = UI.h.ws0.terminal!, sy = UI.h.ws0.scroll.y
    const z = pick(f, 1, 1.5, 1.72)
    zoom = keyed([[tr1, 1.28], [tr1 + 0.7, 1], [S.ws - 0.05, 1], [S.ws + 0.4, z], [s1, z]], t)
    // focus: the list card while it's the list, then the console
    const card = UI.h.list.start!
    const fxA = card.x + card.w / 2 - 120, fyA = card.y - 120
    const fxB = term.x + term.w / 2, fyB = term.y - sy + term.h / 2 + 30
    const toB = inOut(clamp((t - (S.ws - 0.05)) / 0.45))
    const fx = lerp(fxA, fxB, toB), fy = lerp(fyA, fyB, toB)
    const zf = clamp((zoom - 1) / 0.5)
    panX = lerp((geo.w - view.width * k) / 2, geo.w / 2 - fx * k * zoom, zf)
    panY = lerp(0, (geo.h - geo.chrome) / 2 - fy * k * zoom, zf)
    if (f === 'h' && t >= S.ws - 0.05) { panX = (geo.w - view.width * k) / 2; panY = 0 }
  } else {
    const inputBottom = (n: string) => { const r = UI.v[n].input; return r ? r.y + r.h + 22 - visH : 0 }
    const target = ls.name === 'list' ? 175 : ls.name === 'boot' ? 330 : inputBottom(ls.name === 'ws0' ? 'type0' : ls.name)
    scroll = keyed([[s0, 175], [S.boot, 175], [S.boot + 0.25, 330], [S.ws, 330], [S.ws + 0.3, inputBottom('type0')]], t)
    if (t >= S.ws + 0.3) scroll = target
    zoom = keyed([[tr1, 1.12], [tr1 + 0.7, 1]], t)
  }
  // texts
  const outT = S.out
  const R = pick(f, 1000, 1840, 1010)
  const chipAt = pick(f, { x: geo.x + 40, y: geo.y + 30 }, { x: geo.x + geo.w - 30, y: geo.y + geo.h - 10 }, { x: geo.x + 40, y: geo.y + 20 })
  const pointsY = pick(f, 1410, 0, 922)
  // light colours warm up with discovery
  const warm = ramp(t, tr1, 2.5)
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ background: color.night, opacity: clamp((t - st) / 0.2) }} />
      <AbsoluteFill style={{ opacity: 1 - morph * 0.6, background: `radial-gradient(ellipse ${lerp(40, 75, warm)}% ${lerp(30, 55, warm)}% at ${cx / W * 100}% ${cy / H * 100}%, rgba(82,52,183,${lerp(0.08, 0.34, warm)}) 0%, rgba(82,52,183,0.06) 55%, rgba(11,9,18,0) 80%)` }} />
      {/* the window, in perspective */}
      <AbsoluteFill style={{ perspective: 2400, perspectiveOrigin: `${cx}px ${cy}px` }}>
        <div style={{ position: 'absolute', left: geo.x, top: geo.y, width: geo.w, height: geo.h, transform: `translate(${tx}px, ${ty}px) scale(${sc}) rotateY(${rotY}deg) rotateX(${rotX}deg)`, transformOrigin: 'center', transformStyle: 'preserve-3d' }}>
          {/* glass + UI */}
          <div style={{ position: 'absolute', inset: 0, borderRadius: rad, overflow: 'hidden', background: '#fff', opacity: reveal,
            clipPath: `inset(0 0 ${(1 - reveal) * 100}% 0 round ${rad}px)`, boxShadow: `0 ${lerp(20, 60, pull)}px ${lerp(40, 140, pull)}px rgba(0,0,0,.55), 0 0 0 1px rgba(255,255,255,.08)` }}>
            <BrowserChrome w={geo.w} chrome={geo.chrome} url={campaign.labUrl} />
            <div style={{ position: 'absolute', left: 0, top: geo.chrome, width: geo.w, height: geo.h - geo.chrome, overflow: 'hidden' }}>
              <div style={{ position: 'absolute', left: 0, top: 0, width: geo.w, height: geo.h, transform: `translate(${panX}px, ${panY}px) scale(${zoom})`, transformOrigin: set === 'h' ? '0 0' : '50% 0' }}>
                <LabUI t={t} set={set} scroll={scroll} width={geo.w} />
              </div>
            </div>
            {/* the window folds into a node: the UI gives way to the brand violet */}
            <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(160deg, ${color.logoTop}, ${color.logoBottom})`, opacity: clamp(morph * 1.8) }} />
          </div>
        </div>
      </AbsoluteFill>
      {/* the light path (2D, drawn over the frontal window) */}
      {t < tr1 + 0.5 && (
        <svg width={W} height={H} style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
          <defs><filter id="lp" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="5" /></filter></defs>
          {(() => {
            const fx = geo.x + geo.w / 2 - (geo.w / 2) * S0, fw = geo.w * S0, fy = cy - (geo.h / 2) * S0, fh = geo.h * S0
            const lineY = lerp(c.y, fy, lift), half = lerp(cw / 2, fw / 2, grow)
            const lineX = lerp(c.x, geo.x + geo.w / 2, lift)
            const fade = 1 - clamp((t - tr1 + 0.05) / 0.4)
            const thick = lerp(promptSize(f) * 1.1, 3, clamp((t - st) / 0.18))
            // two halves travel from the top centre down both sides to meet at the bottom centre
            const len = fw + fh
            const pathR = `M ${lineX} ${fy} H ${fx + fw - 18} Q ${fx + fw} ${fy} ${fx + fw} ${fy + 18} V ${fy + fh - 18} Q ${fx + fw} ${fy + fh} ${fx + fw - 18} ${fy + fh} H ${lineX}`
            const pathL = `M ${lineX} ${fy} H ${fx + 18} Q ${fx} ${fy} ${fx} ${fy + 18} V ${fy + fh - 18} Q ${fx} ${fy + fh} ${fx + 18} ${fy + fh} H ${lineX}`
            const d = fw / 2
            return (
              <g opacity={fade}>
                {lift < 1 ? (
                  <rect x={lineX - half} y={lineY - thick / 2} width={half * 2} height={thick} rx={Math.min(thick / 2, 3)} fill={color.lavender} />
                ) : null}
                {lift >= 1 && [pathR, pathL].map((p, i) => (
                  <g key={i}>
                    <path d={p} fill="none" stroke={color.lavender} strokeWidth={8} strokeOpacity={0.35} filter="url(#lp)" strokeDasharray={`${d + (len - d) * trace} ${len * 2}`} />
                    <path d={p} fill="none" stroke={color.lavenderPale} strokeWidth={2.4} strokeDasharray={`${d + (len - d) * trace} ${len * 2}`} />
                  </g>
                ))}
              </g>
            )
          })()}
        </svg>
      )}
      {/* copy */}
      {f === 'h' ? (
        <>
          <SwissText lines={[campaign.copy.labTitle]} t={t} at={S.title} out={outT} x={R} y={260} anchor="right" size={92} weight={900} />
          <Points t={t} x={R} y={420} anchor="right" vertical />
          <SwissText lines={campaign.copy.labLine} t={t} at={S.line} out={outT} x={R} y={740} anchor="right" size={70} weight={900} lineHeight={1.1} />
        </>
      ) : (
        <>
          <SwissText lines={[campaign.copy.labTitle]} t={t} at={S.title} out={S.line[0] - 0.35} outMode="fade" x={540} y={pick(f, 205, 0, 92)} size={pick(f, 86, 0, 70)} weight={900} />
          <SwissText lines={[campaign.copy.labLine.join(' ')]} t={t} at={S.line[0]} out={outT} x={540} y={pick(f, 205, 0, 100)} size={pick(f, 80, 0, 62)} weight={900} />
          <Points t={t} x={540} y={pointsY} anchor="center" />
        </>
      )}
      <Chip t={t} at={S.chip} out={outT} x={chipAt.x} y={chipAt.y} anchor={f === 'h' ? 'right' : 'left'} morph={morph} />
    </AbsoluteFill>
  )
}

/** Cisco IOL badge, pinned to the window's corner */
const Chip: React.FC<{ t: number; at: number; out: number; x: number; y: number; anchor: 'left' | 'right'; morph: number }> = ({ t, at, out, x, y, anchor }) => {
  const f = useFormat(); const p = brandEase(clamp((t - at) / 0.5)), q = inOut(clamp((t - out) / 0.3))
  if (p <= 0 || q >= 1) return null
  return (
    <div style={{ position: 'absolute', left: x, top: y, transform: `translate(${anchor === 'right' ? '-100%' : '0'}, -50%) translateY(${(1 - p) * 16}px)`, opacity: p * (1 - q), whiteSpace: 'nowrap', width: 'max-content',
      display: 'flex', alignItems: 'center', gap: 14, padding: pick(f, '14px 26px', '12px 24px', '11px 22px'), borderRadius: radius.pill, background: color.ink, border: '1px solid rgba(197,155,239,.4)', boxShadow: '0 18px 40px rgba(0,0,0,.45)', direction: 'ltr' }}>
      <span style={{ width: 10, height: 10, borderRadius: 5, background: color.ok }} />
      <span style={{ fontFamily: font.code, fontWeight: 700, fontSize: pick(f, 32, 28, 26), color: color.white, letterSpacing: '0.04em' }}>{'Cisco IOL'}</span>
      <span style={{ fontFamily: font.ui, fontWeight: 500, fontSize: pick(f, 24, 21, 20), color: color.lavender, direction: 'rtl' }}>{'على خوادم مختبرات إترا'}</span>
    </div>
  )
}

/** the three secondary points (verified on the bootcamp page), each with a hairline tick */
const Points: React.FC<{ t: number; x: number; y: number; anchor: 'center' | 'right'; vertical?: boolean }> = ({ t, x, y, anchor, vertical }) => {
  const f = useFormat(); const pts = campaign.copy.labPoints
  const q = inOut(clamp((t - timeline.space.out) / 0.3))
  const size = pick(f, 30, 30, 25)
  return (
    <div dir="rtl" style={{ position: 'absolute', left: x, top: y, transform: `translate(${anchor === 'center' ? '-50%' : '-100%'}, ${vertical ? '0' : '-50%'})`, display: 'flex', flexDirection: vertical ? 'column' : 'row', gap: vertical ? 22 : 30, alignItems: vertical ? 'flex-end' : 'center', whiteSpace: 'nowrap', opacity: 1 - q }}>
      {pts.map((p, i) => {
        const a = brandEase(clamp((t - timeline.space.points[i]) / 0.5))
        return (
          <div key={p} style={{ display: 'flex', alignItems: 'center', gap: 12, opacity: a, transform: `translateY(${(1 - a) * 14}px)`, fontFamily: font.ui, fontWeight: 500, fontSize: size, color: color.lavenderPale }}>
            <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 16 16"><path d="M3 8.5 L6.5 12 L13 4.5" fill="none" stroke={color.lavender} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            {p}
          </div>
        )
      })}
    </div>
  )
}

