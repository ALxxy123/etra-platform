import * as React from 'react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TESTIMONIALS, type Testimonial } from '../../lib/testimonials'
import {
  Testimonials,
  TestimonialsSummary,
  testimonialsAverage,
  testimonialsCountLabel,
} from './Testimonials'

;(globalThis as typeof globalThis & { React: typeof React }).React = React

const item = (id: string, rating: Testimonial['rating'], quote = 'تجربة قصيرة'): Testimonial => ({
  id,
  name: 'اسم',
  programme: 'برنامج',
  quote,
  rating,
})

describe('testimonials summary', () => {
  it('averages only the published testimonials, rounded to one decimal', () => {
    expect(testimonialsAverage([item('a', 5), item('b', 4), item('c', 4.5)])).toBe(4.5)
    expect(testimonialsAverage([])).toBeNull()
  })

  it('counts with the correct Arabic form', () => {
    expect(testimonialsCountLabel(1)).toBe('تجربة واحدة')
    expect(testimonialsCountLabel(2)).toBe('تجربتان')
    expect(testimonialsCountLabel(10)).toBe('١٠ تجارب')
    expect(testimonialsCountLabel(11)).toBe('١١ تجربة')
  })

  it('renders nothing when there are no testimonials', () => {
    expect(renderToStaticMarkup(createElement(TestimonialsSummary, { items: [] }))).toBe('')
  })

  it('reflects the real published list', () => {
    const markup = renderToStaticMarkup(createElement(TestimonialsSummary))
    expect(markup).toContain(testimonialsCountLabel(TESTIMONIALS.length))
  })
})

describe('testimonial cards', () => {
  it('folds long quotes behind a button in the readable copy only', () => {
    const long = 'ت'.repeat(260)
    const markup = renderToStaticMarkup(
      createElement(Testimonials, { items: [item('long', 5, long), item('short', 5)] }),
    )
    // النصّ كاملاً في الصفحة — الطيّ بصريّ.
    expect(markup).toContain(long)
    // زرّ واحد: في النسخة المقروءة لا في المكرّرة المخفية.
    expect(markup.match(/اقرأ التجربة كاملة/g)).toHaveLength(1)
  })
})
