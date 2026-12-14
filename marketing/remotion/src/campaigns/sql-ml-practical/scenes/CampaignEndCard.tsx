import React from 'react';
import { useCurrentFrame } from 'remotion';
import { brand, copy, facts } from '../config/campaign';
import { B } from '../animations/beats';
import { AR, MONO } from '../../../shared/brand/fonts';
import { EASE_IN_OUT, EASE_SETTLE, maskReveal, mix, prog } from '../../../shared/motion';
import { Format, pick } from '../../../shared/motion/layout';
import { EtraLogo } from '../../../shared/brand/EtraLogo';
import { Chip, Ltr, ui } from '../components/ui';

/**
 * Scene 04 — end card. Fully built by ~2384 (39.7 s) and held untouched to 2700 (45 s):
 * > 5 s complete hold. The CTA is shown only while enrollment is open (facts.enrollmentOpen).
 */
export const CampaignEndCard: React.FC<{ format: Format; startFrame?: number; pulseAt?: number; signatureAt?: number }> = ({
  format,
  startFrame = B.s4,
  pulseAt = B.ctaPulse,
  signatureAt = B.signature,
}) => {
  const f = useCurrentFrame();
  if (f < startFrame - 4) return null;
  const at = (i: number) => startFrame + i * B.s4Step;
  const el = (i: number): React.CSSProperties => {
    const t = prog(f, at(i), 32, EASE_SETTLE);
    return { opacity: t, translate: `0px ${mix(24, 0, t)}px` };
  };
  const ctaPulse = prog(f, pulseAt, 10) - prog(f, pulseAt + 12, 24);
  const sig = prog(f, signatureAt, 18) - prog(f, signatureAt + 20, 40);

  const L = pick(format, {
    portrait: { x: 100, y: 330, w: 880, logo: 70, kicker: 38, title: 82, sub: 64, chip: 24, price: 200, cur: 46, was: 34, cta: 44, ctaH: 116, url: 32, gapBig: 46 },
    landscape: { x: 980, y: 150, w: 800, logo: 58, kicker: 32, title: 66, sub: 52, chip: 21, price: 170, cur: 40, was: 30, cta: 38, ctaH: 100, url: 28, gapBig: 30 },
    square: { x: 80, y: 90, w: 920, logo: 46, kicker: 26, title: 54, sub: 42, chip: 17, price: 120, cur: 32, was: 24, cta: 30, ctaH: 78, url: 22, gapBig: 18 },
  });

  const Title = (
    <>
      <div style={{ ...el(0), display: 'flex', justifyContent: 'flex-start', direction: 'rtl' }}>
        <div style={{ filter: `drop-shadow(0 0 ${18 * sig}px rgba(158,89,205,${0.55 * sig}))` }}>
          <EtraLogo height={L.logo} />
        </div>
      </div>
      <div style={{ height: L.gapBig }} />
      <div style={{ ...el(1), fontFamily: AR, fontSize: L.kicker, fontWeight: 700, color: brand.primary }}>{copy.s4.kicker}</div>
      <div style={{ fontFamily: AR, fontSize: L.title, fontWeight: 900, color: brand.ink, lineHeight: 1.16, letterSpacing: -0.5, marginTop: 8 }}>
        <div style={maskReveal(f, at(2), 40)}>من قاعدة البيانات</div>
        <div style={maskReveal(f, at(3), 40)}>إلى نموذج تعلم آلي</div>
      </div>
      <div style={{ ...el(4), fontFamily: AR, fontSize: L.sub, fontWeight: 800, color: brand.primary, marginTop: 10 }}>
        <Ltr>SQL</Ltr> بشكل عملي
      </div>
      <div style={{ ...el(5), display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: L.gapBig * 0.7, direction: 'rtl' }}>
        <Chip tone="solid" size={L.chip}>
          {copy.s4.dates}
        </Chip>
        <Chip tone="violet" size={L.chip}>
          {facts.days} أيام · {facts.totalHours} ساعات
        </Chip>
        <Chip tone="violet" size={L.chip}>
          {facts.delivery}
        </Chip>
      </div>
    </>
  );

  const Offer = (
    <>
      <div style={{ ...el(6), display: 'flex', alignItems: 'flex-end', gap: 22, direction: 'rtl' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
          <span style={{ fontFamily: AR, fontWeight: 900, fontSize: L.price, color: brand.ink, lineHeight: 0.9, letterSpacing: -4 }}>{copy.s4.price}</span>
          <span style={{ fontFamily: AR, fontWeight: 800, fontSize: L.cur, color: brand.ink }}>{copy.s4.currency}</span>
        </div>
        <div style={{ fontFamily: AR, fontSize: L.was, fontWeight: 500, color: ui.textMuted, paddingBottom: L.price * 0.1, position: 'relative' }}>
          بدلًا من{' '}
          <span style={{ position: 'relative', display: 'inline-block' }}>
            {facts.compareAtSar} ريال
            <span
              style={{
                position: 'absolute',
                left: -4,
                right: -4,
                top: '52%',
                height: 3,
                background: brand.warning,
                borderRadius: 2,
                transformOrigin: 'right center',
                scale: `${prog(f, at(6) + 16, 24, EASE_IN_OUT)} 1`,
              }}
            />
          </span>
        </div>
      </div>
      {facts.enrollmentOpen && (
        <div style={{ ...el(7), marginTop: L.gapBig, display: 'flex', direction: 'rtl' }}>
          <div
            style={{
              height: L.ctaH,
              padding: `0 ${L.ctaH * 0.55}px`,
              borderRadius: brand.radiusButton * (L.ctaH / 48),
              background: brand.gradient,
              display: 'flex',
              alignItems: 'center',
              gap: 18,
              color: '#fff',
              fontFamily: AR,
              fontWeight: 800,
              fontSize: L.cta,
              boxShadow: `0 24px 50px -18px rgba(82,52,183,0.65), 0 0 0 ${8 * ctaPulse}px rgba(158,89,205,${0.25 * ctaPulse})`,
              scale: String(1 + 0.025 * ctaPulse),
            }}
          >
            {copy.s4.cta}
            <svg width={L.cta * 0.8} height={L.cta * 0.8} viewBox="0 0 24 24">
              <path d="M15 5l-7 7 7 7" fill="none" stroke="#fff" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        </div>
      )}
      <div style={{ ...el(7), marginTop: L.gapBig * 0.6, fontFamily: MONO, fontSize: L.url, fontWeight: 700, color: brand.primary, direction: 'ltr', textAlign: 'right' }}>
        {copy.s4.url}
      </div>
    </>
  );

  if (format === 'landscape') {
    return (
      <div style={{ position: 'absolute', inset: 0 }}>
        <div style={{ position: 'absolute', left: L.x, top: L.y, width: L.w, direction: 'rtl', textAlign: 'right' }}>{Title}</div>
        <div
          style={{
            position: 'absolute',
            left: 150,
            top: 300,
            width: 720,
            padding: '56px 60px',
            boxSizing: 'border-box',
            borderRadius: brand.radiusCardLg * 1.6,
            background: '#fff',
            boxShadow: ui.shadow,
            direction: 'rtl',
            textAlign: 'right',
            opacity: prog(f, at(5), 32, EASE_SETTLE),
          }}
        >
          {Offer}
        </div>
      </div>
    );
  }

  return (
    <div style={{ position: 'absolute', left: L.x, top: L.y, width: L.w, direction: 'rtl', textAlign: 'right' }}>
      {Title}
      <div style={{ height: format === 'square' ? 26 : 70 }} />
      {Offer}
    </div>
  );
};
