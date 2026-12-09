import campaignJson from './campaign.json'
import timelineJson from './timeline.json'
/** campaign data (copy, price, offers, colours, voice) — edit campaign.json, never the scenes */
export const campaign = campaignJson
/** the ad's single clock (built by scripts/build-timeline.py from the VO word times) — read by the scenes AND audio/score.py */
export const timeline = timelineJson
export const DURATION_FRAMES = Math.round(timeline.duration * campaign.fps)
/** campaign palette (official ETRA tokens + the two documented derivations: navy and progress green) */
export const C = campaign.colors
