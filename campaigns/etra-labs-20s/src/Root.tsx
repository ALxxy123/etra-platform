import React from 'react'
import { Composition } from 'remotion'
import timeline from './config/timeline.json'
import { Ad } from './compositions/Ad'
import { Cover } from './compositions/Cover'

const frames = Math.round(timeline.duration * timeline.fps)
export const Root: React.FC = () => (
  <>
    <Composition id="Ad-9x16" component={Ad} durationInFrames={frames} fps={timeline.fps} width={1080} height={1920} defaultProps={{ format: 'v' as const }} />
    <Composition id="Ad-16x9" component={Ad} durationInFrames={frames} fps={timeline.fps} width={1920} height={1080} defaultProps={{ format: 'h' as const }} />
    <Composition id="Ad-1x1" component={Ad} durationInFrames={frames} fps={timeline.fps} width={1080} height={1080} defaultProps={{ format: 's' as const }} />
    <Composition id="Cover-9x16" component={Cover} durationInFrames={1} fps={timeline.fps} width={1080} height={1920} defaultProps={{ format: 'v' as const }} />
    <Composition id="Cover-16x9" component={Cover} durationInFrames={1} fps={timeline.fps} width={1920} height={1080} defaultProps={{ format: 'h' as const }} />
    <Composition id="Cover-1x1" component={Cover} durationInFrames={1} fps={timeline.fps} width={1080} height={1080} defaultProps={{ format: 's' as const }} />
  </>
)
