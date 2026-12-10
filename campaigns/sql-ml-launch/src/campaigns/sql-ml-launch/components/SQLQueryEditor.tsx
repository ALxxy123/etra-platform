import React from 'react'
import { C, timeline } from '../config'
import { KEYWORDS, QUERY } from '../config/dataset'
import { font } from '../../../shared/brand/tokens'
import { brandEase, clamp, inOut } from '../../../shared/motion/motion'

const ALIASES = ['n_orders', 'total']
/** syntax colouring in ETRA colours: keywords lavender, result aliases green, identifiers paper, punctuation muted */
function tokens(line: string) {
  return line.split(/(\s+|[(),.;=])/).filter(s => s !== '').map((s, i) => {
    const c = KEYWORDS.includes(s) ? C.lavender : ALIASES.includes(s) ? C.greenSoft : /^[(),.;=]$/.test(s) ? 'rgba(246,243,237,.45)' : C.paper
    return <span key={i} style={{ color: c, fontWeight: KEYWORDS.includes(s) ? 700 : 500 }}>{s}</span>
  })
}
/** the card's height (for occlusion of the overlay lines behind it) */
export const EDITOR_H = 120 + QUERY.length * 46 + 70
export const LINE_T = (i: number) => timeline.s2.editor + 0.18 + i * 0.22
/** the query card — an illustrative editor, not a copy of any product UI */
export const SQLQueryEditor: React.FC<{ t: number; w: number }> = ({ t, w }) => {
  const S = timeline.s2
  const lh = 46, pad = 34, h = 120 + QUERY.length * lh + 70
  const run = clamp((t - S.run) / 0.5)
  const scan = inOut(clamp((t - S.run - 0.05) / 0.6))
  const caretLine = Math.min(QUERY.length - 1, Math.max(0, Math.floor((t - LINE_T(0)) / 0.22)))
  const done = clamp((t - S.rows) / 0.3)
  return (
    <div style={{ width: w, height: h, borderRadius: 18, background: 'linear-gradient(180deg, rgba(16,15,40,.94), rgba(10,10,28,.94))', border: '1px solid rgba(197,155,239,.30)',
      boxShadow: '0 40px 120px rgba(0,0,0,.55)', position: 'relative', overflow: 'hidden', direction: 'ltr' }}>
      <div style={{ height: 64, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: `0 ${pad}px`, borderBottom: '1px solid rgba(197,155,239,.16)' }}>
        <span style={{ fontFamily: font.code, fontSize: 19, letterSpacing: '0.1em', color: C.lavender }}>query.sql</span>
        <span style={{ fontFamily: font.code, fontSize: 17, letterSpacing: '0.16em', padding: '8px 16px', borderRadius: 10, color: run > 0 ? '#06150C' : C.greenSoft,
          background: run > 0 ? `rgba(74,222,128,${0.5 + 0.5 * Math.sin(Math.PI * run)})` : 'transparent', border: `1px solid ${C.greenSoft}` }}>▶ RUN</span>
      </div>
      <div style={{ padding: `26px ${pad}px 0`, fontFamily: font.code, fontSize: 27, lineHeight: `${lh}px`, whiteSpace: 'pre' }}>
        {QUERY.map((line, i) => {
          const p = brandEase(clamp((t - LINE_T(i)) / 0.34))
          return (
            <div key={i} style={{ display: 'flex', gap: 22 }}>
              <span style={{ width: 22, textAlign: 'right', color: 'rgba(197,155,239,.35)', fontSize: 19 }}>{i + 1}</span>
              <span style={{ clipPath: `inset(0 ${(1 - p) * 100}% 0 0)`, position: 'relative' }}>
                {tokens(line)}
                {i === caretLine && t < S.run && Math.floor(t * 2.4) % 2 === 0 && <span style={{ position: 'absolute', right: -14, top: 8, width: 3, height: 30, background: C.greenSoft }} />}
              </span>
            </div>
          )
        })}
      </div>
      {/* execution: a scan of light passes through the query */}
      {scan > 0 && scan < 1 && <div style={{ position: 'absolute', left: 0, right: 0, top: 64 + scan * (h - 64) - 40, height: 80, background: 'linear-gradient(180deg, rgba(74,222,128,0), rgba(74,222,128,.16), rgba(74,222,128,0))' }} />}
      <div style={{ position: 'absolute', left: pad, bottom: 22, fontFamily: font.code, fontSize: 18, letterSpacing: '0.08em', color: C.greenSoft, opacity: done }}>✓ 5 rows</div>
    </div>
  )
}
