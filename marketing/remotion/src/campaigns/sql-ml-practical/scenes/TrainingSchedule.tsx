import React from 'react';
import { useCurrentFrame } from 'remotion';
import { brand, copy, dailyPlan, facts } from '../config/campaign';
import { B } from '../animations/beats';
import { AR, MONO } from '../../../shared/brand/fonts';
import { EASE_IN_OUT, EASE_SETTLE, maskReveal, mix, prog } from '../../../shared/motion';
import { Format, pick } from '../../../shared/motion/layout';
import { Chip, Mixed, ui } from '../components/ui';

/**
 * Scene 03 — editorial schedule. Big type for 5 and 10, a horizontal 5-day calendar (RTL:
 * day 1 on the right) and ONE project bar that grows day by day under it.
 * Topics are the official daily plan (config/campaign.ts → dailyPlan).
 */
export const TrainingSchedule: React.FC<{ format: Format }> = ({ format }) => {
  const f = useCurrentFrame();
  if (f < B.s3 - 10 || f > B.s4 + 40) return null;

  const L = pick(format, {
    portrait: { box: { x: 90, y: 290, w: 900 }, head: 70, chip: 26, num: 290, unit: 60, sub: 30, numGap: 44, calY: 900, cardH: 360, cardFont: 27, dateFont: 66, wdFont: 23, barY: 1290, label: 32, numRowH: 380 },
    landscape: { box: { x: 150, y: 96, w: 1620 }, head: 50, chip: 22, num: 200, unit: 50, sub: 26, numGap: 60, calY: 520, cardH: 240, cardFont: 23, dateFont: 52, wdFont: 20, barY: 800, label: 28, numRowH: 250 },
    square: { box: { x: 70, y: 104, w: 940 }, head: 34, chip: 17, num: 140, unit: 36, sub: 21, numGap: 24, calY: 470, cardH: 220, cardFont: 19, dateFont: 42, wdFont: 17, barY: 728, label: 22, numRowH: 190 },
  });

  const inT = prog(f, B.s3, 30, EASE_IN_OUT);
  const outT = prog(f, B.s3Out, 30, EASE_IN_OUT);
  const gap = format === 'square' ? 10 : 14;
  const cardW = (L.box.w - gap * 4) / 5;

  const chips = [facts.level, facts.delivery];

  const Num: React.FC<{ n: string; unit: string; sub?: string[]; at: number }> = ({ n, unit, sub, at }) => {
    const t = prog(f, at, 40, EASE_SETTLE);
    return (
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 18, direction: 'rtl', opacity: t }}>
        <div
          style={{
            fontFamily: AR,
            fontWeight: 900,
            fontSize: L.num,
            lineHeight: 0.82,
            letterSpacing: -6,
            background: brand.gradient,
            WebkitBackgroundClip: 'text',
            backgroundClip: 'text',
            color: 'transparent',
            ...maskReveal(f, at, 44),
          }}
        >
          {n}
        </div>
        <div style={{ paddingBottom: L.num * 0.06, translate: `0px ${mix(16, 0, t)}px` }}>
          <div style={{ fontFamily: AR, fontSize: L.unit, fontWeight: 800, color: brand.ink, lineHeight: 1.1 }}>{unit}</div>
          {sub?.map((line, k) => (
            <div key={line} style={{ fontFamily: AR, fontSize: L.sub, fontWeight: k ? 500 : 700, color: k ? ui.textMuted : brand.ink, marginTop: k ? 2 : 8, whiteSpace: 'nowrap', opacity: prog(f, at + 18 + k * 8, 30) }}>
              {line}
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div style={{ position: 'absolute', inset: 0, opacity: inT * (1 - outT), translate: `0px ${-30 * outT}px` }}>
      <div style={{ position: 'absolute', left: L.box.x, top: L.box.y, width: L.box.w }}>
        {/* audience (headline) & level */}
        <div style={{ fontFamily: AR, fontSize: L.head, fontWeight: 900, color: brand.ink, direction: 'rtl', lineHeight: 1.2, ...maskReveal(f, B.s3Chips - 6, 40) }}>
          {copy.s3.audience}
        </div>
        <div style={{ display: 'flex', gap: 12, direction: 'rtl', flexWrap: 'wrap', marginTop: format === 'square' ? 10 : 18 }}>
          {chips.map((c, i) => {
            const t = prog(f, B.s3Chips + 14 + i * 8, 30, EASE_SETTLE);
            return (
              <div key={c} style={{ opacity: t, translate: `0px ${mix(16, 0, t)}px` }}>
                <Chip tone={i === 0 ? 'solid' : 'violet'} size={L.chip}>
                  {c}
                </Chip>
              </div>
            );
          })}
        </div>

        {/* big numbers */}
        <div style={{ display: 'flex', gap: L.numGap, direction: 'rtl', marginTop: format === 'square' ? 12 : 30, height: L.numRowH, alignItems: 'center' }}>
          <Num n={String(facts.days)} unit={copy.s3.days} at={B.s3Days} />
          <div style={{ width: 2, alignSelf: 'stretch', margin: '30px 0', background: ui.lineStrong, opacity: prog(f, B.s3Hours - 10, 30) }} />
          <Num n={String(facts.totalHours)} unit="ساعات" sub={['تدريبية مباشرة', copy.s3.perDay]} at={B.s3Hours} />
        </div>
      </div>

      {/* 5-day calendar */}
      <div style={{ position: 'absolute', left: L.box.x, top: L.calY, width: L.box.w, display: 'flex', gap, direction: 'rtl' }}>
        {dailyPlan.map((d, i) => {
          const t = prog(f, B.s3Calendar + i * 9, 36, EASE_SETTLE);
          const lit = prog(f, B.s3Calendar + 24 + i * 16, 20);
          return (
            <div
              key={d.day}
              style={{
                width: cardW,
                height: L.cardH,
                borderRadius: 18,
                background: '#fff',
                boxShadow: ui.shadowSoft,
                padding: format === 'square' ? '14px 14px' : '20px 20px',
                boxSizing: 'border-box',
                opacity: t,
                translate: `0px ${mix(28, 0, t)}px`,
                direction: 'rtl',
                display: 'flex',
                flexDirection: 'column',
                outline: `2px solid rgba(82,52,183,${0.35 * lit})`,
                outlineOffset: -2,
              }}
            >
              <div style={{ fontFamily: AR, fontSize: L.wdFont, fontWeight: 500, color: ui.textMuted }}>
                {d.weekday}
              </div>
              <div style={{ fontFamily: AR, fontWeight: 900, fontSize: L.dateFont, color: brand.primary, lineHeight: 1.05, marginTop: 4 }}>{d.date}</div>
              <div style={{ fontFamily: AR, fontWeight: 700, fontSize: L.wdFont, color: brand.ink }}>ديسمبر</div>
              <div style={{ flex: 1 }} />
              <div style={{ fontFamily: AR, fontSize: L.cardFont, fontWeight: 700, color: brand.ink, lineHeight: 1.3 }}>
                <Mixed text={d.label} latinStyle={{ fontFamily: AR }} />
              </div>
            </div>
          );
        })}
      </div>

      {/* one project, growing day by day */}
      <div style={{ position: 'absolute', left: L.box.x, top: L.barY, width: L.box.w, direction: 'rtl', opacity: prog(f, B.s3Calendar + 10, 30) }}>
        <div style={{ display: 'flex', gap, height: format === 'square' ? 40 : 52 }}>
          {dailyPlan.map((d, i) => {
            const fill = prog(f, B.s3Calendar + 24 + i * 16, 22, EASE_IN_OUT);
            return (
              <div key={d.tag} style={{ width: cardW, borderRadius: 12, background: brand.tagPurple, position: 'relative', overflow: 'hidden' }}>
                <div style={{ position: 'absolute', top: 0, bottom: 0, right: 0, width: `${fill * 100}%`, background: brand.gradient, borderRadius: 12 }} />
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontFamily: MONO,
                    fontWeight: 800,
                    fontSize: format === 'square' ? 15 : 19,
                    color: fill > 0.55 ? '#fff' : brand.primary,
                  }}
                >
                  {d.tag}
                </div>
              </div>
            );
          })}
        </div>
        <div style={{ marginTop: 16, fontFamily: AR, fontSize: L.label, fontWeight: 700, color: brand.ink, display: 'flex', alignItems: 'center', gap: 12, opacity: prog(f, B.s3Calendar + 30, 30) }}>
          <span style={{ width: 12, height: 12, borderRadius: 6, background: brand.secondary, display: 'inline-block' }} />
          {copy.s3.project}
        </div>
      </div>
    </div>
  );
};
