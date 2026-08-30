import { describe, expect, it } from 'vitest'
import { mapCourse } from './backendData'

const base = {
  id: 'c1',
  title: 'مقدمة بايثون',
  slug: 'intro-python',
  isFree: false,
  level: 'BEGINNER',
}

/**
 * هذه الاختبارات تحرس قاعدة واحدة: **ما لا يعرفه الباكند لا تختلقه الواجهة.**
 * كل حالة هنا كانت عطلاً حقيقياً معروضاً على الزائر قبل الإصلاح.
 */
describe('mapCourse — لا يختلق ما لا يعرفه الباكند', () => {
  it('الدورة المدفوعة ليست معسكراً — التصنيف من kind لا من السعر', () => {
    const card = mapCourse({ ...base, price: 300 }, 0)
    expect(card.filterKey).toBe('course')
  })

  it('المعسكر وحده يُصنَّف معسكراً', () => {
    const card = mapCourse({ ...base, price: 300, kind: 'BOOTCAMP' }, 0)
    expect(card.filterKey).toBe('bootcamp')
  })

  it('الدورة المجانية دورة أيضاً لا «دورة مصغّرة»', () => {
    const card = mapCourse({ ...base, isFree: true, price: 0 }, 0)
    expect(card.filterKey).toBe('course')
  })

  it('بلا مدة لا تُختلق ساعة', () => {
    const card = mapCourse({ ...base, durationMinutes: 0 }, 0)
    expect(card.durationHours).toBeUndefined()
    expect(card.durationLabel).toBeUndefined()
  })

  it('المدة الحقيقية تُعرض كما هي', () => {
    const card = mapCourse({ ...base, durationMinutes: 480 }, 0)
    expect(card.durationHours).toBe(8)
  })

  it('بلا تصنيف لا يُعرض المستوى مكان المجال', () => {
    const card = mapCourse({ ...base }, 0)
    expect(card.domain).toBeUndefined()
  })

  it('التصنيف الحقيقي يصير المجال', () => {
    const card = mapCourse({ ...base, category: { name: 'برمجة' } }, 0)
    expect(card.domain).toBe('برمجة')
  })

  it('بلا وصف لا نصوص حشو', () => {
    const card = mapCourse({ ...base }, 0)
    expect(card.summary).toBeUndefined()
    expect(card.detailBullets).toEqual([])
  })

  it('لا حقول تقييم إطلاقاً — لا يوجد جدول مراجعات في المخطّط', () => {
    const card = mapCourse({ ...base }, 0) as Record<string, unknown>
    expect(card.rating).toBeUndefined()
    expect(card.reviews).toBeUndefined()
    expect(card.ratingValue).toBeUndefined()
  })

  it('يحافظ على تاريخ الإنشاء القادم من الباكند لاختيار شارة جديد', () => {
    const card = mapCourse(
      { ...base, createdAt: '2026-08-31T08:00:00.000Z' },
      0,
    )

    expect(card.createdAt).toBe('2026-08-31T08:00:00.000Z')
  })

  it('لا يختلق تاريخ إنشاء حين يغيب عن الاستجابة', () => {
    expect(mapCourse(base, 0).createdAt).toBeUndefined()
  })
})
