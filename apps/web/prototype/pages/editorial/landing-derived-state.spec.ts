import * as React from 'react'
import {
  Children,
  createElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { EditorialDerivedState } from './EditorialDerivedState'

;(globalThis as typeof globalThis & { React: typeof React }).React = React

describe('derived landing section state gate', () => {
  it('shows track loading without contradictory preparation copy', () => {
    const markup = renderToStaticMarkup(
      createElement(
        EditorialDerivedState,
        {
          status: 'loading',
          subject: 'tracks',
          hasContent: false,
          emptyCopy: 'نجهّز تصنيفات المسارات',
          onRetry: () => undefined,
        },
        createElement('ol', null, 'مسار منشور'),
      ),
    )

    expect(markup).toContain('جارٍ تحميل المسارات')
    expect(markup).not.toContain('نجهّز تصنيفات المسارات')
    expect(markup).not.toContain('مسار منشور')
  })

  it('shows mentor backend errors with retry instead of empty copy', () => {
    const markup = renderToStaticMarkup(
      createElement(
        EditorialDerivedState,
        {
          status: 'error',
          subject: 'mentors',
          error: 'تعذّر جلب المرشدين',
          hasContent: false,
          emptyCopy: 'لا توجد ملفات مرشدين منشورة',
          onRetry: () => undefined,
        },
        createElement('div', null, 'مرشد منشور'),
      ),
    )

    expect(markup).toContain('تعذّر جلب المرشدين')
    expect(markup).toContain('إعادة المحاولة')
    expect(markup).not.toContain('لا توجد ملفات مرشدين منشورة')
    expect(markup).not.toContain('مرشد منشور')
  })

  it('passes the retry callback through the error gate', () => {
    let retried = false
    const tree = EditorialDerivedState({
      status: 'error',
      subject: 'tracks',
      error: 'تعذّر جلب المسارات',
      hasContent: false,
      emptyCopy: 'لا توجد مسارات',
      onRetry: () => {
        retried = true
      },
      children: createElement('ol'),
    }) as ReactElement<{ children: ReactNode }>
    const button = Children.toArray(tree.props.children).find(
      (child) => isValidElement(child) && child.type === 'button',
    ) as ReactElement<{ onClick: () => void }> | undefined

    expect(button).toBeDefined()
    button?.props.onClick()
    expect(retried).toBe(true)
  })

  it('renders derived content only after a successful response', () => {
    const markup = renderToStaticMarkup(
      createElement(
        EditorialDerivedState,
        {
          status: 'success',
          subject: 'tracks',
          hasContent: true,
          emptyCopy: 'لا توجد مسارات',
          onRetry: () => undefined,
        },
        createElement('ol', null, 'مسار منشور'),
      ),
    )

    expect(markup).toContain('مسار منشور')
    expect(markup).not.toContain('لا توجد مسارات')
  })
})
