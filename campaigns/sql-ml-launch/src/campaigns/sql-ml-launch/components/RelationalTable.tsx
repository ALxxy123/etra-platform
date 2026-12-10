import React from 'react'
import { C } from '../config'
import { font } from '../../../shared/brand/tokens'
import type { Table } from '../config/dataset'
import { HEAD, tableGeom } from '../animations/tableGeom'
import { DataCell, type CellFx } from './DataCell'

export type TableFx = {
  cell: (r: number, c: number) => CellFx
  head: (c: number) => number
  name: number
  tags?: Record<number, string>          // column → PK / FK tag
  extra?: { col: string; width: number; values: string[]; a: (r: number) => number; head: number }
}
/** a relational table as a floating plane: name tab, column headers, cells */
export const RelationalTable: React.FC<{ tb: Table; fx: TableFx; label?: string }> = ({ tb, fx, label }) => {
  const g = tableGeom(tb, fx.extra ? [fx.extra.width] : [])
  const cols = fx.extra ? [...tb.cols, fx.extra.col] : tb.cols
  return (
    <div style={{ position: 'relative', width: g.w, height: g.h, transformStyle: 'preserve-3d' }}>
      {fx.name > 0 && (
        <div style={{ position: 'absolute', left: 0, top: -34, opacity: fx.name, transform: `translateY(${(1 - fx.name) * 8}px)`, display: 'flex', gap: 10, alignItems: 'center',
          fontFamily: font.code, fontSize: 17, letterSpacing: '0.14em', color: C.lavender, whiteSpace: 'nowrap' }}>
          <span style={{ width: 8, height: 8, borderRadius: 2, background: C.lavender, opacity: 0.8 }} />
          <span>{label ?? 'TABLE'}</span><span style={{ color: C.paper, letterSpacing: '0.04em', fontWeight: 700 }}>{tb.name}</span>
        </div>
      )}
      {cols.map((c, i) => {
        const a = i < tb.cols.length ? fx.head(i) : fx.extra!.head
        return a > 0 ? (
          <div key={c} style={{ position: 'absolute', left: g.colX(i), top: 0, width: g.widths[i], height: HEAD, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            opacity: a, fontFamily: font.code, fontSize: 15, letterSpacing: '0.06em', color: i >= tb.cols.length ? C.greenSoft : C.lavender, borderBottom: `1px solid rgba(197,155,239,${0.25 * a})` }}>
            {c}{fx.tags?.[i] && <span style={{ fontSize: 11, padding: '1px 5px', borderRadius: 4, border: `1px solid ${C.greenSoft}`, color: C.greenSoft, letterSpacing: '0.08em' }}>{fx.tags[i]}</span>}
          </div>
        ) : null
      })}
      {tb.rows.map((row, r) => row.map((v, c) => {
        const cell = g.cell(r, c)
        return <DataCell key={`${r}-${c}`} w={g.widths[c]} x={cell.x + g.w / 2 - g.widths[c] / 2} y={cell.y + g.h / 2 - 26} value={v} fx={fx.cell(r, c)} />
      }))}
      {fx.extra && tb.rows.map((_, r) => {
        const c = tb.cols.length, cell = g.cell(r, c), a = fx.extra!.a(r)
        return <DataCell key={`x${r}`} w={g.widths[c]} x={cell.x + g.w / 2 - g.widths[c] / 2} y={cell.y + g.h / 2 - 26} value={fx.extra!.values[r]} fx={{ a, hl: 0.55 * a, dx: (1 - a) * -30 }} />
      })}
    </div>
  )
}
