import React from 'react'
import { AbsoluteFill } from 'remotion'
import { Format, FormatContext } from '../../shared/format/format'
import { FontGate } from '../../shared/typography/fonts'
import { Grain } from '../../shared/brand/marks'
import { RoadmapWorld } from './components/RoadmapWorld'
import { AudioSyncController } from './components/AudioSyncController'
import { Captions } from './components/Captions'

/** ETRA-Networking-FiveDay-Roadmap — one composition per format, each recomposed (not cropped) */
export const Campaign: React.FC<{ format: Format }> = ({ format }) => (
  <FormatContext.Provider value={format}>
    <FontGate>
      <AbsoluteFill>
        <RoadmapWorld />
        <Grain opacity={0.04} />
        <AudioSyncController />
      </AbsoluteFill>
    </FontGate>
  </FormatContext.Provider>
)

/** captions alone on a transparent canvas — composited over the clean master for the subtitled version */
export const CaptionsLayer: React.FC<{ format: Format }> = ({ format }) => (
  <FormatContext.Provider value={format}>
    <FontGate>
      <Captions />
    </FontGate>
  </FormatContext.Provider>
)
