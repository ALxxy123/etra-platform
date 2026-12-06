import React from 'react'
import { Img, staticFile } from 'remotion'
import statesH from '../../../../public/assets/etra/ui/h/states.json'
import statesV from '../../../../public/assets/etra/ui/v/states.json'
import { timeline } from '../config'
import { color, font } from '../../../shared/brand/tokens'
import { brandEase, clamp, inOut, lerp, win } from '../../../shared/motion/motion'

/**
 * The REAL ETRA lab (NetworkLiveLabs, /student/network-labs), as captured UI states — list → boot → workspace →
 * two real Cisco IOS commands of the bootcamp's Day-4 exercise. Each frame shows one captured state; the only
 * additions are the pointer, the typing reveal of the real input, the row-by-row output reveal and highlight rings.
 */
export type Rect = { x: number; y: number; w: number; h: number }
type State = {
  name: string; scroll: { x: number; y: number }; page: { w: number; h: number }
  input: Rect | null; terminal: Rect | null; start?: Rect; boot?: Rect | null
  inputText?: { x0: number; font: string; color: string; adv: number[]; value: string }
  termText?: { lineH: number; padTop: number; padLeft: number; charW: number; scrollTop: number; lines: number }
  termLines?: string[]; promptBg?: string; termBg?: [string, string]
}
type Set = 'h' | 'v'
const SETS = { h: statesH, v: statesV } as unknown as Record<Set, { view: { width: number; height: number }; states: State[] }>
const by = (set: Set) => Object.fromEntries(SETS[set].states.map(s => [s.name, s])) as Record<string, State>
export const UI = { h: by('h'), v: by('v') }
export const VIEW = { h: SETS.h.view, v: SETS.v.view }
const REPLY: Record<number, number> = { 0: 8, 1: 10 }
const S = timeline.space
export const STEPS = S.steps.map(s => {
  const cmd = UI.h[`type${s.state}`].inputText!.value
  const te = s.t0 + cmd.length / s.cps
  return { ...s, cmd, te, send: te + 0.1, out: te + 0.26 }
})

/** which captured state is on screen at time t */
export function labState(t: number) {
  const r: { name: string; typed: number; step?: typeof STEPS[number]; reveal?: { k: number; state: number } } = { name: 'list', typed: -1 }
  if (t >= S.boot) r.name = 'boot'
  if (t >= S.ws) r.name = 'ws0'
  for (const s of STEPS) {
    if (t >= s.t0) { r.name = `type${s.state}`; r.typed = Math.min(s.cmd.length, Math.floor((t - s.t0) / (s.te - s.t0) * s.cmd.length + 1e-3)); r.step = s }
    if (t >= s.send) { r.name = `busy${s.state}`; r.typed = -1 }
    if (t >= s.out) { r.name = `out${s.state}`; r.reveal = { k: clamp((t - s.out) / 0.34), state: s.state } }
  }
  return r
}
const prevName = (s: typeof STEPS[number]) => (s.state === 0 ? 'ws0' : `out${s.state - 1}`)

/** a neutral OS pointer (no third-party UI) */
const Pointer: React.FC<{ x: number; y: number; press: number; size: number }> = ({ x, y, press, size }) => (
  <svg width={size} height={size * 1.4} viewBox="0 0 20 28" style={{ position: 'absolute', left: x - size * 0.12, top: y - size * 0.06, transform: `scale(${1 - 0.12 * press})`, transformOrigin: '10% 5%', filter: 'drop-shadow(0 4px 8px rgba(0,0,0,.35))' }}>
    <path d="M2 2 L2 22 L7.2 17.2 L10.6 25.2 L14 23.8 L10.7 16 L17.6 16 Z" fill="#fff" stroke="#17141F" strokeWidth="1.6" strokeLinejoin="round" />
  </svg>
)

