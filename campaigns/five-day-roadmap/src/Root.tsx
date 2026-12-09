import React from 'react'
import { Composition } from 'remotion'
import { campaign, DURATION_FRAMES } from './campaigns/five-day-roadmap/config'
import { Campaign, CaptionsLayer } from './campaigns/five-day-roadmap/Campaign'
import { Cover } from './campaigns/five-day-roadmap/Cover'
import { Format } from './shared/format/format'

const ID = campaign.campaignId          // ETRA-Networking-FiveDay-Roadmap (9:16), -16x9, -1x1
const fps = campaign.fps
export const Root: React.FC = () => (
  <>
    {campaign.compositions.map(c => (
      <React.Fragment key={c.id}>
        <Composition id={c.id} component={Campaign} durationInFrames={DURATION_FRAMES} fps={fps} width={c.width} height={c.height} defaultProps={{ format: c.format as Format }} />
        <Composition id={`Captions-${c.fmt}`} component={CaptionsLayer} durationInFrames={DURATION_FRAMES} fps={fps} width={c.width} height={c.height} defaultProps={{ format: c.format as Format }} />
        <Composition id={`Cover-${c.fmt}`} component={Cover} durationInFrames={1} fps={fps} width={c.width} height={c.height} defaultProps={{ format: c.format as Format }} />
      </React.Fragment>
    ))}
  </>
)
