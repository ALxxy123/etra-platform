import React from 'react';
import { Composition, Still } from 'remotion';
import { fontsReady } from './shared/brand/fonts';
import { COMPOSITION_ID, timeline } from './campaigns/sql-ml-practical/config/campaign';
import { Cover, Cutdown15, PracticalJourney, journeySchema } from './campaigns/sql-ml-practical/PracticalJourney';

const FPS = timeline.fps;
const DUR = timeline.durationInFrames;
const defaults = { subtitles: false, audio: 'none' as const };

/** Waits for the brand fonts before any frame is rendered (no fallback-font frames). */
const calculateMetadata = async () => {
  await fontsReady;
  return {};
};

export const RemotionRoot: React.FC = () => (
  <>
    {/* Primary: vertical 9:16 */}
    <Composition id={COMPOSITION_ID} component={PracticalJourney} schema={journeySchema} defaultProps={defaults} durationInFrames={DUR} fps={FPS} width={1080} height={1920} calculateMetadata={calculateMetadata} />
    <Composition id={`${COMPOSITION_ID}-Landscape`} component={PracticalJourney} schema={journeySchema} defaultProps={defaults} durationInFrames={DUR} fps={FPS} width={1920} height={1080} calculateMetadata={calculateMetadata} />
    <Composition id={`${COMPOSITION_ID}-Square`} component={PracticalJourney} schema={journeySchema} defaultProps={defaults} durationInFrames={DUR} fps={FPS} width={1080} height={1080} calculateMetadata={calculateMetadata} />
    <Composition id={`${COMPOSITION_ID}-Cutdown15`} component={Cutdown15} schema={journeySchema} defaultProps={defaults} durationInFrames={900} fps={FPS} width={1080} height={1920} calculateMetadata={calculateMetadata} />
    <Still id={`${COMPOSITION_ID}-Cover-Vertical`} component={Cover} width={1080} height={1920} calculateMetadata={calculateMetadata} />
    <Still id={`${COMPOSITION_ID}-Cover-Horizontal`} component={Cover} width={1920} height={1080} calculateMetadata={calculateMetadata} />
  </>
);
