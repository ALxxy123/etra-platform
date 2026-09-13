import * as React from 'react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import type { Bootcamp } from '../../lib/bootcamps'
import { CampCard } from './CampCard'

;(globalThis as typeof globalThis & { React: typeof React }).React = React

const bootcamp: Bootcamp = {
  state: 'UPCOMING',
  enrollmentOpen: true,
  closedReason: null,
  seatsLeft: 20,
  seatsTaken: 0,
  refundable: true,
  mentor: null,
  discordUrl: null,
  course: {
    id: 'camp-a',
    title: 'معسكر الذكاء الاصطناعي',
    slug: 'ai-camp',
    shortDescription: 'من البيانات إلى نموذج يعمل.',
    description: null,
    thumbnailUrl: null,
    price: 300,
    compareAtPrice: 600,
    isFree: false,
    level: 'INTERMEDIATE',
    durationMinutes: 2400,
    startsAt: '2026-09-10T08:00:00.000Z',
    endsAt: '2026-10-10T08:00:00.000Z',
    seats: 40,
    createdAt: '2026-08-31T08:00:00.000Z',
  },
}

it('يعرض جديد وحالة التثبيت ويحافظ على رابط التفاصيل الحقيقي', () => {
  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(CampCard, {
        bootcamp,
        isNew: true,
        isExpanded: true,
        isPinned: true,
        onToggle: vi.fn(),
      }),
    ),
  )

  expect(html).toContain('camp-card--expanded')
  expect(html).toContain('camp-card--pinned')
  expect(html).toContain('جديد')
  expect(html).toContain('aria-expanded="true"')
  expect(html).toContain('/bootcamps/ai-camp')
  expect(html).toContain('اكتشف المعسكر')
  expect(html).toContain('تصغير البطاقة')
})

/*
 * الموعد بيان تفاصيلٍ لا بيان قائمة.
 *
 * كان السطر الأول يعرض «الموعد يُعلن قريباً · المدة تُعلن قريباً» لكل معسكر بلا
 * تاريخين — والمعسكر المسجّل لا مواعيد له أصلاً، فينتظر قارئه إعلاناً لن يأتي.
 * الاختبار يمنع عودة السطر، على معسكر مجدول وغير مجدول معاً.
 */
it('لا يعرض موعداً ولا مدّة على البطاقة — لا نصّاً ولا انتظاراً', () => {
  const render = (row: Bootcamp) =>
    renderToStaticMarkup(
      createElement(MemoryRouter, null, createElement(CampCard, { bootcamp: row })),
    )

  const scheduled = render(bootcamp)
  const unscheduled = render({
    ...bootcamp,
    course: { ...bootcamp.course, startsAt: null, endsAt: null },
  })

  for (const html of [scheduled, unscheduled]) {
    expect(html).not.toContain('camp-card__meta')
    expect(html).not.toContain('الموعد يُعلن قريباً')
    expect(html).not.toContain('المدة تُعلن قريباً')
    expect(html).not.toContain('أسابيع')
  }

  // وما يجب أن يبقى: العنوان والسعر ومدخل التفاصيل.
  expect(unscheduled).toContain('معسكر الذكاء الاصطناعي')
  expect(unscheduled).toContain('/bootcamps/ai-camp')
})

/*
 * الشراكة على البطاقة: شعار واسم الشريك الأول وصياغة نوعه، والسطر الكامل
 * لقارئ الشاشة. ومعسكر بلا شريك لا يحمل رقاقة فارغة.
 */
it('يعرض رقاقة الشراكة بالصياغة الصحيحة ويغيب بلا شركاء', () => {
  const render = (row: Bootcamp) =>
    renderToStaticMarkup(
      createElement(MemoryRouter, null, createElement(CampCard, { bootcamp: row })),
    )
  const partner = {
    id: 'p1',
    slug: 'uni-a',
    name: 'جامعة أ',
    logoUrl: null,
    websiteUrl: null,
    bio: null,
    hasPage: true,
  }

  const partnered = render({
    ...bootcamp,
    partners: [
      { ...partner, type: 'PARTNERSHIP' },
      { ...partner, id: 'p2', name: 'بنك ب', type: 'SPONSORSHIP' },
    ],
  })

  expect(partnered).toContain('partner-chip')
  expect(partnered).toContain('بالشراكة مع جامعة أ +1')
  expect(partnered).toContain('aria-label="بالشراكة مع جامعة أ · برعاية بنك ب"')
  expect(render(bootcamp)).not.toContain('partner-chip')
})
