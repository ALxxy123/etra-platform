import React, { useEffect, useState } from 'react'
import { continueRender, delayRender, staticFile } from 'remotion'

/** ETRA type: --font-ui 'Thmanyah Sans' (Arabic/Latin UI) and --font-code 'JetBrains Mono' (terminal, labels) */
const FONTS: [string, string, string][] = [
  ['Thmanyah Sans', 'assets/etra/fonts/thmanyah-sans-regular.woff2', '400'],
  ['Thmanyah Sans', 'assets/etra/fonts/thmanyah-sans-medium.woff2', '500'],
  ['Thmanyah Sans', 'assets/etra/fonts/thmanyah-sans-bold.woff2', '700'],
  ['Thmanyah Sans', 'assets/etra/fonts/thmanyah-sans-black.woff2', '900'],
  ['JetBrains Mono', 'assets/etra/fonts/jetbrains-mono-400.ttf', '400'],
  ['JetBrains Mono', 'assets/etra/fonts/jetbrains-mono-500.ttf', '500'],
  ['JetBrains Mono', 'assets/etra/fonts/jetbrains-mono-700.ttf', '700'],
]
let fontsPromise: Promise<void> | null = null
export const loadFonts = () => fontsPromise ??= Promise.all(FONTS.map(async ([family, file, weight]) => {
  const ff = new FontFace(family, `url(${staticFile(file)})`, { weight })
  await ff.load(); (document.fonts as unknown as { add: (f: FontFace) => void }).add(ff)
})).then(() => undefined)

/** blocks the frame until the brand fonts are loaded, so no frame renders in a fallback face */
export const FontGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [handle] = useState(() => delayRender('fonts'))
  const [ready, setReady] = useState(false)
  useEffect(() => { loadFonts().then(() => { setReady(true); continueRender(handle) }) }, [handle])
  return ready ? <>{children}</> : null
}
