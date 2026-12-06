import campaignJson from './campaign.json'
import timelineJson from './timeline.json'
/** campaign data (copy, price, offers, voice) — edit campaign.json, not the scenes */
export const campaign = campaignJson
/** every time in the ad (VO word times from the Scribe transcript + voOffset) — read by the scenes AND by audio/score.py */
export const timeline = timelineJson
export const DURATION_FRAMES = Math.round(timeline.duration * campaign.fps)
/** start time of the first word matching `w` (optionally the n-th match) */
export const wordAt = (w: string, n = 0) => (timeline.words as [string, number, number][]).filter(x => x[0].replace(/[.،]/g, '') === w)[n][1]
