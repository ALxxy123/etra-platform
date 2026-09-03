import { describe, expect, it } from 'vitest'
import { bootcampPrimaryAction } from './bootcampEditorial'
import { bootcampBadge, discountPercent, formatBootcampRange, type Bootcamp } from './bootcamps'

function bootcamp(overrides: Partial<Bootcamp> = {}, course: Partial<Bootcamp['course']> = {}): Bootcamp {
  return {
    state: 'UPCOMING',
    enrollmentOpen: true,
    closedReason: null,
    seatsLeft: 20,
    seatsTaken: 20,
    refundable: true,
    mentor: null,
    discordUrl: null,
    ...overrides,
    course: {
      id: 'c1',
      title: 'معسكر الذكاء الاصطناعي',
      slug: 'ai-bootcamp',
      shortDescription: null,
      description: null,
      thumbnailUrl: null,
      price: 330,
      compareAtPrice: 650,
      isFree: false,
      level: 'INTERMEDIATE',
      durationMinutes: 2160,
      startsAt: '2026-12-08T17:00:00.000Z',
      endsAt: '2026-12-18T20:00:00.000Z',
      seats: 40,
      ...course,
    },
  }
}

describe('نسبة الخصم', () => {
  it('تُحسب من السعرين', () => {
    expect(discountPercent(bootcamp())).toBe(49)
  })

  it('لا شارة خصم بلا سعر شطب', () => {
    expect(discountPercent(bootcamp({}, { compareAtPrice: null }))).toBeNull()
  })

  it('لا شارة خصم حين لا يكون خصماً', () => {
    // الخادم يمنع هذا بقيد، والواجهة لا تعرضه ولو تسرّب
    expect(discountPercent(bootcamp({}, { compareAtPrice: 200 }))).toBeNull()
  })
})

describe('شارة البطاقة', () => {
  it('تقدّم الحالة على الخصم', () => {
    expect(bootcampBadge(bootcamp({ state: 'RUNNING' }))?.text).toBe('جارٍ الآن')
    expect(bootcampBadge(bootcamp({ state: 'ENDED' }))?.text).toBe('مسجَّل — تسجيلات')
  })

  it('تقدّم نفاد المقاعد على الخصم', () => {
    const soldOut = bootcamp({ closedReason: 'SOLD_OUT', seatsLeft: 0, enrollmentOpen: false })

    expect(bootcampBadge(soldOut)?.text).toBe('اكتملت المقاعد')
  })

  it('يعرض إقفال التسجيل قبل الخصم', () => {
    const closed = bootcamp({
      enrollmentOpen: false,
      closedReason: 'ENROLLMENT_CLOSED',
    })
    expect(bootcampBadge(closed)?.text).toBe('أُغلق التسجيل')
  })

  it('تذكر الندرة حين تكون حقيقية فقط', () => {
    expect(bootcampBadge(bootcamp({ seatsLeft: 3 }))?.text).toBe('باقي ٣ مقاعد')
    // ٢٠ مقعداً ليست ندرة — ادّعاؤها يُفقد الثقة
    expect(bootcampBadge(bootcamp({ seatsLeft: 20 }))?.text).toBe('خصم 49%')
  })

  it('لا شارة لمعسكر عادي بلا خصم ولا ندرة', () => {
    expect(bootcampBadge(bootcamp({ seatsLeft: null }, { compareAtPrice: null }))).toBeNull()
  })

  it('«قريباً» تسبق كل الشارات — قرار الأدمن يعلو على أي حساب', () => {
    expect(
      bootcampBadge(
        bootcamp({ closedReason: 'COMING_SOON', enrollmentOpen: false }),
      ),
    ).toEqual({ text: 'قريباً', tone: 'brand' })

    // حتى مع مقاعد اكتملت: «قريباً» لا «اكتملت المقاعد»
    expect(
      bootcampBadge(
        bootcamp({
          closedReason: 'COMING_SOON',
          seatsLeft: 0,
          enrollmentOpen: false,
        }),
      )?.text,
    ).toBe('قريباً')
  })

  it('المسجّل المتاح شارة مستقلّة لا تلتبس بانتهاء بثّ مباشر', () => {
    expect(
      bootcampBadge(bootcamp({ state: 'AVAILABLE' })),
    ).toEqual({ text: 'مسجّل — متاح الآن', tone: 'success' })
    // وانتهى بثّ مباشر يبقى بنصّه القديم
    expect(bootcampBadge(bootcamp({ state: 'ENDED' }))?.text).toBe(
      'مسجَّل — تسجيلات',
    )
  })

  it('بلا تاريخ بداية لا نصّ انتظار — `null` يُخفي الصفّ', () => {
    // المسجّل لا مواعيد له أصلاً…
    expect(
      formatBootcampRange(bootcamp({}, { startsAt: null, endsAt: null, deliveryMode: 'RECORDED' })),
    ).toBeNull()

    // …والمباشر غير المجدول لا يَعِد بإعلانٍ لا يملك موعده.
    expect(
      formatBootcampRange(bootcamp({}, { startsAt: null, endsAt: null })),
    ).toBeNull()
  })

  it('التاريخان المضبوطان يُعرضان مدىً', () => {
    const range = formatBootcampRange(
      bootcamp(
        {},
        { startsAt: '2026-09-10T08:00:00.000Z', endsAt: '2026-10-10T08:00:00.000Z' },
      ),
    )
    expect(range).toBeTruthy()
    expect(range).toContain('—')
  })
})

it('لا يعرض دعوة شراء لمعسكر مغلق', () => {
  expect(
    bootcampPrimaryAction(
      bootcamp({ enrollmentOpen: false, closedReason: 'ENROLLMENT_CLOSED' }),
    ),
  ).toBe('أُغلق التسجيل')
})

it('«قريباً» نصّ الدعوة لا رسالة إقفال', () => {
  expect(
    bootcampPrimaryAction(
      bootcamp({ enrollmentOpen: false, closedReason: 'COMING_SOON' }),
    ),
  ).toBe('قريباً')
})
