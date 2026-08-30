import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as React from 'react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CampGridSkeleton } from '../components/CampCard/CampCardSkeleton'

// إعداد JSX في هذه الحزمة يتوقّع `React` عاماً عند التصيير على الخادم.
;(globalThis as typeof globalThis & { React: typeof React }).React = React

/**
 * عقد الوصولية لواجهة المعسكرات.
 *
 * تُفحص المواضع التي يسهل أن تنكسر بلا أن يلاحظها أحد بالعين: الحالة
 * المفعّلة التي تُميَّز باللون وحده، والزرّ المخفيّ بصرياً الذي يبقى في
 * ترتيب التنقّل، والعدّاد الذي يتغيّر بلا أن يُنطق.
 */

const screenFile = resolve(import.meta.dirname, 'bootcampScreens.tsx')
const cssFile = resolve(import.meta.dirname, 'bootcamps.css')

describe('bootcamp filter accessibility', () => {
  const source = readFileSync(screenFile, 'utf8')

  it('carries toggle state in aria-pressed, not colour alone', () => {
    // من لا يميّز الألوان لا يعرف أيّ رقاقة مفعّلة إن كان اللون هو الفرق كلّه.
    const pressed = source.match(/aria-pressed=/g) ?? []
    expect(pressed.length).toBeGreaterThanOrEqual(2)
  })

  it('labels the search field even though the label is not drawn', () => {
    expect(source).toContain('htmlFor="bootcamp-search"')
    expect(source).toContain('id="bootcamp-search"')
  })

  it('announces the live result count', () => {
    // تصفية بلا تأكيد منطوق تبدو معطَّلة لمن لا يرى الشبكة تتغيّر.
    expect(source).toContain('aria-live="polite"')
  })

  it('spells the seat and level counts out for screen readers', () => {
    // «مبتدئ ٣» وحدها غامضة منطوقة — ٣ ماذا؟
    expect(source).toContain('معسكرات')
    expect(source).toContain('visually-hidden')
  })
})

describe('mobile action bar', () => {
  it('is removed from the layout, not merely hidden', () => {
    const css = readFileSync(cssFile, 'utf8')
    const block = css.slice(css.indexOf('.bootcamp-detail__mobile-bar {'))

    /*
     * `visibility: hidden` أو `opacity: 0` يبقيان الزرّ في ترتيب التنقّل
     * بلوحة المفاتيح، فيصير زرّ «سجّل الآن» ثانياً غير مرئيّ يستقبل التركيز
     * على سطح المكتب. `display: none` وحده يزيله.
     */
    expect(block.slice(0, 120)).toContain('display: none')
    expect(css).not.toMatch(/\.bootcamp-detail__mobile-bar\s*{[^}]*visibility:/)
  })

  it('clears the iPhone home indicator and the content beneath it', () => {
    const css = readFileSync(cssFile, 'utf8')
    expect(css).toContain('env(safe-area-inset-bottom')
    // بلا حشو أسفل الصفحة يغطّي الشريط آخر سطر فلا يُقرأ أبداً.
    expect(css).toContain('padding-block-end: 104px')
  })
})

describe('loading skeleton', () => {
  it('announces the wait once and hides the grey boxes from the reader', () => {
    const markup = renderToStaticMarkup(createElement(CampGridSkeleton))

    expect(markup).toContain('aria-busy="true"')
    expect(markup).toContain('جارٍ تحميل المعسكرات')
    // الصناديق نفسها بلا معنى منطوقاً.
    expect(markup).toContain('aria-hidden="true"')
  })

  it('reserves as many boxes as the grid usually shows', () => {
    const markup = renderToStaticMarkup(createElement(CampGridSkeleton))
    expect(markup.match(/camp-card-skeleton"/g)).toHaveLength(3)
  })
})
