import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { amountDueNow, isCheckoutQuote, struckListPrice } from './checkoutQuote'
import {
  discountLines,
  formatWalletMinor,
  isFullyCovered,
  pendingAmount,
  type CheckoutQuote,
} from './checkoutQuote'

describe('integer halala presentation', () => {
  it('retains pennies beyond JavaScript number precision', () => {
    expect(formatWalletMinor('900719925474099301')).toBe(`${new Intl.NumberFormat('ar-SA', { numberingSystem: 'latn' }).format(9007199254740993n)}.01`)
    expect(formatWalletMinor('1')).toBe('0.01')
    expect(formatWalletMinor('-101')).toBe('−1.01')
    expect(formatWalletMinor('0')).toBe('0.00')
    expect(formatWalletMinor('1.3')).toBe('—')
  })
})

function quote(overrides: Partial<CheckoutQuote> = {}): CheckoutQuote {
  return {
    listPrice: 400,
    studentDiscountPct: 0,
    studentDiscount: 0,
    afterStudent: 400,
    couponDiscount: 0,
    total: 400,
    ...overrides,
  }
}

describe('discountLines', () => {
  it('بلا خصم: لا أسطر — «خصم ٠٫٠٠» يوحي بخصم لم يقع', () => {
    expect(discountLines(quote())).toEqual([])
  })

  it('تسعيرة غائبة تُنتج قائمة فارغة لا انهياراً', () => {
    expect(discountLines(null)).toEqual([])
  })

  it('خصم الطالب وحده يظهر بسطر واحد باسمه', () => {
    const lines = discountLines(
      quote({ studentDiscount: 80, afterStudent: 320, total: 320 }),
    )
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ key: 'student', amount: 80 })
    expect(lines[0]!.label).toContain('الطالب')
  })

  it('الخصمان معاً يظهران منفصلين بترتيب تطبيقهما', () => {
    // الطالب أولاً ثم الكوبون — نفس ترتيب الحساب على الخادم، فيقرأ العميل
    // الملخّص كما حُسب لا بترتيب مقلوب.
    const lines = discountLines(
      quote({
        studentDiscount: 80,
        afterStudent: 320,
        couponDiscount: 32,
        total: 288,
      }),
    )
    expect(lines.map((l) => l.key)).toEqual(['student', 'coupon'])
    expect(lines.map((l) => l.amount)).toEqual([80, 32])
  })
})

describe('isFullyCovered', () => {
  it('إجمالي صفر يعني تغطية كاملة بلا مرور على البوابة', () => {
    expect(isFullyCovered(quote({ total: 0 }))).toBe(true)
  })

  it('إجمالي موجب ليس تغطية كاملة', () => {
    expect(isFullyCovered(quote({ total: 0.5 }))).toBe(false)
  })

  it('تسعيرة غائبة ليست تغطية كاملة — الغياب لا يعني مجانية', () => {
    expect(isFullyCovered(null)).toBe(false)
  })
})

describe('pendingAmount', () => {
  it('سعر سالب يُعرض صفراً', () => {
    expect(pendingAmount(-5)).toBe(0)
  })

  it('يُرجع سعر الكتالوج كاملاً بلا خصم مُخمَّن', () => {
    expect(pendingAmount(400)).toBe(400)
  })
})

describe('حارس: السلّة لا تحسب المبلغ محلياً', () => {
  // العيب الذي يمنعه هذا الاختبار لا يظهر سلوكياً: العميل يُحاسَب أقلّ مما
  // رأى فلا يشتكي أحد، ويبقى الملخّص كاذباً إلى الأبد.
  const cart = readFileSync(join(__dirname, '..', 'pages', 'publicScreens.tsx'), 'utf8')

  it('لا طرح للخصم من السعر في ملف السلّة', () => {
    expect(/currentPrice\s*-\s*discount/.test(cart)).toBe(false)
    expect(cart).not.toContain('const amountDue = Math.max(0, currentPrice')
  })

  it('السلّة تطلب التسعيرة من الخادم', () => {
    expect(cart).toContain("'/payments/quote'")
  })

  it('الإجمالي المعروض يأتي من التسعيرة', () => {
    expect(cart).toContain('quote?.total')
  })
})

describe('المستحقّ الآن — مصدر واحد لخطّ الشراء', () => {
  const quote = (total: number, listPrice = 330) => ({
    listPrice, studentDiscountPct: 20, studentDiscount: listPrice - total, afterStudent: total, couponDiscount: 0, total,
  })

  it('تسعيرة الخادم تغلب سعر الكتالوج (خصم الطالب بلا كوبون)', () => {
    expect(amountDueNow(quote(264), 330)).toBe(264)
    expect(struckListPrice(quote(264))).toBe(330)
  })

  it('قبل وصول التسعيرة: سعر الكتالوج كاملاً، ولا شطب', () => {
    expect(amountDueNow(null, 330)).toBe(330)
    expect(struckListPrice(null)).toBeNull()
  })

  it('بلا خصم: لا شطب لسعرٍ يساوي المستحقّ', () => {
    expect(struckListPrice(quote(330))).toBeNull()
  })
})

describe('ردّ تسعيرة غير صالح لا يعطّل خطّ الشراء', () => {
  it.each([[[]], [{}], [{ total: '264', listPrice: 330 }], [{ total: Number.NaN, listPrice: 330 }], [{ total: 400, listPrice: 330 }]])(
    '%j ⇒ سعر الكتالوج',
    (bad) => {
      expect(isCheckoutQuote(bad)).toBe(false)
      expect(amountDueNow(bad as never, 330)).toBe(330)
      expect(struckListPrice(bad as never)).toBeNull()
    },
  )
})
