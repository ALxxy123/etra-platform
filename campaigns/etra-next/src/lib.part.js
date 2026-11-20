/* =================================================================
   Math & easing
   ================================================================= */
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const lerp = (a, b, t) => a + (b - a) * t
const seg = (t, a, b) => clamp((t - a) / (b - a))
function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by
  const sx = t => ((ax * t + bx) * t + cx) * t, sy = t => ((ay * t + by) * t + cy) * t, dx = t => (3 * ax * t + 2 * bx) * t + cx
  return x => { if (x <= 0) return 0; if (x >= 1) return 1; let t = x; for (let i = 0; i < 8; i++) { const e = sx(t) - x, d = dx(t); if (Math.abs(e) < 1e-6 || Math.abs(d) < 1e-6) break; t -= e / d } return sy(clamp(t)) }
}
const E = {
  brand: bezier(0.22, 1, 0.36, 1), inOut: bezier(0.65, 0, 0.35, 1), out: bezier(0.16, 1, 0.3, 1), in: bezier(0.55, 0, 0.9, 0.3),
  inExpo: bezier(0.7, 0, 0.84, 0), soft: bezier(0.33, 0, 0.2, 1), lin: x => x,
  back: t => { const s = 1.45; t = clamp(t) - 1; return Math.max(0, t * t * ((s + 1) * t + s) + 1) },
  elastic: t => t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.exp(-6.5 * t) * Math.cos(t * Math.PI * 3.2),
}
const ease = (t, a, b, f = E.brand) => f(seg(t, a, b))
function rnd(i) { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }
/** keyframe track: [[t, v, ease?], ...] — ease belongs to the segment arriving at that key */
function track(t, keys) {
  if (t <= keys[0][0]) return keys[0][1]
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1, f] = keys[i]
    if (t <= t1) { const [t0, v0] = keys[i - 1]; const p = (f || E.inOut)((t - t0) / (t1 - t0)); return Array.isArray(v0) ? v0.map((a, j) => lerp(a, v1[j], p)) : lerp(v0, v1, p) }
  }
  return keys[keys.length - 1][1]
}

/* =================================================================
   Camera / world transform
   ================================================================= */
function camT(cam) { const s = ST.k * cam.z; return { s, tx: ST.ox - cam.x * s, ty: ST.oy - cam.y * s } }
function applyCam(ctx, cam) { const { s, tx, ty } = camT(cam); ctx.setTransform(s, 0, 0, s, tx, ty) }
function w2s(cam, x, y) { const { s, tx, ty } = camT(cam); return [x * s + tx, y * s + ty] }

/* =================================================================
   DOM helpers
   ================================================================= */
function el(tag, cls, parent, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; (parent || DOM).appendChild(e); return e }
function css(e, o) { for (const k in o) e.style[k] = o[k] }
const px = v => v.toFixed(2) + 'px'
function headline(parent, lines, o) {
  const box = el('div', 'hl', parent)
  css(box, { fontSize: (o.size * TXT.s) + 'px', fontWeight: o.weight || 900, color: o.color || '#fff', textAlign: o.align || TXT.align })
  const words = []
  lines.forEach((ln, li) => {
    const line = el('div', 'line', box)
    if (o.lineSizes) line.style.fontSize = (o.lineSizes[li] * TXT.s) + 'px'
    ln.forEach((w, wi) => {
      const word = typeof w === 'string' ? { t: w } : w
      const m = el('span', 'wm', line); const i = el('span', 'wi' + (word.c ? ' ' + word.c : ''), m, word.t)
      if (wi < ln.length - 1) m.style.marginLeft = '.24em'
      words.push(i)
    })
  })
  return { box, words, place(x = TXT.x, y = TXT.y, anchor = TXT.align) {
    const tx = anchor === 'right' ? '-100%' : anchor === 'left' ? '0' : '-50%'
    box.style.left = px(x); box.style.top = px(y); box.style.transform = `translate(${tx}, -50%)`
  } }
}
/** word in from below its mask (p), out upward (q), optional pop scale */
function wordState(w, p, q = 0, pop = 0) {
  const y = (1 - p) * 108 - q * 108, blur = (1 - p) * 9 + q * 6
  w.style.transform = `translateY(${y.toFixed(2)}%)` + (pop ? ` scale(${(1 + pop).toFixed(3)})` : '')
  w.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : 'none'
  w.style.opacity = clamp(p * 1.6) * (1 - q)
}
const popOf = (t, t0) => { const u = seg(t, t0, t0 + 0.55); return u <= 0 || u >= 1 ? 0 : Math.sin(u * Math.PI) * Math.exp(-2.4 * u) * 0.22 }
function chip(parent, html, o = {}) {
  const c = el('div', 'chip', parent, html)
  css(c, { fontSize: px((o.size || 38) * TXT.s), padding: '.42em 1.05em', color: o.color || P.primary, background: o.bg || '#fff', border: o.border || '1.5px solid #E2D9F3' })
  return c
}
function chipState(c, x, y, p, q = 0) {
  const s = E.back(clamp(p)) * (1 - q * 0.3)
  css(c, { left: px(x), top: px(y), opacity: clamp(p * 3) * (1 - q), transform: `translate(-50%,-50%) scale(${(0.5 + 0.5 * s).toFixed(4)})` })
}

