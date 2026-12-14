import { Easing, interpolate } from 'remotion';

/** ETRA brand easing (docs/DESIGN.md): cubic-bezier(0.22, 1, 0.36, 1). */
export const EASE_OUT = Easing.bezier(0.22, 1, 0.36, 1);
/** Symmetric product-film easing for layout morphs. */
export const EASE_IN_OUT = Easing.bezier(0.65, 0, 0.35, 1);
/** Soft, slightly springy settle used for UI panels (no overshoot). */
export const EASE_SETTLE = Easing.bezier(0.16, 1, 0.3, 1);

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

/** 0→1 progress of an animation that starts at `start` and lasts `dur` frames. Deterministic. */
export const prog = (frame: number, start: number, dur: number, easing = EASE_OUT): number =>
  interpolate(frame, [start, start + dur], [0, 1], { ...clamp, easing });

/** 1→0 progress (for exits). */
export const out = (frame: number, start: number, dur: number, easing = EASE_IN_OUT): number =>
  1 - prog(frame, start, dur, easing);

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Interpolate a numeric keyframe track: [[frame, value], ...]. */
export const track = (frame: number, keys: Array<[number, number]>, easing = EASE_IN_OUT): number =>
  interpolate(
    frame,
    keys.map((k) => k[0]),
    keys.map((k) => k[1]),
    { ...clamp, easing },
  );

/** Typed-text helper: how many characters of `total` are visible at `frame`. */
export const typed = (frame: number, start: number, charsPerFrame: number, total: number): number =>
  Math.max(0, Math.min(total, Math.floor((frame - start) * charsPerFrame)));

/** Standard enter: opacity + 24px rise (docs/DESIGN.md motion spec), returned as style. */
export const enter = (frame: number, start: number, dur = 36, dist = 24): React.CSSProperties => {
  const t = prog(frame, start, dur);
  return { opacity: t, translate: `0px ${mix(dist, 0, t)}px` };
};

/** Precision mask reveal (clip-path inset) from the inline-start side for RTL text. */
export const maskReveal = (frame: number, start: number, dur = 40, dir: 'rtl' | 'ltr' | 'up' = 'up'): React.CSSProperties => {
  const t = prog(frame, start, dur, EASE_SETTLE);
  const r = (1 - t) * 100;
  if (dir === 'up') return { clipPath: `inset(${r}% 0% 0% 0%)`, translate: `0px ${mix(30, 0, t)}px` };
  if (dir === 'rtl') return { clipPath: `inset(0% 0% 0% ${r}%)` };
  return { clipPath: `inset(0% ${r}% 0% 0%)` };
};
