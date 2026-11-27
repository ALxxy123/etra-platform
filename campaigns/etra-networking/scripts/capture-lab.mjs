// Captures the REAL ETRA Cisco lab workspace (apps/web/prototype/pages/networkLiveLabs.tsx)
// through the platform's own isolated UI harness (scripts/network-live/preview), driven
// through the exact student flow, with the real bootcamp catalog exercise
// «اليوم 5 أ · الجار الغائب» (scripts/network-live/catalog-drafts/bootcamp-day5-ospf--1.0.0.json).
//
// The API is mocked exactly like scripts/network-live/verify_ui.mjs does; device output follows
// the agent's transport (echoed command + IOS output + next prompt, see agent.py `cli`).
//
//   (in a checkout of main)  node scripts/network-live/start_ui.mjs
//   node scripts/capture-lab.mjs <path-to-main-checkout> [h|v]
import { createRequire } from 'node:module'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const repo = process.argv[2]
const form = process.argv[3] || 'h'
if (!repo) throw new Error('usage: capture-lab.mjs <main checkout> [h|v]')
const out = new URL(`../work/ui-${form}/`, import.meta.url).pathname
await mkdir(out, { recursive: true })
const source = JSON.parse(await readFile(`${repo}/scripts/network-live/catalog-drafts/bootcamp-day5-ospf--1.0.0.json`, 'utf8'))
const template = {
  ...Object.fromEntries(['id', 'version', 'title', 'description', 'objectives', 'links', 'hints'].map(k => [k, source[k]])),
  digest: 'a'.repeat(64),
  nodes: source.nodes.map(({ id, role }) => ({ id, role })),
}
const lab = {
  id: 'lab-5a', title: source.title, description: source.description, courseId: 'course-net',
  scopeTitle: 'معسكر إترا لأساسيات شبكات المؤسسات', mentorIds: ['mentor-1'], published: true, revision: 0, template,
}
// Fixed clock so the countdown is identical on every capture: 08 Dec 2026 (day 3 of the bootcamp), 20:15 Riyadh.
const T0 = new Date('2026-12-08T17:15:00Z')
const expiresAt = new Date(T0.getTime() + 45 * 60000).toISOString()

// IOS output, exactly as the agent returns it: echo of the command, the device reply, the next prompt.
const NBR_FULL = 'Neighbor ID     Pri   State           Dead Time   Address         Interface\n2.2.2.2           1   FULL/BDR        00:00:37    10.255.2.1      Ethernet0/1'
const PING = 'Type escape sequence to abort.\nSending 5, 100-byte ICMP Echos to 10.10.20.1, timeout is 2 seconds:\n!!!!!\nSuccess rate is 100 percent (5/5), round-trip min/avg/max = 1/1/2 ms'
const STEPS = [
  { node: 'd2', cmd: 'show ip ospf neighbor', reply: '', prompt: 'd2#' },
  { node: 'core', cmd: 'configure terminal', reply: 'Enter configuration commands, one per line.  End with CNTL/Z.', prompt: 'core(config)#' },
  { node: 'core', cmd: 'router ospf 1', reply: '', prompt: 'core(config-router)#' },
  { node: 'core', cmd: 'no network 10.255.2.0 0.0.0.3 area 1', reply: '', prompt: 'core(config-router)#' },
  { node: 'core', cmd: 'network 10.255.2.0 0.0.0.3 area 0', reply: '', prompt: 'core(config-router)#' },
  { node: 'core', cmd: 'end', reply: '', prompt: 'core#' },
  { node: 'core', cmd: 'write memory', reply: 'Building configuration...\n[OK]', prompt: 'core#' },
  { node: 'd2', cmd: 'show ip ospf neighbor', reply: NBR_FULL, prompt: 'd2#' },
  { node: 'd1', cmd: 'ping 10.10.20.1', reply: PING, prompt: 'd1#' },
]
const GRADE = { score: 100, passed: true, output: 'Successful Machine — نجح الاتصال واجتازت إعداداتك جميع شروط التمرين' }

const VIEW = form === 'h' ? { width: 1440, height: 900 } : { width: 430, height: 932 }
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: VIEW, deviceScaleFactor: 3 })
await page.clock.install({ time: T0 })
await page.addInitScript(() => sessionStorage.setItem('etra-access-token', 'ui-fixture-only-not-a-real-token'))
const errors = []
page.on('pageerror', e => errors.push(e.message))
let release = null
const hold = () => new Promise(r => { release = r })
let step = 0
await page.route('**/api/network-labs/live/**', async route => {
  const req = route.request()
  const path = new URL(req.url()).pathname.replace(/^\/api/, '')
  const body = req.postDataJSON?.() ?? null
  let data
  if (path.endsWith('/start')) data = { id: 'attempt-1', labId: lab.id, state: 'starting', template, expiresAt }
  else if (path === '/network-labs/live/attempts/attempt-1') data = { id: 'attempt-1', labId: lab.id, state: globalThis.__running ? 'running' : 'starting', template, expiresAt }
  else if (path.endsWith('/action')) {
    await hold()
    if (body?.action === 'command') {
      const s = STEPS[step++]
      if (s.cmd !== body.command || s.node !== body.node) throw new Error(`unexpected ${body.node} ${body.command}`)
      data = { output: `${s.cmd}\n${s.reply ? s.reply + '\n' : ''}${s.prompt}` }
    } else data = GRADE
  } else if (path.endsWith('/attempts')) data = []
  else data = { labs: [lab], ready: true }
  return route.fulfill({ json: { success: true, data } })
})

