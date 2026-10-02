import * as React from 'react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { GuidanceAvailabilityState } from '../../lib/guidanceAvailability'

;(globalThis as typeof globalThis & { React: typeof React }).React = React

let state: GuidanceAvailabilityState = 'off'
vi.mock('../../lib/guidanceAvailability', () => ({ useGuidanceAvailabilityState: () => state }))
const { GuidanceGate } = await import('./GuidanceGate')

function render(at: string): string {
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: [at] },
      createElement(
        Routes,
        null,
        createElement(
          Route,
          { element: createElement(GuidanceGate) },
          createElement(Route, { path: '/guidance/plans', element: createElement('p', null, 'باقات إرشاد إترا') }),
        ),
      ),
    ),
  )
}

describe('GuidanceGate', () => {
  it('مطفأ ⇒ صفحة 404 العادية بلا أي أثر للميزة', () => {
    state = 'off'
    const html = render('/guidance/plans')
    expect(html).toContain('الصفحة غير موجودة')
    expect(html).not.toContain('إرشاد')
  })

  it('قبل وصول الرد ⇒ لا شيء (لا وميض للصفحة ولا لـ404)', () => {
    state = 'checking'
    expect(render('/guidance/plans')).toBe('')
  })

  it('مفعّل ⇒ الصفحة نفسها', () => {
    state = 'on'
    expect(render('/guidance/plans')).toContain('باقات إرشاد إترا')
  })
})
