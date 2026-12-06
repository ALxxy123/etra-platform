import React from 'react'
import { AbsoluteFill } from 'remotion'
import { campaign } from './config'
import { Format, FormatContext, pick, SIZE } from '../../shared/format/format'
import { FontGate } from '../../shared/typography/fonts'
import { color, font } from '../../shared/brand/tokens'
import { Grain, Logo } from '../../shared/brand/marks'
import { SwissText, Label } from '../../shared/typography/SwissText'
import { Network } from './components/Topology'
import { stageAt } from './scenes/Progress'

/** cover: the finished enterprise network (the end of the journey) + the campaign line + bootcamp + date */
const CoverInner: React.FC<{ format: Format }> = ({ format: f }) => {
  const { w: W, h: H } = SIZE[f]
  const net = pick(f, { x: 540, y: 1010, s: 0.92 }, { x: 640, y: 560, s: 0.78 }, { x: 540, y: 610, s: 0.72 })
  const t = 16.0
  const R = pick(f, 1000, 1840, 1010)
  return (
    <AbsoluteFill style={{ background: color.night }}>
      <AbsoluteFill style={{ background: `radial-gradient(ellipse 85% 60% at ${net.x / W * 100}% ${net.y / H * 100}%, rgba(82,52,183,.42) 0%, rgba(82,52,183,.08) 55%, rgba(11,9,18,0) 85%)` }} />
      <svg width={W} height={H} style={{ position: 'absolute', inset: 0 }}>
        {Array.from({ length: 13 }, (_, i) => <line key={i} x1={(i / 12) * W} y1={0} x2={(i / 12) * W} y2={H} stroke={color.lavender} strokeOpacity={0.06} />)}
        <g transform={`translate(${net.x} ${net.y}) scale(${net.s}) translate(-500 -320)`}>
          <Network t={t} stageAt={stageAt} collapse={0} labels={1} scale={net.s} px={pick(f, 1.5, 1.25, 1.3)} showIPs={false} />
        </g>
      </svg>
      <Logo width={pick(f, 260, 250, 210)} x={R} y={pick(f, 170, 120, 95)} white anchor="right" />
      <Label text="FROM HESITATION TO CONFIDENCE" x={R} y={pick(f, 290, 240, 185)} a={1} anchor="right" size={pick(f, 20, 18, 16)} spacing={0.18} />
      <SwissText lines={campaign.copy.headline} t={99} at={0} x={R} y={pick(f, 430, 390, 290)} anchor="right" size={pick(f, 100, 96, 72)} weight={900} lineHeight={1.12} />
      <div dir="rtl" style={{ position: 'absolute', left: R, top: pick(f, 1610, 930, 950), transform: 'translate(-100%, -50%)', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 10, whiteSpace: 'nowrap' }}>
        <div style={{ fontFamily: font.ui, fontWeight: 700, fontSize: pick(f, 46, 40, 34), color: color.white }}>{campaign.bootcamp.name}</div>
        <div style={{ fontFamily: font.ui, fontWeight: 500, fontSize: pick(f, 34, 30, 26), color: color.lavender }}>{`الانطلاق ${campaign.bootcamp.startLabel} · ${campaign.bootcamp.days} أيام · ${campaign.bootcamp.hours} ساعة تدريبية`}</div>
      </div>
      <Grain opacity={0.04} />
    </AbsoluteFill>
  )
}
export const Cover: React.FC<{ format: Format }> = ({ format }) => (
  <FormatContext.Provider value={format}><FontGate><CoverInner format={format} /></FontGate></FormatContext.Provider>
)
