import React from 'react'
import { AbsoluteFill } from 'remotion'
import { C, timeline } from '../config'
import { font } from '../../../shared/brand/tokens'
import { clamp } from '../../../shared/motion/motion'
import { pick, useFormat, useT } from '../../../shared/format/format'

/** burned-in Arabic subtitles — the same cues and times as the .srt (timeline.captions, from the VO word times) */
export const Captions: React.FC = () => {
  const t = useT(); const f = useFormat()
  const cues = timeline.captions
  const endOf = (i: number) => (i === cues.length - 1 ? cues[i].end + 0.3 : Math.min(cues[i].end + 0.25, cues[i + 1].start - 0.09))
  const i = cues.findIndex((c, n) => t >= c.start - 0.05 && t <= endOf(n))
  if (i < 0) return <AbsoluteFill />
  const { text, start } = cues[i], e = endOf(i)
  const op = Math.min(clamp((t - start + 0.05) / 0.1), 1 - clamp((t - e + 0.1) / 0.1))
  return (
    <AbsoluteFill>
      <div dir="rtl" style={{ position: 'absolute', left: '50%', top: pick(f, 1700, 1008, 1024), transform: 'translate(-50%, -50%)', opacity: op, whiteSpace: 'nowrap',
        padding: pick(f, '12px 28px 16px', '10px 26px 14px', '8px 20px 12px'), borderRadius: 10, background: 'rgba(5,6,15,.82)',
        fontFamily: font.ui, fontWeight: 700, fontSize: pick(f, 42, 38, 33), color: C.paper, lineHeight: 1.25 }}>{text}</div>
    </AbsoluteFill>
  )
}
