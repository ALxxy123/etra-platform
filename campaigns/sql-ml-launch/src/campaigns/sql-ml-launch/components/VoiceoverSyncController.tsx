import React from 'react'
import { Audio, getRemotionEnvironment, staticFile } from 'remotion'

/**
 * VoiceoverSyncController — picture and sound share ONE clock: config/timeline.json, built from the word times of the
 * final voiceover (scripts/build-timeline.py). Scenes read it for every cue; audio/score.py reads the same file for every
 * music layer, SFX and the ducking. The mix is rendered offline (48 kHz, two-pass loudnorm) and muxed by
 * scripts/master.sh, so renders stay silent and deterministic; in the Studio this plays the mastered mix for review.
 */
export const VoiceoverSyncController: React.FC = () => {
  if (!getRemotionEnvironment().isStudio) return null
  return <Audio src={staticFile('audio/mix/mix_full.wav')} />
}
