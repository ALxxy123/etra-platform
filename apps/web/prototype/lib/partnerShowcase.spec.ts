import { describe, expect, it } from 'vitest'
import { FEATURED_PARTNERS, normalizePartnerName, showcasePartners, type PublicPartner } from './partners'

const managed = (name: string, extra: Partial<PublicPartner> = {}): PublicPartner => ({
  id: `id-${name}`,
  slug: `slug-${name.length}`,
  name,
  logoUrl: 'https://files.etra.sa/partner-logos/x.png',
  websiteUrl: null,
  bio: null,
  bootcampCount: 1,
  ...extra,
})

describe('معرض الشركاء', () => {
  it('بلا شركاء في اللوحة تبقى الشعارات الثابتة كما هي', () => {
    expect(showcasePartners([])).toEqual(FEATURED_PARTNERS)
  })

  it('الشريك الجديد يُضاف بعد الثابتين برابط صفحته وعدد معسكراته', () => {
    const rows = showcasePartners([managed('جامعة الملك سعود', { slug: 'ksu', bootcampCount: 3 })])
    expect(rows).toHaveLength(FEATURED_PARTNERS.length + 1)
    expect(rows.at(-1)).toMatchObject({ name: 'جامعة الملك سعود', pagePath: '/partners/ksu', bootcampCount: 3 })
  })

  it('المُضاف باسم شريك ثابت يحلّ محلّه في موضعه ولا يتكرّر', () => {
    const rows = showcasePartners([managed('بنك التنمية الإجتماعية', { slug: 'sdb' })])
    expect(rows).toHaveLength(FEATURED_PARTNERS.length)
    expect(rows[2]).toMatchObject({ pagePath: '/partners/sdb' })
    expect(rows.filter((row) => normalizePartnerName(row.name) === normalizePartnerName('بنك التنمية الاجتماعية'))).toHaveLength(1)
  })

  it('المطابقة تتجاهل الهمزات والأرقام الهندية والوصف بعد الشرطة', () => {
    expect(normalizePartnerName('جادة ٣٠')).toBe(normalizePartnerName('جادة 30'))
    expect(normalizePartnerName('مايا — تحالف المدينة للذكاء الاصطناعي')).toBe(normalizePartnerName('مايا'))
  })

  it('الشريك الثابت لا يُدّعى له عدد معسكرات ولا صفحة', () => {
    for (const partner of FEATURED_PARTNERS) {
      expect(partner.bootcampCount).toBeNull()
      expect(partner.pagePath).toBeNull()
    }
  })
})
