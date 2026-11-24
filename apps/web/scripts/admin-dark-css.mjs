#!/usr/bin/env node
/**
 * يولّد `prototype/theme/admin-dark.generated.css`: نسخة داكنة من ألوان صفحات
 * الأدمن المكتوبة مباشرة في ملفات CSS.
 *
 * لماذا مولّد لا تعديل يدوي؟ ملفات صفحات الأدمن فيها مئات الألوان الصريحة
 * (`#fff`، `#625b72`…). تحويلها يدوياً كان سيغيّر الوضع الفاتح ويتقادم مع أول
 * تعديل. المولّد يترك الملفات الأصلية كما هي، ويكتب لكل تصريح لوني قاعدةً تحت
 * `html[data-admin-theme="dark"]`. اختبار `adminDarkCss.spec.ts` يفشل إذا تغيّر
 * ملف CSS دون إعادة التوليد.
 *
 * التشغيل: node apps/web/scripts/admin-dark-css.mjs
 */
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs'
import { dirname, relative, resolve, sep, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import postcss from 'postcss'

const here = dirname(fileURLToPath(import.meta.url))
export const WEB_ROOT = resolve(here, '..')
const REPO_ROOT = resolve(WEB_ROOT, '..', '..')
const PROTOTYPE = resolve(WEB_ROOT, 'prototype')
export const OUTPUT_FILE = resolve(PROTOTYPE, 'theme', 'admin-dark.generated.css')

export const SCOPE = 'html[data-admin-theme="dark"]'

/**
 * لا تُعالَج: ملفات الرموز (قيمها الداكنة في `admin-dark.css`)، وملفات الوضع
 * الداكن نفسها التي يستوردها غلاف اللوحة.
 */
const SKIPPED_FILES = new Set([
  resolve(WEB_ROOT, 'styles', 'tokens.css'),
  resolve(PROTOTYPE, 'theme', 'tokens.css'),
  resolve(PROTOTYPE, 'theme', 'admin-dark.css'),
  OUTPUT_FILE,
])

/**
 * الأوراق العامة يستوردها `app/layout.tsx` لكل الصفحات، فتسبق أوراق المسارات
 * في الحزمة. منها `public-editorial.css` الذي يلوّن `.public-layout` — غلاف
 * اللوحة أيضاً — بحبر الموقع العام الداكن.
 */
function globalCssFiles() {
  const layoutFile = resolve(WEB_ROOT, 'app', 'layout.tsx')
  const files = []
  for (const spec of importSpecifiers(readFileSync(layoutFile, 'utf8'))) {
    if (spec.endsWith('.css') && spec.startsWith('.')) files.push(resolve(dirname(layoutFile), spec))
  }
  return files
}

// ——— جمع ملفات CSS التي تصل إليها مسارات /admin ———

function findTagEnd(src, start) {
  let depth = 0
  for (let i = start; i < src.length; i++) {
    const ch = src[i]
    if (ch === '{') depth++
    else if (ch === '}') depth--
    else if (ch === '>' && depth === 0) return i
  }
  throw new Error('admin-dark-css: unterminated <Route> tag')
}

/** المقطع من `<Route path="admin" …>` إلى إغلاقه، بعدّ الوسوم المتداخلة. */
function adminRouteBlock(src) {
  const start = src.indexOf('<Route path="admin" element={<DashboardLayout />}>')
  if (start < 0) throw new Error('admin-dark-css: admin route block not found in AppRoutes.tsx')
  const re = /<Route\b|<\/Route>/g
  re.lastIndex = start
  let depth = 0
  let match
  while ((match = re.exec(src))) {
    if (match[0] === '</Route>') {
      depth--
    } else {
      const end = findTagEnd(src, match.index)
      if (src[end - 1] !== '/') depth++
      re.lastIndex = end
    }
    if (depth === 0) return src.slice(start, re.lastIndex)
  }
  throw new Error('admin-dark-css: admin route block is not closed')
}

function constInitializer(src, name) {
  const re = new RegExp(`\\bconst ${name}\\s*=`)
  const match = re.exec(src)
  if (!match) return null
  const rest = src.slice(match.index + match[0].length)
  const stop = rest.search(/\n(?:const|function|export|import)\b/)
  return stop < 0 ? rest : rest.slice(0, stop)
}

function staticImportOf(src, name) {
  const re = /import\s+(?:type\s+)?(?:(\w+)\s*,?\s*)?(?:\{([^}]*)\})?\s*from\s*['"]([^'"]+)['"]/g
  let match
  while ((match = re.exec(src))) {
    const [, def, named, spec] = match
    if (def === name) return spec
    const names = (named ?? '').split(',').map((part) => part.trim().split(/\s+as\s+/).pop())
    if (names.includes(name)) return spec
  }
  return null
}

