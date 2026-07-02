import { describe, expect, it } from 'vitest'
import { registerSchema, loginSchema } from '../auth.schema'
import { createCourseSchema } from '../course.schema'

describe('registerSchema', () => {
  it('يقبل تسجيلاً صحيحاً ويطبّق الدور الافتراضي STUDENT', () => {
    const parsed = registerSchema.parse({
      fullName: 'أحمد علي',
      email: 'ahmed@example.com',
      password: 'Passw0rd',
    })
    expect(parsed.role).toBe('STUDENT')
  })

  it('يرفض كلمة مرور ضعيفة (بلا رقم/حرف كبير)', () => {
    const result = registerSchema.safeParse({
      fullName: 'أحمد علي',
      email: 'ahmed@example.com',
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
      email: 'ahmed@example.com',
      password: 'Passw0rd',
      phone: '0123',
    })
    expect(result.success).toBe(false)
  })
})

describe('loginSchema', () => {
  it('يتطلّب بريداً وكلمة مرور', () => {
    expect(loginSchema.safeParse({ email: 'a@b.com', password: 'x' }).success).toBe(true)
    expect(loginSchema.safeParse({ email: 'a@b.com', password: '' }).success).toBe(false)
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
    expect(createCourseSchema.safeParse({ title: 'دورة', slug: 'ok', price: -5 }).success).toBe(false)
  })
})
