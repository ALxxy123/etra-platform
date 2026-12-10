import campaign from './campaign.json'
import timeline from './timeline.json'
export { campaign, timeline }
export const C = campaign.colors
export const FPS = timeline.fps
export const DURATION_FRAMES = Math.round(timeline.duration * timeline.fps)
