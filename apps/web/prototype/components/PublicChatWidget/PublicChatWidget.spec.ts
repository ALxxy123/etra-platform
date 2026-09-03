import { readFileSync } from 'node:fs'
import * as React from 'react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { CONTACT, WHATSAPP_URL } from '@etra/constants'
import { PublicChatWidget } from './PublicChatWidget'

;(globalThis as typeof globalThis & { React: typeof React }).React = React

/**
 * اللوحة مغلقة في التصيير الأول، فالمتاح هنا هو الزرّ العائم وحده. أما محتوى
 * اللوحة فيُتحقَّق منه من مصدره: النصوص ثوابت في الملف نفسه.
 */
it('يصيّر الزرّ العائم بتسمية عربية ولا يفتح اللوحة تلقائياً', () => {
  const html = renderToStaticMarkup(createElement(PublicChatWidget))

  expect(html).toContain('aria-label="فتح نافذة الدعم"')
  expect(html).toContain('aria-expanded="false"')
  expect(html).not.toContain('role="dialog"')
})

const source = (): string => readFileSync(new URL('./PublicChatWidget.tsx', import.meta.url), 'utf8')

it('لا يترك نصّاً إنجليزياً في واجهة اللوحة', () => {
  const src = source()

  expect(src).not.toContain('How can we help')
  expect(src).not.toContain('>Home<')
  expect(src).not.toContain('>Messages<')
  expect(src).toContain('كيف نقدر نساعدك؟')
  expect(src).toContain('الرئيسية')
  expect(src).toContain('تواصل معنا')
})

/**
 * `‹` و`›` من محارف Bidi_Mirrored: يقلبها المتصفّح داخل `direction: rtl`
 * فيشير السهم عكس وجهة الرابط. البديل رسمٌ لا محرف.
 */
it('لا يستعمل محارف أسهم منعكسة ثنائياً داخل اللوحة', () => {
  const src = source()

  expect(src).not.toContain('‹')
  expect(src).not.toContain('›')
})

it('يبني قنوات التواصل من مصدر واحد لا من نصوص مكرّرة', () => {
  const src = source()

  expect(src).toContain('WHATSAPP_URL')
  expect(src).toContain('CONTACT.email')
  expect(WHATSAPP_URL).toBe(`https://wa.me/${CONTACT.phoneE164}`)
})

it('يفتح واتساب في تبويب جديد بحماية opener', () => {
  const src = source()
  const externals = src.match(/target="_blank"/g) ?? []
  const guarded = src.match(/rel="noopener noreferrer"/g) ?? []

  expect(externals.length).toBeGreaterThan(0)
  expect(guarded.length).toBe(externals.length)
})
