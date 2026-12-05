import React from 'react'
import { AbsoluteFill } from 'remotion'
import { campaign } from '../config/campaign'
import timeline from '../config/timeline.json'
import { color, font, radius } from '../brand/tokens'
import { brandEase, clamp, inOut, lerp } from '../animations/motion'
import { KineticText, Logo, pick, Riyal, useFormat, useT } from '../components/core'

const C = timeline.cta

export const CTA: React.FC = () => {
  const t = useT(); const f = useFormat()
  const [s0] = timeline.scenes.cta
  if (t < s0 - 0.15) return null
  // paper reveal: an expanding circle from the point the network converged into
  const center = [pick(f, 540, 960, 540), pick(f, 980, 540, 540)]
  const rv = inOut(clamp((t - (s0 - 0.1)) / 0.55))
  const R = Math.hypot(pick(f, 1080, 1920, 1080), pick(f, 1920, 1080, 1080)) * rv
  const L = pick(f,
    { logoY: 360, logoW: 420, t1: 600, t2: 700, priceY: 900, offers: 1100, offerDir: 'col', btnY: 1340, urlY: 1450, fineY: 1560 },
    { logoY: 130, logoW: 360, t1: 290, t2: 380, priceY: 545, offers: 690, offerDir: 'row', btnY: 840, urlY: 940, fineY: 1020 },
    { logoY: 115, logoW: 330, t1: 265, t2: 352, priceY: 500, offers: 640, offerDir: 'row', btnY: 790, urlY: 885, fineY: 960 })
  const a = (at: number, d = 0.6) => brandEase(clamp((t - at) / d))
  const price = a(C.price), stu = a(C.student), cb = a(C.cashback), btn = a(C.button), url = a(C.url)
  const press = t > C.press && t < C.press + 0.22 ? 0.96 : 1
  const sig = clamp((t - C.signature) / 1.2)
  return (
    <AbsoluteFill style={{ clipPath: `circle(${R}px at ${center[0]}px ${center[1]}px)` }}>
      <AbsoluteFill style={{ background: color.paper }} />
      <AbsoluteFill style={{ opacity: 0.55, backgroundImage: 'linear-gradient(rgba(82,52,183,.06) 1px, transparent 1px), linear-gradient(90deg, rgba(82,52,183,.06) 1px, transparent 1px)', backgroundSize: '72px 72px', backgroundPosition: 'center' }} />
      <AbsoluteFill style={{ background: `radial-gradient(ellipse 60% 45% at 50% ${pick(f, 40, 45, 45)}%, rgba(158,89,205,.12) 0%, rgba(246,243,237,0) 70%)` }} />
      <Logo width={L.logoW} x={pick(f, 540, 960, 540)} y={L.logoY} reveal={a(C.logo, 0.9)} glow={0.25 * Math.sin(sig * Math.PI)} />
      <KineticText text={campaign.bootcamp.titleLine1} t={t} at={C.title} size={pick(f, 84, 80, 70)} weight={900} x={pick(f, 540, 960, 540)} y={L.t1} color={color.ink} />
      <KineticText text={campaign.bootcamp.titleLine2} t={t} at={C.title + 0.12} size={pick(f, 64, 58, 52)} weight={700} x={pick(f, 540, 960, 540)} y={L.t2} color={color.ink} width={pick(f, 1000, 1600, 1000)} />
      {/* price */}
      <div dir="rtl" style={{ position: 'absolute', left: pick(f, 540, 960, 540), top: L.priceY, transform: `translate(-50%,-50%) translateY(${(1 - price) * 24}px)`, opacity: price, display: 'flex', alignItems: 'baseline', gap: pick(f, 22, 18, 16), fontFamily: font.ui, whiteSpace: 'nowrap' }}>
        <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: pick(f, 14, 12, 10), fontWeight: 900, fontSize: pick(f, 132, 116, 104), color: color.violet, lineHeight: 1, direction: 'rtl' }}>
          <bdi dir="ltr">{campaign.price.amount}</bdi><Riyal size={pick(f, 92, 80, 72)} c={color.violet} />
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 6, fontWeight: 500, fontSize: pick(f, 44, 36, 34), color: color.mutedOnPaper, textDecoration: 'line-through', textDecorationThickness: 3, direction: 'rtl' }}>
          <bdi dir="ltr">{campaign.price.compareAt}</bdi><Riyal size={pick(f, 32, 28, 26)} c={color.mutedOnPaper} />
        </span>
      </div>
      {/* offers — secondary */}
      <div dir="rtl" style={{ position: 'absolute', left: pick(f, 540, 960, 540), top: L.offers, transform: 'translate(-50%,-50%)', display: 'flex', flexDirection: L.offerDir === 'col' ? 'column' : 'row', gap: pick(f, 18, 18, 14), alignItems: 'center' }}>
        {[[campaign.offers.student.label, stu], [campaign.offers.cashback.label, cb]].map(([label, p]) => (
          <div key={label as string} style={{ opacity: p as number, transform: `translateY(${(1 - (p as number)) * 16}px) scale(${0.94 + 0.06 * (p as number)})`, padding: pick(f, '16px 34px', '13px 28px', '12px 24px'), borderRadius: radius.pill, background: color.lavenderPale, border: '1px solid rgba(82,52,183,.16)', fontFamily: font.ui, fontWeight: 700, fontSize: pick(f, 40, 32, 30), color: color.violet, whiteSpace: 'nowrap' }}>{label as string}</div>
        ))}
      </div>
      {/* register button — styled like the platform's primary button */}
      <div dir="rtl" style={{ position: 'absolute', left: pick(f, 540, 960, 540), top: L.btnY, transform: `translate(-50%,-50%) translateY(${(1 - btn) * 26}px) scale(${(0.9 + 0.1 * btn) * press})`, opacity: btn,
        display: 'flex', alignItems: 'center', gap: 16, padding: pick(f, '30px 76px', '22px 60px', '20px 56px'), borderRadius: radius.button + 4, background: `linear-gradient(180deg, #6243C9 0%, ${color.violet} 100%)`,
        boxShadow: `0 18px 40px rgba(82,52,183,.32), inset 0 1px 0 rgba(255,255,255,.25)`, fontFamily: font.ui, fontWeight: 900, fontSize: pick(f, 60, 46, 44), color: color.white, whiteSpace: 'nowrap', overflow: 'hidden' }}>
        {campaign.cta.button}
        <svg width={pick(f, 40, 32, 30)} height={pick(f, 40, 32, 30)} viewBox="0 0 24 24" fill="none"><path d="M19 12H5m0 0 6-6m-6 6 6 6" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
        {/* light sweep */}
        <span style={{ position: 'absolute', top: 0, bottom: 0, width: '30%', left: `${lerp(-40, 130, clamp((t - C.button - 0.4) / 0.9))}%`, background: 'linear-gradient(90deg, rgba(255,255,255,0), rgba(255,255,255,.35), rgba(255,255,255,0))', transform: 'skewX(-20deg)' }} />
      </div>
      <div style={{ position: 'absolute', left: pick(f, 540, 960, 540), top: L.urlY, transform: `translate(-50%,-50%) translateY(${(1 - url) * 14}px)`, opacity: url, fontFamily: font.ui, fontWeight: 900, fontSize: pick(f, 56, 44, 42), color: color.ink, letterSpacing: '0.01em', direction: 'ltr' }}>{campaign.cta.urlLabel}</div>
      <div dir="rtl" style={{ position: 'absolute', left: pick(f, 540, 960, 540), top: L.fineY, transform: 'translate(-50%,-50%)', opacity: 0.8 * url, fontFamily: font.ui, fontWeight: 500, fontSize: pick(f, 26, 22, 21), color: color.mutedOnPaper, whiteSpace: 'nowrap' }}>
        الخصم للطلاب الجامعيين {campaign.offers.student.note} · الكاش باك {campaign.offers.cashback.note}
      </div>
    </AbsoluteFill>
  )
}
