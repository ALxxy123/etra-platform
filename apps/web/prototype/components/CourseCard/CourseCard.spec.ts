import * as React from 'react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { CourseCard } from './CourseCard'

;(globalThis as typeof globalThis & { React: typeof React }).React = React

const base = {
  id: 'course-a',
  title: 'هندسة المنتجات الرقمية',
  summary: 'من الفكرة إلى قرار منتج واضح وقابل للقياس.',
  priceSar: 249,
  cta: 'التفاصيل',
  onDetailsClick: vi.fn(),
  isExpanded: false,
  isPinned: false,
}

describe('CourseCard catalogue states', () => {
  it('يعرض شارة جديد النصية وتفاصيل المنتج', () => {
    const html = renderToStaticMarkup(
      createElement(CourseCard, { ...base, isNew: true }),
    )

    expect(html).toContain('جديد')
    expect(html).toContain('id="course-card-course-a-details"')
  })

  it('يعلن الحالة المثبتة ويحافظ على زر التفاصيل مستقلاً', () => {
    const html = renderToStaticMarkup(
      createElement(CourseCard, {
        ...base,
        isExpanded: true,
        isPinned: true,
      }),
    )

    expect(html).toContain('etra-course-card--expanded')
    expect(html).toContain('etra-course-card--pinned')
    expect(html.match(/<article/g)).toHaveLength(1)
    expect(html).toContain('التفاصيل')
  })
})
