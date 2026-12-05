import React from 'react'
import { Img, staticFile } from 'remotion'
import statesH from '../../public/ui/h/states.json'
import statesV from '../../public/ui/v/states.json'
import timeline from '../config/timeline.json'
import { color, font } from '../brand/tokens'
import { clamp, win } from '../animations/motion'

/**
 * The REAL ETRA lab workspace (captured by scripts/capture-lab.mjs from apps/web/prototype/pages/networkLiveLabs.tsx).
 * Every frame shows one captured UI state; the only additions are the typing reveal (the real final input,
 * revealed character by character), the line-by-line output reveal, and highlight rings.
 */
type Rect = { x: number; y: number; w: number; h: number }
type State = {
  name: string; scroll: { x: number; y: number }; page: { w: number; h: number }
  input: Rect | null; terminal: Rect | null; topo: (Rect & { id: string })[]; status: Rect | null; tabs: (Rect & { id: string })[]
  inputText?: { x0: number; font: string; color: string; adv: number[]; value: string }
  termText?: { lineH: number; padTop: number; padLeft: number; charW: number; scrollTop: number; lines: number }
  termLines?: string[]; promptBg?: string
}
const SETS = { h: statesH, v: statesV } as unknown as Record<'h' | 'v', { view: { width: number; height: number }; states: State[] }>
const by = (set: 'h' | 'v') => Object.fromEntries(SETS[set].states.map(s => [s.name, s])) as Record<string, State>
const BY = { h: by('h'), v: by('v') }
const REPLY: Record<number, number> = { 0: 8, 1: 10, 9: 20, 11: 4 }
const STEPS = timeline.lab.steps.map(s => {
  const st = BY.h[`type${s.state}`]; const cmd = st.inputText!.value
  const te = s.t0 + cmd.length / s.cps
  return { ...s, cmd, te, send: te + 0.1, out: te + 0.26 }
})
/** which captured state is on screen at time t */
export function labState(t: number) {
  const r: { name: string; typed: number; step?: typeof STEPS[number]; reveal?: { k: number; state: number } } = { name: 'ws0', typed: -1 }
  for (const s of STEPS) {
    if (t >= s.t0) { r.name = `type${s.state}`; r.typed = Math.min(s.cmd.length, Math.floor((t - s.t0) / (s.te - s.t0) * s.cmd.length + 1e-3)); r.step = s }
    if (t >= s.send) { r.name = `busy${s.state}`; r.typed = -1 }
    if (t >= s.out) { r.name = `out${s.state}`; r.reveal = { k: clamp((t - s.out) / 0.32), state: s.state } }
    if (s.state === 1) { // the fix, as a fast montage of the real states between the two show commands
      if (t >= 9.45 && t < STEPS[2].t0) { r.name = t < 9.6 ? 'out4' : t < 9.73 ? 'out6' : 'out8'; r.reveal = undefined }
    }
  }
  if (t >= timeline.lab.ping) { r.name = 'out11'; r.typed = -1; r.reveal = { k: clamp((t - timeline.lab.ping) / 0.35), state: 11 } }
  if (t >= timeline.lab.graded - 0.3) { r.name = 'grading'; r.reveal = undefined }
  if (t >= timeline.lab.graded) r.name = 'graded'
  return r
}
export const STEP_TIMES = STEPS
export const STATES = BY

const prevName = (s: typeof STEPS[number]) => (s.state === 0 ? 'ws0' : s.state === 9 ? 'out8' : `out${s.state - 1}`)

