import { Easing, interpolate, spring } from 'remotion'
import { BRAND_BEZIER } from '../brand/tokens'

export const brandEase = Easing.bezier(...BRAND_BEZIER)
export const inOut = Easing.bezier(0.65, 0, 0.35, 1)
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** 0→1 over [a, a+d] seconds with the brand curve */
export const ramp = (t: number, a: number, d: number, ease = brandEase) => ease(clamp((t - a) / d))
/** fade/scale window: in over fi, out over fo */
export const win = (t: number, a: number, b: number, fi = 0.35, fo = 0.35) =>
  Math.min(inOut(clamp((t - a) / fi)), 1 - inOut(clamp((t - (b - fo)) / fo)))

/** deterministic spring in seconds (Remotion's spring, frame-based) */
export const springAt = (t: number, start: number, fps: number, cfg: { damping?: number; stiffness?: number; mass?: number } = {}) =>
  spring({ frame: Math.max(0, (t - start) * fps), fps, config: { damping: 14, stiffness: 140, mass: 0.7, ...cfg } })

export const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }

/** keyframes [[t, value]] → smooth value */
export function keyed(list: [number, number][], t: number, ease = inOut) {
  if (t <= list[0][0]) return list[0][1]
  for (let i = 1; i < list.length; i++) {
    const [t0, v0] = list[i - 1], [t1, v1] = list[i]
    if (t <= t1) return lerp(v0, v1, ease(clamp((t - t0) / (t1 - t0))))
  }
  return list[list.length - 1][1]
}
export const mapRange = (t: number, a: number, b: number, c: number, d: number) => interpolate(t, [a, b], [c, d], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