const states = []
async function measure(name, extra = {}) {
  const m = await page.evaluate(() => {
    const r = el => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.x + scrollX, y: b.y + scrollY, w: b.width, h: b.height } }
    const q = s => document.querySelector(s)
    const input = q('#cisco-command'), term = q('.nl-terminal')
    const res = {
      input: r(input), terminal: r(term), prompt: r(q('.nl-prompt')), host: r(q('.nl-prompt__host')),
      tabs: [...document.querySelectorAll('.nl-console__tabs [role=tab]')].map(t => ({ id: t.textContent.trim(), ...r(t) })),
      topo: [...document.querySelectorAll('.nl-topology__node')].map(g => ({ id: g.getAttribute('aria-label'), ...r(g) })),
      submit: r([...document.querySelectorAll('button')].find(b => /فحص الحل|يُقيَّم/.test(b.textContent))),
      start: r([...document.querySelectorAll('button')].find(b => /ابدأ اللاب|جارٍ الحجز/.test(b.textContent))),
      send: r(q('[aria-label="إرسال الأمر"]')),
      status: r(q('.nl-alert.is-success')), boot: r(q('.nl-boot')), card: r(q('.nl-card')), brief: r(q('.nl-brief')),
      hero: r(q("h1")), scroll: { x: scrollX, y: scrollY }, page: { w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight },
    }
    if (input) {
      const cs = getComputedStyle(input)
      const ctx = document.createElement('canvas').getContext('2d')
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
      res.promptBg = getComputedStyle(q('.nl-prompt')).backgroundColor
      res.inputText = { x0: res.input.x + parseFloat(cs.paddingLeft), font: ctx.font, color: cs.color, size: parseFloat(cs.fontSize), adv: [...input.value].map((_, i) => ctx.measureText(input.value.slice(0, i + 1)).width), value: input.value }
    }
    if (term) {
      const cs = getComputedStyle(term)
      const c2 = document.createElement('canvas').getContext('2d'); c2.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
      res.termText = { lineH: parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5, padTop: parseFloat(cs.paddingTop), padLeft: parseFloat(cs.paddingLeft), charW: c2.measureText('0123456789').width / 10, font: c2.font, scrollTop: term.scrollTop, scrollH: term.scrollHeight, clientH: term.clientHeight, lines: term.textContent.split('\n').length }
    }
    return res
  })
  const file = `${name}.png`
  await page.screenshot({ path: out + file, fullPage: form === 'v' })
  states.push({ name, file, ...extra, ...m })
}

await page.goto('http://127.0.0.1:5317/scripts/network-live/preview/index.html?role=student')
await page.getByRole('heading', { level: 2, name: lab.title }).waitFor()
await page.evaluate(() => document.fonts.ready)
await measure('list')
await page.getByRole('button', { name: 'ابدأ اللاب' }).click()
await page.getByText('نجهّز أجهزة Cisco').waitFor()
await measure('boot')
await page.evaluate(() => { globalThis.__running = true })
await page.route('**/api/network-labs/live/attempts/attempt-1', r => r.fulfill({ json: { success: true, data: { id: 'attempt-1', labId: lab.id, state: 'running', template, expiresAt } } }))
await page.clock.runFor(4000)
const box = page.getByRole('textbox', { name: /أمر على/ })
await box.and(page.locator(':enabled')).waitFor({ timeout: 15000 })
await page.clock.runFor(1000)
await measure('ws0')
let current = 'd1', clockS = 0
for (let i = 0; i < STEPS.length; i++) {
  const s = STEPS[i]
  if (s.node !== current) {
    await page.getByRole('tab', { name: new RegExp(s.node, 'i') }).click()
    current = s.node
    await page.clock.runFor(1000)
    await measure(`tab${i}`, { step: i, node: s.node })
  }
  await box.fill(s.cmd)
  await page.clock.runFor(1000)
  await measure(`type${i}`, { step: i, node: s.node, cmd: s.cmd })
  await page.getByRole('button', { name: 'إرسال الأمر' }).click()
  await page.getByText('ينفّذ الجهاز الأمر…').waitFor()
  await measure(`busy${i}`, { step: i, node: s.node })
  release()
  await page.getByText('ينفّذ الجهاز الأمر…').waitFor({ state: 'detached' })
  await page.clock.runFor(1000)
  await measure(`out${i}`, { step: i, node: s.node, reply: s.reply })
}
await page.getByRole('button', { name: 'فحص الحل وتسليمه' }).click()
await page.getByText('يُقيَّم من الأجهزة…').waitFor()
await measure('grading')
release()
await page.getByRole('status').filter({ hasText: '100/100' }).waitFor()
await page.clock.runFor(1000)
await measure('graded')
if (errors.length) throw new Error(errors.join('\n'))
await writeFile(out + 'states.json', JSON.stringify({ view: VIEW, dpr: 3, capturedAt: new Date().toISOString(), states }, null, 1))
await browser.close()
console.log(`captured ${states.length} states → ${out}`)
