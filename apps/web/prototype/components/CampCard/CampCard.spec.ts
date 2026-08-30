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