/* =================================================================
   Canvas primitives (world units)
   ================================================================= */
function rr(ctx, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath() }
function fillRR(ctx, x, y, w, h, r, fill) { rr(ctx, x, y, w, h, r); ctx.fillStyle = fill; ctx.fill() }
function shadowRR(ctx, x, y, w, h, r, a = 0.18, blur = 40, dy = 18) {
  ctx.save(); ctx.shadowColor = `rgba(23,12,60,${a})`; ctx.shadowBlur = blur; ctx.shadowOffsetY = dy; fillRR(ctx, x, y, w, h, r, '#fff'); ctx.restore()
}
const easePop = (t, t0, d = 0.42) => E.back(seg(t, t0, t0 + d))
function dotGrid(ctx, rgb, a, step = 54) {
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = `rgba(${rgb},${a})`
  for (let y = step / 2; y < HT; y += step) for (let x = step / 2; x < W; x += step) ctx.fillRect(x - 1.2, y - 1.2, 2.4, 2.4)
  ctx.restore()
}
function bgPaper(t) { const c = ctxs.bg; c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = P.paper; c.fillRect(0, 0, W, HT); dotGrid(c, '82,52,183', 0.09) }
function bgDark(t, a = 1) {
  const c = ctxs.bg; c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = a
  c.fillStyle = P.dark; c.fillRect(0, 0, W, HT)
  for (const b of [{ x: W * .3 + Math.sin(t * .2) * 120, y: HT * .25, r: DIAG * .45, c: '82,52,183', a: .45 }, { x: W * .75, y: HT * .8 + Math.cos(t * .17) * 80, r: DIAG * .38, c: '158,89,205', a: .22 }]) {
    const g = c.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r); g.addColorStop(0, `rgba(${b.c},${b.a})`); g.addColorStop(1, `rgba(${b.c},0)`); c.fillStyle = g; c.fillRect(0, 0, W, HT)
  }
  dotGrid(c, '255,255,255', 0.06); c.globalAlpha = 1
}
function bgBrand(t) {
  const c = ctxs.bg; c.setTransform(1, 0, 0, 1, 0, 0)
  const g = c.createLinearGradient(0, 0, W * .35, HT); g.addColorStop(0, P.primary); g.addColorStop(1, P.secondary); c.fillStyle = g; c.fillRect(0, 0, W, HT)
  const v = c.createRadialGradient(CX, CY, DIAG * .2, CX, CY, DIAG * .62); v.addColorStop(0, 'rgba(18,12,33,0)'); v.addColorStop(1, 'rgba(18,12,33,.5)'); c.fillStyle = v; c.fillRect(0, 0, W, HT)
  dotGrid(c, '255,255,255', 0.08)
}

/** darkens the text zone (top band in 9:16 / 1:1, right column in 16:9) so type never fights the world */
function scrim(ctx, a) {
  if (a <= 0) return
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0)
  let g
  if (H) { g = ctx.createLinearGradient(W, 0, 0, 0); g.addColorStop(0, `rgba(12,9,20,${a})`); g.addColorStop(0.4, `rgba(12,9,20,${a})`); g.addColorStop(0.58, 'rgba(12,9,20,0)') }
  else { g = ctx.createLinearGradient(0, 0, 0, HT); const e = V ? 0.3 : 0.27; g.addColorStop(0, `rgba(12,9,20,${a})`); g.addColorStop(e, `rgba(12,9,20,${a * 0.92})`); g.addColorStop(e + (V ? 0.09 : 0.12), 'rgba(12,9,20,0)') }
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, HT); ctx.restore()
}

