import { Format } from '../../../shared/format/format'

/**
 * The roadmap WORLD, per format (each format is recomposed, never cropped).
 * World units are pixels at zoom 1; world x == screen x when the camera is centred (camX = W/2).
 * The spine runs top→bottom at x = SX; station i has its node at y = Y[i]; titles sit left of the node (RTL),
 * content boxes below (v, s) or beside (h) the title. `focus` = the world-y the camera centres on screen-y FY.
 */
export type Box = { x: number; y: number; w: number; h: number }
export type Station = { title: { x: number; y: number }; box: Box; box2?: Box }
export type Geo = {
  W: number; H: number; SX: number; FY: number
  spine: [number, number]
  hook: { x: number; y: number; five: number; unit: number; line: number }
  st: Station[]
  focus: Record<'hook' | 's1' | 's1b' | 's2' | 's3' | 's4' | 's5', number>
  map: { x: number; y: number; z: number }
  /** optional camera push-in per focus key: zoom + world x to centre */
  zf: Partial<Record<'s1' | 's1b' | 's2' | 's3' | 's4' | 's5', { z: number; x: number }>>
  title: { size: number; eyebrow: number; tag: number; lines: boolean }
  hud: { y: number; x0: number; x1: number; logo: number }
  safeBottom: number
}

// ---- 9:16 — tall column, content under each title; nodes clear of the right-hand UI rail ----
const V: Geo = {
  W: 1080, H: 1920, SX: 950, FY: 880,
  spine: [-1500, 5700],
  hook: { x: 500, y: -820, five: 520, unit: 150, line: 62 },
  st: [
    { title: { x: 898, y: 0 }, box: { x: 70, y: 220, w: 810, h: 670 }, box2: { x: 70, y: 1010, w: 810, h: 560 } },
    { title: { x: 898, y: 1800 }, box: { x: 70, y: 2020, w: 810, h: 600 } },
    { title: { x: 898, y: 2760 }, box: { x: 70, y: 2980, w: 810, h: 600 } },
    { title: { x: 898, y: 3720 }, box: { x: 70, y: 3940, w: 810, h: 600 } },
    { title: { x: 898, y: 4680 }, box: { x: 40, y: 4880, w: 870, h: 860 } },
  ],
  focus: { hook: -820, s1: 470, s1b: 1250, s2: 2240, s3: 3200, s4: 4160, s5: 5240 },
  map: { x: 495, y: 2320, z: 0.2 },
  zf: { s1: { z: 1.14, x: 500 }, s2: { z: 1.06, x: 520 }, s3: { z: 1.06, x: 520 }, s4: { z: 1.06, x: 520 } },
  title: { size: 62, eyebrow: 24, tag: 21, lines: false },
  hud: { y: 205, x0: 70, x1: 1010, logo: 150 },
  safeBottom: 1560,
}

// ---- 16:9 — title column on the right next to the node, content to its left ----
const H: Geo = {
  W: 1920, H: 1080, SX: 1700, FY: 560,
  spine: [-1300, 4700],
  hook: { x: 860, y: -700, five: 430, unit: 124, line: 54 },
  st: [
    { title: { x: 1648, y: 0 }, box: { x: 150, y: -20, w: 880, h: 715 }, box2: { x: 150, y: 860, w: 1500, h: 420 } },
    { title: { x: 1648, y: 1560 }, box: { x: 150, y: 1520, w: 1000, h: 640 } },
    { title: { x: 1648, y: 2360 }, box: { x: 150, y: 2320, w: 1000, h: 640 } },
    { title: { x: 1648, y: 3160 }, box: { x: 150, y: 3120, w: 1000, h: 640 } },
    { title: { x: 1648, y: 3960 }, box: { x: 150, y: 3890, w: 1060, h: 760 } },
  ],
  focus: { hook: -700, s1: 340, s1b: 1070, s2: 1840, s3: 2640, s4: 3440, s5: 4270 },
  map: { x: 925, y: 1820, z: 0.163 },
  zf: { s1: { z: 1.08, x: 900 }, s2: { z: 1.1, x: 900 }, s3: { z: 1.1, x: 900 }, s4: { z: 1.1, x: 900 }, s5: { z: 1.04, x: 920 } },
  title: { size: 50, eyebrow: 21, tag: 19, lines: true },
  hud: { y: 70, x0: 90, x1: 1830, logo: 140 },
  safeBottom: 1000,
}

// ---- 1:1 — compact column; diagrams scaled, same order ----
const S: Geo = {
  W: 1080, H: 1080, SX: 970, FY: 560,
  spine: [-1300, 5000],
  hook: { x: 500, y: -650, five: 380, unit: 112, line: 46 },
  st: [
    { title: { x: 920, y: 0 }, box: { x: 90, y: 175, w: 800, h: 655 }, box2: { x: 90, y: 930, w: 800, h: 480 } },
    { title: { x: 920, y: 1600 }, box: { x: 150, y: 1775, w: 690, h: 520 } },
    { title: { x: 920, y: 2460 }, box: { x: 150, y: 2635, w: 690, h: 520 } },
    { title: { x: 920, y: 3320 }, box: { x: 150, y: 3495, w: 690, h: 520 } },
    { title: { x: 920, y: 4180 }, box: { x: 120, y: 4330, w: 760, h: 620 } },
  ],
  focus: { hook: -650, s1: 385, s1b: 1170, s2: 1950, s3: 2810, s4: 3670, s5: 4540 },
  map: { x: 530, y: 2025, z: 0.148 },
  zf: { s1: { z: 1.04, x: 510 }, s2: { z: 1.08, x: 520 }, s3: { z: 1.08, x: 520 }, s4: { z: 1.08, x: 520 } },
  title: { size: 48, eyebrow: 20, tag: 18, lines: false },
  hud: { y: 62, x0: 70, x1: 1010, logo: 120 },
  safeBottom: 1040,
}

export const GEO: Record<Format, Geo> = { v: V, h: H, s: S }
