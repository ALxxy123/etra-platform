import * as React from 'react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { useInteractiveCatalogue } from './useInteractiveCatalogue'

;(globalThis as typeof globalThis & { React: typeof React }).React = React

function Probe() {
  const catalogue = useInteractiveCatalogue(['a'])
  const card = catalogue.cardProps('a')

  return createElement('output', {
    'data-expanded': String(card.isExpanded),
    'data-pinned': String(card.isPinned),
  })
}

it('يبدأ الكتالوج بلا بطاقة معاينة أو مثبتة', () => {
  const html = renderToStaticMarkup(createElement(Probe))

  expect(html).toContain('data-expanded="false"')
  expect(html).toContain('data-pinned="false"')
})
