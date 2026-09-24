import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  isSaudiMobile,
  NO_TABBY,
  tabbyConfigOf,
  TABBY_CANCEL_MESSAGE,
  TABBY_METHOD_NAME,
} from './tabby'

const root = resolve(import.meta.dirname, '..')

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.(tsx?|css)$/.test(name) && !name.endsWith('.spec.ts') ? [path] : []
  })
}

describe('نصوص تابي المعتمدة', () => {
  it('حرفياً كما في توثيقهم', () => {
    expect(TABBY_METHOD_NAME).toBe('ادفع لاحقًا مع تابي')
    expect(TABBY_CANCEL_MESSAGE).toBe(
      'لقد ألغيت الدفعة. فضلاً حاول مجددًا أو اختر طريقة دفع أخرى.',
    )
  })
})

describe('tabbyConfigOf', () => {
  it('لا إعداد ما لم يكن تابي مفعّلاً بمفتاحه ورمزه', () => {
    expect(tabbyConfigOf(null)).toBeNull()
    expect(tabbyConfigOf(NO_TABBY)).toBeNull()
    expect(
      tabbyConfigOf({ tabby: { enabled: true, publicKey: null, merchantCode: 'ETRA' } }),
    ).toBeNull()
    expect(
      tabbyConfigOf({ tabby: { enabled: true, publicKey: 'pk', merchantCode: 'ETRA' } }),
    ).toEqual({ publicKey: 'pk', merchantCode: 'ETRA' })
  })
})

describe('isSaudiMobile', () => {
  it.each(['0501234567', '+966501234567', '966501234567', '050 123 4567'])('يقبل %s', (v) =>
    expect(isSaudiMobile(v)).toBe(true),
  )
  it.each(['', '0123', '+971501234567', '05012345'])('يرفض %s', (v) =>
    expect(isSaudiMobile(v)).toBe(false),
  )
})

describe('حدود الثقة في الواجهة', () => {
  const files = sourceFiles(root)

  it('لا مفتاح سرّي لتابي في أي ملف واجهة', () => {
    for (const file of files) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/sk_(test|live)_/)
    }
  })

  /*
   * فحص تابي (QA round 1): أرقامنا خالفت أرقامهم (١٠٠ ﷼ ⇒ ٢٥٫٣٧ عندنا و٢٥٫٢٩
   * عندهم). فالرسائل من ودجاتهم وحدها — لا معادلة أقساط ولا نصّ مدد في الواجهة.
   */
  it('لا حساب أقساط ولا نصّ مدد مكتوب في الواجهة', () => {
    for (const file of files) {
      const source = readFileSync(file, 'utf8')
      expect(source, file).not.toMatch(/1\.015/)
      expect(source, file).not.toMatch(/حتى 12 شهر|4 دفعات بقيمة/)
      expect(source, file).not.toContain('checkout.tabby.sa/promos')
    }
  })

  it('سكربتا الودجات الرسميّان من أصل تابي وحده، ومن ملف واحد', () => {
    const loaders = files.filter((file) => /tabby-(promo|card)\.js/.test(readFileSync(file, 'utf8')))
    expect(loaders.map((file) => file.replace(/\\/g, '/').replace(/.*\/prototype\//, ''))).toEqual([
      'lib/tabbyWidgets.ts',
    ])
    const source = readFileSync(join(root, 'lib', 'tabbyWidgets.ts'), 'utf8')
    expect(source).toContain("'https://checkout.tabby.ai/tabby-promo.js'")
    expect(source).toContain("'https://checkout.tabby.ai/tabby-card.js'")
  })
})
