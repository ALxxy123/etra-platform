import React from 'react';
import { useCurrentFrame } from 'remotion';
import { brand, copy } from '../config/campaign';
import { B } from '../animations/beats';
import { AR, MONO } from '../../../shared/brand/fonts';
import { EASE_IN_OUT, EASE_SETTLE, maskReveal, mix, prog } from '../../../shared/motion';
import { Format, pick, regions } from '../../../shared/motion/layout';
import { Mixed, ui } from '../components/ui';

/**
 * Editorial captions for Scene 01 and the four phases. Short, large, RTL.
 * Each format has its own type scale (no scaling of a single layout).
 */
const hasArabic = (s: string) => /[؀-ۿ]/.test(s);

const PHASES = [
  { from: B.p1, to: B.p2 },
  { from: B.p2, to: B.p3 },
  { from: B.p3, to: B.p4 },
  { from: B.p4, to: B.stageOut },
];

export const Captions: React.FC<{ format: Format }> = ({ format }) => {
  const f = useCurrentFrame();
  const r = regions[format].caption;
  const t = pick(format, {
    portrait: { l1: 44, l2: 96, title: 84, sub: 27, kicker: 26, gap: 22 },
    landscape: { l1: 40, l2: 84, title: 72, sub: 25, kicker: 24, gap: 20 },
    square: { l1: 28, l2: 58, title: 54, sub: 20, kicker: 19, gap: 10 },
  });

  // ---------- Scene 01 ----------
  const s1Out = prog(f, B.p1 - 14, 26, EASE_IN_OUT);
  const s1 =
    f < B.p1 + 14 ? (
      <div style={{ position: 'absolute', inset: 0, opacity: 1 - s1Out, translate: `0px ${-24 * s1Out}px` }}>
        <div style={{ fontFamily: AR, fontSize: t.l1, fontWeight: 500, color: ui.textMuted, direction: 'rtl', ...maskReveal(f, 24, 40) }}>{copy.s1.line1}</div>
        <div style={{ height: t.gap }} />
        <div style={{ fontFamily: AR, fontSize: t.l2, fontWeight: 900, color: brand.ink, direction: 'rtl', lineHeight: 1.18, letterSpacing: -0.5 }}>
          {format === 'square' ? (
            <div style={maskReveal(f, B.readyChip - 4, 44)}>
              {copy.s1.line2a} <span style={{ color: brand.primary }}>{copy.s1.line2b}</span>
            </div>
          ) : (
            <>
              <div style={maskReveal(f, B.readyChip - 4, 44)}>{copy.s1.line2a}</div>
              <div style={{ ...maskReveal(f, B.readyChip + 10, 44), color: brand.primary }}>{copy.s1.line2b}</div>
            </>
          )}
        </div>
      </div>
    ) : null;

  // ---------- Phases ----------
  const phases = PHASES.map((p, i) => {
    if (f < p.from - 2 || f > p.to + 20) return null;
    const ph = copy.phases[i];
    const outT = prog(f, p.to - 12, 24, EASE_IN_OUT);
    const s = p.from + 4;
    return (
      <div key={i} style={{ position: 'absolute', inset: 0, opacity: 1 - outT, translate: `0px ${-24 * outT}px` }}>
        <PhaseKicker f={f} index={i} start={s} size={t.kicker} />
        <div style={{ height: t.gap }} />
        <div style={{ fontFamily: AR, fontSize: t.title, fontWeight: 900, color: brand.ink, direction: 'rtl', lineHeight: 1.15, letterSpacing: -0.5, ...maskReveal(f, s + 8, 44) }}>
          <Mixed text={ph.title} />
        </div>
        <div
          style={{
            marginTop: t.gap * 0.7,
            fontFamily: hasArabic(ph.sub) ? AR : MONO,
            fontSize: hasArabic(ph.sub) ? t.sub * 1.2 : t.sub,
            fontWeight: hasArabic(ph.sub) ? 500 : 600,
            color: hasArabic(ph.sub) ? ui.textMuted : brand.primary,
            direction: hasArabic(ph.sub) ? 'rtl' : 'ltr',
            textAlign: 'right',
            opacity: prog(f, s + 22, 30),
            translate: `0px ${mix(14, 0, prog(f, s + 22, 30))}px`,
          }}
        >
          {ph.sub}
        </div>
      </div>
    );
  });

  return (
    <div style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, textAlign: 'right' }}>
      {s1}
      {phases}
    </div>
  );
};

const PhaseKicker: React.FC<{ f: number; index: number; start: number; size: number }> = ({ f, index, start, size }) => {
  const t = prog(f, start, 30, EASE_SETTLE);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: size * 0.7, direction: 'rtl', opacity: t }}>
      <div style={{ fontFamily: MONO, fontSize: size, fontWeight: 800, color: brand.primary, direction: 'ltr' }}>
        {String(index + 1).padStart(2, '0')}
        <span style={{ color: '#B9B4CB' }}> / 04</span>
      </div>
      <div style={{ display: 'flex', gap: 6, direction: 'rtl' }}>
        {[0, 1, 2, 3].map((k) => {
          const fill = k < index ? 1 : k === index ? prog(f, start + 6, 40, EASE_IN_OUT) : 0;
          return (
            <div key={k} style={{ width: size * 1.9, height: 6, borderRadius: 3, background: brand.tagPurple, overflow: 'hidden', direction: 'rtl' }}>
              <div style={{ width: `${fill * 100}%`, height: '100%', background: brand.gradient, borderRadius: 3 }} />
            </div>
          );
        })}
      </div>
    </div>
  );
};