function moduleForComponent(src, name, seen = new Set()) {
  if (seen.has(name)) return null
  seen.add(name)
  const init = constInitializer(src, name)
  if (init) {
    const direct = /import\(\s*['"]([^'"]+)['"]\s*\)/.exec(init)
    if (direct) return direct[1]
    const viaVar = /lazyNamed\(\s*(\w+)\s*,/.exec(init)
    if (viaVar) return moduleForComponent(src, viaVar[1], seen)
  }
  return staticImportOf(src, name)
}

export function adminEntryModules() {
  const routesFile = resolve(PROTOTYPE, 'AppRoutes.tsx')
  const src = readFileSync(routesFile, 'utf8')
  const block = adminRouteBlock(src)
  const names = new Set(['DashboardLayout'])
  for (const match of block.matchAll(/<([A-Z][A-Za-z0-9]*)\b/g)) names.add(match[1])
  names.delete('Route')
  names.delete('Navigate')
  const modules = []
  for (const name of names) {
    if (new RegExp(`\\bfunction ${name}\\b`).test(src)) continue
    const spec = moduleForComponent(src, name)
    if (!spec) throw new Error(`admin-dark-css: cannot find the module of <${name}> in AppRoutes.tsx`)
    const file = resolveModule(routesFile, spec)
    if (file && !modules.includes(file)) modules.push(file)
  }
  return modules
}

const SOURCE_EXTENSIONS = ['', '.tsx', '.ts', '.jsx', '.js', '/index.tsx', '/index.ts']

function resolveModule(fromFile, spec) {
  let base
  if (spec.startsWith('.')) base = resolve(dirname(fromFile), spec)
  else if (spec.startsWith('@etra/')) {
    const [, pkg, ...sub] = spec.split('/')
    base = sub.length
      ? resolve(REPO_ROOT, 'packages', pkg, 'src', ...sub)
      : resolve(REPO_ROOT, 'packages', pkg, 'src', 'index')
  } else return null
  if (base.endsWith('.css')) return existsSync(base) ? base : null
  for (const ext of SOURCE_EXTENSIONS) {
    const candidate = base + ext
    if (existsSync(candidate) && statSync(candidate).isFile() && /\.(tsx?|jsx?)$/.test(candidate)) return candidate
  }
  return null
}

function importSpecifiers(src) {
  const specs = []
  const patterns = [
    /\bimport\s+(?:type\s+)?[^'";]*?from\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\bexport\s+(?:type\s+)?[^'";]*?from\s*['"]([^'"]+)['"]/g,
  ]
  for (const re of patterns) {
    for (const match of src.matchAll(re)) specs.push({ index: match.index, spec: match[1] })
  }
  return specs.sort((a, b) => a.index - b.index).map((entry) => entry.spec)
}

function cssImports(file) {
  const src = readFileSync(file, 'utf8')
  const out = []
  for (const match of src.matchAll(/@import\s+(?:url\()?['"]([^'"]+)['"]/g)) {
    if (match[1].startsWith('.')) out.push(resolve(dirname(file), match[1]))
  }
  return out
}

/** ملفات CSS بترتيب ظهورها في الحزمة تقريباً: الأوراق العامة ثم استيرادات المسارات عمقاً أولاً. */
export function collectAdminCssFiles() {
  const cssFiles = []
  const addCss = (file) => {
    if (SKIPPED_FILES.has(file) || cssFiles.includes(file)) return
    for (const imported of cssImports(file)) addCss(imported)
    cssFiles.push(file)
  }
  for (const file of globalCssFiles()) addCss(file)

  const visited = new Set()
  const visit = (file) => {
    if (visited.has(file)) return
    visited.add(file)
    for (const spec of importSpecifiers(readFileSync(file, 'utf8'))) {
      const target = resolveModule(file, spec)
      if (!target) continue
      if (target.endsWith('.css')) addCss(target)
      else visit(target)
    }
  }
  for (const entry of adminEntryModules()) visit(entry)
  return cssFiles
}

// ——— الألوان ———

const NAMED = { white: [255, 255, 255], black: [0, 0, 0] }
const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|\brgba?\([^)]*\)|\bhsla?\([^)]*\)|(?<![-\w])(?:white|black)(?![-\w])/g

function parseColor(text) {
  const lower = text.toLowerCase()
  if (NAMED[lower]) return { rgb: NAMED[lower], a: 1 }
  if (lower.startsWith('#')) {
    let hex = lower.slice(1)
    if (![3, 4, 6, 8].includes(hex.length)) return null
    if (hex.length <= 4) hex = [...hex].map((ch) => ch + ch).join('')
    const n = (i) => parseInt(hex.slice(i, i + 2), 16)
    return { rgb: [n(0), n(2), n(4)], a: hex.length === 8 ? Math.round((n(6) / 255) * 1000) / 1000 : 1 }
  }
  const fn = /^(rgba?|hsla?)\(([^)]*)\)$/.exec(lower)
  if (!fn) return null
  if (fn[2].includes('var(')) return null
  const parts = fn[2].split(/[\s,/]+/).filter(Boolean)
  if (parts.length < 3) return null
  const alpha = parts[3] === undefined ? 1 : parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3])
  if (fn[1].startsWith('rgb')) {
    const ch = (p) => (p.endsWith('%') ? (parseFloat(p) / 100) * 255 : parseFloat(p))
    return { rgb: [ch(parts[0]), ch(parts[1]), ch(parts[2])], a: alpha }
  }
  return { rgb: hslToRgb(parseFloat(parts[0]), parseFloat(parts[1]) / 100, parseFloat(parts[2]) / 100), a: alpha }
}

