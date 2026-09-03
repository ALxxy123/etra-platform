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
import { CampCard } from '../../components/CampCard/CampCard'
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

function renderCard(row: Bootcamp) {
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(CampCard, { bootcamp: row }),
    ),
  )
}

describe('camp card', () => {
  it('renders the real paid price without a schedule line', () => {
    const markup = renderCard(bootcamp())

    expect(markup).toContain('٥٩٠')
    expect(markup).toContain('معسكر تطوير الويب')
    /*
     * لا موعد على البطاقة ولو كان مضبوطاً.
     *
     * السطر كان يُصيَّر دائماً، فمعسكرٌ بلا تاريخين — والمسجّل لا تاريخ له
     * أصلاً — يعرض «الموعد يُعلن قريباً» انتظاراً لا ينتهي. والقاعدة الأبسط
     * أن الموعد بيان تفاصيلٍ لا بيان قائمة: مكانه صفحة المعسكر.
     */
    expect(markup).not.toContain('٧ سبتمبر')
    expect(markup).not.toContain('camp-card__meta')
  })

  it('strikes the old price and names the riyals saved', () => {
    const discounted = renderCard(bootcamp({ compareAtPrice: 890 }))

    expect(discounted).toContain('٨٩٠')
    // الشطب من داخل `SaudiRiyalAmount`: `<s>` المحيط لا يرسم شيئاً لأن
    // المكوّن صندوق `inline-block` لا تنتقل إليه زخرفة النصّ.
    expect(discounted).toContain('saudi-riyal-amount--struck')
    expect(discounted).toContain('السعر قبل الخصم')
    // المبلغ الموفَّر لا النسبة: ٨٩٠ − ٥٩٠ = ٣٠٠.
    expect(discounted).toContain('وفّرت')
    expect(discounted).toContain('٣٠٠')
    expect(discounted).not.toContain('٪')

    // «قبل» أقل من الحالي ليس خصماً بل خطأ إدخال — لا يُعرض مشطوباً.
    const bogus = renderCard(bootcamp({ compareAtPrice: 300 }))
    expect(bogus).not.toContain('saudi-riyal-amount--struck')
    expect(bogus).not.toContain('وفّرت')
  })

  it('renders the free state instead of a numeric price', () => {
    const markup = renderCard(bootcamp({ isFree: true, price: 0 }))

    expect(markup).toContain('مجاناً')
  })

  it('renders unavailable copy for empty, whitespace, and non-finite prices', () => {
    for (const price of ['', '   ', Number.POSITIVE_INFINITY]) {
      const markup = renderCard(bootcamp({ isFree: false, price }))

      expect(markup).toContain('السعر يُعلن قريباً')
      expect(markup).not.toContain('مجاناً')
    }
  })

  it('shows the uploaded cover, not the curated fallback', () => {
    // العطل الذي عالجه هذا الفحص: كان الأدمن يرفع بوستر المعسكر فيُلغى بصمت
    // وتُعرض صورة مخزونة تُختار بمطابقة كلمات في العنوان.
    const markup = renderCard(
      bootcamp({
        title: 'معسكر تحليل البيانات',
        thumbnailUrl: 'https://files.etra.sa/product-images/2026-08-30/cover.webp',
      }),
    )

    expect(markup).toContain(
      'https://files.etra.sa/product-images/2026-08-30/cover.webp',
    )
    expect(markup).not.toContain('etra-data-fallback.webp')
  })

  it('falls back to curated art only when no cover was uploaded', () => {
    for (const thumbnailUrl of [null, '', '   ']) {
      const markup = renderCard(
        bootcamp({ title: 'معسكر تحليل البيانات', thumbnailUrl }),
      )
      expect(markup).toContain('/editorial/etra-data-fallback.webp')
    }
  })

  it('announces scarcity only when seats are genuinely few', () => {
    // ندرة مصطنعة تُفقد الثقة: ٨ مقاعد ليست ضغطاً.
    expect(renderCard(bootcamp())).not.toContain('باقي')
    expect(renderCard({ ...bootcamp(), seatsLeft: 3 })).toContain('باقي')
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
