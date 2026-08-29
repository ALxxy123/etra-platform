import { describe, expect, it } from 'vitest'
import { registerSchema, loginSchema } from '../auth.schema'
import { createCourseSchema } from '../course.schema'

const TEST_EMAIL = 'ahmed@etra.sa'
const TEST_LOGIN_EMAIL = 'test@etra.sa'

describe('registerSchema', () => {
  it('يقبل تسجيلاً صحيحاً ويطبّق الدور الافتراضي STUDENT', () => {
    const parsed = registerSchema.parse({
      fullName: 'أحمد علي',
      email: TEST_EMAIL,
      password: 'Passw0rd',
    })
    expect(parsed.role).toBe('STUDENT')
  })

  it('يرفض كلمة مرور ضعيفة (بلا رقم/حرف كبير)', () => {
    const result = registerSchema.safeParse({
      fullName: 'أحمد علي',
      email: TEST_EMAIL,
      password: 'weakpass',
    })
    expect(result.success).toBe(false)
  })

  it('يرفض بريداً غير صالح', () => {
    const result = registerSchema.safeParse({
      fullName: 'أحمد علي',
      email: 'not-an-email',
      password: 'Passw0rd',
    })
    expect(result.success).toBe(false)
  })

  it('يرفض رقم جوال غير سعودي', () => {
    const result = registerSchema.safeParse({
      fullName: 'أحمد علي',
      email: TEST_EMAIL,
      password: 'Passw0rd',
      phone: '0123',
    })
    expect(result.success).toBe(false)
  })
})

describe('loginSchema', () => {
  it('يتطلّب بريداً وكلمة مرور', () => {
    expect(loginSchema.safeParse({ email: TEST_LOGIN_EMAIL, password: 'x' }).success).toBe(true)
    expect(loginSchema.safeParse({ email: TEST_LOGIN_EMAIL, password: '' }).success).toBe(false)
  })
})

describe('createCourseSchema', () => {
  it('يقبل عنواناً وslug صحيحين مع قيم افتراضية', () => {
    const parsed = createCourseSchema.parse({ title: 'دورة React', slug: 'react-course' })
    expect(parsed.price).toBe(0)
    expect(parsed.isFree).toBe(false)
  })

  it('يرفض slug بأحرف كبيرة أو مسافات', () => {
    expect(createCourseSchema.safeParse({ title: 'دورة', slug: 'Bad Slug' }).success).toBe(false)
  })

  it('يرفض عنواناً أقصر من 3 أحرف', () => {
    expect(createCourseSchema.safeParse({ title: 'اب', slug: 'ok-slug' }).success).toBe(false)
  })

  it('يرفض سعراً سالباً', () => {
    // slug صالح عمداً: بـ`ok` كان الاختبار ينجح بسبب قِصَر الـslug لا بسبب السعر
    expect(createCourseSchema.safeParse({ title: 'دورة', slug: 'ok-slug', price: -5 }).success).toBe(
      false,
    )
  })

  it('يقبل thumbnailUrl فارغاً بـnull ليمسح غلافاً قائماً', () => {
    const base = { title: 'دورة', slug: 'ok-slug' }
    expect(createCourseSchema.safeParse({ ...base, thumbnailUrl: null }).success).toBe(true)
    // النصّ الفارغ ليس رابطاً — يبقى مرفوضاً
    expect(createCourseSchema.safeParse({ ...base, thumbnailUrl: '' }).success).toBe(false)
  })
})

describe('حقول المعسكر', () => {
  const base = { title: 'معسكر', slug: 'bootcamp', kind: 'BOOTCAMP' as const }

  it('تقبل null لمسح قيمة قائمة', () => {
    const parsed = createCourseSchema.parse({
      ...base,
      compareAtPrice: null,
      seats: null,
      startsAt: null,
      discordUrl: null,
    })
    expect(parsed.seats).toBeNull()
    expect(parsed.startsAt).toBeNull()
  })

  it('ترفض مقاعد صفراً أو كسراً — القيد نفسه في القاعدة', () => {
    expect(createCourseSchema.safeParse({ ...base, seats: 0 }).success).toBe(false)
    expect(createCourseSchema.safeParse({ ...base, seats: 2.5 }).success).toBe(false)
    expect(createCourseSchema.safeParse({ ...base, seats: 40 }).success).toBe(true)
  })

  it('تحوّل التاريخ النصّي إلى Date', () => {
    const parsed = createCourseSchema.parse({ ...base, startsAt: '2026-12-08T17:00:00.000Z' })
    expect(parsed.startsAt).toBeInstanceOf(Date)
  })
})
