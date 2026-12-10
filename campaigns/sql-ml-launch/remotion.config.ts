import { Config } from '@remotion/cli/config'
// Use the Chromium that ships with this environment (no browser download needed); override with REMOTION_BROWSER.
const shell = process.env.REMOTION_BROWSER ?? '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell'
Config.setBrowserExecutable(shell)
Config.setVideoImageFormat('png')
Config.setCodec('h264')
Config.setPixelFormat('yuv420p')
Config.setColorSpace('bt709')
// CRF is passed per render (--crf=14 for H.264) because the ProRes caption layer rejects any CRF
Config.setConcurrency(4)
Config.setChromiumOpenGlRenderer('swangle')
