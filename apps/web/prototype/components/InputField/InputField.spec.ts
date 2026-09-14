import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { InputField, SelectField, TextAreaField } from './InputField'

;(globalThis as typeof globalThis & { React: typeof React }).React = React

describe('accessible form messages', () => {
  it.each([InputField, SelectField, TextAreaField])('links a generated label and error to its control', (Field) => {
    const html = renderToStaticMarkup(React.createElement(Field as React.ComponentType<any>, { label: 'بريدك', error: 'تحقق من القيمة' }))
    const id = /id="([^"]+)"/.exec(html)?.[1]
    expect(id).toBeTruthy()
    expect(html).toContain(`for="${id}"`)
    expect(html).toContain(`aria-describedby="${id}-message"`)
    expect(html).toContain('aria-invalid="true"')
    expect(html).toContain('role="alert"')
  })
  it('preserves additional descriptions alongside the field hint', () => {
    const html = renderToStaticMarkup(React.createElement(InputField, { id: 'email', label: 'البريد', hint: 'بريدك الشخصي', 'aria-describedby': 'privacy-note' }))
    expect(html).toContain('aria-describedby="privacy-note email-message"')
    expect(html).not.toContain('aria-invalid="true"')
  })
})