export const LabUI: React.FC<{ t: number; set: Set; scroll: number; width: number }> = ({ t, set, scroll, width }) => {
  const s = labState(t)
  const B = UI[set], st = B[s.name], view = VIEW[set]
  const k = width / view.width
  const isPage = (n: string) => set === 'v' && n !== 'list'          // v captures (except the list) are full pages
  const vy = (n: string) => (set === 'h' ? B[n].scroll.y : 0)
  const rr = (n: string, r: Rect | null | undefined) => r && { x: r.x, y: r.y - vy(n), w: r.w, h: r.h }
  const imgName = s.typed === 0 && s.step ? prevName(s.step) : s.name
  const imgH = isPage(imgName) ? B[imgName].page.h : view.height
  const overlays: React.ReactNode[] = []
  // the pointer travels to the real «ابدأ اللاب» button and presses it
  if (s.name === 'list') {
    const b = B.list.start!, bx = b.x + b.w * 0.5, by2 = b.y + b.h * 0.55
    const m = inOut(clamp((t - S.pointer) / (S.click - S.pointer - 0.08)))
    const px = lerp(bx + view.width * 0.18, bx, m), py = lerp(by2 + view.height * 0.22, by2, m)
    const press = win(t, S.click - 0.08, S.click + 0.1, 0.05, 0.08)
    const ring = clamp((t - S.click) / 0.35)
    if (t > S.click - 0.02) overlays.push(<div key="rip" style={{ position: 'absolute', left: bx - 40, top: by2 - 40, width: 80, height: 80, borderRadius: 40, border: `2px solid ${color.violetSoft}`, transform: `scale(${0.3 + ring * 1.2})`, opacity: (1 - ring) * 0.9 }} />)
    overlays.push(<div key="pt" style={{ position: 'absolute', left: 0, top: 0, opacity: clamp((t - S.pointer + 0.1) / 0.2) }}><Pointer x={px} y={py} press={press} size={set === 'h' ? 22 : 18} /></div>)
  }
  // typing: hide the not-yet-typed tail of the real command and draw the typed prefix like the real input
  if (s.typed > 0 && st.inputText && st.input) {
    const it = st.inputText, r = rr(s.name, st.input)!, avail = r.x + r.w - it.x0 - 6, wNow = it.adv[s.typed - 1], shift = Math.max(0, wNow - avail)
    overlays.push(<div key="m" style={{ position: 'absolute', left: it.x0 - 3, top: r.y + 2, width: r.x + r.w - it.x0 + 3, height: r.h - 4, background: st.promptBg }} />)
    overlays.push(<div key="ty" style={{ position: 'absolute', left: it.x0, top: r.y, width: avail + 6, height: r.h, overflow: 'hidden', direction: 'ltr', whiteSpace: 'pre', lineHeight: `${r.h}px`, font: it.font, color: it.color }}><span style={{ display: 'inline-block', transform: `translateX(${-shift}px)` }}>{it.value.slice(0, s.typed)}</span></div>)
    overlays.push(<div key="c" style={{ position: 'absolute', left: it.x0 + wNow - shift + 1, top: r.y + 9, width: 2, height: r.h - 18, background: color.violet }} />)
  }
  // output: rows are printed top-down — rows not yet printed are covered with the terminal's own background
  if (s.reveal && s.reveal.k < 1 && st.terminal && st.termText) {
    const tr = rr(s.name, st.terminal)!, tt = st.termText, newLines = (REPLY[s.reveal.state] ?? 1) + 1
    const shown = tt.lines - newLines + Math.floor(s.reveal.k * newLines)
    const yCut = Math.max(tr.y + 2, tr.y + tt.padTop + shown * tt.lineH - tt.scrollTop)
    const [bgTop, bgBot] = st.termBg ?? ['#1d1534', '#120f1a']
    const h = Math.max(0, tr.y + tr.h - yCut - 3)
    overlays.push(<div key="rv" style={{ position: 'absolute', left: tr.x + 3, top: yCut, width: tr.w - 6, height: h, borderRadius: '0 0 14px 14px',
      background: `linear-gradient(180deg, ${bgTop} ${-((yCut - tr.y) / tr.h) * 100 / (h / tr.h || 1)}%, ${bgBot} 100%)` }} />)
  }
  // highlight rings on the rows that matter (ad overlays drawn outside the UI's own pixels)
  const ring = (key: string, r: Rect, a: number, c: string) => a > 0 && overlays.push(
    <div key={key} style={{ position: 'absolute', left: r.x - 5, top: r.y - 2, width: r.w + 10, height: r.h + 4, borderRadius: 6, opacity: a, border: `2px solid ${c}`, background: `${c}1f` }} />)
  const line = (n: string, re: RegExp): Rect | null => {
    const X = B[n]; if (!X.termLines || !X.termText || !X.terminal) return null
    const idx = X.termLines.findIndex(l => re.test(l)); if (idx < 0) return null
    const tr = rr(n, X.terminal)!, tt = X.termText, txt = X.termLines[idx].replace(/\s+$/, '')
    return { x: tr.x + tt.padLeft, y: tr.y + tt.padTop + idx * tt.lineH - tt.scrollTop, w: txt.length * tt.charW, h: tt.lineH }
  }
  const [S0, S1] = STEPS
  if (s.name === 'out0') [/^Vlan10/, /^Vlan20/, /^Vlan30/].forEach((re, i) => { const r = line('out0', re); r && ring(`h0${i}`, r, win(t, S0.out + 0.36 + i * 0.06, S1.t0, 0.15, 0.15), color.violetSoft) })
  if (s.name === 'out1') [/^10 +IT/, /^20 +HR/].forEach((re, i) => { const r = line('out1', re); r && ring(`h1${i}`, r, win(t, S1.out + 0.36 + i * 0.08, S.out, 0.15, 0.15), color.violetSoft) })
  return (
    <div style={{ position: 'absolute', left: 0, top: 0, width: view.width, height: imgH, transform: `scale(${k}) translateY(${-scroll}px)`, transformOrigin: '0 0' }}>
      <Img src={staticFile(`assets/etra/ui/${set}/${imgName}.png`)} style={{ position: 'absolute', left: 0, top: 0, width: view.width, height: imgH }} />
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
      <span><b style={{ color: color.violet, fontWeight: 700 }}>{url.split('/')[0]}</b>/{url.split('/').slice(1).join('/')}</span>
    </div>
  </div>
)


