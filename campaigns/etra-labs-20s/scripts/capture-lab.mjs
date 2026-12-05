// Captures the REAL ETRA Cisco lab workspace (apps/web/prototype/pages/networkLiveLabs.tsx)
// through the platform's own isolated UI harness (scripts/network-live/preview), driven
// through the exact student flow, with the real bootcamp catalog exercise
// «اليوم 4 · البوابة موجودة ولا تعبر» (scripts/network-live/catalog-drafts/bootcamp-day4-svis--1.0.2.json):
// sw1 is a multilayer switch whose Vlan20 SVI is shut and IP routing is off; r1 (IT, VLAN 10) and
// r2 (HR, VLAN 20) cannot reach each other until the learner fixes it.
//
// The API is mocked exactly like scripts/network-live/verify_ui.mjs does; device output follows
// the agent's transport (echoed command + IOS output + next prompt, see agent.py `cli`).
//
//   (in a checkout of main)  node scripts/network-live/start_ui.mjs
//   node scripts/capture-lab.mjs <path-to-main-checkout> [h|v]   → public/ui/<h|v>/*.png + states.json
import { createRequire } from 'node:module'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const repo = process.argv[2]
const form = process.argv[3] || 'h'
if (!repo) throw new Error('usage: capture-lab.mjs <main checkout> [h|v]')
const out = new URL(`../public/ui/${form}/`, import.meta.url).pathname
await mkdir(out, { recursive: true })
const source = JSON.parse(await readFile(`${repo}/scripts/network-live/catalog-drafts/bootcamp-day4-svis--1.0.2.json`, 'utf8'))
const template = {
  ...Object.fromEntries(['id', 'version', 'title', 'description', 'objectives', 'links', 'hints'].map(k => [k, source[k]])),
  digest: 'a'.repeat(64),
  nodes: source.nodes.map(({ id, role }) => ({ id, role })),
}
const lab = {
  id: 'lab-4', title: source.title, description: source.description, courseId: 'course-net',
  scopeTitle: 'معسكر إترا لأساسيات شبكات المؤسسات', mentorIds: ['mentor-1'], published: true, revision: 0, template,
}
// Fixed clock so the countdown is identical on every capture: 08 Dec 2026 (day 3 of the bootcamp), 20:15 Riyadh.
const T0 = new Date('2026-12-08T17:15:00Z')
const expiresAt = new Date(T0.getTime() + 45 * 60000).toISOString()

