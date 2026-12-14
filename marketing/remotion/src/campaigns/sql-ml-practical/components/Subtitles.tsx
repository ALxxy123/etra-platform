import React from 'react';
import { useCurrentFrame } from 'remotion';
import { AR } from '../../../shared/brand/fonts';
import { prog } from '../../../shared/motion';
import { Format, pick, regions } from '../../../shared/motion/layout';
import { Cue } from '../config/subtitles';
import { Mixed } from './ui';

/** Burned-in Arabic subtitles: dark ink pill, centered in the per-format subtitle zone. */
export const Subtitles: React.FC<{ cues: Cue[]; format: Format }> = ({ cues, format }) => {
  const f = useCurrentFrame();
  const cue = cues.find((c) => f >= c.from && f < c.to);
  if (!cue) return null;
  const r = regions[format].subtitle;
  const size = pick(format, { portrait: 44, landscape: 40, square: 34 });
  const t = Math.min(prog(f, cue.from, 6), 1 - prog(f, cue.to - 6, 6));
  return (
    <div style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div
        style={{
          fontFamily: AR,
          fontWeight: 700,
          fontSize: size,
          lineHeight: 1.35,
          color: '#fff',
          background: 'rgba(23,20,31,0.86)',
          padding: `${size * 0.22}px ${size * 0.6}px`,
          borderRadius: size * 0.4,
          direction: 'rtl',
          textAlign: 'center',
          maxWidth: r.w,
          opacity: t,
        }}
      >
        <Mixed text={cue.text} latinStyle={{ fontFamily: AR }} />
      </div>
    </div>
  );
};
