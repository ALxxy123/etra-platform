import React, { createContext, useContext, useEffect, useState } from 'react'
import { AbsoluteFill, continueRender, delayRender, Img, staticFile, useCurrentFrame, useVideoConfig } from 'remotion'
import { color, font } from '../brand/tokens'
import { brandEase, clamp, inOut } from '../animations/motion'

// ------------------------------------------------------------------ format / time
export type Format = 'v' | 'h' | 's'
export const FormatContext = createContext<Format>('v')
export const useFormat = () => useContext(FormatContext)
/** absolute seconds for the current frame */
export const useT = () => { const f = useCurrentFrame(); const { fps } = useVideoConfig(); return f / fps }
/** pick a value per format */
export const pick = <T,>(f: Format, v: T, h: T, s: T) => (f === 'v' ? v : f === 'h' ? h : s)

// ------------------------------------------------------------------ fonts (blocks rendering until loaded)
const FONTS: [string, string, string][] = [
  ['Thmanyah Sans', 'fonts/thmanyah-sans-regular.woff2', '400'],
  ['Thmanyah Sans', 'fonts/thmanyah-sans-medium.woff2', '500'],
  ['Thmanyah Sans', 'fonts/thmanyah-sans-bold.woff2', '700'],
  ['Thmanyah Sans', 'fonts/thmanyah-sans-black.woff2', '900'],
  ['JetBrains Mono', 'fonts/jetbrains-mono-400.ttf', '400'],
  ['JetBrains Mono', 'fonts/jetbrains-mono-500.ttf', '500'],
  ['JetBrains Mono', 'fonts/jetbrains-mono-700.ttf', '700'],
]
let fontsPromise: Promise<void> | null = null
export const loadFonts = () => fontsPromise ??= Promise.all(FONTS.map(async ([family, file, weight]) => {
  const ff = new FontFace(family, `url(${staticFile(file)})`, { weight })
  await ff.load(); (document.fonts as unknown as { add: (f: FontFace) => void }).add(ff)
})).then(() => undefined)
export const FontGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [handle] = useState(() => delayRender('fonts'))
  const [ready, setReady] = useState(false)
  useEffect(() => { loadFonts().then(() => { setReady(true); continueRender(handle) }) }, [handle])
  return ready ? <>{children}</> : null
}

