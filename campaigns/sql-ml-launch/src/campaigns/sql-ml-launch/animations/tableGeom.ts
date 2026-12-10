import type { Table } from '../config/dataset'
export const CH = 52, GAP = 6, HEAD = 40
/** local geometry of a table plane: cells float on a 6px rhythm, header labels above */
export function tableGeom(tb: Table, extraCols: number[] = []) {
  const widths = [...tb.widths, ...extraCols]
  const w = widths.reduce((a, b) => a + b, 0) + GAP * (widths.length - 1)
  const h = HEAD + GAP + tb.rows.length * (CH + GAP) - GAP
  const colX = (c: number) => widths.slice(0, c).reduce((a, b) => a + b + GAP, 0)
  /** centre of a cell, relative to the table centre */
  const cell = (r: number, c: number) => ({ x: colX(c) + widths[c] / 2 - w / 2, y: HEAD + GAP + r * (CH + GAP) + CH / 2 - h / 2 })
  const rowY = (r: number) => HEAD + GAP + r * (CH + GAP) + CH / 2 - h / 2
  return { w, h, widths, colX, cell, rowY }
}
