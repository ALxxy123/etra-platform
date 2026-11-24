import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import { describe, expect, it } from 'vitest'
import { buildAdminDarkCss, collectAdminCssFiles, OUTPUT_FILE, SCOPE } from '../../scripts/admin-dark-css.mjs'

const here = __dirname
const read = (p: string) => readFileSync(resolve(here, p), 'utf8')

/** قيم رموز الوضع الداكن كما في `admin-dark.css`. */
function darkTokens(): Record<string, string> {
  const css = read('admin-dark.css')
  const block = css.slice(css.indexOf('html[data-admin-theme="dark"] {'), css.indexOf('/* ——— الغلاف'))
  const tokens: Record<string, string> = {}
  for (const [, name, value] of block.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)) {
    if (name && value) tokens[name] = value
  }
  return tokens
}

function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2)
}

function contrast(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

describe('الوضع الداكن لمساحة الأدمن', () => {
  it('الملف المولَّد مطابق لملفات CSS الحالية', () => {
    // فشل هنا يعني أن ملف CSS تغيّر دون إعادة التوليد:
    // node apps/web/scripts/admin-dark-css.mjs
    expect(readFileSync(OUTPUT_FILE, 'utf8')).toBe(buildAdminDarkCss())
  })

  it('يجمع ملفات صفحات الأدمن من مساراتها لا من قائمة يدوية', () => {
    const files: string[] = collectAdminCssFiles()
    const names = files.map((file) => file.replace(/\\/g, '/'))
    for (const expected of [
      'prototype/layouts/admin-workspace.css',
      'prototype/pages/admin/admin-transactions.css',
      'prototype/pages/admin/mail/mail-workspace.css',
      'prototype/pages/adminWallet.css',
      'prototype/components/Button/Button.css',
    ]) {
      expect(names.some((name) => name.endsWith(expected))).toBe(true)
    }
    expect(names.some((name) => name.endsWith('/tokens.css'))).toBe(false)
  })

  it('كل قاعدة مولَّدة داخل النطاق الداكن فلا تمسّ الوضع الفاتح', () => {
    const root = postcss.parse(readFileSync(OUTPUT_FILE, 'utf8'))
    let rules = 0
    root.walkRules((rule) => {
      rules++
      for (const selector of rule.selectors) expect(selector.startsWith(SCOPE), selector).toBe(true)
    })
    expect(rules).toBeGreaterThan(100)
  })

  it('ألوان النص الداكنة مقروءة على أسطحها (WCAG AA)', () => {
    const t = darkTokens()
    const pairs: Array<[string, string]> = [
      ['--text-primary', '--bg-page'],
      ['--text-primary', '--bg-card'],
      ['--text-secondary', '--bg-card'],
      ['--text-muted', '--bg-card'],
      ['--text-muted', '--bg-table-header'],
      ['--text-placeholder', '--bg-input'],
      ['--text-brand', '--bg-card'],
      ['--text-on-primary', '--color-primary'],
      ['--text-on-primary', '--color-primary-hover'],
      ['--admin-ink-primary', '--bg-card'],
      ['--admin-ink-success', '--bg-tag-green'],
      ['--admin-ink-warning', '--bg-tag-amber'],
      ['--admin-ink-error', '--bg-tag-red'],
      ['--admin-ink-info', '--bg-card'],
    ]
    for (const [fg, bg] of pairs) {
      const ink = t[fg]
      const surface = t[bg]
      expect(ink, fg).toBeDefined()
      expect(surface, bg).toBeDefined()
      expect(contrast(ink ?? '', surface ?? ''), `${fg} على ${bg}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('ملف الألوان المولَّد يُجلب عند تفعيل الوضع الداكن فقط، وللأدمن وحده', () => {
    const layout = read('../layouts/DashboardLayout.tsx')
    expect(layout).not.toMatch(/import ['"][^'"]*admin-dark\.generated\.css['"]/)
    expect(layout).toContain("import('../theme/AdminDarkStyles')")
    expect(layout).toContain("useAdminTheme(role === 'admin')")
    expect(read('AdminDarkStyles.tsx')).toContain("import './admin-dark.generated.css'")
  })
})
