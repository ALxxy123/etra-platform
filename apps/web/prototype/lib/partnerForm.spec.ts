import { describe, expect, it } from 'vitest'
import {
  EMPTY_PARTNER_FORM,
  partnerPayload,
  partnerToForm,
  suggestPartnerSlug,
  validatePartnerForm,
} from './partnerForm'
import { partnerInitials, partnerLinkRel } from './partners'

const valid = { ...EMPTY_PARTNER_FORM, name: 'جامعة الملك سعود', slug: 'ksu' }

describe('نموذج الشريك', () => {
  it('يقبل جهة باسم ومعرّف فقط', () => {
    expect(validatePartnerForm(valid)).toBeNull()
  })

  it('يرفض معرّفاً عربياً أو بحروف كبيرة — هو جزء من رابط الصفحة', () => {
    expect(validatePartnerForm({ ...valid, slug: 'جامعة' })).toContain('المعرّف')
    expect(validatePartnerForm({ ...valid, slug: 'KSU' })).toContain('المعرّف')
  })

  it('يرفض رابط موقع بغير http/https', () => {
    expect(validatePartnerForm({ ...valid, websiteUrl: 'javascript:alert(1)' })).toContain('https')
    expect(validatePartnerForm({ ...valid, websiteUrl: 'https://ksu.edu.sa' })).toBeNull()
  })

  it('الفارغ يُرسل null ليمسح القيمة القائمة', () => {
    expect(partnerPayload({ ...valid, logoUrl: '', websiteUrl: '  ', bio: '' })).toEqual({
      name: 'جامعة الملك سعود',
      slug: 'ksu',
      logoUrl: null,
      websiteUrl: null,
      bio: null,
      published: true,
    })
  })

  it('يملأ النموذج من شريك قائم ويقرأ النشر من publishedAt', () => {
    const values = partnerToForm({
      id: 'p1',
      slug: 'ksu',
      name: 'جامعة',
      logoUrl: null,
      websiteUrl: 'https://ksu.edu.sa',
      bio: null,
      publishedAt: null,
      archivedAt: null,
      bootcampCount: 2,
    })
    expect(values.published).toBe(false)
    expect(values.websiteUrl).toBe('https://ksu.edu.sa')
  })

  it('يقترح معرّفاً من الاسم الإنجليزي ولا يخترع ترجمة للعربي', () => {
    expect(suggestPartnerSlug('Saudi Digital Academy')).toBe('saudi-digital-academy')
    expect(suggestPartnerSlug('جامعة الملك سعود')).toBe('')
  })
})

describe('عرض الشريك', () => {
  it('الحرفان الأولان لشريك بلا شعار', () => {
    expect(partnerInitials('جامعة الملك سعود')).toBe('جا')
    expect(partnerInitials('Tuwaiq')).toBe('Tu')
  })

  it('رابط الراعي sponsored، والبقية بلا', () => {
    expect(partnerLinkRel('SPONSORSHIP')).toContain('sponsored')
    expect(partnerLinkRel('PARTNERSHIP')).not.toContain('sponsored')
  })
})
