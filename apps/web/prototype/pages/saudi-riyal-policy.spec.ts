import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (name: string) =>
  readFileSync(new URL(name, import.meta.url), 'utf8')
const amountCss = () =>
  read('../components/SaudiRiyalAmount/SaudiRiyalAmount.css')
const priceSurfaces = [
  '../components/CourseCard/CourseCard.tsx',
  // صفحة المتجر لم تعد تعرض سعراً بنفسها: البطاقة تعرضه، وصفحة المنتج
  // المستقلة هي `bootcampScreens.tsx` بعد حذف `courseDetail.tsx` مع الدورات.
  './publicScreens.tsx',
  './bootcampScreens.tsx',
  // شاشات الأدمن التي تعرض مبالغ — بعد تقسيم `adminScreens.tsx` حسب الميزة.
  './admin/AdminHome.tsx',
  './admin/MentorPayouts.tsx',
  './admin/MentorPayoutDetail.tsx',
  './admin/AdminTransactions.tsx',
  './admin/AdminPayouts.tsx',
  './admin/AdminReports.tsx',
  './admin/AdminUserDetail.tsx',
  './admin/AdminTracks.tsx',
  './adminBootcamps.tsx',
  './adminCoupons.tsx',
  './mentorScreens.tsx',
  './ambassadorCenter.tsx',
  './adminAmbassadors.tsx',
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

  it('renders old prices muted with an upward diagonal strike', () => {
    const css = amountCss()
    const struck = css.slice(
      css.indexOf('.saudi-riyal-amount--struck {'),
      css.indexOf('.saudi-riyal-amount--struck::after'),
    )
    const strike = css.slice(css.indexOf('.saudi-riyal-amount--struck::after'))

    expect(struck).toContain('color: #868ba4')
    expect(struck).toContain('font-weight: var(--fw-regular, 400)')
    expect(strike).toContain('transform: rotate(-8deg)')
    expect(strike).toContain('background: currentColor')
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