// IOS output, exactly as the agent returns it: echo of the command, the device reply, the next prompt.
// Ethernet0/0 is the containerlab management port (mgmt-ipv4 172.30.<slot>.<11+index>, agent.py); sw1 is node 3 → .13.
// Interfaces configured from the startup config report Method NVRAM.
const SIB = [
  'Interface              IP-Address      OK? Method Status                Protocol',
  'Ethernet0/0            172.30.7.13     YES NVRAM  up                    up      ',
  'Ethernet0/1            unassigned      YES unset  up                    up      ',
  'Ethernet0/2            unassigned      YES unset  up                    up      ',
  'Ethernet0/3            unassigned      YES unset  up                    up      ',
  'Vlan10                 10.10.10.1      YES NVRAM  up                    up      ',
  'Vlan20                 10.10.20.1      YES NVRAM  administratively down down    ',
  'Vlan30                 10.10.30.1      YES NVRAM  up                    down    ',
].join('\n')
const VLAN = [
  'VLAN Name                             Status    Ports',
  '---- -------------------------------- --------- -------------------------------',
  '1    default                          active    Et0/3',
  '10   IT                               active    Et0/1',
  '20   HR                               active    Et0/2',
  '30   MGMT                             active    ',
  '1002 fddi-default                     act/unsup ',
  '1003 token-ring-default               act/unsup ',
  '1004 fddinet-default                  act/unsup ',
  '1005 trnet-default                    act/unsup ',
].join('\n')
const ROUTE = [
  'Codes: L - local, C - connected, S - static, R - RIP, M - mobile, B - BGP',
  '       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area ',
  '       N1 - OSPF NSSA external type 1, N2 - OSPF NSSA external type 2',
  '       E1 - OSPF external type 1, E2 - OSPF external type 2, m - OMP',
  '       n - NAT, Ni - NAT inside, No - NAT outside, Nd - NAT DIA',
  '       i - IS-IS, su - IS-IS summary, L1 - IS-IS level-1, L2 - IS-IS level-2',
  '       ia - IS-IS inter area, * - candidate default, U - per-user static route',
  '       H - NHRP, G - NHRP registered, g - NHRP registration summary',
  '       o - ODR, P - periodic downloaded static route, l - LISP',
  '       a - application route',
  '       + - replicated route, % - next hop override, p - overrides from PfR',
  '       & - replicated local route overrides by connect',
  '',
  'Gateway of last resort is not set',
  '',
  '      10.0.0.0/8 is variably subnetted, 4 subnets, 2 masks',
  'C        10.10.10.0/24 is directly connected, Vlan10',
  'L        10.10.10.1/32 is directly connected, Vlan10',
  'C        10.10.20.0/24 is directly connected, Vlan20',
  'L        10.10.20.1/32 is directly connected, Vlan20',
].join('\n')
const ping = (dots, rate, n) => `Type escape sequence to abort.\nSending 5, 100-byte ICMP Echos to 10.10.20.11, timeout is 2 seconds:\n${dots}\nSuccess rate is ${rate} percent (${n}/5), round-trip min/avg/max = 1/1/2 ms`
const STEPS = [
  { node: 'sw1', cmd: 'show ip interface brief', reply: SIB, prompt: 'sw1#' },
  { node: 'sw1', cmd: 'show vlan brief', reply: VLAN, prompt: 'sw1#' },
  { node: 'sw1', cmd: 'configure terminal', reply: 'Enter configuration commands, one per line.  End with CNTL/Z.', prompt: 'sw1(config)#' },
  { node: 'sw1', cmd: 'interface Vlan20', reply: '', prompt: 'sw1(config-if)#' },
  { node: 'sw1', cmd: 'no shutdown', reply: '', prompt: 'sw1(config-if)#' },
  { node: 'sw1', cmd: 'exit', reply: '', prompt: 'sw1(config)#' },
  { node: 'sw1', cmd: 'ip routing', reply: '', prompt: 'sw1(config)#' },
  { node: 'sw1', cmd: 'end', reply: '', prompt: 'sw1#' },
  { node: 'sw1', cmd: 'write memory', reply: 'Building configuration...\n[OK]', prompt: 'sw1#' },
  { node: 'sw1', cmd: 'show ip route', reply: ROUTE, prompt: 'sw1#' },
  // the first echo needs ARP on both VLANs, so IOS typically loses it; the second is clean
  { node: 'r1', cmd: 'ping 10.10.20.11', reply: ping('.!!!!', 80, 4), prompt: 'r1#' },
  { node: 'r1', cmd: 'ping 10.10.20.11', reply: ping('!!!!!', 100, 5), prompt: 'r1#' },
]
const GRADE = { score: 100, passed: true, output: 'Successful Machine — نجح الاتصال واجتازت إعداداتك جميع شروط التمرين' }

const VIEW = form === 'h' ? { width: 1440, height: 900 } : { width: 430, height: 932 }
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: VIEW, deviceScaleFactor: form === 'h' ? 2 : 3 })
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
      res.termLines = term.textContent.split('\n')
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
let current = 'sw1'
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
await writeFile(out + 'states.json', JSON.stringify({ view: VIEW, dpr: form === 'h' ? 2 : 3, capturedAt: new Date().toISOString(), states }, null, 1))
await browser.close()
console.log(`captured ${states.length} states → ${out}`)
