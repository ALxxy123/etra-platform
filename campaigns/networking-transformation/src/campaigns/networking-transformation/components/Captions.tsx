import React from 'react'
import { AbsoluteFill } from 'remotion'
import { timeline } from '../config'
import { color, font, radius } from '../../../shared/brand/tokens'
import { clamp } from '../../../shared/motion/motion'
import { pick, useFormat, useT } from '../../../shared/format/format'

/** burned-in Arabic subtitles — the same cues as the .srt (timeline.captions, from the Scribe word times) */
export const Captions: React.FC = () => {
  const t = useT(); const f = useFormat()
  const cues = timeline.captions as [string, number, number][]
  // same in/out times as the .srt: a cue ends at b + 0.25, or just before the next cue starts
  const endOf = (i: number) => i === cues.length - 1 ? cues[i][2] + 0.25 : Math.min(cues[i][2] + 0.25, cues[i + 1][1] - 0.09)
  const i = cues.findIndex(([, a], n) => t >= a - 0.05 && t <= endOf(n))
  if (i < 0) return <AbsoluteFill />
  const [text, a] = cues[i], e = endOf(i)
  const op = Math.min(clamp((t - a + 0.05) / 0.1), 1 - clamp((t - e + 0.1) / 0.1))
  return (
    <AbsoluteFill>
      <div dir="rtl" style={{ position: 'absolute', left: '50%', top: pick(f, 1590, 1000, 1004), transform: 'translate(-50%, -50%)', opacity: op, whiteSpace: 'nowrap',
        padding: pick(f, '12px 28px 16px', '10px 26px 14px', '10px 24px 14px'), borderRadius: radius.button, background: 'rgba(17,16,22,.78)',
        fontFamily: font.ui, fontWeight: 700, fontSize: pick(f, 44, 40, 38), color: color.white, lineHeight: 1.25 }}>{text}</div>
    </AbsoluteFill>
  )
}