export const LabScreen: React.FC<{ t: number; set: 'h' | 'v'; scroll: number; width: number }> = ({ t, set, scroll, width }) => {
  const s = labState(t)
  const B = BY[set], st = B[s.name], view = SETS[set].view
  const k = width / view.width
  const vy = (n: string) => (set === 'h' ? B[n].scroll.y : 0)  // h captures are viewport shots; v captures are full pages
  const rr = (n: string, r: Rect | null) => r && { x: r.x, y: r.y - vy(n), w: r.w, h: r.h }
  const imgName = s.typed === 0 && s.step ? prevName(s.step) : s.name
  const imgH = set === 'h' ? view.height : B[imgName].page.h
  const src = (n: string) => staticFile(`ui/${set}/${n}.png`)
  const overlays: React.ReactNode[] = []
  // typing: hide the not-yet-typed tail of the real command and draw the typed prefix like the real input
  if (s.typed > 0 && st.inputText && st.input) {
    const it = st.inputText, r = rr(s.name, st.input)!, avail = r.x + r.w - it.x0 - 6, wNow = it.adv[s.typed - 1], shift = Math.max(0, wNow - avail)
    overlays.push(<div key="m" style={{ position: 'absolute', left: it.x0 - 3, top: r.y + 2, width: r.x + r.w - it.x0 + 3, height: r.h - 4, background: st.promptBg }} />)
    overlays.push(<div key="ty" style={{ position: 'absolute', left: it.x0, top: r.y, width: avail + 6, height: r.h, overflow: 'hidden', direction: 'ltr', whiteSpace: 'pre', lineHeight: `${r.h}px`, font: it.font, color: it.color }}><span style={{ display: 'inline-block', transform: `translateX(${-shift}px)` }}>{it.value.slice(0, s.typed)}</span></div>)
    overlays.push(<div key="c" style={{ position: 'absolute', left: it.x0 + wNow - shift + 1, top: r.y + 9, width: 2, height: r.h - 18, background: color.violet }} />)
  }
  // output: new lines are printed top-down — rows not yet printed are covered with the terminal's own background
  if (s.reveal && s.reveal.k < 1 && st.terminal && st.termText) {
    const tr = rr(s.name, st.terminal)!, tt = st.termText, newLines = (REPLY[s.reveal.state] ?? 1) + 1
    const shown = tt.lines - newLines + Math.floor(s.reveal.k * newLines)
    const yCut = Math.max(tr.y + 2, tr.y + tt.padTop + shown * tt.lineH - tt.scrollTop)
    const [bgTop, bgBot] = (st as any).termBg ?? ['#1d1534', '#120f1a']
    const h = Math.max(0, tr.y + tr.h - yCut - 3)
    overlays.push(<div key="rv" style={{ position: 'absolute', left: tr.x + 3, top: yCut, width: tr.w - 6, height: h, borderRadius: '0 0 14px 14px',
      background: `linear-gradient(180deg, ${bgTop} ${-((yCut - tr.y) / tr.h) * 100 / (h / tr.h || 1)}%, ${bgBot} 100%)` }} />)
  }
  // highlight rings on the lines that matter (ad overlays, outside the UI's own pixels)
  const ring = (key: string, r: Rect, a: number, c: string) => a > 0 && overlays.push(
    <div key={key} style={{ position: 'absolute', left: r.x - 5, top: r.y - 2, width: r.w + 10, height: r.h + 4, borderRadius: 7, opacity: a, border: `2px solid ${c}`, background: `${c}22`, boxShadow: `0 0 22px ${c}88` }} />)
  const line = (n: string, re: RegExp, which = 0): Rect | null => {
    const S = B[n]; if (!S.termLines || !S.termText || !S.terminal) return null
    const idx = S.termLines.map((l, i) => (re.test(l) ? i : -1)).filter(i => i >= 0)[which]; if (idx == null) return null
    const tr = rr(n, S.terminal)!, tt = S.termText, txt = S.termLines[idx].replace(/\s+$/, '')
    return { x: tr.x + tt.padLeft, y: tr.y + tt.padTop + idx * tt.lineH - tt.scrollTop, w: txt.length * tt.charW, h: tt.lineH }
  }
  const S0 = STEPS[0], S1 = STEPS[1], S9 = STEPS[2]
  if (s.name === 'out0') { const r = line('out0', /^Vlan20/); r && ring('h0', r, win(t, S0.out + 0.32, S1.t0, 0.15, 0.15), color.fault) }
  if (s.name === 'out1') { [/^10 +IT/, /^20 +HR/].forEach((re, i) => { const r = line('out1', re); r && ring(`h1${i}`, r, win(t, S1.out + 0.3 + i * 0.08, 9.45, 0.15, 0.1), color.violetSoft) }) }
  if (s.name === 'out9') { [/^C +10\.10\.10/, /^C +10\.10\.20/].forEach((re, i) => { const r = line('out9', re); r && ring(`h9${i}`, r, win(t, S9.out + 0.3 + i * 0.1, timeline.lab.ping, 0.15, 0.1), color.violetSoft) }) }
  if (s.name === 'out11') { const r = line('out11', /^!!!!!/); r && ring('h11', r, win(t, timeline.lab.ping + 0.35, timeline.lab.graded - 0.3, 0.12, 0.1), color.ok) }
  if (s.name === 'graded' && st.status) ring('hs', rr('graded', st.status)!, win(t, timeline.lab.graded + 0.1, 99, 0.25), color.ok)
  // live traffic on the UI's own topology map once the path works (R1 ⇄ SW1 ⇄ R2)
  if ((s.name === 'out11' || s.name === 'graded' || s.name === 'grading') && st.topo?.length === 3) {
    const tp = st.topo.map(n => rr(s.name, n)!)
    const order = ['R1', 'SW1', 'R2'].map(id => tp[st.topo.findIndex(n => n.id.toUpperCase().includes(id === 'SW1' ? 'SW1' : id))])
    const pts = order.map(r => [r.x + r.w / 2, r.y + r.h / 2])
    for (let j = 0; j < 3; j++) {
      const u = ((t - timeline.lab.ping) * 0.9 + j / 3) % 1, seg = u < 0.5 ? 0 : 1, v = (u % 0.5) * 2
      const x = pts[seg][0] + (pts[seg + 1][0] - pts[seg][0]) * v, y = pts[seg][1] + (pts[seg + 1][1] - pts[seg][1]) * v
      overlays.push(<div key={`pk${j}`} style={{ position: 'absolute', left: x - 6, top: y - 6, width: 12, height: 12, borderRadius: 6, background: color.violet, boxShadow: `0 0 14px ${color.violetSoft}`, opacity: clamp((t - timeline.lab.ping) / 0.3) }} />)
    }
  }
  return (
    <div style={{ position: 'absolute', left: 0, top: 0, width: view.width, height: imgH, transform: `scale(${k}) translateY(${-scroll}px)`, transformOrigin: '0 0' }}>
      <Img src={src(imgName)} style={{ position: 'absolute', left: 0, top: 0, width: view.width, height: imgH }} />
      {overlays}
    </div>
  )
}