/** HSL مع «الكروما» (max − min): التشبّع في HSL يكبر قرب الأبيض فلا يصلح للحكم بالحياد. */
function rgbToHsl([r, g, b]) {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return [0, 0, l, 0]
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0)
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  return [h * 60, s, l, d]
}

function hslToRgb(h, s, l) {
  h = (((h % 360) + 360) % 360) / 360
  if (s === 0) return [l * 255, l * 255, l * 255]
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const hue = (t) => {
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  return [hue(h + 1 / 3) * 255, hue(h) * 255, hue(h - 1 / 3) * 255]
}

function formatColor(rgb, a) {
  const [r, g, b] = rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))))
  if (a >= 1) return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`
  return `rgba(${r}, ${g}, ${b}, ${Math.round(a * 1000) / 1000})`
}

/** درجة الهوية للأسطح المحايدة: الرمادي يصير بنفسجياً داكناً خفيفاً، كتصوّر «ليل إترا». */
const BRAND_HUE = 255

const MAPS = {
  // سطح فاتح ← سطح داكن: الأبيض يصير لون البطاقة، وكل تظليل فاتح (صف عند التمرير،
  // عنصر نشط، وسم ملوّن) يصير أفتح من البطاقة بقدر ما كان أغمق من الأبيض.
  bg([h, s, l, c]) {
    if (l < 0.6) return null
    const neutral = c < 0.05
    return [neutral ? BRAND_HUE : h, neutral ? 0.19 : Math.min(s, 0.6) * 0.7, Math.min(0.32, 0.125 + (1 - l) * 0.9)]
  },
  // نص داكن ← نص فاتح، مع حفظ لون الحالة (أخضر، أحمر…). النص الفاتح أصلاً يبقى.
  fg([h, s, l, c]) {
    if (l > 0.62) return null
    const neutral = c < 0.1
    return [neutral ? BRAND_HUE : h, neutral ? 0.1 : Math.min(s, 0.8), 0.96 - l * 0.6]
  },
  border([h, s, l, c]) {
    if (l >= 0.6) {
      const neutral = c < 0.05
      return [neutral ? BRAND_HUE : h, neutral ? 0.16 : Math.min(s, 0.5), 0.19 + (1 - l) * 0.35]
    }
    if (l < 0.3) return MAPS.fg([h, s, l, c])
    // حدّ بلون الهوية (بطاقة مختارة): أفتح قليلاً ليظهر على السطح الداكن.
    return [h, s, Math.min(0.7, l + 0.15), c]
  },
  // الظلال السوداء تبقى؛ الحلقات البيضاء (فواصل بين الصور مثلاً) تصير بلون السطح.
  shadow(hsl) {
    return hsl[2] >= 0.85 ? MAPS.bg(hsl) : null
  },
  // أشكال SVG: الأطراف فقط تُقلب، والألوان المشبعة في الوسط تبقى.
  graphic(hsl) {
    if (hsl[2] >= 0.85) return MAPS.bg(hsl)
    if (hsl[2] <= 0.35) return MAPS.fg(hsl)
    return null
  },
}

function mapColor(text, role) {
  const parsed = parseColor(text)
  if (!parsed) return text
  const next = MAPS[role](rgbToHsl(parsed.rgb))
  if (!next) return text
  return formatColor(hslToRgb(next[0], next[1], next[2]), parsed.a)
}

const INK_TOKENS = /var\(\s*--color-(primary-hover|primary|secondary|success|warning|error|info)(?=\s*[,)])/g

function mapValue(value, role) {
  let out = value.replace(COLOR_RE, (match) => mapColor(match, role))
  // رمز الهوية خلفيةٌ للأزرار بنص أبيض؛ حين يُستعمل لوناً للنص يحتاج درجته الفاتحة.
  if (role === 'fg') out = out.replace(INK_TOKENS, 'var(--admin-ink-$1')
  return out
}

function roleOf(prop) {
  const p = prop.toLowerCase()
  if (p.startsWith('--')) return 'custom'
  if (p === 'background' || p === 'background-color' || p === 'background-image') return 'bg'
  // حلقة التركيز تُعامل كالنص: يجب أن تُرى على السطح الداكن (٣:١ على الأقل).
  if (p === 'color' || p === 'caret-color' || p === '-webkit-text-fill-color' || p === 'outline' || p === 'outline-color') return 'fg'
  if (
    p.startsWith('border') && !/radius|width|style|spacing|collapse|image/.test(p) ||
    p.startsWith('column-rule') ||
    p === 'text-decoration' || p === 'text-decoration-color' || p === 'scrollbar-color'
  ) return 'border'
  if (p === 'box-shadow' || p === '-webkit-box-shadow' || p === 'text-shadow' || p === 'filter') return 'shadow'
  if (p === 'fill' || p === 'stroke' || p === 'stop-color' || p === 'flood-color') return 'graphic'
  return null
}

function customRole(prop) {
  const p = prop.toLowerCase()
  if (/border|line|divider|ring|outline|stroke/.test(p)) return 'border'
  if (/bg|background|surface|panel|card|paper|fill|tint|wash/.test(p)) return 'bg'
  if (/text|ink|fg|foreground|muted|label|title/.test(p)) return 'fg'
  return 'graphic'
}

COLOR_RE.lastIndex = 0
const hasColor = (value) => {
  COLOR_RE.lastIndex = 0
  const found = COLOR_RE.test(value)
  COLOR_RE.lastIndex = 0
  return found
}

// ——— توليد القواعد ———

function scopeSelector(selector) {
  const s = selector.trim()
  if (s.startsWith(':root')) return SCOPE + s.slice(5)
  if (/^html(?![-\w])/.test(s)) return SCOPE + s.slice(4)
  return `${SCOPE} ${s}`
}

function rebaseUrls(value, cssFile) {
  return value.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (whole, quote, target) => {
    if (/^(data:|https?:|\/|#)/.test(target)) return whole
    const absolute = resolve(dirname(cssFile), target)
    let rel = relative(dirname(OUTPUT_FILE), absolute).split(sep).join(posix.sep)
    if (!rel.startsWith('.')) rel = `./${rel}`
    return `url(${quote}${rel}${quote})`
  })
}

function atRuleChain(node) {
  const chain = []
  for (let parent = node.parent; parent && parent.type !== 'root'; parent = parent.parent) {
    if (parent.type !== 'atrule') return null
    const name = parent.name.toLowerCase()
    if (!['media', 'supports', 'container', 'layer'].includes(name)) return null
    if (name === 'media' && /^\s*print\b/i.test(parent.params)) return null
    chain.unshift(`@${parent.name} ${parent.params}`)
  }
  return chain
}

function declarationsFor(rule, cssFile) {
  const out = []
  rule.each((node) => {
    if (node.type !== 'decl') return
    const role = roleOf(node.prop)
    if (!role) return
    const important = node.important ? ' !important' : ''
    if (role === 'custom') {
      if (!hasColor(node.value)) return
      out.push(`${node.prop}: ${mapValue(node.value, customRole(node.prop))}${important}`)
      return
    }
    let value = mapValue(node.value, role)
    if (/url\(/i.test(value)) value = rebaseUrls(value, cssFile)
    out.push(`${node.prop}: ${value}${important}`)
  })
  return out
}

export function buildAdminDarkCss(files = collectAdminCssFiles()) {
  const chunks = [
    '/*',
    ' * ملف مولَّد — لا تعدّله يدوياً.',
    ' * node apps/web/scripts/admin-dark-css.mjs',
    ' *',
    ' * ألوان صفحات الأدمن في الوضع الداكن (تصوّر «ليل إترا»). كل تصريح لوني في',
    ' * ملفات CSS التي تصل إليها مسارات /admin يُعاد هنا تحت النطاق الداكن،',
    ' * فيبقى ترتيب القواعد بينها كما هو، والوضع الفاتح لا يتغيّر.',
    ' */',
  ]
  for (const file of files) {
    const root = postcss.parse(readFileSync(file, 'utf8'), { from: file })
    const fileChunks = []
    root.walkRules((rule) => {
      const chain = atRuleChain(rule)
      if (!chain) return
      const decls = declarationsFor(rule, file)
      if (!decls.length) return
      const selectors = rule.selectors.map(scopeSelector).join(',\n')
      let text = `${selectors} {\n${decls.map((d) => `  ${d};`).join('\n')}\n}`
      for (const at of [...chain].reverse()) {
        text = `${at} {\n${text.split('\n').map((line) => `  ${line}`).join('\n')}\n}`
      }
      fileChunks.push(text)
    })
    if (fileChunks.length) {
      chunks.push(`\n/* ${relative(WEB_ROOT, file).split(sep).join(posix.sep)} */`)
      chunks.push(fileChunks.join('\n'))
    }
  }
  return `${chunks.join('\n')}\n`
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const css = buildAdminDarkCss()
  writeFileSync(OUTPUT_FILE, css)
  console.log(`admin-dark-css: wrote ${relative(REPO_ROOT, OUTPUT_FILE)} (${Math.round(css.length / 1024)} KB)`)
}
