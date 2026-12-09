import React from 'react'
import { C, campaign, timeline } from '../config'
import { Format, pick } from '../../../shared/format/format'
import { font } from '../../../shared/brand/tokens'
import { Riyal } from '../../../shared/brand/marks'
import { SwissText } from '../../../shared/typography/SwissText'
import { brandEase, clamp, inOut } from '../../../shared/motion/motion'
import { ETRABrandReveal } from './ETRABrandReveal'

/**
 * CampaignEndCard — the journey's destination, over the faded roadmap.
 * Verified facts only (campaign.json, checked against the live bootcamp API on 2026-12-09): name, start date,
 * 5 days · 15 training hours · remote, price 285.95 (was 390), the student discount and the wallet cashback shown as
 * two separate offers (never summed), the platform's CTA style and etra.sa. No «المقاعد محدودة»: the bootcamp has
 * no seat cap. Each element lands on its VO word (timeline.end).
 */
const up = (t: number, at: number, d = 0.55) => brandEase(clamp((t - at) / d))

const Offer: React.FC<{ text: string; hl: string; size: number; a: number }> = ({ text, hl, size, a }) => {
  const [pre, post] = text.split(hl)
  return (
    <div dir="rtl" style={{ display: 'inline-flex', alignItems: 'center', gap: size * 0.4, padding: `${size * 0.36}px ${size * 0.8}px ${size * 0.42}px`, borderRadius: 999, whiteSpace: 'nowrap',
      background: 'rgba(82,52,183,.2)', border: '1px solid rgba(197,155,239,.42)', fontFamily: font.ui, fontWeight: 500, fontSize: size, color: C.paper, opacity: a, transform: `translateY(${(1 - a) * 14}px)` }}>
      <span>{pre}<bdi dir="ltr" style={{ fontWeight: 800, color: C.lavender, unicodeBidi: 'isolate' }}>{hl}</bdi>{post}</span>
    </div>
  )
}

