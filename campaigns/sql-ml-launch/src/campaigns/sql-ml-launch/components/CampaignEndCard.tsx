import React from 'react'
import { C, campaign, timeline } from '../config'
import { font } from '../../../shared/brand/tokens'
import { pick, type Format } from '../../../shared/format/format'
import { brandEase, clamp, inOut } from '../../../shared/motion/motion'
import { Riyal } from '../../../shared/brand/marks'

const up = (t: number, a: number, d = 0.55) => brandEase(clamp((t - a) / d))
/**
 * End card as a «data sheet»: the bootcamp's facts arrive as the rows of a table — the same visual language as the
 * data world — then the registration call. Order: logo · name (BootcampLaunchTitle) · details · start · price · CTA · URL.
 */
export const CampaignEndCard: React.FC<{ t: number; f: Format }> = ({ t, f }) => {
  const E = timeline.s6, bc = campaign.bootcamp, cp = campaign.copy, of = campaign.offers
  if (t < E.rows - 0.2) return null
  const L = pick(f,
    { x0: 130, x1: 950, y0: 690, rh: 94, k: 30, v: 38, pv: 56, offY: 1110, offS: 26, regY: 1208, ctaY: 1300, ctaW: 560, ctaH: 108, ctaS: 42, urlY: 1412, urlS: 32, fineY: 1468, fineS: 19, fineX: 540, fineW: 900 },
    { x0: 140, x1: 860, y0: 300, rh: 92, k: 27, v: 34, pv: 50, offY: 690, offS: 23, regY: 690, ctaY: 790, ctaW: 470, ctaH: 98, ctaS: 38, urlY: 892, urlS: 28, fineY: 770, fineS: 17, fineX: 500, fineW: 760, h: true },
    { x0: 110, x1: 970, y0: 400, rh: 68, k: 23, v: 29, pv: 40, offY: 700, offS: 20, regY: 766, ctaY: 836, ctaW: 420, ctaH: 80, ctaS: 33, urlY: 918, urlS: 24, fineY: 960, fineS: 14.5, fineX: 540, fineW: 980 })
  const isH = 'h' in L
  const regX = isH ? 1390 : 540
  const rows: { k: string; v: React.ReactNode; at: number }[] = [
    { k: cp.startEyebrow, v: bc.startLabel, at: E.rows },
    { k: 'المدة', v: `${cp.summary[0]} · ${cp.summary[1]}`, at: E.rows + 0.18 },
    { k: 'التدريب', v: cp.summary[2], at: E.rows + 0.36 },
    { k: 'السعر', v: <Price t={t} s={L.pv} />, at: E.price },
  ]
  const press = Math.sin(Math.PI * clamp((t - E.press) / 0.3))
  const ctaA = up(t, E.cta)
  return (
    <>
      {rows.map((r, i) => {
        const a = up(t, r.at), y = L.y0 + i * L.rh
        return (
          <div key={i} dir="rtl" style={{ position: 'absolute', left: L.x0, top: y, width: L.x1 - L.x0, height: L.rh, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ position: 'absolute', right: 0, top: 0, height: 1, width: `${a * 100}%`, background: 'rgba(197,155,239,.28)' }} />
            {i === rows.length - 1 && <div style={{ position: 'absolute', right: 0, bottom: 0, height: 1, width: `${a * 100}%`, background: 'rgba(197,155,239,.28)' }} />}
            <span style={{ opacity: a, transform: `translateX(${(1 - a) * 24}px)`, fontFamily: font.ui, fontWeight: 500, fontSize: L.k, color: C.lavender }}>{r.k}</span>
            <span style={{ opacity: a, transform: `translateX(${(1 - a) * -24}px)`, fontFamily: font.ui, fontWeight: 700, fontSize: L.v, color: C.paper, whiteSpace: 'nowrap' }}>{r.v}</span>
          </div>
        )
      })}
      {/* the two offers stay separate (never summed) */}
      <div dir="rtl" style={{ position: 'absolute', left: (L.x0 + L.x1) / 2, top: L.offY, transform: 'translate(-50%, -50%)', display: 'flex', gap: 12, whiteSpace: 'nowrap' }}>
        {[of.studentDiscount.label, of.cashback.label].map((s, i) => { const a = up(t, E.offers + i * 0.15); return (
          <span key={i} style={{ opacity: a, transform: `translateY(${(1 - a) * 10}px)`, fontFamily: font.ui, fontWeight: 500, fontSize: L.offS, color: C.paper, padding: `${L.offS * 0.3}px ${L.offS * 0.7}px`, borderRadius: 999,
            border: '1px solid rgba(197,155,239,.4)', background: 'rgba(82,52,183,.18)' }}>{hl(s)}</span>) })}
      </div>
      {/* registration */}
      <div dir="rtl" style={{ position: 'absolute', left: regX, top: isH ? L.regY : L.regY, transform: 'translate(-50%, -50%)', opacity: up(t, E.cta - 0.2), display: 'flex', alignItems: 'center', gap: 12,
        fontFamily: font.ui, fontWeight: 700, fontSize: L.offS * 1.05, color: C.greenSoft, whiteSpace: 'nowrap' }}>
        <span style={{ width: 10, height: 10, borderRadius: 5, background: C.greenSoft, boxShadow: `0 0 0 ${4 + 4 * Math.sin(t * 5)}px rgba(74,222,128,.18)` }} />{bc.registration.label}
      </div>
      {ctaA > 0 && (
        <div dir="rtl" style={{ position: 'absolute', left: regX, top: L.ctaY, width: L.ctaW, height: L.ctaH, transform: `translate(-50%, -50%) translateY(${(1 - ctaA) * 20}px) scale(${1 - 0.035 * press})`, opacity: ctaA,
          borderRadius: 10, background: `linear-gradient(135deg, ${C.violet}, ${C.violetSoft})`, display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: `0 18px 50px rgba(82,52,183,.45), 0 0 0 ${press * 10}px rgba(197,155,239,${0.25 * press})`, fontFamily: font.ui, fontWeight: 800, fontSize: L.ctaS, color: '#fff' }}>
          {bc.registration.cta}
        </div>
      )}
      <div style={{ position: 'absolute', left: regX, top: L.urlY, transform: 'translate(-50%, -50%)', opacity: up(t, E.url), fontFamily: font.code, fontWeight: 500, fontSize: L.urlS, letterSpacing: '0.12em', color: C.lavender }}>{bc.displayUrl}</div>
      <div dir="rtl" style={{ position: 'absolute', left: L.fineX, top: L.fineY, width: L.fineW, transform: 'translate(-50%, -50%)', textAlign: 'center', opacity: 0.62 * up(t, E.offers + 0.3), fontFamily: font.ui, fontWeight: 500, fontSize: L.fineS, color: C.paper }}>{cp.finePrint}</div>
    </>
  )
}
/** "20%" / "5%" in green, kept LTR inside the Arabic line */
const hl = (s: string) => s.split(/(\d+%)/).map((p, i) => /\d+%/.test(p) ? <bdi key={i} dir="ltr" style={{ color: C.greenSoft, fontWeight: 700 }}>{p}</bdi> : <span key={i}>{p}</span>)
const Price: React.FC<{ t: number; s: number }> = ({ t, s }) => {
  const strike = inOut(clamp((t - timeline.s6.price - 0.35) / 0.4))
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: s * 0.32, direction: 'rtl' }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: s * 0.14 }}>
        <bdi dir="ltr" style={{ fontWeight: 900, fontSize: s, color: '#fff', lineHeight: 1 }}>{campaign.price.current}</bdi><Riyal size={s * 0.62} c={C.lavender} />
      </span>
      <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 5, opacity: 0.7 }}>
        <bdi dir="ltr" style={{ fontWeight: 500, fontSize: s * 0.5, color: 'rgba(246,243,237,.7)', lineHeight: 1 }}>{campaign.price.original}</bdi><Riyal size={s * 0.32} c="rgba(246,243,237,.7)" />
        <span style={{ position: 'absolute', left: -5, right: -5, top: '50%', height: 2.5, background: 'rgba(246,243,237,.8)', transform: `scaleX(${strike}) rotate(-8deg)`, transformOrigin: 'right center' }} />
      </span>
    </span>
  )
}
