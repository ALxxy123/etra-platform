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
      screen.indexOf('id="bootcamp-features-title"'),
      screen.indexOf('bootcamp-partners-title'),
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

  it('نوع التسليم في الترويسة يفرّق المسجّل بأيقونته لا باللون وحده', () => {
    const meta = screen.slice(
      screen.indexOf('<ul className="bp-hero__meta">'),
      screen.indexOf('</ul>', screen.indexOf('<ul className="bp-hero__meta">')),
    )
    expect(meta).toContain('<CirclePlay')
    expect(meta).toContain('<Radio')
    expect(screen).toContain('معسكر مسجّل — يبدأ فور التسجيل')
    expect(screen).toContain('معسكر مباشر — جلسات بمواعيد')
  })
})

/**
 * المواعيد: تُعرض إن وُجدت، وتُخفى إن لم تُضبط — بلا نصّ انتظار بديل.
 *
 * كان صفّا «المواعيد» و«المدة» يُصيَّران دائماً، فيقرأ زائر معسكرٍ مسجّل
 * «التواريخ قريباً» و«المدة تُعلن قريباً» — وهو معسكر لا مواعيد له أصلاً.
 */
describe('مواعيد المعسكر في صفحة التفاصيل', () => {
  it('صفّا المواعيد والمدة مشروطان لا دائمان', () => {
    expect(screen).toContain('{dateRange ? (')
    expect(screen).toContain('{cohortDuration ? (')
    expect(screen).toContain('<dt>المواعيد</dt>')
    expect(screen).toContain('<dt>المدة</dt>')
  })

  it('لا نصوص انتظار بديلة عن التواريخ', () => {
    // التعليقات تُنزع أولاً: هي تشرح لماذا حُذفت هذه النصوص، فلا تُحسب عودةً لها.
    const code = screen.replace(/\/\*[\s\S]*?\*\//g, '')
    expect(code).not.toContain('التواريخ قريباً')
    expect(code).not.toContain('المدة تُعلن قريباً')
    expect(code).not.toContain('الموعد يُعلن قريباً')
  })

  it('الموعد يُعرض في بطاقة الشراء لا في الحقائق وحدها', () => {
    const aside = screen.slice(
      screen.indexOf('<aside className="bootcamp-detail__side bp-card">'),
      screen.indexOf('className="bootcamp-detail__price"'),
    )
    expect(aside).toContain('bootcamp-detail__dates')
    expect(aside).toContain('{dateRange ? (')
  })
})
