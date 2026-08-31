import { describe, expect, it } from 'vitest'
import { productPricing } from './productPricing'

describe('productPricing', () => {
  it('سعر غائب ليس صفراً — «غير معلوم» لا «مجاني»', () => {
    expect(productPricing({ price: null }).kind).toBe('unknown')
    expect(productPricing({ price: undefined }).kind).toBe('unknown')
    expect(productPricing({ price: '' }).kind).toBe('unknown')
  })

  it('يقرأ Decimal الواصل نصّاً من Prisma', () => {
    const pricing = productPricing({ price: '330.00', compareAtPrice: '400' })
    expect(pricing).toMatchObject({ kind: 'paid', price: 330, compareAt: 400 })
  })

  it('سعر «قبل» أقل من الحالي أو مساوٍ له خطأ إدخال لا خصم', () => {
    expect(productPricing({ price: 330, compareAtPrice: 300 })).toMatchObject({
      compareAt: null,
      savings: null,
    })
    expect(productPricing({ price: 330, compareAtPrice: 330 })).toMatchObject({
      compareAt: null,
    })
  })

  describe('المنتج المجاني', () => {
    it('المجاني بسعر قديم يحتفظ به مشطوباً — تنزيل السعر لصفر خصمٌ كامل', () => {
      expect(productPricing({ price: 0, compareAtPrice: 400 })).toEqual({
        kind: 'free',
        compareAt: 400,
        savings: 400,
      })
    })

    it('`isFree` يغلب سعراً غير صفري، ويبقى «قبل» ظاهراً', () => {
      expect(
        productPricing({ price: 330, isFree: true, compareAtPrice: '400' }),
      ).toEqual({ kind: 'free', compareAt: 400, savings: 400 })
    })

    it('مجاني بلا سعر قديم لا يختلق «وفّرت ٠»', () => {
      expect(productPricing({ price: 0 })).toEqual({
        kind: 'free',
        compareAt: null,
        savings: null,
      })
      expect(productPricing({ price: 0, compareAtPrice: 0 })).toMatchObject({
        compareAt: null,
      })
    })
  })
})
