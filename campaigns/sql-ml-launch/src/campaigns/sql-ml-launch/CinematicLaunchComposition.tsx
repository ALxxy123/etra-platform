import React from 'react'
import { AbsoluteFill } from 'remotion'
import { Format, FormatContext, useT } from '../../shared/format/format'
import { FontGate } from '../../shared/typography/fonts'
import { Grain } from '../../shared/brand/marks'
import { clamp, inOut } from '../../shared/motion/motion'
import { C, timeline } from './config'
import { GEO } from './config/layout'
import { cameraAt } from './animations/camera'
import { DatabaseWorld } from './components/DatabaseWorld'
import { SceneText } from './components/SceneText'
import { BootcampLaunchTitle } from './components/BootcampLaunchTitle'
import { ETRABrandReveal } from './components/ETRABrandReveal'
import { CampaignEndCard } from './components/CampaignEndCard'
import { VoiceoverSyncController } from './components/VoiceoverSyncController'
import { Captions } from './components/Captions'

const Film: React.FC<{ f: Format }> = ({ f }) => {
  const t = useT(), g = GEO[f], cam = cameraAt(t, g)
  // the journey returns, faint, behind the end card
  const back = inOut(clamp((t - timeline.s6.card - 0.2) / 1.4))
  return (
    <AbsoluteFill style={{ background: C.navy, overflow: 'hidden' }}>
      <AbsoluteFill style={{ background: `radial-gradient(ellipse 75% 55% at 50% 46%, rgba(82,52,183,${0.06 + 0.18 * clamp(t / 4)}) 0%, rgba(82,52,183,${0.02 + 0.05 * clamp(t / 4)}) 48%, rgba(8,10,28,0) 75%)` }} />
      <DatabaseWorld t={t} g={g} cam={cam} />
      {back > 0 && <AbsoluteFill style={{ opacity: 0.2 * back }}><DatabaseWorld t={timeline.s4.drop - 0.25} g={g} cam={cameraAt(timeline.s4.drop - 0.25 + (t - timeline.s6.card) * 0.05, g)} /></AbsoluteFill>}
      {back > 0 && <AbsoluteFill style={{ opacity: back, background: 'radial-gradient(ellipse 70% 60% at 50% 45%, rgba(5,6,15,.72) 0%, rgba(5,6,15,.35) 60%, rgba(5,6,15,0) 90%)' }} />}
      <SceneText t={t} g={g} />
      <ETRABrandReveal t={t} f={f} W={g.W} H={g.H} />
      <BootcampLaunchTitle t={t} f={f} />
      <CampaignEndCard t={t} f={f} />
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse 120% 95% at 50% 50%, rgba(0,0,0,0) 62%, rgba(3,4,12,.6) 100%)' }} />
    </AbsoluteFill>
  )
}
/** ETRA-SQL-ML-OfficialLaunch — one composition per format, each recomposed (not cropped) */
export const CinematicLaunchComposition: React.FC<{ format: Format }> = ({ format }) => (
  <FormatContext.Provider value={format}>
    <FontGate>
      <AbsoluteFill>
        <Film f={format} />
        <Grain opacity={0.035} />
        <VoiceoverSyncController />
      </AbsoluteFill>
    </FontGate>
  </FormatContext.Provider>
)
/** captions alone on a transparent canvas — composited over the clean master for the subtitled version */
export const CaptionsLayer: React.FC<{ format: Format }> = ({ format }) => (
  <FormatContext.Provider value={format}><FontGate><Captions /></FontGate></FormatContext.Provider>
)
