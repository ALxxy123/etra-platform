import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { activePrimaryLinkTo } from './PublicHeader'

const root = resolve(import.meta.dirname, '../../../../..')

describe('public header About navigation', () => {
  it('points the learning-experience link at a real About section', () => {
    const aboutPage = readFileSync(
      resolve(root, 'apps/web/prototype/pages/publicScreens.tsx'),
      'utf8',
    )

    expect(aboutPage).toContain('id="learning-experience"')
  })

  it('selects exactly one About-family link from pathname and hash', () => {
    expect(activePrimaryLinkTo('/about', '#learning-experience')).toBe(
      '/about#learning-experience',
    )
    expect(activePrimaryLinkTo('/about', '')).toBe('/about')
    expect(activePrimaryLinkTo('/about', '#other')).toBe('/about')
    expect(activePrimaryLinkTo('/bootcamps/example', '')).toBe('/bootcamps')
  })

  it('يُعلّم المتجر في صفحته وفي صفحة الدورة المفردة', () => {
    expect(activePrimaryLinkTo('/store/products', '')).toBe('/store/products')
    expect(activePrimaryLinkTo('/courses/intro-python', '')).toBe('/store/products')
  })

  /** `/pricing` أُزيل مع إيقاف بيع الاشتراك ويُوجَّه إلى المتجر. */
  it('لا يُعلّم شيئاً على المسار المُزال', () => {
    expect(activePrimaryLinkTo('/pricing', '')).toBeNull()
  })
})
