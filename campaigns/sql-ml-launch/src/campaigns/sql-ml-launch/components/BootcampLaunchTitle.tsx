import React from 'react'
import { C, campaign, timeline } from '../config'
import { font } from '../../../shared/brand/tokens'
import { pick, type Format } from '../../../shared/format/format'
import { brandEase, clamp, inOut, lerp } from '../../../shared/motion/motion'
import { Logo } from '../../../shared/brand/marks'

type Box = { x: number; y: number; s: number }
type Lay = { logo: Box & { w: number }; eye: Box; main: Box; sub: Box }
/** reveal layout (scene 05) and end-card layout (scene 06): the same title travels from one to the other */
export const TITLE: Record<Format, { reveal: Lay; end: Lay }> = {
  v: { reveal: { logo: { x: 540, y: 690, s: 1, w: 270 }, eye: { x: 540, y: 845, s: 40 }, main: { x: 540, y: 975, s: 158 }, sub: { x: 540, y: 1110, s: 46 } },
       end: { logo: { x: 540, y: 225, s: 1, w: 220 }, eye: { x: 540, y: 368, s: 32 }, main: { x: 540, y: 470, s: 112 }, sub: { x: 540, y: 572, s: 38 } } },
  h: { reveal: { logo: { x: 960, y: 300, s: 1, w: 250 }, eye: { x: 960, y: 430, s: 38 }, main: { x: 960, y: 548, s: 150 }, sub: { x: 960, y: 672, s: 42 } },
       end: { logo: { x: 1390, y: 200, s: 1, w: 210 }, eye: { x: 1390, y: 318, s: 30 }, main: { x: 1390, y: 412, s: 104 }, sub: { x: 1390, y: 508, s: 33 } } },
  s: { reveal: { logo: { x: 540, y: 300, s: 1, w: 220 }, eye: { x: 540, y: 420, s: 34 }, main: { x: 540, y: 528, s: 122 }, sub: { x: 540, y: 636, s: 36 } },
       end: { logo: { x: 540, y: 92, s: 1, w: 160 }, eye: { x: 540, y: 178, s: 25 }, main: { x: 540, y: 246, s: 76 }, sub: { x: 540, y: 310, s: 27 } } },
}
const up = (t: number, a: number, d = 0.6) => brandEase(clamp((t - a) / d))
/** scene 05: «إترا تقدّم» → «معسكر جديد» → the official name, then it settles into the end card */
export const BootcampLaunchTitle: React.FC<{ t: number; f: Format }> = ({ t, f }) => {
  const S = timeline.s5, E = timeline.s6, L = TITLE[f], nm = campaign.bootcamp.nameLines
  if (t < S.presents - 0.1) return null
  const m = inOut(clamp((t - E.card) / 1.0))
  const at = (k: 'eye' | 'main' | 'sub') => ({ x: lerp(L.reveal[k].x, L.end[k].x, m), y: lerp(L.reveal[k].y, L.end[k].y, m), sc: lerp(1, L.end[k].s / L.reveal[k].s, m) })
  const pre = up(t, S.presents) * (1 - inOut(clamp((t - S.title + 0.15) / 0.4)))
  const nw = up(t, S.new) * (1 - inOut(clamp((t - S.title + 0.15) / 0.4)))
  const center = pick(f, { x: 540, y: 960 }, { x: 960, y: 540 }, { x: 540, y: 540 })
  const line = (k: 'eye' | 'main' | 'sub', a: number, node: React.ReactNode, extra: React.CSSProperties = {}) => {
    const p = at(k); if (a <= 0) return null
    return (
      <div dir="rtl" style={{ position: 'absolute', left: p.x, top: p.y, transform: `translate(-50%, -50%) scale(${p.sc})`, whiteSpace: 'nowrap', fontFamily: font.ui, fontSize: L.reveal[k].s, lineHeight: 1.1, ...extra }}>
        <div style={{ clipPath: `inset(-20% 0 ${(1 - a) * 100}% 0)`, transform: `translateY(${(1 - a) * 30}%)` }}>{node}</div>
      </div>
    )
  }
  const sweep = clamp((t - S.sweep) / 1.0)
  const mainA = up(t, S.title, 0.8)
  const logoP = { x: lerp(L.reveal.logo.x, L.end.logo.x, m), y: lerp(L.reveal.logo.y, L.end.logo.y, m), w: lerp(L.reveal.logo.w, L.end.logo.w, m) }
  return (
    <>
      {pre > 0 && <div dir="rtl" style={{ position: 'absolute', left: center.x, top: center.y - pick(f, 40, 30, 30), transform: `translate(-50%, -50%) translateY(${(1 - pre) * 20}px)`, opacity: pre,
        fontFamily: font.ui, fontWeight: 700, fontSize: pick(f, 64, 60, 52), color: C.paper, whiteSpace: 'nowrap' }}>{campaign.copy.s5.presents}</div>}
      {nw > 0 && <div dir="rtl" style={{ position: 'absolute', left: center.x, top: center.y + pick(f, 60, 56, 50), transform: `translate(-50%, -50%) scale(${0.92 + 0.08 * nw})`, opacity: nw,
        fontFamily: font.ui, fontWeight: 700, fontSize: pick(f, 38, 32, 30), color: C.greenSoft, padding: '10px 28px', borderRadius: 999, border: `1px solid ${C.greenSoft}`, background: 'rgba(22,163,74,.10)', whiteSpace: 'nowrap' }}>{campaign.copy.s5.new}</div>}
      <Logo width={logoP.w} x={logoP.x} y={logoP.y} reveal={clamp((t - S.logo) / 0.9)} white />
      {line('eye', up(t, S.title - 0.05), nm.eyebrow, { fontWeight: 700, color: C.lavender })}
      {line('main', mainA, nm.main, { fontWeight: 900, color: 'transparent', backgroundImage: `linear-gradient(100deg, ${C.lavender} 0%, #FFFFFF ${sweep * 140 - 45}%, #FFFFFF ${sweep * 140 - 20}%, ${C.lavender} ${sweep * 140 + 10}%, #FFFFFF 160%)`,
        WebkitBackgroundClip: 'text', backgroundClip: 'text', padding: '0.06em 0.04em 0.12em' })}
      {line('sub', up(t, S.sub + 0.1), nm.sub, { fontWeight: 700, color: C.paper })}
    </>
  )
}
