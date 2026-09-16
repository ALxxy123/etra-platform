import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  isSaudiMobile,
  NO_TABBY,
  tabbyConfigOf,
  tabbyMonthlyAmount,
  tabbyPopupUrl,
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

describe('tabbyMonthlyAmount', () => {
  it('الإجمالي × 1.015 ÷ 4', () => {
    expect(tabbyMonthlyAmount(1200)).toBe(304.5)
    // 340 × 1.015 = 345.10 ⇒ ÷ 4 = 86.275 ⇒ 86.28
    expect(tabbyMonthlyAmount(340)).toBe(86.28)
    expect(tabbyMonthlyAmount(0)).toBe(0)
    expect(tabbyMonthlyAmount(Number.NaN)).toBe(0)
  })
})

describe('tabbyPopupUrl', () => {
  it('صفحة السعودية العربية بمعاملات مرمّزة', () => {
    const url = new URL(
      tabbyPopupUrl({ publicKey: 'pk_test_a b', merchantCode: 'ETRA' }, 960),
    )
    expect(url.origin + url.pathname).toBe(
      'https://checkout.tabby.sa/promos/product-page/installments/ar/',
    )
    expect(Object.fromEntries(url.searchParams)).toEqual({
      price: '960.00',
      currency: 'SAR',
      merchant_code: 'ETRA',
      public_key: 'pk_test_a b',
    })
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
   * سكربتا تابي يحقنان <style> فيُرفضان تحت CSP إترا. «إصلاحهما» يستلزم
   * `unsafe-inline` على الموقع كله — هذا الاختبار يمنع ذلك الطريق.
   */
  it('لا تحميل لسكربتات تابي', () => {
    for (const file of files) {
      const source = readFileSync(file, 'utf8')
      expect(source, file).not.toContain('tabby-promo.js')
      expect(source, file).not.toContain('tabby-card.js')
    }
  })
})
