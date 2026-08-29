import * as React from 'react'
import {
  Children,
  createElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { Bootcamp } from '../../lib/bootcamps'
import { BootcampProgramme } from './BootcampProgramme'
import { BootcampResourceState } from './BootcampResourceState'

;(globalThis as typeof globalThis & { React: typeof React }).React = React

function bootcamp(course: Partial<Bootcamp['course']> = {}): Bootcamp {
  return {
    state: 'UPCOMING',
    enrollmentOpen: true,
    closedReason: null,
    seatsLeft: 8,
    seatsTaken: 12,
    refundable: true,
    mentor: null,
    discordUrl: null,
    course: {
      id: 'bootcamp-1',
      title: 'معسكر تطوير الويب',
      slug: 'web-bootcamp',
      shortDescription: 'برنامج عملي',
      description: null,
      thumbnailUrl: null,
      price: 590,
      compareAtPrice: null,
      isFree: false,
      level: 'BEGINNER',
      durationMinutes: 1200,
      startsAt: '2026-09-07T15:00:00.000Z',
      endsAt: '2026-10-05T15:00:00.000Z',
      seats: 20,
      ...course,
    },
  }
}

function renderProgramme(row: Bootcamp) {
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(BootcampProgramme, { bootcamp: row, variant: 'featured' }),
    ),
  )
}

describe('editorial bootcamp programme', () => {
  it('renders the real paid price with the other public facts', () => {
    const markup = renderProgramme(bootcamp())

    expect(markup).toContain('السعر')
    expect(markup).toContain('٥٩٠')
    expect(markup).toContain('البداية')
    expect(markup).toContain('المدة')
    expect(markup).toContain('المقاعد المتاحة')
  })

  it('renders the free state instead of a numeric price', () => {
    const markup = renderProgramme(bootcamp({ isFree: true, price: 0 }))

    expect(markup).toContain('السعر')
    expect(markup).toContain('مجاني')
  })

  it('renders unavailable copy for empty, whitespace, and non-finite prices', () => {
    for (const price of ['', '   ', Number.POSITIVE_INFINITY]) {
      const markup = renderProgramme(bootcamp({ isFree: false, price }))

      expect(markup).toContain('السعر يُعلن قريباً')
      expect(markup).not.toContain('مجاني')
    }
  })

  it('ignores backend thumbnails and selects an approved deterministic still life', () => {
    const markup = renderProgramme(
      bootcamp({
        title: 'معسكر تحليل البيانات',
        thumbnailUrl: 'https://external-test.example.com/person.jpg',
      }),
    )

    expect(markup).toContain('/editorial/etra-data-fallback.webp')
    expect(markup).not.toContain('https://external-test.example.com/person.jpg')
    expect(markup).not.toContain('etra-workshop-fallback.webp')
  })
})

describe('editorial bootcamp resource state', () => {
  it('renders stable loading, honest empty, and backend error copy', () => {
    const loading = renderToStaticMarkup(
      createElement(BootcampResourceState, { status: 'loading' }),
    )
    const empty = renderToStaticMarkup(
      createElement(BootcampResourceState, { status: 'empty' }),
    )
    const error = renderToStaticMarkup(
      createElement(BootcampResourceState, {
        status: 'error',
        error: 'خطأ الخادم',
        onRetry: () => undefined,
      }),
    )

    expect(loading).toContain('جارٍ تحميل المعسكرات')
    expect(empty).toContain(
      'لا توجد معسكرات معلنة الآن — سنعرض الدفعة القادمة هنا فور نشرها.',
    )
    expect(error).toContain('خطأ الخادم')
    expect(error).toContain('إعادة المحاولة')
  })

  it('passes the real retry callback to the error button', () => {
    let retried = false
    const tree = BootcampResourceState({
      status: 'error',
      error: 'خطأ الخادم',
      onRetry: () => {
        retried = true
      },
    }) as ReactElement<{ children: ReactNode }>
    const button = Children.toArray(tree.props.children).find(
      (child) => isValidElement(child) && child.type === 'button',
    ) as ReactElement<{ onClick: () => void }> | undefined

    expect(button).toBeDefined()
    button?.props.onClick()
    expect(retried).toBe(true)
  })
})
