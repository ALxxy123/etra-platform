import React from 'react'
import { AbsoluteFill } from 'remotion'
import { campaign, timeline } from '../config'
import { color, font } from '../../../shared/brand/tokens'
import { brandEase, clamp, inOut, lerp, ramp } from '../../../shared/motion/motion'
import { pick, SIZE, useFormat, useT } from '../../../shared/format/format'
import { SwissText } from '../../../shared/typography/SwissText'

/**
 * SCENE 01 — THE FIRST STEP (0–5s). A macro shot of the real lab terminal (same text, colours and mono face as
 * NetworkLiveLabs): an empty prompt, a blinking cursor, two hesitant keys typed and deleted. Doubts surface around
 * it one at a time with rack focus; the frame is tight and dim. On «البداية» the cursor stretches into a light path.
 */
export const cursorPoint = (f: 'v' | 'h' | 's') => pick(f, { x: 540, y: 980 }, { x: 960, y: 610 }, { x: 540, y: 600 })
export const promptSize = (f: 'v' | 'h' | 's') => pick(f, 104, 92, 88)
const CH = 0.6 // JetBrains Mono advance (em)

export const FirstStep: React.FC = () => {
  const t = useT(); const f = useFormat(); const { w: W, h: H } = SIZE[f]
  const T = timeline.first, [, end] = timeline.scenes.first
  if (t > end + 0.1) return null
  const c = cursorPoint(f), size = promptSize(f), cw = size * CH, lh = size * 1.55
  // the camera creeps toward the cursor, then dives at the stretch
  const push = lerp(1, 1.22, inOut(clamp(t / 4.6))) * lerp(1, 1.5, inOut(clamp((t - T.stretch) / 0.6)))
  const drift = Math.sin(t * 0.7) * 6
  // typed characters (hesitation): "sh" typed, then erased
  const typed = T.hesitantKeys.filter(([at]) => t >= (at as number)).length - T.backspaces.filter(at => t >= at).length
  const text = 'sh'.slice(0, Math.max(0, typed))
  const typing = T.hesitantKeys.some(([at]) => Math.abs(t - (at as number)) < 0.25) || T.backspaces.some(at => Math.abs(t - at) < 0.25)
  const blink = typing || (t % 1.06) < 0.58 ? 1 : 0.08
  const x0 = c.x - 5.5 * cw     // "sw1# " then the cursor sits on the centre line
  const termFade = 1 - clamp((t - T.stretch) / 0.35)
  const cursorOn = t < T.stretch ? blink : 0
  // light: a tight pool around the prompt that slowly opens
  const pool = lerp(30, 46, ramp(t, 0.2, 4.4))
  const phrases = campaign.copy.hesitations
  const P = pick(f,
    [{ x: 1010, y: 520, a: 'right' as const }, { x: 70, y: 1260, a: 'left' as const }, { x: 540, y: 1400, a: 'center' as const }],
    [{ x: 1830, y: 250, a: 'right' as const }, { x: 90, y: 800, a: 'left' as const }, { x: 960, y: 900, a: 'center' as const }],
    [{ x: 1010, y: 230, a: 'right' as const }, { x: 70, y: 800, a: 'left' as const }, { x: 540, y: 905, a: 'center' as const }])
  const focusOf = (i: number) => {
    const me = T.phrases[i], next = T.phrases[i + 1] ?? 99
    return clamp(1 - 0.78 * inOut(clamp((t - next) / 0.4))) * clamp((t - me) / 0.3 + 0.2)
  }
  const pSize = pick(f, 60, 54, 50)
  const mainSize = pick(f, 128, 112, 104)
  return (
    <AbsoluteFill style={{ background: color.night, opacity: 1 }}>
      {/* the terminal surface: real lab colours (#1d1534 → #120f1a) */}
      <AbsoluteFill style={{ background: `radial-gradient(circle ${pool * Math.max(W, H) / 100}px at ${c.x}px ${c.y}px, #251b42 0%, #181029 45%, ${color.night} 100%)` }} />
      <AbsoluteFill style={{ transform: `translate(${drift}px, 0) scale(${push})`, transformOrigin: `${c.x}px ${c.y}px`, opacity: termFade }}>
        {/* header + hint — the lab's own first lines, out of focus */}
        <div style={{ position: 'absolute', left: x0, top: c.y - lh * 2.1, fontFamily: font.code, fontSize: size * 0.82, color: '#BDB6D3', whiteSpace: 'nowrap', filter: 'blur(5px)', opacity: 0.45, direction: 'ltr' }}>ETRA Network Labs — SW1</div>
        <div style={{ position: 'absolute', left: x0, top: c.y - lh * 1.15, fontFamily: font.code, fontSize: size * 0.82, color: '#BDB6D3', whiteSpace: 'nowrap', filter: 'blur(3.5px)', opacity: 0.4, direction: 'ltr' }}>sw1#</div>
        {/* the prompt line, in focus */}
        <div style={{ position: 'absolute', left: x0, top: c.y - size * 0.62, fontFamily: font.code, fontWeight: 500, fontSize: size, color: '#EDE9F7', whiteSpace: 'pre', direction: 'ltr', lineHeight: 1.2 }}>
          <span style={{ color: color.lavender }}>sw1#</span> {text}
        </div>
        {/* cursor block */}
        <div style={{ position: 'absolute', left: x0 + (5 + text.length) * cw, top: c.y - size * 0.6, width: cw * 0.92, height: size * 1.16, background: color.lavender, opacity: cursorOn, boxShadow: `0 0 ${18 * cursorOn}px rgba(197,155,239,.35)` }} />
        {/* the next line of the terminal, deep out of focus (depth cue) */}
        <div style={{ position: 'absolute', left: x0 - cw * 2, top: c.y + lh * 1.2, width: W * 0.9, height: 2, background: 'rgba(197,155,239,.10)', filter: 'blur(3px)' }} />
      </AbsoluteFill>
      {/* doubts — one at a time, rack focus moves from one to the next */}
      {phrases.map((p, i) => (
        <SwissText key={i} lines={[p]} t={t} at={T.phrases[i]} out={3.05 + i * 0.04} x={P[i].x} y={P[i].y} anchor={P[i].a} size={pSize} weight={500}
          c={color.lavenderPale} focus={focusOf(i)} outMode="fade" />
      ))}
      {/* the line that names it */}
      <SwissText lines={campaign.copy.firstStep} t={t} at={T.main} out={T.stretch + 0.05} x={pick(f, 540, 960, 540)} y={pick(f, 560, 280, 270)} size={mainSize} weight={900} lineHeight={1.08} />
      {/* vignette — the frame is narrow at first (hesitation) */}
      <AbsoluteFill style={{ background: `radial-gradient(ellipse ${lerp(62, 80, ramp(t, 0, 4.6))}% ${lerp(48, 66, ramp(t, 0, 4.6))}% at 50% ${c.y / H * 100}%, rgba(0,0,0,0) 40%, rgba(5,4,9,.85) 100%)`, pointerEvents: 'none' }} />
    </AbsoluteFill>
  )
}


