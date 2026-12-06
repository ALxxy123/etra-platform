import { createContext, useContext } from 'react'
import { useCurrentFrame, useVideoConfig } from 'remotion'

/** v = 9:16 · h = 16:9 · s = 1:1 — every scene recomposes per format instead of cropping */
export type Format = 'v' | 'h' | 's'
export const FormatContext = createContext<Format>('v')
export const useFormat = () => useContext(FormatContext)
/** absolute seconds for the current frame (all motion is a pure function of this) */
export const useT = () => { const f = useCurrentFrame(); const { fps } = useVideoConfig(); return f / fps }
export const pick = <T,>(f: Format, v: T, h: T, s: T) => (f === 'v' ? v : f === 'h' ? h : s)
export const SIZE: Record<Format, { w: number; h: number }> = { v: { w: 1080, h: 1920 }, h: { w: 1920, h: 1080 }, s: { w: 1080, h: 1080 } }
