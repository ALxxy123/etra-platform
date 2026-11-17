import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { activePrimaryLinkTo } from './PublicHeader'

const root = resolve(import.meta.dirname, '../../../../..')

describe('public header primary navigation', () => {
  /**
   * كان في الشريط مدخلان لوجهة واحدة: «تجربة التعلّم» ⇒
   * `/about#learning-experience` و«عن إترا» ⇒ `/about`. وكان الاختبار السابق
   * يكتفي بأن المرساة موجودة، فمرّ رغم أنها تقع على قسم عنوانه «من نحن» —
   * أي أن التسمية تناقض وجهتها. الحارس الآن على عدم تكرار الوجهة نفسها.
   */
  it('لا يشير مدخلان في الشريط إلى الوجهة نفسها', () => {
    const header = readFileSync(
      resolve(root, 'apps/web/prototype/layouts/public/PublicHeader.tsx'),
      'utf8',
    )
    const block = header.slice(
      header.indexOf('const primaryLinks'),
      header.indexOf('] as const'),
    )
    const targets = [...block.matchAll(/to: '([^']+)'/g)].map((m) => m[1] ?? '')

    expect(targets.length).toBeGreaterThan(0)
    expect(new Set(targets).size).toBe(targets.length)
    // ولا مرساة داخل صفحة: المسار وحده يحسم أي مدخل نشط
    expect(targets.every((t) => !t.includes('#'))).toBe(true)
  })

  it('يُعلّم «عن إترا» على صفحتها', () => {
    expect(activePrimaryLinkTo('/about')).toBe('/about')
    expect(activePrimaryLinkTo('/gifts')).toBe('/gifts')
  })

  it('يُعلّم المتجر في صفحته وفي صفحة الدورة المفردة', () => {
    expect(activePrimaryLinkTo('/store/products')).toBe('/store/products')
    expect(activePrimaryLinkTo('/courses/intro-python')).toBe('/store/products')
  })

  it('يُعلّم المعسكرات في صفحتها وفي صفحة المعسكر المفرد', () => {
    expect(activePrimaryLinkTo('/bootcamps')).toBe('/bootcamps')
    expect(activePrimaryLinkTo('/bootcamps/example')).toBe('/bootcamps')
  })

  it('يُعلّم المدونة في قائمتها وفي المقال المفرد', () => {
    expect(activePrimaryLinkTo('/blog')).toBe('/blog')
    expect(activePrimaryLinkTo('/blog/first-post')).toBe('/blog')
  })

  /** `/pricing` أُزيل مع إيقاف بيع الاشتراك ويُوجَّه إلى المتجر. */
  it('لا يُعلّم شيئاً على المسار المُزال', () => {
    expect(activePrimaryLinkTo('/pricing')).toBeNull()
  })
})
