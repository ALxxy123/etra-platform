import React from 'react'
import { AbsoluteFill } from 'remotion'
import { Format, FormatContext, pick } from '../../shared/format/format'
import { FontGate } from '../../shared/typography/fonts'
import { font } from '../../shared/brand/tokens'
import { Logo } from '../../shared/brand/marks'
import { C, campaign, timeline } from './config'
import { GEO } from './config/layout'
import { cameraAt } from './animations/camera'
import { DatabaseWorld } from './components/DatabaseWorld'

/** cover: the model moment of the film behind the official name */
const CoverArt: React.FC<{ f: Format }> = ({ f }) => {
  const g = GEO[f], nm = campaign.bootcamp.nameLines, t = timeline.s4.eval + 0.9
  const cam = { ...cameraAt(t, g), dist: cameraAt(t, g).dist * pick(f, 1.25, 1.32, 1.2) }
  const L = pick(f, { logo: [540, 250, 230], eye: [540, 1240, 42], main: [540, 1370, 150], sub: [540, 1535, 44], date: [540, 1650, 36] },
    { logo: [1500, 250, 210], eye: [1500, 420, 36], main: [1500, 535, 128], sub: [1500, 650, 34], date: [1500, 760, 30] },
    { logo: [540, 120, 170], eye: [540, 700, 32], main: [540, 800, 104], sub: [540, 918, 31], date: [540, 990, 26] })
  const T = (p: number[], node: React.ReactNode, st: React.CSSProperties) => <div dir="rtl" style={{ position: 'absolute', left: p[0], top: p[1], transform: 'translate(-50%, -50%)', whiteSpace: 'nowrap', fontFamily: font.ui, fontSize: p[2], lineHeight: 1.1, ...st }}>{node}</div>
  return (
    <AbsoluteFill style={{ background: C.navy }}>
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse 75% 55% at 50% 40%, rgba(82,52,183,.32) 0%, rgba(82,52,183,.07) 50%, rgba(8,10,28,0) 76%)' }} />
      <AbsoluteFill style={{ transform: pick(f, 'translateY(-120px)', 'translateX(-250px) translateY(40px)', 'translateY(-90px)') }}><DatabaseWorld t={t} g={g} cam={cam} /></AbsoluteFill>
      <AbsoluteFill style={{ background: pick(f, 'linear-gradient(180deg, rgba(8,10,28,0) 45%, rgba(8,10,28,.92) 64%)', 'linear-gradient(270deg, rgba(8,10,28,.95) 30%, rgba(8,10,28,0) 58%)', 'linear-gradient(180deg, rgba(8,10,28,0) 42%, rgba(8,10,28,.94) 62%)') }} />
      <Logo width={L.logo[2]} x={L.logo[0]} y={L.logo[1]} white />
      {T(L.eye, nm.eyebrow, { fontWeight: 700, color: C.lavender })}
      {T(L.main, nm.main, { fontWeight: 900, color: '#fff' })}
      {T(L.sub, nm.sub, { fontWeight: 700, color: C.paper })}
      {T(L.date, `${campaign.copy.startEyebrow} ${campaign.bootcamp.startLabel} · ${campaign.copy.summary.join(' · ')}`, { fontWeight: 500, color: C.greenSoft })}
    </AbsoluteFill>
  )
}
export const Cover: React.FC<{ format: Format }> = ({ format }) => (
  <FormatContext.Provider value={format}><FontGate><CoverArt f={format} /></FontGate></FormatContext.Provider>
)
