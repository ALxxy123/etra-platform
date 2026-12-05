import React from 'react'
import { AbsoluteFill } from 'remotion'
import { campaign } from '../config/campaign'
import { color, font } from '../brand/tokens'
import { Format, FormatContext, FontGate, Grain, KineticText, Logo, NightBackground, pick } from '../components/core'
import { BrowserWindow, LabScreen } from '../components/LabScreen'
import timeline from '../config/timeline.json'

/** Static cover / thumbnail: the real lab (graded 100/100), the brand and the bootcamp name. */
export const Cover: React.FC<{ format: Format }> = ({ format: f }) => {
  const t = timeline.lab.graded + 0.8   // the real UI state shown: graded
  const geo = pick(f, { x: 80, y: 560, w: 920, h: 1080, chrome: 54 }, { x: 760, y: 150, w: 1080, h: 780, chrome: 46 }, { x: 120, y: 360, w: 840, h: 640, chrome: 44 })
  const set = f === 'v' ? 'v' : 'h'
  return (
    <FormatContext.Provider value={f}>
      <FontGate>
        <AbsoluteFill style={{ background: color.night }}>
          <NightBackground glow={1.15} cx={pick(f, 50, 62, 50)} cy={pick(f, 62, 50, 64)} />
          <BrowserWindow x={geo.x} y={geo.y} w={geo.w} h={geo.h} url={campaign.lab.url} chrome={geo.chrome} style={{ transform: f === 'h' ? 'perspective(1800px) rotateY(-8deg)' : 'perspective(1800px) rotateX(6deg)' }}>
            <LabScreen t={t} set={set} scroll={set === 'v' ? 380 : 0} width={geo.w} />
          </BrowserWindow>
          <Logo width={pick(f, 300, 280, 240)} x={pick(f, 540, 380, 540)} y={pick(f, 170, 230, 90)} white />
          <KineticText text={'مختبرات إترا\n{التفاعلية}'} t={99} at={0} size={pick(f, 110, 96, 76)} weight={900} x={pick(f, 540, 380, 540)} y={pick(f, 370, 470, 230)} width={pick(f, 1000, 640, 1000)} lineHeight={1.12} />
          <div dir="rtl" style={{ position: 'absolute', left: pick(f, 540, 380, 540), top: pick(f, 1760, 760, 1045), transform: 'translate(-50%,-50%)', fontFamily: font.ui, fontWeight: 700, fontSize: pick(f, 44, 34, 30), color: color.lavender, whiteSpace: 'nowrap', textAlign: 'center' }}>{campaign.bootcamp.titleLine1} {campaign.bootcamp.titleLine2}</div>
          <Grain opacity={0.04} />
        </AbsoluteFill>
      </FontGate>
    </FormatContext.Provider>
  )
}
