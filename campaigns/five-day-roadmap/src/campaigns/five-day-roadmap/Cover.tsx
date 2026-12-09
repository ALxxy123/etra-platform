import React from 'react'
import { AbsoluteFill } from 'remotion'
import { C, campaign, timeline } from './config'
import { Format, FormatContext, pick, SIZE } from '../../shared/format/format'
import { FontGate } from '../../shared/typography/fonts'
import { font } from '../../shared/brand/tokens'
import { Grain, Logo } from '../../shared/brand/marks'
import { NetworkTopology3D } from './components/NetworkTopology3D'
import { VIEW5 } from './scenes/Day05EnterpriseNetwork'

/** cover: «5 أيام» + the promise, the finished three-tier network (the destination), bootcamp name and start date */
const CoverInner: React.FC<{ format: Format }> = ({ format: f }) => {
  const { w: W, h: H } = SIZE[f]
  const cp = campaign.copy, bc = campaign.bootcamp
  const net = pick(f, { x: 70, y: 880, w: 940, h: 700 }, { x: 80, y: 120, w: 900, h: 860 }, { x: 40, y: 330, w: 560, h: 600 })
  const tx = pick(f, { x: 540, a: 'center' }, { x: 1800, a: 'right' }, { x: 1020, a: 'right' })
  const tr = tx.a === 'center' ? 'translate(-50%, -50%)' : 'translate(-100%, -50%)'
  const ta = tx.a === 'center' ? 'center' : 'flex-end'
  return (
    <AbsoluteFill style={{ background: C.navy }}>
      <AbsoluteFill style={{ background: `radial-gradient(ellipse 70% 55% at ${((net.x + net.w / 2) / W) * 100}% ${((net.y + net.h / 2) / H) * 100}%, rgba(82,52,183,.34) 0%, rgba(82,52,183,.06) 55%, rgba(9,11,29,0) 80%)` }} />
      <AbsoluteFill style={{ backgroundImage: 'linear-gradient(rgba(197,155,239,.045) 1px, transparent 1px), linear-gradient(90deg, rgba(197,155,239,.045) 1px, transparent 1px)', backgroundSize: '96px 96px' }} />
      <svg style={{ position: 'absolute', left: net.x, top: net.y, overflow: 'visible' }} width={net.w} height={net.h} viewBox={`${VIEW5.x} ${VIEW5.y} ${VIEW5.w} ${VIEW5.h}`} preserveAspectRatio="xMidYMid meet">
        <NetworkTopology3D t={timeline.day5.complete + 2.5} b={timeline.day5} />
      </svg>
      <Logo width={pick(f, 220, 220, 170)} x={pick(f, 70, 90, 60)} y={pick(f, 200, 90, 70)} white anchor="left" />
      <div dir="rtl" style={{ position: 'absolute', left: tx.x, top: pick(f, 470, 330, 200), transform: tr, display: 'flex', alignItems: 'baseline', gap: 24, whiteSpace: 'nowrap' }}>
        <span style={{ fontFamily: font.ui, fontWeight: 900, fontSize: pick(f, 360, 330, 230), lineHeight: 1, backgroundImage: `linear-gradient(180deg, #fff 8%, ${C.lavender} 58%, ${C.violetSoft} 100%)`, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>{cp.openNumber}</span>
        <span style={{ fontFamily: font.ui, fontWeight: 800, fontSize: pick(f, 112, 104, 76), color: C.paper }}>{cp.openUnit}</span>
      </div>
      <div dir="rtl" style={{ position: 'absolute', left: tx.x, top: pick(f, 720, 560, 370), transform: tr, fontFamily: font.ui, fontWeight: 700, fontSize: pick(f, 54, 50, 36), color: C.paper, whiteSpace: 'nowrap' }}>{cp.openLine}</div>
      <div dir="rtl" style={{ position: 'absolute', left: tx.x, top: pick(f, 1700, 790, 690), transform: tr, display: 'flex', flexDirection: 'column', alignItems: ta, gap: 12, whiteSpace: 'nowrap' }}>
        <div style={{ fontFamily: font.ui, fontWeight: 800, fontSize: pick(f, 50, 44, 32), color: '#fff' }}>{bc.name}</div>
        <div style={{ fontFamily: font.ui, fontWeight: 500, fontSize: pick(f, 36, 32, 26), color: C.lavender }}>{`يبدأ ${bc.startLabel} · ${cp.summary.join(' · ')}`}</div>
      </div>
      <Grain opacity={0.035} />
    </AbsoluteFill>
  )
}
export const Cover: React.FC<{ format: Format }> = ({ format }) => (
  <FormatContext.Provider value={format}><FontGate><CoverInner format={format} /></FontGate></FormatContext.Provider>
)
