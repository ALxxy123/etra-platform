import React from 'react'
import { C, timeline } from '../config'
import { CLEAN_FILL, FEATURE, NULL_ROW, result } from '../config/dataset'
import { font } from '../../../shared/brand/tokens'
import { brandEase, clamp, inOut } from '../../../shared/motion/motion'
import { RelationalTable } from './RelationalTable'
import { FLY, flyStart } from './QueryExecutionAnimation'
import type { CellFx } from './DataCell'

export const collapseAt = (r: number) => timeline.s3.points + r * 0.08
/** scene 03: the query result is cleaned (missing city), a feature is engineered (avg_order), then rows become points */
export const DataTransformation: React.FC<{ t: number }> = ({ t }) => {
  const S = timeline.s3
  const land = (r: number) => flyStart(r) + FLY
  const pulse = (x: number) => Math.max(0, Math.sin(Math.PI * clamp(x)))
  const cell = (r: number, c: number): CellFx => {
    const a0 = t >= land(r) ? 1 : 0
    const gone = inOut(clamp((t - collapseAt(r)) / 0.45))
    const a = a0 * (1 - gone)
    const isNull = r === NULL_ROW && c === 1
    const flag = isNull ? clamp((t - S.null) / 0.3) * (1 - clamp((t - S.clean - 0.3) / 0.4)) * (0.75 + 0.25 * pulse((t - S.null) / 0.6)) : 0
    const swap = isNull ? brandEase(clamp((t - S.clean) / 0.45)) : 0
    return { a, flag, swap, swapText: CLEAN_FILL, hl: isNull ? 0.6 * swap * (1 - clamp((t - S.feature) / 0.6)) : 0, dy: gone * -6 }
  }
  const featA = (r: number) => brandEase(clamp((t - S.feature - 0.15 - r * 0.07) / 0.5)) * (1 - inOut(clamp((t - collapseAt(r)) / 0.45)))
  const chip = brandEase(clamp((t - S.feature) / 0.5)) * (1 - clamp((t - S.points) / 0.4))
  const tag = clamp((t - S.null) / 0.3) * (1 - clamp((t - S.clean - 0.2) / 0.4))
  const headA = (c: number) => brandEase(clamp((t - S.result - 0.5 - c * 0.06) / 0.5)) * (1 - clamp((t - S.points - 0.2) / 0.4))
  return (
    <div style={{ position: 'relative' }}>
      <RelationalTable tb={result} label="QUERY RESULT" fx={{ cell, head: headA, name: headA(0),
        extra: { col: FEATURE.col, width: FEATURE.width, values: FEATURE.values, a: featA, head: brandEase(clamp((t - S.feature) / 0.4)) * (1 - clamp((t - S.points - 0.2) / 0.4)) } }} />
      {chip > 0 && (
        <div style={{ position: 'absolute', right: 0, top: -92, opacity: chip, transform: `translateY(${(1 - chip) * 10}px)`, fontFamily: font.code, fontSize: 19, color: C.greenSoft,
          padding: '8px 14px', borderRadius: 9, border: '1px solid rgba(74,222,128,.55)', background: 'rgba(22,163,74,.10)', direction: 'ltr', whiteSpace: 'nowrap' }}>
          FEATURE · {FEATURE.formula}
        </div>
      )}
      {tag > 0 && (
        <div style={{ position: 'absolute', right: 0, top: -92, opacity: tag, fontFamily: font.code, fontSize: 19, color: C.lavender, padding: '8px 14px', borderRadius: 9,
          border: '1px dashed rgba(197,155,239,.7)', direction: 'ltr', whiteSpace: 'nowrap' }}>MISSING VALUE · city IS NULL</div>
      )}
    </div>
  )
}
