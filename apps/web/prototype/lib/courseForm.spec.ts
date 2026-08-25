import { describe, expect, it } from 'vitest'
import {
  EMPTY_COURSE_FORM,
  coursePayload,
  courseToForm,
  validateCourseForm,
  type CourseFormValues,
} from './courseForm'

function form(patch: Partial<CourseFormValues> = {}): CourseFormValues {
  return { ...EMPTY_COURSE_FORM, title: 'مقدمة بايثون', slug: 'intro-python', ...patch }
}

describe('validateCourseForm', () => {
  it('يقبل نموذجاً مكتملاً', () => {
    expect(validateCourseForm(form({ price: '250' }))).toBeNull()
  })

  it('يرفض slug عربياً — القاعدة تشترط لاتينياً', () => {
    expect(validateCourseForm(form({ slug: 'مقدمة' }))).toMatch(/slug/)
  })

  it('يرفض سعر شطب أقلّ من السعر — العرض عندها كذب معروض', () => {
    const problem = validateCourseForm(form({ price: '300', compareAtPrice: '200' }))
    expect(problem).toMatch(/أعلى من السعر/)
  })

  it('يقبل سعر شطب أعلى من السعر', () => {
    expect(validateCourseForm(form({ price: '300', compareAtPrice: '650' }))).toBeNull()
  })

  it('يرفض سعر صفر بلا تعليم «مجانية» — يمنع نشر دورة بسعر خاطئ', () => {
    expect(validateCourseForm(form({ price: '0', isFree: false }))).toMatch(/مجانية/)
  })

  it('يقبل صفراً حين تُعلَّم مجانية صراحةً', () => {
    expect(validateCourseForm(form({ price: '0', isFree: true }))).toBeNull()
  })
})

describe('coursePayload', () => {
  it('يحوّل الساعات إلى دقائق', () => {
    expect(coursePayload(form({ durationHours: '8' })).durationMinutes).toBe(480)
  })

  it('المدة الفارغة تُرسَل صفراً = «غير محدّدة» لا قيمة مختلَقة', () => {
    expect(coursePayload(form({ durationHours: '' })).durationMinutes).toBe(0)
  })

  it('الغلاف الفارغ يُرسَل null ليمسح صورة قائمة', () => {
    expect(coursePayload(form({ thumbnailUrl: '' })).thumbnailUrl).toBeNull()
  })

  it('التصنيف الفارغ يُرسَل null لينزع الربط', () => {
    expect(coursePayload(form({ categoryId: '' })).categoryId).toBeNull()
  })

  it('يثبّت kind على COURSE — المعسكر له لوحته', () => {
    expect(coursePayload(form()).kind).toBe('COURSE')
  })
})

describe('courseToForm', () => {
  it('صفر دقيقة يعطي حقل مدة فارغاً لا «٠»', () => {
    expect(courseToForm({ id: '1', title: 'x', status: 'DRAFT', durationMinutes: 0 }).durationHours).toBe('')
  })

  it('يحوّل الدقائق إلى ساعات للعرض', () => {
    expect(
      courseToForm({ id: '1', title: 'x', status: 'DRAFT', durationMinutes: 480 }).durationHours,
    ).toBe('8')
  })

  it('يبقي سعر الشطب الغائب فارغاً لا صفراً', () => {
    expect(
      courseToForm({ id: '1', title: 'x', status: 'DRAFT', compareAtPrice: null }).compareAtPrice,
    ).toBe('')
  })
})
