import React from 'react'
import { Composition } from 'remotion'
import { campaign, DURATION_FRAMES } from './campaigns/networking-transformation/config'
import { Campaign, CaptionsLayer } from './campaigns/networking-transformation/Campaign'
import { Cover } from './campaigns/networking-transformation/Cover'
import { Format } from './shared/format/format'

const ID = campaign.campaignId.replace(/-Campaign$/, '')   // ETRA-Networking-Transformation
const fps = campaign.fps
export const Root: React.FC = () => (
  <>
    {Object.entries(campaign.compositions).map(([id, c]) => (
      <React.Fragment key={id}>
        <Composition id={id} component={Campaign} durationInFrames={DURATION_FRAMES} fps={fps} width={c.width} height={c.height} defaultProps={{ format: c.format as Format }} />
        <Composition id={id.replace(ID, 'Captions')} component={CaptionsLayer} durationInFrames={DURATION_FRAMES} fps={fps} width={c.width} height={c.height} defaultProps={{ format: c.format as Format }} />
        <Composition id={id.replace(ID, 'Cover')} component={Cover} durationInFrames={1} fps={fps} width={c.width} height={c.height} defaultProps={{ format: c.format as Format }} />
      </React.Fragment>
    ))}
  </>
)
