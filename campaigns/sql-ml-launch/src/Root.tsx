import React from 'react'
import { Composition } from 'remotion'
import { campaign, DURATION_FRAMES } from './campaigns/sql-ml-launch/config'
import { CinematicLaunchComposition, CaptionsLayer } from './campaigns/sql-ml-launch/CinematicLaunchComposition'
import { Cover } from './campaigns/sql-ml-launch/Cover'
import { Format } from './shared/format/format'

const fps = campaign.fps
export const Root: React.FC = () => (
  <>
    {campaign.compositions.map(c => (
      <React.Fragment key={c.id}>
        <Composition id={c.id} component={CinematicLaunchComposition} durationInFrames={DURATION_FRAMES} fps={fps} width={c.width} height={c.height} defaultProps={{ format: c.format as Format }} />
        <Composition id={`Captions-${c.fmt}`} component={CaptionsLayer} durationInFrames={DURATION_FRAMES} fps={fps} width={c.width} height={c.height} defaultProps={{ format: c.format as Format }} />
        <Composition id={`Cover-${c.fmt}`} component={Cover} durationInFrames={1} fps={fps} width={c.width} height={c.height} defaultProps={{ format: c.format as Format }} />
      </React.Fragment>
    ))}
  </>
)
