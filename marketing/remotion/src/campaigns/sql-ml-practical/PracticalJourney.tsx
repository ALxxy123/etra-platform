import React from 'react';
import { AbsoluteFill, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { Audio } from '@remotion/media';
import { z } from 'zod';
import { brand, copy } from './config/campaign';
import { B } from './animations/beats';
import { mainCues, cutCues, CUT_VO_START } from './config/subtitles';
import { Backdrop, Chip, Ltr, Stage } from './components/ui';
import { Subtitles } from './components/Subtitles';
import { PracticalDataWorkspace } from './scenes/PracticalDataWorkspace';
import { Captions } from './scenes/Captions';
import { TrainingSchedule } from './scenes/TrainingSchedule';
import { CampaignEndCard } from './scenes/CampaignEndCard';
import { EtraLogo } from '../../shared/brand/EtraLogo';
import { AR } from '../../shared/brand/fonts';
import { EASE_IN_OUT, maskReveal, mix, prog } from '../../shared/motion';
import { regions, useFormat } from '../../shared/motion/layout';

export const journeySchema = z.object({
  subtitles: z.boolean(),
  /** audio bed for Studio preview / direct renders. Final deliverables are rendered muted and muxed by scripts/render_all.sh. */
  audio: z.enum(['none', 'full', 'noMusic', 'noVO']),
});
export type JourneyProps = z.infer<typeof journeySchema>;

const AUDIO_FILE: Record<Exclude<JourneyProps['audio'], 'none'>, string> = {
  full: 'audio/mix/main_full.wav',
  noMusic: 'audio/mix/main_no_music.wav',
  noVO: 'audio/mix/main_no_vo.wav',
};

const Disclaimer: React.FC<{ from: number; to: number }> = ({ from, to }) => {
  const f = useCurrentFrame();
  const fmt = useFormat();
  const d = regions[fmt].disclaimer;
  const t = prog(f, from, 30) * (1 - prog(f, to - 20, 20));
  if (t <= 0) return null;
  return (
    <div style={{ position: 'absolute', right: d.right, top: d.y, opacity: t * 0.9 }}>
      <Chip tone="neutral" size={d.size}>
        {copy.disclaimer}
      </Chip>
    </div>
  );
};

const TopLogo: React.FC<{ until: number }> = ({ until }) => {
  const f = useCurrentFrame();
  const fmt = useFormat();
  const l = regions[fmt].logo;
  const t = prog(f, 0, 30) * (1 - prog(f, until - 10, 20, EASE_IN_OUT));
  if (t <= 0) return null;
  return (
    <div style={{ position: 'absolute', left: l.x, top: l.y, opacity: t }}>
      <EtraLogo height={l.h} />
    </div>
  );
};

/* ===================== ETRA-SQL-ML-PracticalJourney ===================== */
export const PracticalJourney: React.FC<JourneyProps> = ({ subtitles, audio }) => {
  const f = useCurrentFrame();
  const fmt = useFormat();
  return (
    <AbsoluteFill style={{ background: brand.surface, overflow: 'hidden' }}>
      <Backdrop />
      {f < B.stageOut + 40 && (
        <Stage rect={regions[fmt].stage} clip={36}>
          <PracticalDataWorkspace />
        </Stage>
      )}
      <Captions format={fmt} />
      <Disclaimer from={300} to={B.stageOut + 10} />
      <TrainingSchedule format={fmt} />
      <CampaignEndCard format={fmt} />
      <TopLogo until={B.s4} />
      {subtitles && <Subtitles cues={mainCues} format={fmt} />}
      {audio !== 'none' && <Audio src={staticFile(AUDIO_FILE[audio])} />}
    </AbsoluteFill>
  );
};

/* ========================= 15 s cutdown (900 f) ========================= */
// Montage of the main film's own frames (time-shifted, never re-styled) + the same end card.
//  0–150   S1: dataset splits into scattered tables   (main 250→400)  «من جداول متفرقة…»
//  150–300 P4: pipeline → prediction (69% complete by 236) (main 1672→1790) «إلى نموذج يتنبأ.»
//  280–900 end card, complete by ~382 (6.4 s) → 8.6 s hold
export const CUT = { segA: { at: 0, src: 250, len: 152 }, segB: { at: 150, src: 1672, len: 150 }, card: 282, pulse: CUT_VO_START + 556, sig: 640 };

export const Cutdown15: React.FC<JourneyProps> = ({ subtitles, audio }) => {
  const f = useCurrentFrame();
  const fmt = useFormat();
  const r = regions[fmt].caption;
  const size = fmt === 'square' ? 58 : fmt === 'landscape' ? 84 : 96;
  const stageOut = prog(f, CUT.card - 16, 24, EASE_IN_OUT);
  const segBIn = prog(f, CUT.segB.at - 4, 16, EASE_IN_OUT);
  return (
    <AbsoluteFill style={{ background: brand.surface, overflow: 'hidden' }}>
      <Backdrop />
      <div style={{ position: 'absolute', inset: 0, opacity: 1 - stageOut, scale: String(mix(1, 0.97, stageOut)) }}>
        {f < CUT.segB.at + 10 && (
          <div style={{ position: 'absolute', inset: 0, opacity: 1 - segBIn }}>
            <Sequence from={CUT.segA.at - CUT.segA.src} layout="none">
              <Stage rect={regions[fmt].stage} clip={36}>
                <PracticalDataWorkspace />
              </Stage>
            </Sequence>
          </div>
        )}
        {f >= CUT.segB.at - 6 && f < CUT.card + 20 && (
          <div style={{ position: 'absolute', inset: 0, opacity: segBIn }}>
            <Sequence from={CUT.segB.at - CUT.segB.src} layout="none">
              <Stage rect={regions[fmt].stage} clip={36}>
                <PracticalDataWorkspace />
              </Stage>
            </Sequence>
          </div>
        )}
        <div style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, direction: 'rtl', textAlign: 'right', fontFamily: AR, fontWeight: 900, fontSize: size, lineHeight: 1.18, color: brand.ink }}>
          <div style={{ ...maskReveal(f, 8, 40), opacity: 1 - 0.55 * prog(f, CUT.segB.at, 20) }}>{copy.tagline.a}</div>
          <div style={{ ...maskReveal(f, CUT.segB.at + 4, 40), color: brand.primary }}>{copy.tagline.b}</div>
        </div>
      </div>
      <Disclaimer from={30} to={CUT.card} />
      <CampaignEndCard format={fmt} startFrame={CUT.card} pulseAt={CUT.pulse} signatureAt={CUT.sig} />
      <TopLogo until={CUT.card} />
      {subtitles && <Subtitles cues={cutCues} format={fmt} />}
      {audio !== 'none' && <Audio src={staticFile('audio/mix/cut15_full.wav')} />}
    </AbsoluteFill>
  );
};

