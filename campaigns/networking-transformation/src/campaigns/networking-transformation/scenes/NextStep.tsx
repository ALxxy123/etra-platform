import React from 'react'
import { AbsoluteFill } from 'remotion'
import { campaign, timeline } from '../config'
import { color, font, radius } from '../../../shared/brand/tokens'
import { brandEase, clamp, inOut, lerp, springAt, win } from '../../../shared/motion/motion'
import { pick, SIZE, useFormat, useT } from '../../../shared/format/format'
import { Label, SwissText } from '../../../shared/typography/SwissText'
import { Logo, Riyal } from '../../../shared/brand/marks'

/**
 * SCENE 04 — THE NEXT STEP IS YOURS (≈16.3s → end). The network's links have become parallel strokes at the logo's
 * 115° cut; a violet plane sweeps through on that angle and settles as the brand block of an editorial end card.
 * Hierarchy: bootcamp + logo → start date → price → old price → offers (secondary) → register → etra.sa.
 * Complete from ≈19.9s and held to the last frame.
 */
const N = timeline.next
const SLANT = Math.tan((25 * Math.PI) / 180)

export const NextStep: React.FC = () => {
  const t = useT(); const f = useFormat(); const { w: W, h: H } = SIZE[f]
  const [w0, w1] = N.wipe
  if (t < w0) return null
  // 1) violet plane sweeps right→left (RTL) with a slanted leading edge; 2) it retracts to the brand block
  const sweep = inOut(clamp((t - w0) / (w1 - w0)))
  const settle = brandEase(clamp((t - w1 + 0.05) / 0.6))
  const block = pick(f, { x0: 0, y0: 0, x1: W, y1: 900 }, { x0: 1040, y0: 0, x1: W, y1: H }, { x0: 0, y0: 0, x1: W, y1: 390 })
  const ext = H * SLANT
  const lead = lerp(W + ext, -ext, sweep)                 // leading (left) edge x at the top
  // full-screen plane → block (interpolate the 4 corners)
  const full = [[lead, 0], [W, 0], [W, H], [lead - ext, H]]
  const fin = [[block.x0, block.y0], [block.x1, block.y0], [block.x1, block.y1], [block.x0, block.y1]]
  const poly = full.map((p, i) => [lerp(p[0], fin[i][0], settle), lerp(p[1], fin[i][1], settle)])
  const paperA = clamp((t - w1 + 0.1) / 0.3)
  const R = pick(f, 1000, 1840, 1010)              // right margin inside the brand block
  const PR = pick(f, 940, 960, 1010)               // right margin of the paper column
  const sig = clamp((t - N.signature) / 1.1)
  // positions
  const Y = pick(f,
    { logo: 230, eyebrow: 420, title: 600, date: 1030, rule: 1115, price: 1215, offers: 1330, cta: 1428, fine: 1505 },
    { logo: 200, eyebrow: 340, title: 520, date: 230, rule: 318, price: 420, offers: 538, cta: 650, fine: 750 },
    { logo: 95, eyebrow: 175, title: 280, date: 485, rule: 560, price: 640, offers: 735, cta: 825, fine: 900 })
  const press = win(t, N.press - 0.06, N.press + 0.12, 0.06, 0.1)
  const btnIn = springAt(t, N.button, 60, { damping: 15, stiffness: 160 })
  const priceIn = brandEase(clamp((t - N.price) / 0.6)), strikeIn = brandEase(clamp((t - N.strike) / 0.5))
  const dateIn = brandEase(clamp((t - N.date) / 0.6))
  const urlIn = brandEase(clamp((t - N.url) / 0.5)), fineIn = clamp((t - N.fine) / 0.5)
  const ruleIn = brandEase(clamp((t - N.date - 0.1) / 0.7))
  const sizes = pick(f, { title: 72, date: 96, price: 136, old: 54, offer: 29, btn: 42, url: 40, fine: 21, logo: 300 },
    { title: 62, date: 96, price: 140, old: 54, offer: 29, btn: 42, url: 40, fine: 18, logo: 300 },
    { title: 62, date: 70, price: 104, old: 44, offer: 24, btn: 34, url: 32, fine: 16, logo: 230 })
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ background: color.paper, opacity: paperA }}>
        {/* paper grid (Swiss) */}
        <svg width={W} height={H} style={{ position: 'absolute', inset: 0 }}>
          {Array.from({ length: 13 }, (_, i) => <line key={i} x1={(i / 12) * W} y1={0} x2={(i / 12) * W} y2={H} stroke={color.ink} strokeOpacity={0.035} />)}
        </svg>
      </AbsoluteFill>
      <svg width={W} height={H} style={{ position: 'absolute', inset: 0 }}>
        <defs><linearGradient id="vb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={color.logoTop} /><stop offset="1" stopColor={color.logoBottom} /></linearGradient></defs>
        <polygon points={poly.map(p => p.join(',')).join(' ')} fill="url(#vb)" />
        <line x1={pick(f, 80, 80, 70)} x2={lerp(pick(f, 80, 80, 70), PR, ruleIn)} y1={Y.rule} y2={Y.rule} stroke={color.ink} strokeOpacity={0.14} strokeWidth={1.5} opacity={paperA} />
      </svg>
      {/* brand block */}
      <Logo width={sizes.logo} x={R} y={Y.logo} reveal={clamp((t - N.logo) / 0.7)} white anchor="right" />
      {/* the signature: a light passes along the logo when the voice says «إترا» */}
      {sig > 0 && sig < 1 && (
        <div style={{ position: 'absolute', left: R - sizes.logo, top: Y.logo - sizes.logo * 0.16, width: sizes.logo, height: sizes.logo * 0.32, overflow: 'hidden', mixBlendMode: 'screen', opacity: 0.6 }}>
          <div style={{ position: 'absolute', top: -20, bottom: -20, width: 70, left: lerp(sizes.logo, -80, inOut(sig)), background: 'linear-gradient(90deg, transparent, rgba(255,255,255,.75), transparent)', transform: 'skewX(-25deg)' }} />
        </div>
      )}
      <Label text="ENTERPRISE NETWORKING FUNDAMENTALS" x={R} y={Y.eyebrow} a={clamp((t - N.title + 0.1) / 0.5)} anchor="right" size={pick(f, 20, 18, 15)} c="rgba(255,255,255,.78)" spacing={0.16} />
      <SwissText lines={campaign.bootcamp.nameLines} t={t} at={N.title} x={R} y={Y.title} anchor="right" size={sizes.title} weight={900} lineHeight={1.12} c={color.white} />
      {/* start date */}
      <div dir="rtl" style={{ position: 'absolute', left: PR, top: Y.date, transform: `translate(-100%, -50%) translateY(${(1 - dateIn) * 24}px)`, opacity: dateIn, display: 'flex', alignItems: 'baseline', gap: 22, whiteSpace: 'nowrap' }}>
        <span style={{ fontFamily: font.ui, fontWeight: 500, fontSize: sizes.offer, color: color.mutedOnPaper }}>{campaign.copy.startEyebrow}</span>
        <span style={{ fontFamily: font.ui, fontWeight: 900, fontSize: sizes.date, color: color.ink, lineHeight: 1 }}>{campaign.bootcamp.startLabel}</span>
        <span style={{ fontFamily: font.code, fontWeight: 500, fontSize: sizes.offer * 0.9, color: color.mutedOnPaper, letterSpacing: '0.1em' }}>{campaign.bootcamp.startYear}</span>
      </div>
      {/* price: current (dominant) → previous (struck, quiet) */}
      <div dir="rtl" style={{ position: 'absolute', left: PR, top: Y.price, transform: 'translate(-100%, -50%)', display: 'flex', alignItems: 'center', gap: 34, whiteSpace: 'nowrap' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: sizes.price * 0.14, opacity: priceIn, transform: `translateY(${(1 - priceIn) * 30}px)` }}>
          <bdi dir="ltr" style={{ fontFamily: font.ui, fontWeight: 900, fontSize: sizes.price, color: color.violet, lineHeight: 1, letterSpacing: '-0.01em' }}>{campaign.price.current}</bdi>
          <Riyal size={sizes.price * 0.62} c={color.violet} />
        </span>
        <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 8, opacity: strikeIn * 0.9 }}>
          <bdi dir="ltr" style={{ fontFamily: font.ui, fontWeight: 500, fontSize: sizes.old, color: color.mutedOnPaper, lineHeight: 1 }}>{campaign.price.original}</bdi>
          <Riyal size={sizes.old * 0.62} c={color.mutedOnPaper} />
          <span style={{ position: 'absolute', left: -6, right: -6, top: '52%', height: 3, background: color.mutedOnPaper, transform: `scaleX(${strikeIn}) rotate(-8deg)`, transformOrigin: 'right center', borderRadius: 2 }} />
        </span>
      </div>
      {/* offers: secondary, never summed */}
      <div dir="rtl" style={{ position: 'absolute', left: PR, top: Y.offers, transform: 'translate(-100%, -50%)', display: 'flex', alignItems: 'center', gap: 26, whiteSpace: 'nowrap' }}>
        {[campaign.offers.studentDiscount.label, campaign.offers.cashback.label].map((o, i) => {
          const a = brandEase(clamp((t - N.offers[i]) / 0.5))
          return (
            <span key={o} style={{ display: 'inline-flex', alignItems: 'center', gap: 10, opacity: a, transform: `translateY(${(1 - a) * 12}px)`, fontFamily: font.ui, fontWeight: 500, fontSize: sizes.offer, color: color.ink,
              padding: `${sizes.offer * 0.32}px ${sizes.offer * 0.7}px`, borderRadius: radius.pill, border: '1px solid rgba(82,52,183,.28)', background: 'rgba(82,52,183,.05)' }}>
              <i style={{ width: 8, height: 8, borderRadius: 2, background: color.violet, display: 'block', transform: 'rotate(45deg)' }} />{o}
            </span>
          )
        })}
      </div>
      {/* register + url */}
      <div dir="rtl" style={{ position: 'absolute', left: PR, top: Y.cta, transform: 'translate(-100%, -50%)', display: 'flex', alignItems: 'center', gap: 36, whiteSpace: 'nowrap' }}>
        <div style={{ position: 'relative', overflow: 'hidden', transform: `scale(${(0.86 + 0.14 * btnIn) * (1 - 0.05 * press)})`, transformOrigin: 'right center', opacity: clamp(btnIn * 2),
          background: color.violet, color: color.white, borderRadius: radius.button, padding: `${sizes.btn * 0.52}px ${sizes.btn * 1.25}px`, fontFamily: font.ui, fontWeight: 700, fontSize: sizes.btn,
          boxShadow: `0 ${18 - 10 * press}px ${36 - 16 * press}px rgba(82,52,183,.32)`, display: 'flex', alignItems: 'center', gap: 16 }}>
          {campaign.copy.cta}
          <svg width={sizes.btn * 0.62} height={sizes.btn * 0.62} viewBox="0 0 24 24"><path d="M15 5 L8 12 L15 19" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <div style={{ position: 'absolute', top: 0, bottom: 0, width: 80, left: lerp(-120, 520, inOut(clamp((t - N.press) / 0.6))), background: 'linear-gradient(90deg, transparent, rgba(255,255,255,.35), transparent)', transform: 'skewX(-25deg)' }} />
        </div>
        <span style={{ fontFamily: font.code, fontWeight: 700, fontSize: sizes.url, color: color.ink, opacity: urlIn, transform: `translateX(${(1 - urlIn) * -20}px)`, direction: 'ltr', letterSpacing: '0.02em' }}>{campaign.website}</span>
      </div>
      <div dir="rtl" style={{ position: 'absolute', left: PR, top: Y.fine, transform: 'translate(-100%, -50%)', opacity: fineIn * 0.9, fontFamily: font.ui, fontWeight: 400, fontSize: sizes.fine, color: color.mutedOnPaper, whiteSpace: 'nowrap' }}>
        {campaign.copy.finePrint}
      </div>
    </AbsoluteFill>
  )
}
