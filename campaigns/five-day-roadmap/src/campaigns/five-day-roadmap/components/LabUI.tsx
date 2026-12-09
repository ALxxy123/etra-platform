import React from 'react'
import { Img, staticFile } from 'remotion'
import states from '../../../../public/assets/etra/ui/h/states.json'
import { C, timeline } from '../config'
import { font } from '../../../shared/brand/tokens'
import { clamp, win } from '../../../shared/motion/motion'

/**
 * The REAL ETRA lab (NetworkLiveLabs, /student/network-labs, Cisco IOL in the browser), as captured UI states.
 * Day 01 shows the workspace → the real command «show ip interface brief» typed into the real input → its real
 * output (interfaces + IP addresses). Additions are only: the typing reveal of the real input text, the row-by-row
 * output reveal and highlight rings on the IP rows. The page header (the exercise title) is outside the crop.
 */
type Rect = { x: number; y: number; w: number; h: number }
type State = {
  name: string; scroll: { x: number; y: number }; page: { w: number; h: number }
  input: Rect | null; terminal: Rect | null
  inputText?: { x0: number; font: string; color: string; adv: number[]; value: string }
  termText?: { lineH: number; padTop: number; padLeft: number; charW: number; scrollTop: number; lines: number }
  termLines?: string[]; promptBg?: string; termBg?: [string, string]
}
const SET = states as unknown as { view: { width: number; height: number }; states: State[] }
const UI = Object.fromEntries(SET.states.map(s => [s.name, s])) as Record<string, State>
export const VIEW = SET.view
/** the part of the 1440×900 workspace shown in the window: device tabs, terminal and input (no page header) */
export const CROP = { x: 158, y: 96, w: 716, h: 544 }

const D1 = timeline.day1
const CMD = UI.type0.inputText!.value
const TE = D1.type + CMD.length / D1.cps
export const LAB = { type: D1.type, te: TE, send: TE + 0.1, out: TE + 0.26 }
const REPLY = 8

export const labState = (t: number) => {
  if (t < LAB.type) return { name: 'ws0', typed: -1, reveal: -1 }
  if (t < LAB.send) return { name: 'type0', typed: Math.min(CMD.length, Math.floor((t - LAB.type) / (TE - LAB.type) * CMD.length + 1e-3)), reveal: -1 }
  if (t < LAB.out) return { name: 'busy0', typed: -1, reveal: -1 }
  return { name: 'out0', typed: -1, reveal: clamp((t - LAB.out) / 0.34) }
}

