import React from 'react'
import { C, campaign, timeline } from '../config'
import type { Geo } from '../config/layout'
import { font } from '../../../shared/brand/tokens'
import { SwissText } from '../../../shared/typography/SwissText'
import { brandEase, clamp, inOut } from '../../../shared/motion/motion'

const cp = campaign.copy
/** the words on screen for scenes 01–04 — the ad reads without sound */
export const SceneText: React.FC<{ t: number; g: Geo }> = ({ t, g }) => {
  const T = timeline, X = g.text
  const isV = g.H === 1920
  const verbs = cp.s2.verbs, vt = [T.s2.v1, T.s2.v2, T.s2.v3]
  const verbOut = 1 - inOut(clamp((t - T.s2.editor + 0.1) / 0.4))
  const sqlA = brandEase(clamp((t - T.s2.sql + 0.05) / 0.5)) * (1 - inOut(clamp((t - T.s3.result - 0.2) / 0.5)))
  const chainOut = 1 - inOut(clamp((t - T.s4.pull - 0.2) / 0.5))
  const chain = [{ w: 'Database', at: T.s4.db }, { w: 'SQL', at: T.s4.sql }, { w: 'Machine Learning', at: T.s4.ml }]
  const raw = brandEase(clamp((t - T.s3.raw) / 0.5)), ready = brandEase(clamp((t - T.s3.ready) / 0.5)), s3out = 1 - inOut(clamp((t - T.s3.points - 0.2) / 0.5))
  return (
    <>
      {t < T.s2.pull + 0.4 && <div style={{ position: 'absolute', left: 0, right: 0, top: X.s1.y - X.s1.size * 2.4, height: X.s1.size * 4.8, opacity: 1 - clamp((t - T.s2.pull) / 0.4),
        background: 'radial-gradient(ellipse 60% 50% at 50% 50%, rgba(8,10,28,.82) 0%, rgba(8,10,28,.5) 55%, rgba(8,10,28,0) 100%)' }} />}
      <SwissText lines={[cp.s1[0], '{' + cp.s1[1] + '}']} t={t} at={[T.s1.line1, T.s1.line2]} out={T.s2.pull - 0.1} x={X.s1.x} y={X.s1.y} anchor={X.s1.anchor} size={X.s1.size} weight={700} lineHeight={1.3} />
      {/* استخرج. اربط. نظّم. — one verb per spoken verb */}
      <div dir="rtl" style={{ position: 'absolute', left: X.s2verbs.x, top: X.s2verbs.y, transform: `translate(${X.s2verbs.anchor === 'right' ? '-100%' : '-50%'}, -50%)`, display: 'flex', gap: X.s2verbs.size * 0.5, opacity: verbOut,
        fontFamily: font.ui, fontWeight: 700, fontSize: X.s2verbs.size, color: C.paper, whiteSpace: 'nowrap' }}>
        {verbs.map((v, i) => { const a = brandEase(clamp((t - vt[i]) / 0.5)); return <span key={v} style={{ opacity: a, transform: `translateY(${(1 - a) * 28}px)`, color: i === 2 ? C.greenSoft : C.paper, display: 'inline-block' }}>{v}</span> })}
      </div>
      {sqlA > 0 && (
        <div style={{ position: 'absolute', left: X.s2sql.x, top: X.s2sql.y, transform: `translate(${X.s2sql.anchor === 'right' ? '-100%' : '-50%'}, -50%) scale(${0.94 + 0.06 * sqlA})`, opacity: sqlA,
          fontFamily: font.ui, fontWeight: 900, fontSize: X.s2sql.size, lineHeight: 1, letterSpacing: '0.02em',
          backgroundImage: `linear-gradient(180deg, #FFFFFF 0%, ${C.lavender} 100%)`, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent', padding: '0.1em 0.05em' }}>{cp.s2.word}</div>
      )}
      {/* scene 03: raw → ready */}
      {raw > 0 && s3out > 0 && (
        <div dir="rtl" style={{ position: 'absolute', left: X.s3raw.x, top: X.s3raw.y, transform: `translate(${X.s3raw.anchor === 'right' ? '-100%' : '-50%'}, 0)`, opacity: s3out, textAlign: X.s3raw.anchor === 'right' ? 'right' : 'center',
          fontFamily: font.ui, fontWeight: 700, fontSize: X.s3raw.size, lineHeight: 1.25, whiteSpace: 'nowrap' }}>
          <div style={{ opacity: raw * (1 - 0.55 * ready), color: C.paper, transform: `translateY(${(1 - raw) * 20}px)` }}>{cp.s3[0]}</div>
          <div style={{ height: X.s3raw.size * 1.05, display: 'flex', justifyContent: X.s3raw.anchor === 'right' ? 'flex-end' : 'center', alignItems: 'center', opacity: ready }}>
            <svg width={30} height={X.s3raw.size * 0.9} viewBox="0 0 30 46"><path d={`M15 2 L15 ${42 * ready}`} stroke={C.greenSoft} strokeWidth={3} strokeLinecap="round" /><path d="M6 33 L15 43 L24 33" fill="none" stroke={C.greenSoft} strokeWidth={3} strokeLinecap="round" opacity={ready} /></svg>
          </div>
          <div style={{ opacity: ready, color: C.greenSoft, transform: `translateY(${(1 - ready) * 20}px)` }}>{cp.s3[1]}</div>
        </div>
      )}
      {/* scene 04: Database → SQL → Machine Learning */}
      {chainOut > 0 && t > T.s4.db - 0.1 && (
        <div style={{ position: 'absolute', left: X.s4chain.x, top: X.s4chain.y, transform: 'translate(-50%, -50%)', display: 'flex', alignItems: 'center', gap: X.s4chain.size * 0.45, direction: 'ltr', opacity: chainOut,
          fontFamily: font.code, fontWeight: 700, fontSize: X.s4chain.size * (isV ? 0.82 : 1), letterSpacing: '0.02em', whiteSpace: 'nowrap' }}>
          {chain.map((c, i) => { const a = brandEase(clamp((t - c.at) / 0.45)); return (
            <React.Fragment key={c.w}>
              {i > 0 && <span style={{ color: C.greenSoft, opacity: a, fontWeight: 500 }}>→</span>}
              <span style={{ opacity: a, transform: `translateY(${(1 - a) * 16}px)`, color: i === 2 ? C.greenSoft : C.paper, display: 'inline-block' }}>{c.w}</span>
            </React.Fragment>) })}
        </div>
      )}
      <SwissText lines={[cp.s4.line[0], '{' + cp.s4.line[1] + '}']} t={t} at={T.s4.line} stagger={0.2} out={T.s5.collapse + 0.2} x={X.s4line.x} y={X.s4line.y} anchor={X.s4line.anchor} size={X.s4line.size} weight={800} lineHeight={1.25} />
    </>
  )
}
