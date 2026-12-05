import React from 'react'
import { AbsoluteFill } from 'remotion'
import { color } from '../brand/tokens'
import { Format, FormatContext, FontGate, Grain } from '../components/core'
import { Hook } from '../scenes/Hook'
import { Lab } from '../scenes/Lab'
import { Build } from '../scenes/Build'
import { CTA } from '../scenes/CTA'

/** One composition, three layouts: every scene reads the format and recomposes itself (nothing is cropped). */
export const Ad: React.FC<{ format: Format }> = ({ format }) => (
  <FormatContext.Provider value={format}>
    <FontGate>
      <AbsoluteFill style={{ background: color.night, overflow: 'hidden' }}>
        <Hook />
        <Lab />
        <Build />
        <CTA />
        <Grain opacity={0.045} />
      </AbsoluteFill>
    </FontGate>
  </FormatContext.Provider>
)