/** rendered in VIEW pixels (1440×900), already shifted by CROP; the parent scales it */
export const LabUI: React.FC<{ t: number }> = ({ t }) => {
  const s = labState(t)
  const st = UI[s.name], vy = st.scroll.y
  const rr = (r: Rect) => ({ x: r.x, y: r.y - vy, w: r.w, h: r.h })
  const img = s.typed === 0 ? 'ws0' : s.name
  const overlays: React.ReactNode[] = []
  if (s.typed > 0 && st.inputText && st.input) {
    const it = st.inputText, r = rr(st.input), avail = r.x + r.w - it.x0 - 6, wNow = it.adv[s.typed - 1], shift = Math.max(0, wNow - avail)
    overlays.push(<div key="m" style={{ position: 'absolute', left: it.x0 - 3, top: r.y + 2, width: r.x + r.w - it.x0 + 3, height: r.h - 4, background: st.promptBg }} />)
    overlays.push(<div key="ty" style={{ position: 'absolute', left: it.x0, top: r.y, width: avail + 6, height: r.h, overflow: 'hidden', direction: 'ltr', whiteSpace: 'pre', lineHeight: `${r.h}px`, font: it.font, color: it.color }}><span style={{ display: 'inline-block', transform: `translateX(${-shift}px)` }}>{it.value.slice(0, s.typed)}</span></div>)
    overlays.push(<div key="c" style={{ position: 'absolute', left: it.x0 + wNow - shift + 1, top: r.y + 9, width: 2, height: r.h - 18, background: C.violet }} />)
  }
  if (s.reveal >= 0 && s.reveal < 1 && st.terminal && st.termText) {
    const tr = rr(st.terminal), tt = st.termText, newLines = REPLY + 1
    const shown = tt.lines - newLines + Math.floor(s.reveal * newLines)
    const yCut = Math.max(tr.y + 2, tr.y + tt.padTop + shown * tt.lineH - tt.scrollTop)
    const [bgTop, bgBot] = st.termBg ?? ['#1d1534', '#120f1a']
    const h = Math.max(0, tr.y + tr.h - yCut - 3)
    overlays.push(<div key="rv" style={{ position: 'absolute', left: tr.x + 3, top: yCut, width: tr.w - 6, height: h, borderRadius: '0 0 14px 14px',
      background: `linear-gradient(180deg, ${bgTop} ${-((yCut - tr.y) / tr.h) * 100 / (h / tr.h || 1)}%, ${bgBot} 100%)` }} />)
  }
  // the IP rows (Vlan10/20/30 → 10.10.x.1) are ringed while the VO says «عناوين الآي بي»
  if (s.name === 'out0' && st.termLines && st.termText && st.terminal) {
    const tr = rr(st.terminal), tt = st.termText
    ;[/^Vlan10/, /^Vlan20/, /^Vlan30/].forEach((re, i) => {
      const idx = st.termLines!.findIndex(l => re.test(l)); if (idx < 0) return
      const txt = st.termLines![idx].slice(0, 36).replace(/\s+$/, '')
      const a = win(t, D1.rings + i * 0.07, D1.ip + 0.5, 0.15, 0.3)
      if (a <= 0) return
      overlays.push(<div key={`r${i}`} style={{ position: 'absolute', left: tr.x + tt.padLeft - 6, top: tr.y + tt.padTop + idx * tt.lineH - tt.scrollTop - 2, width: txt.length * tt.charW + 12, height: tt.lineH + 4, borderRadius: 6, opacity: a, border: `2px solid ${C.lavender}`, background: 'rgba(197,155,239,.14)' }} />)
    })
  }
  return (
    <div style={{ position: 'absolute', left: -CROP.x, top: -CROP.y, width: VIEW.width, height: VIEW.height }}>
      <Img src={staticFile(`assets/etra/ui/h/${img}.png`)} style={{ position: 'absolute', left: 0, top: 0, width: VIEW.width, height: VIEW.height }} />
      {overlays}
    </div>
  )
}

/** neutral browser chrome (no third-party browser UI), with the real lab URL */
export const BrowserChrome: React.FC<{ w: number; chrome: number; url: string }> = ({ w, chrome, url }) => (
  <div style={{ position: 'absolute', left: 0, top: 0, width: w, height: chrome, background: '#F4F2F9', borderBottom: '1px solid #E3DEEE', display: 'flex', alignItems: 'center', direction: 'ltr' }}>
    <div style={{ display: 'flex', gap: chrome * 0.17, marginLeft: chrome * 0.38 }}>{[0, 1, 2].map(i => <i key={i} style={{ width: chrome * 0.22, height: chrome * 0.22, borderRadius: chrome, background: '#D9D3E6', display: 'block' }} />)}</div>
    <div style={{ margin: '0 auto', transform: `translateX(${-chrome * 0.5}px)`, background: '#fff', border: '1px solid #E3DEEE', borderRadius: 999, padding: `${chrome * 0.12}px ${chrome * 0.38}px`, fontFamily: font.ui, fontWeight: 500, fontSize: chrome * 0.3, color: '#4b4560', display: 'flex', gap: 8, alignItems: 'center' }}>
      <svg width={chrome * 0.24} height={chrome * 0.28} viewBox="0 0 12 14"><rect x="1" y="6" width="10" height="7.5" rx="2" fill="#7a7390" /><path d="M3.3 6V4.3a2.7 2.7 0 0 1 5.4 0V6" stroke="#7a7390" strokeWidth="1.5" fill="none" /></svg>
      <span><b style={{ color: C.violet, fontWeight: 700 }}>{url.split('/')[0]}</b>/{url.split('/').slice(1).join('/')}</span>
    </div>
  </div>
)