/* =================================================================
   THE CHARACTER — a living dot
   ================================================================= */
const BODY0 = ['#C9A3EF', '#8150D6', '#4B2CA9']
const BODY_RECEIVER = ['#F1E8FD', '#BE9CF0', '#7F5CCB']
function charDefaults(o) {
  return Object.assign({ x: 0, y: 0, r: 46, sx: 1, sy: 1, rot: 0, eyes: 1, blink: 0, lx: 0, ly: 0, brow: 0, tilt: 0, smile: 0.35, mouth: 0,
    happy: 0, arms: 0, aL: 0.3, aR: 0.3, bL: 0.3, bR: 0.3, ground: null, shadow: 1, alpha: 1, pen: 0 }, o)
}
function drawArm(ctx, c, side, a, bend) {
  const BODY = c.body || BODY0
  const r = c.r, len = 0.78 * r * c.arms
  if (len <= 0.5) return
  const sx = side * 0.84 * r, sy = 0.14 * r
  const ex = sx + Math.sin(a) * len * side, ey = sy + Math.cos(a) * len
  const mx = (sx + ex) / 2, my = (sy + ey) / 2
  const nx = -(ey - sy), ny = (ex - sx), nl = Math.hypot(nx, ny) || 1
  const cx = mx + nx / nl * bend * len * 0.45 * side, cy = my + ny / nl * bend * len * 0.45 * side
  ctx.strokeStyle = BODY[2]; ctx.lineWidth = 0.12 * r; ctx.lineCap = 'round'
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(cx, cy, ex, ey); ctx.stroke()
  ctx.fillStyle = BODY[1]; ctx.beginPath(); ctx.arc(ex, ey, 0.115 * r, 0, Math.PI * 2); ctx.fill()
  return [ex, ey]
}
function drawChar(ctx, cIn) {
  const c = charDefaults(cIn)
  const BODY = c.body || BODY0
  const r = c.r
  ctx.save(); ctx.globalAlpha = c.alpha
  if (c.ground != null && c.shadow > 0) {
    const h = Math.max(0, c.ground - (c.y + r)), f = 1 / (1 + h / (r * 2.2))
    ctx.fillStyle = `rgba(23,12,60,${0.16 * c.shadow * f})`; ctx.beginPath(); ctx.ellipse(c.x, c.ground + 2, r * 0.95 * f * c.sx, r * 0.2 * f, 0, 0, Math.PI * 2); ctx.fill()
  }
  ctx.translate(c.x, c.y + r); ctx.rotate(c.rot); ctx.scale(c.sx, c.sy); ctx.translate(0, -r)
  let hand = null
  if (c.arms > 0) { drawArm(ctx, c, -1, c.aR, c.bR); hand = drawArm(ctx, c, 1, c.aL, c.bL) }
  // body: 2.5D shading
  const g = ctx.createRadialGradient(-0.38 * r, -0.45 * r, 0.05 * r, -0.08 * r, -0.04 * r, 1.12 * r)
  g.addColorStop(0, BODY[0]); g.addColorStop(0.5, BODY[1]); g.addColorStop(1, BODY[2])
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 0.05 * r; ctx.beginPath(); ctx.arc(0, 0, r * 0.93, 0.15 * Math.PI, 0.55 * Math.PI); ctx.stroke()
  ctx.fillStyle = 'rgba(255,255,255,.32)'; ctx.beginPath(); ctx.ellipse(-0.4 * r, -0.52 * r, 0.2 * r, 0.11 * r, -0.65, 0, Math.PI * 2); ctx.fill()
  // face
  const open = c.eyes * (1 - c.blink)
  const ey = -0.1 * r
  for (const side of [-1, 1]) {
    const ex = side * 0.29 * r
    if (c.happy > 0.5 && c.eyes > 0.5) {
      ctx.strokeStyle = P.ink; ctx.lineWidth = 0.07 * r; ctx.lineCap = 'round'
      ctx.beginPath(); ctx.arc(ex, ey + 0.06 * r, 0.13 * r, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke(); continue
    }
    if (open > 0.04) {
      ctx.save(); ctx.beginPath(); ctx.ellipse(ex, ey, 0.17 * r, 0.215 * r * open, 0, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); ctx.clip()
      const pxp = ex + c.lx * 0.065 * r, pyp = ey + c.ly * 0.08 * r
      ctx.fillStyle = P.ink; ctx.beginPath(); ctx.arc(pxp, pyp, 0.1 * r, 0, Math.PI * 2); ctx.fill()
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(pxp - 0.035 * r, pyp - 0.04 * r, 0.032 * r, 0, Math.PI * 2); ctx.fill()
      ctx.restore()
    } else if (c.eyes > 0.5) {
      ctx.strokeStyle = P.ink; ctx.lineWidth = 0.06 * r; ctx.lineCap = 'round'
      ctx.beginPath(); ctx.moveTo(ex - 0.13 * r, ey + 0.02 * r); ctx.quadraticCurveTo(ex, ey + 0.1 * r, ex + 0.13 * r, ey + 0.02 * r); ctx.stroke()
    }
    if (c.eyes > 0.3) {
      const by = ey - 0.33 * r - c.brow * 0.07 * r
      ctx.strokeStyle = '#2A185F'; ctx.globalAlpha = c.alpha * clamp((c.eyes - 0.3) / 0.4); ctx.lineWidth = 0.055 * r; ctx.lineCap = 'round'
      ctx.beginPath(); ctx.moveTo(ex - 0.11 * r, by + side * c.tilt * 0.05 * r); ctx.lineTo(ex + 0.11 * r, by - side * c.tilt * 0.05 * r); ctx.stroke()
      ctx.globalAlpha = c.alpha
    }
  }
  if (c.eyes > 0.3) {
    const my = 0.25 * r
    if (c.mouth > 0.05) { ctx.fillStyle = '#2A185F'; ctx.beginPath(); ctx.ellipse(0, my + 0.02 * r, 0.085 * r, 0.11 * r * c.mouth, 0, 0, Math.PI * 2); ctx.fill() }
    else { ctx.strokeStyle = '#2A185F'; ctx.lineWidth = 0.05 * r; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-0.12 * r, my); ctx.quadraticCurveTo(0, my + c.smile * 0.16 * r, 0.12 * r, my); ctx.stroke() }
  }
  ctx.restore()
  return hand
}
/** hop choreography: anticipation → stretch → arc → squash → follow-through wobble */
function hopper(t, start, moves, base = {}) {
  let x = start[0], y = start[1], last = -9, vy = 0, dir = 0
  for (const m of moves) {
    const ant = m.ant ?? 0.16
    if (t < m.t - ant) break
    if (t < m.t) { const p = E.out(seg(t, m.t - ant, m.t)); return Object.assign({}, base, { x, y, sx: 1 + 0.2 * p, sy: 1 - 0.22 * p, rot: 0, vy: 0, phase: 'ant', dir: Math.sign(m.x - x) }) }
    if (t < m.t + m.d) {
      const q = (t - m.t) / m.d, h = m.h ?? 120
      const xx = lerp(x, m.x, m.lin ? q : E.soft(q)), yy = lerp(y, m.y, q) - h * 4 * q * (1 - q)
      const st = 1 + 0.24 * Math.pow(Math.abs(1 - 2 * q), 1.5)
      vy = (m.y - y) - h * 4 * (1 - 2 * q)
      const d = Math.sign(m.x - x)
      return Object.assign({}, base, { x: xx, y: yy, sx: 1 / Math.sqrt(st), sy: st, rot: d * 0.16 * Math.sin(q * Math.PI) + (m.spin ? m.spin * Math.PI * 2 * E.inOut(q) : 0), vy: vy / m.d, phase: 'air', dir: d, q })
    }
    x = m.x; y = m.y; last = m.t + m.d; dir = Math.sign(m.x - x)
  }
  const r = (t - last) / 0.5
  let sy = 1, sx = 1
  if (r >= 0 && r < 1) { sy = 1 - 0.27 * Math.exp(-4.2 * r) * Math.cos(2.7 * Math.PI * r); sx = 1 + (1 - sy) * 0.85 }
  sy *= 1 + 0.018 * Math.sin(t * Math.PI * 2 * 0.9)
  return Object.assign({}, base, { x, y, sx, sy, rot: 0, vy: 0, phase: r < 1 ? 'land' : 'idle', dir })
}
/** blinks at given times (0.16 s each) */
const blinkAt = (t, times) => times.reduce((b, bt) => Math.max(b, Math.sin(clamp((t - bt) / 0.16) * Math.PI)), 0)

