import { useVideoConfig } from 'remotion';

export type Format = 'portrait' | 'landscape' | 'square';

export const useFormat = (): Format => {
  const { width, height } = useVideoConfig();
  if (width > height) return 'landscape';
  if (width === height) return 'square';
  return 'portrait';
};

export const pick = <T,>(f: Format, v: Record<Format, T>): T => v[f];

export type Rect = { x: number; y: number; w: number; h: number };

/**
 * Per-format regions. Each format is laid out independently (not a crop):
 * - portrait 1080×1920: text block in the upper safe zone, workspace stage below; bottom 300px
 *   and right 120px kept clear of Reels/TikTok/Shorts UI.
 * - landscape 1920×1080: Arabic text on the right (reading start), workspace on the left.
 * - square 1080×1080: compact text band on top, stage below.
 * The stage is a 1000×1000 design space scaled into `stage`.
 */
export const regions: Record<
  Format,
  { caption: Rect; stage: Rect; logo: { x: number; y: number; h: number }; subtitle: Rect; disclaimer: { right: number; y: number; size: number } }
> = {
  portrait: {
    caption: { x: 100, y: 236, w: 880, h: 380 },
    stage: { x: 40, y: 626, w: 1000, h: 1000 },
    logo: { x: 96, y: 128, h: 40 },
    subtitle: { x: 90, y: 1452, w: 900, h: 120 },
    disclaimer: { right: 96, y: 132, size: 21 },
  },
  landscape: {
    caption: { x: 1100, y: 250, w: 700, h: 580 },
    stage: { x: 150, y: 128, w: 880, h: 880 },
    logo: { x: 120, y: 56, h: 34 },
    subtitle: { x: 150, y: 930, w: 880, h: 100 },
    disclaimer: { right: 120, y: 58, size: 20 },
  },
  square: {
    caption: { x: 90, y: 92, w: 900, h: 230 },
    stage: { x: 175, y: 296, w: 740, h: 740 },
    logo: { x: 72, y: 50, h: 28 },
    subtitle: { x: 90, y: 900, w: 900, h: 80 },
    disclaimer: { right: 72, y: 50, size: 16 },
  },
};
