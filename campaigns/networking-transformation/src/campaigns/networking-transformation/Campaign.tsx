import React from 'react'
import { AbsoluteFill } from 'remotion'
import { Format, FormatContext } from '../../shared/format/format'
import { FontGate } from '../../shared/typography/fonts'
import { Grain } from '../../shared/brand/marks'
import { color } from '../../shared/brand/tokens'
import { FirstStep } from './scenes/FirstStep'
import { Space } from './scenes/Space'
import { Progress } from './scenes/Progress'
import { NextStep } from './scenes/NextStep'
import { Captions } from './components/Captions'

/** ETRA-Networking-Transformation-Campaign — one composition per format, recomposed (not cropped) */
export const Campaign: React.FC<{ format: Format }> = ({ format }) => (
  <FormatContext.Provider value={format}>
    <FontGate>
      <AbsoluteFill style={{ background: color.night }}>
        <FirstStep />
        <Progress />
        <Space />
        <NextStep />
        <Grain opacity={0.045} />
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
