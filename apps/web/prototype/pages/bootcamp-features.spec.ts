import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * عقد قسم «مميزات المعسكر» وشارة نوع التسليم في الصفحة العامة.
 *
 * المميزات ما يكتبه الأدمن فيعرضه للزائر — والانكسار الصامت هنا يعني أن
 * الأدمن يكتب مميزات لا يراها أحد. تُفحص نصوص JSX الخام على نمط بقية
 * حراس الصفحات في هذا المجلّد.
 */

const screen = readFileSync(
  resolve(import.meta.dirname, 'bootcampScreens.tsx'),
  'utf8',
)

describe('قسم مميزات المعسكر', () => {
  it('لا يعرض القسم بلا مميزات — شبكة فراغ أسوأ من غياب القسم', () => {
    expect(screen).toContain('course.features?.length ? (')
  })

  it('كل ميزة تُعرض بنصّها لا بفهرسها', () => {
    const section = screen.slice(
      screen.indexOf('bootcamp-detail__features'),
      screen.indexOf('bootcamp-detail__grid'),
    )
    expect(section).toContain('course.features.map')
    expect(section).toContain('{feature}')
  })

  it('يحمل اسم المقدمة في aria-labelledby — قسم مُعلَن لا حاوية صامتة', () => {
    expect(screen).toContain('aria-labelledby="bootcamp-features-title"')
  })

  it('النوع في بطاقة الحقائق مشتقّ من الخادم لا نصّ ثابت', () => {
    expect(screen).toContain('معسكر مسجّل — متاح فوراً')
    expect(screen).toContain('<dt>النوع</dt>')
  })

  it('شارة نوع التسليم في بطاقة الجانب تفرّق المسجّل بالميميّز', () => {
    expect(screen).toContain('bootcamp-detail__mode--recorded')
    expect(screen).toContain('معسكر مسجّل — يبدأ فور التسجيل')
    expect(screen).toContain('معسكر مباشر — جلسات بمواعيد')
  })
})
