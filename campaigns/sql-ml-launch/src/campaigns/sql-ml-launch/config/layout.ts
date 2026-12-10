import type { V3 } from '../animations/projection'
import type { Format } from '../../../shared/format/format'
type Placed = { p: V3; ry: number }
export type Geo = {
  W: number; H: number; F: number
  A: { orders: Placed; customers: Placed; products: Placed; editor: Placed }
  B: V3; Cz: V3
  /** camera framings: dist multipliers and angles per beat */
  cam: { macro: number; table: number; tables: number; editor: number; zoneB: number; zoneC: number; wide: number; wideYaw: number; widePitch: number; cYaw: [number, number]; cPitch: number }
  text: Record<string, { x: number; y: number; size: number; anchor?: 'center' | 'right' | 'left' }>
}
const V: Geo = {
  W: 1080, H: 1920, F: 1500,
  A: { orders: { p: { x: 0, y: 0, z: 0 }, ry: 0 }, customers: { p: { x: -210, y: -540, z: -160 }, ry: 12 }, products: { p: { x: 215, y: 560, z: -180 }, ry: -12 }, editor: { p: { x: 0, y: 40, z: 380 }, ry: 0 } },
  B: { x: -420, y: 0, z: -2400 }, Cz: { x: -840, y: 0, z: -4800 },
  cam: { macro: 380, table: 1350, tables: 2450, editor: 1300, zoneB: 1250, zoneC: 1900, wide: 5000, wideYaw: 22, widePitch: 44, cYaw: [-16, 14], cPitch: 18 },
  text: {
    s1: { x: 540, y: 1430, size: 66 }, s2verbs: { x: 540, y: 1560, size: 56 }, s2sql: { x: 540, y: 330, size: 190 },
    s3raw: { x: 540, y: 1300, size: 50 }, s4chain: { x: 540, y: 300, size: 50 }, s4line: { x: 540, y: 1500, size: 62 },
  },
}
const H: Geo = {
  W: 1920, H: 1080, F: 1500,
  A: { orders: { p: { x: 0, y: 0, z: 0 }, ry: 0 }, customers: { p: { x: -560, y: -60, z: -260 }, ry: 18 }, products: { p: { x: 580, y: 80, z: -300 }, ry: -18 }, editor: { p: { x: 0, y: 20, z: 380 }, ry: 0 } },
  B: { x: -700, y: 0, z: -2400 }, Cz: { x: -1400, y: 0, z: -4800 },
  cam: { macro: 360, table: 1150, tables: 2300, editor: 1150, zoneB: 1150, zoneC: 1950, wide: 4600, wideYaw: 50, widePitch: 22, cYaw: [-20, 16], cPitch: 16 },
  text: {
    s1: { x: 960, y: 850, size: 60 }, s2verbs: { x: 1500, y: 860, size: 48, anchor: 'right' }, s2sql: { x: 1500, y: 300, size: 170, anchor: 'right' },
    s3raw: { x: 1580, y: 540, size: 46, anchor: 'right' }, s4chain: { x: 960, y: 92, size: 40 }, s4line: { x: 960, y: 930, size: 54 },
  },
}
const S: Geo = {
  W: 1080, H: 1080, F: 1400,
  A: { orders: { p: { x: 0, y: 0, z: 0 }, ry: 0 }, customers: { p: { x: -420, y: -200, z: -300 }, ry: 16 }, products: { p: { x: 440, y: 220, z: -340 }, ry: -16 }, editor: { p: { x: 0, y: 30, z: 380 }, ry: 0 } },
  B: { x: -560, y: 0, z: -2400 }, Cz: { x: -1120, y: 0, z: -4800 },
  cam: { macro: 360, table: 1450, tables: 2700, editor: 1350, zoneB: 1350, zoneC: 2250, wide: 5200, wideYaw: 36, widePitch: 34, cYaw: [-16, 14], cPitch: 18 },
  text: {
    s1: { x: 540, y: 860, size: 54 }, s2verbs: { x: 540, y: 930, size: 44 }, s2sql: { x: 540, y: 190, size: 140 },
    s3raw: { x: 540, y: 880, size: 42 }, s4chain: { x: 540, y: 80, size: 36 }, s4line: { x: 540, y: 930, size: 48 },
  },
}
export const GEO: Record<Format, Geo> = { v: V, h: H, s: S }