/* ================================ Covers ================================ */
export const Cover: React.FC = () => {
  const fmt = useFormat();
  const r = regions[fmt].caption;
  const big = fmt === 'landscape' ? 82 : 100;
  return (
    <AbsoluteFill style={{ background: brand.surface, overflow: 'hidden' }}>
      <Backdrop />
      {/* time-shift the workspace to its prediction moment (frame 1790) */}
      <Sequence from={-1790} layout="none">
        <Stage rect={regions[fmt].stage} clip={36}>
          <PracticalDataWorkspace />
        </Stage>
      </Sequence>
      <div style={{ position: 'absolute', left: r.x, top: r.y - (fmt === 'portrait' ? 20 : 0), width: r.w, direction: 'rtl', textAlign: 'right' }}>
        <div style={{ fontFamily: AR, fontSize: big * 0.36, fontWeight: 700, color: brand.primary }}>
          معسكر إترا · <Ltr>SQL</Ltr> بشكل عملي
        </div>
        <div style={{ fontFamily: AR, fontWeight: 900, fontSize: big, lineHeight: 1.15, color: brand.ink, marginTop: 14 }}>
          {copy.tagline.a}
          <br />
          <span style={{ color: brand.primary }}>{copy.tagline.b}</span>
        </div>
        <div style={{ display: 'flex', gap: 12, marginTop: 26, direction: 'rtl' }}>
          <Chip tone="solid" size={big * 0.27}>
            {copy.s4.dates}
          </Chip>
          <Chip tone="violet" size={big * 0.27}>
            95 ريال
          </Chip>
        </div>
      </div>
      <div style={{ position: 'absolute', left: regions[fmt].logo.x, top: regions[fmt].logo.y }}>
        <EtraLogo height={regions[fmt].logo.h * 1.2} />
      </div>
    </AbsoluteFill>
  );
};

