import { Config } from '@remotion/cli/config'
// Use the Chromium that ships with this environment (no browser download needed).
const shell = process.env.REMOTION_BROWSER ?? '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell'
Config.setBrowserExecutable(shell)
Config.setVideoImageFormat('png')
Config.setCodec('h264')
Config.setPixelFormat('yuv420p')
Config.setCrf(14)
Config.setConcurrency(4)
Config.setChromiumOpenGlRenderer('swangle')