// ------------------------------------------------------------------ kinetic RTL typography
type KTProps = {
  text: string            // words; {…} marks the highlighted (gradient) words
  t: number               // absolute time
  at: number | number[]   // reveal start, or one start per word
  out?: number            // exit start
  size: number
  weight?: number
  x: number; y: number    // centre of the block
  width?: number
  align?: 'center' | 'right' | 'left'
  color?: string
  hl?: 'violet' | 'paper'
  stagger?: number
  lineHeight?: number
}
export const KineticText: React.FC<KTProps> = ({ text, t, at, out = 1e9, size, weight = 700, x, y, width = 2000, align = 'center', color: c = color.white, hl = 'violet', stagger = 0.075, lineHeight = 1.18 }) => {
  const lines = text.split('\n'); let idx = 0
  const times = (i: number) => (Array.isArray(at) ? at[Math.min(i, at.length - 1)] : at + i * stagger)
  const first = times(0)
  if (t < first - 0.05 || t > out + 0.9) return null
  const grad = hl === 'violet' ? `linear-gradient(180deg, ${color.lavender} 0%, ${color.violetSoft} 100%)` : `linear-gradient(180deg, ${color.logoTop} 0%, ${color.logoBottom} 100%)`
  return (
    <div dir="rtl" style={{ position: 'absolute', left: x - width / 2, top: y, width, transform: 'translateY(-50%)', textAlign: align, fontFamily: font.ui, fontWeight: weight, fontSize: size, lineHeight, color: c, letterSpacing: 0 }}>
      {lines.map((line, li) => {
        let inHL = false
        return (
          <div key={li}>
            {line.split(' ').map((w, wi, arr) => {
              let s = w
              if (s.startsWith('{')) { s = s.slice(1); inHL = true }
              const isHL = inHL
              if (s.includes('}')) { s = s.replace('}', ''); inHL = false }
              const i = idx++
              const p = brandEase(clamp((t - times(i)) / 0.6))
              const q = inOut(clamp((t - out - i * 0.025) / 0.45))
              const ty = (1 - p) * 108 - q * 108
              return (
                <React.Fragment key={wi}>
                  <span style={{ display: 'inline-block', overflow: 'hidden', verticalAlign: 'bottom', padding: '0.16em 0.04em 0.24em', margin: '-0.16em -0.04em -0.24em' }}>
                    <span style={{ display: 'inline-block', transform: `translateY(${ty}%)`, opacity: clamp(p * 1.6) * (1 - q), filter: `blur(${(1 - p) * 6}px)`,
                      ...(isHL ? { backgroundImage: grad, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent', padding: '0.16em 0.03em 0.24em', margin: '-0.16em -0.03em -0.24em' } : {}) }}>{s}</span>
                  </span>
                  {wi < arr.length - 1 ? ' ' : null}
                </React.Fragment>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}

/** small mono eyebrow label */
export const Eyebrow: React.FC<{ text: string; x: number; y: number; a: number; size?: number; c?: string; spacing?: number }> = ({ text, x, y, a, size = 20, c = color.lavender, spacing = 0.22 }) => (
  a <= 0 ? null : <div style={{ position: 'absolute', left: x, top: y, transform: `translate(-50%, -50%) translateY(${(1 - a) * 10}px)`, opacity: a, fontFamily: font.code, fontWeight: 500, fontSize: size, letterSpacing: `${spacing}em`, color: c, whiteSpace: 'nowrap', direction: 'ltr' }}>{text}</div>
)

// ------------------------------------------------------------------ backgrounds
export const NightBackground: React.FC<{ glow?: number; gridA?: number; cx?: number; cy?: number }> = ({ glow = 1, gridA = 0.06, cx = 50, cy = 46 }) => (
  <AbsoluteFill style={{ background: color.night }}>
    <AbsoluteFill style={{ background: `radial-gradient(ellipse 70% 55% at ${cx}% ${cy}%, rgba(82,52,183,${0.34 * glow}) 0%, rgba(82,52,183,${0.1 * glow}) 45%, rgba(11,9,18,0) 75%)` }} />
    <AbsoluteFill style={{ opacity: gridA, backgroundImage: `radial-gradient(circle, ${color.lavender} 1.2px, transparent 1.3px)`, backgroundSize: '44px 44px', backgroundPosition: 'center' }} />
    <AbsoluteFill style={{ background: 'radial-gradient(ellipse at 50% 50%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.55) 100%)' }} />
  </AbsoluteFill>
)

/** film grain: a deterministic SVG turbulence whose seed advances every 2 frames */
export const Grain: React.FC<{ opacity?: number }> = ({ opacity = 0.05 }) => {
  const f = useCurrentFrame()
  return (
    <AbsoluteFill style={{ opacity, mixBlendMode: 'overlay', pointerEvents: 'none' }}>
      <svg width="100%" height="100%"><filter id={`g${f}`}><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed={Math.floor(f / 2) % 24} stitchTiles="stitch" /></filter><rect width="100%" height="100%" filter={`url(#g${f})`} /></svg>
    </AbsoluteFill>
  )
}

// ------------------------------------------------------------------ brand marks
/** official logotype (vector). `reveal` 0→1 wipes it in along the brand's 45° cut */
export const Logo: React.FC<{ width: number; x: number; y: number; reveal?: number; white?: boolean; glow?: number }> = ({ width, x, y, reveal = 1, white = false, glow = 0 }) => {
  const h = width * 121.07 / 488.49
  const r = clamp(reveal) * 140 - 20
  return (
    <div style={{ position: 'absolute', left: x - width / 2, top: y - h / 2, width, height: h,
      WebkitMaskImage: `linear-gradient(115deg, #000 ${r - 18}%, transparent ${r}%)`, maskImage: `linear-gradient(115deg, #000 ${r - 18}%, transparent ${r}%)`,
      filter: glow ? `drop-shadow(0 0 ${30 * glow}px rgba(158,89,205,${0.55 * glow}))` : undefined }}>
      <Img src={staticFile(white ? 'brand/etra-logo-white.svg' : 'brand/etra-logo.svg')} style={{ width: '100%', height: '100%' }} />
    </div>
  )
}
/** official Saudi Riyal symbol (apps/web/public/saudi-riyal-symbol.svg), recoloured with a mask */
export const Riyal: React.FC<{ size: number; c?: string; style?: React.CSSProperties }> = ({ size, c = color.ink, style }) => (
  <span style={{ display: 'inline-block', width: size * 1124.14 / 1256.39, height: size, background: c, WebkitMaskImage: `url(${staticFile('brand/saudi-riyal-symbol.svg')})`, maskImage: `url(${staticFile('brand/saudi-riyal-symbol.svg')})`, WebkitMaskSize: 'contain', maskSize: 'contain', WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat', ...style }} />
)
