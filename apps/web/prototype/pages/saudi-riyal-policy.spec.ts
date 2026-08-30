import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (name: string) =>
  readFileSync(new URL(name, import.meta.url), 'utf8')
const priceSurfaces = [
  '../components/CourseCard/CourseCard.tsx',
  './storePublicPages.tsx',
  './publicScreens.tsx',
  './bootcampScreens.tsx',
  './adminScreens.tsx',
  './adminBootcamps.tsx',
  './adminCoupons.tsx',
  './mentorScreens.tsx',
  './ambassadorScreens.tsx',
]

describe('Saudi Riyal visual policy', () => {
  it('keeps course cards numeric until render time', () => {
    const card = read('../components/CourseCard/CourseCard.tsx')
    expect(card).toContain('priceSar: number')
    // السعر رقم يصل خاصّيةً ويُنسَّق عند التصيير، لا نصّاً مُنسَّقاً مسبقاً.
    expect(card).toMatch(/<SaudiRiyalAmount\s+amount=\{priceSar\}/)
    expect(card).not.toContain('price: string')
  })

  it('strikes the pre-discount price on the store card too', () => {
    /*
     * كانت بطاقة المتجر تعرض السعر المخفَّض وحده وكأنّه السعر الكامل — فالأدمن
     * الذي يضبط «السعر قبل الخصم» لا يرى أثره في المتجر، والزائر لا يعرف أنّه
     * أمام خصم. والقاعدة نفسها التي تخدم المعسكر تخدم كل ما يُباع.
     */
    const card = read('../components/CourseCard/CourseCard.tsx')

    expect(card).toContain('compareAtPriceSar')
    expect(card).toContain('productPricing')
    expect(card).toContain('struck')

    // الموفَّر بالريال لا بالنسبة — والفحص على كتلة السعر وحدها، فشريط
    // التقدّم يعرض «٪» بحقّ ولا شأن له بالتسعير.
    const priceBlock = card.slice(
      card.indexOf('etra-course-card__price'),
      card.indexOf('etra-course-card__foot-actions'),
    )
    expect(priceBlock).toContain('وفّرت')
    expect(priceBlock).not.toContain('٪')
  })

  it('imports the official amount component on every monetary surface', () => {
    for (const path of priceSurfaces)
      expect(read(path)).toContain('SaudiRiyalAmount')
  })

  it('does not use a visual SAR currency formatter or legacy abbreviation', () => {
    for (const path of priceSurfaces) {
      const source = read(path)
      expect(source).not.toContain("currency: 'SAR'")
      expect(source).not.toMatch(/>[^<{]*(?:ر\.س|ريال)[^<{]*</)
    }
  })
})