export const CampaignEndCard: React.FC<{ t: number; f: Format }> = ({ t, f }) => {
  const E = timeline.end, cp = campaign.copy, bc = campaign.bootcamp, of = campaign.offers
  if (t < E.fade - 0.1) return null
  const L = pick(f,
    { logo: { x: 540, y: 300, w: 270 }, name: { x: 540, y: 505, s: 66, anchor: 'center' as const }, sum: { x: 540, y: 645, s: 34 }, eye: { x: 540, y: 742, s: 30 }, date: { x: 540, y: 822, s: 96 },
      price: { x: 540, y: 990, s: 112, old: 54 }, offers: { x: 540, y: 1104, s: 31, dir: 'column' as const, gap: 16 }, cta: { x: 540, y: 1340, w: 520, h: 104, s: 42 }, url: { x: 540, y: 1456, s: 30 }, fine: { x: 540, y: 1512, s: 20, w: 940 } },
    { logo: { x: 1645, y: 150, w: 230 }, name: { x: 1760, y: 335, s: 62, anchor: 'right' as const }, sum: { x: 1760, y: 462, s: 31 }, eye: { x: 1760, y: 568, s: 27 }, date: { x: 1760, y: 645, s: 86 },
      price: { x: 560, y: 300, s: 104, old: 50 }, offers: { x: 560, y: 455, s: 28, dir: 'column' as const, gap: 14 }, cta: { x: 560, y: 672, w: 470, h: 96, s: 38 }, url: { x: 560, y: 785, s: 28 }, fine: { x: 960, y: 912, s: 19, w: 1500 } },
    { logo: { x: 540, y: 96, w: 190 }, name: { x: 540, y: 232, s: 50, anchor: 'center' as const }, sum: { x: 540, y: 335, s: 26 }, eye: { x: 790, y: 432, s: 25 }, date: { x: 790, y: 498, s: 66 },
      price: { x: 300, y: 470, s: 76, old: 38 }, offers: { x: 540, y: 612, s: 23, dir: 'row' as const, gap: 14 }, cta: { x: 540, y: 735, w: 420, h: 86, s: 36 }, url: { x: 540, y: 835, s: 25 }, fine: { x: 540, y: 885, s: 16.5, w: 1000 } })
  const ra = (x: number) => (L.name.anchor === 'right' ? 'translate(-100%, -50%)' : 'translate(-50%, -50%)')
  const press = Math.sin(Math.PI * clamp((t - E.press) / 0.32))
  const ring = clamp((t - E.press) / 0.7)
  const ctaA = up(t, E.cta)
  const strike = inOut(clamp((t - E.price - 0.45) / 0.4))
  const priceA = up(t, E.price)
  return (
    <>
      <ETRABrandReveal t={t} x={L.logo.x} y={L.logo.y} width={L.logo.w} />
      {f === 'h' && <div style={{ position: 'absolute', left: 1035, top: 250, width: 1, height: 560 * up(t, E.name, 0.8), background: 'linear-gradient(180deg, rgba(197,155,239,0), rgba(197,155,239,.35), rgba(197,155,239,0))' }} />}
      <SwissText lines={campaign.bootcamp.nameLines} t={t} at={E.name} x={L.name.x} y={L.name.y} anchor={L.name.anchor} size={L.name.s} weight={800} c={C.paper} stagger={0.1} lineHeight={1.16} />
      <div dir="rtl" style={{ position: 'absolute', left: L.sum.x, top: L.sum.y, transform: ra(L.sum.x), opacity: up(t, E.name + 0.35), fontFamily: font.ui, fontWeight: 500, fontSize: L.sum.s, color: C.lavender, whiteSpace: 'nowrap' }}>
        {cp.summary.join('  ·  ')}
      </div>
      <div dir="rtl" style={{ position: 'absolute', left: L.eye.x, top: L.eye.y, transform: ra(L.eye.x), opacity: up(t, E.date - 0.1) * 0.75, fontFamily: font.ui, fontWeight: 500, fontSize: L.eye.s, color: C.paper, whiteSpace: 'nowrap',
        ...(f === 's' ? { transform: 'translate(-50%, -50%)' } : {}) }}>{cp.startEyebrow}</div>
      <SwissText lines={[bc.startLabel]} t={t} at={E.date} x={L.date.x} y={L.date.y} anchor={f === 's' ? 'center' : L.name.anchor} size={L.date.s} weight={900} c="#FFFFFF" />
      {/* price: current dominant, original struck and muted */}
      <div dir="rtl" style={{ position: 'absolute', left: L.price.x, top: L.price.y, transform: `translate(-50%, -50%) translateY(${(1 - priceA) * 24}px)`, opacity: priceA, display: 'flex', alignItems: 'center', gap: L.price.s * 0.28, whiteSpace: 'nowrap',
        flexDirection: f === 's' ? 'column' : 'row' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: L.price.s * 0.12 }}>
          <bdi dir="ltr" style={{ fontFamily: font.ui, fontWeight: 900, fontSize: L.price.s, color: '#FFFFFF', lineHeight: 1 }}>{campaign.price.current}</bdi>
          <Riyal size={L.price.s * 0.6} c={C.lavender} />
        </span>
        <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 6, opacity: 0.75 }}>
          <bdi dir="ltr" style={{ fontFamily: font.ui, fontWeight: 500, fontSize: L.price.old, color: 'rgba(246,243,237,.6)', lineHeight: 1 }}>{campaign.price.original}</bdi>
          <Riyal size={L.price.old * 0.6} c="rgba(246,243,237,.6)" />
          <span style={{ position: 'absolute', left: -6, right: -6, top: '50%', height: 3, borderRadius: 2, background: 'rgba(246,243,237,.75)', transform: `scaleX(${strike}) rotate(-8deg)`, transformOrigin: 'right center' }} />
        </span>
      </div>
      {/* the two offers — separate, never summed */}
      <div style={{ position: 'absolute', left: L.offers.x, top: L.offers.y, transform: 'translate(-50%, 0)', display: 'flex', flexDirection: L.offers.dir === 'row' ? 'row-reverse' : 'column', alignItems: 'center', gap: L.offers.gap }}>
        <Offer text={of.studentDiscount.label} hl="20%" size={L.offers.s} a={up(t, E.offers)} />
        <Offer text={of.cashback.label} hl="5%" size={L.offers.s} a={up(t, E.offers + 0.14)} />
      </div>
      {/* CTA in the platform's button style: brand gradient, radius 10 */}
      {ctaA > 0 && (
        <div style={{ position: 'absolute', left: L.cta.x, top: L.cta.y, width: L.cta.w, height: L.cta.h, transform: `translate(-50%, -50%) translateY(${(1 - ctaA) * 20}px) scale(${1 - 0.04 * press})`, opacity: ctaA }}>
          {ring > 0 && ring < 1 && <div style={{ position: 'absolute', inset: -6 - 18 * ring, borderRadius: 10 + 18 * ring, border: `2px solid ${C.lavender}`, opacity: 0.7 * (1 - ring) }} />}
          <div dir="rtl" style={{ position: 'absolute', inset: 0, borderRadius: 10, background: `linear-gradient(135deg, ${C.violet} 0%, ${C.violetSoft} 100%)`, boxShadow: '0 18px 40px rgba(82,52,183,.45)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: font.ui, fontWeight: 700, fontSize: L.cta.s, color: '#fff' }}>{cp.cta}</div>
        </div>
      )}
      <div style={{ position: 'absolute', left: L.url.x, top: L.url.y, transform: 'translate(-50%, -50%)', opacity: up(t, E.url), fontFamily: font.code, fontWeight: 700, fontSize: L.url.s, letterSpacing: '0.06em', color: C.lavender, direction: 'ltr' }}>{campaign.website}</div>
      <div dir="rtl" style={{ position: 'absolute', left: L.fine.x, top: L.fine.y, width: L.fine.w, transform: 'translate(-50%, -50%)', textAlign: 'center', opacity: up(t, E.url + 0.2) * 0.62, fontFamily: font.ui, fontWeight: 400, fontSize: L.fine.s, color: C.paper, lineHeight: 1.4 }}>{cp.finePrint}</div>
    </>
  )
}