/** browser chrome — neutral, so no other company's UI appears */
export const BrowserWindow: React.FC<{ x: number; y: number; w: number; h: number; url: string; chrome?: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ x, y, w, h, url, chrome = 52, children, style }) => (
  <div style={{ position: 'absolute', left: x, top: y, width: w, height: h, borderRadius: 22, overflow: 'hidden', background: '#fff', boxShadow: '0 50px 120px rgba(0,0,0,.55), 0 0 0 1px rgba(255,255,255,.08), 0 0 110px rgba(158,89,205,.25)', ...style }}>
    <div style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: chrome, background: '#F4F2F9', borderBottom: '1px solid #E3DEEE', display: 'flex', alignItems: 'center', direction: 'ltr' }}>
      <div style={{ display: 'flex', gap: 9, marginLeft: 20 }}>{[0, 1, 2].map(i => <i key={i} style={{ width: 12, height: 12, borderRadius: 6, background: '#D9D3E6', display: 'block' }} />)}</div>
      <div style={{ margin: '0 auto', transform: 'translateX(-28px)', background: '#fff', border: '1px solid #E3DEEE', borderRadius: 999, padding: '7px 20px', fontFamily: font.ui, fontWeight: 500, fontSize: chrome * 0.3, color: '#4b4560', display: 'flex', gap: 8, alignItems: 'center' }}>
        <svg width={chrome * 0.24} height={chrome * 0.28} viewBox="0 0 12 14"><rect x="1" y="6" width="10" height="7.5" rx="2" fill="#7a7390" /><path d="M3.3 6V4.3a2.7 2.7 0 0 1 5.4 0V6" stroke="#7a7390" strokeWidth="1.5" fill="none" /></svg>
        <span><b style={{ color: color.violet, fontWeight: 700 }}>{url.split('/')[0]}</b>/{url.split('/').slice(1).join('/')}</span>
      </div>
    </div>
    <div style={{ position: 'absolute', left: 0, top: chrome, width: '100%', height: h - chrome, overflow: 'hidden' }}>{children}</div>
  </div>
)
