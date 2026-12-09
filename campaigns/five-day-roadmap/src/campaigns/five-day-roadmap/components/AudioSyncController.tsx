import React from 'react'
import { Audio, getRemotionEnvironment, staticFile } from 'remotion'

/**
 * AudioSyncController — the picture and the sound share ONE clock: config/timeline.json. The scenes read it for every
 * reveal; audio/score.py reads the same file to place each music layer, SFX and the ducking around the VO. The mix
 * itself is rendered offline (48 kHz, two-pass loudnorm) and muxed by scripts/master.sh, so renders stay silent and
 * deterministic; in the Studio this component plays the mastered mix for review.
 */
export const AudioSyncController: React.FC = () => {
  if (!getRemotionEnvironment().isStudio) return null
  return <Audio src={staticFile('audio/mix/mix_full.wav')} />
}
