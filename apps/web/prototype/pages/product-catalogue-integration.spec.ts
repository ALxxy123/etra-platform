import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (name: string) =>
  readFileSync(resolve(import.meta.dirname, name), 'utf8')

describe('public catalogue page wiring', () => {
  it('يحسب «جديد» في المتجر من صفحة الخادم ويربط حالة البطاقات', () => {
    const source = read('storePublicPages.tsx')

    // صار الترقيم خادمياً، فالمصدر هو ما وصل من الخادم لا لقطة الإقلاع.
    expect(source).toContain('newestPublishedId(displayedCourses)')
    expect(source).not.toContain('newestPublishedId(filtered)')
    expect(source).toContain('isNew={c.id === newestId}')
    expect(source).toContain('ref={catalogue.rootRef}')
  })

  it('يحسب جديد للمعسكرات قبل الفلاتر ويربط حالة البطاقات', () => {
    const source = read('bootcampScreens.tsx')

    expect(source).toMatch(/newestPublishedId\(\s*bootcamps\.data\.map/)
    expect(source).not.toContain('newestPublishedId(visible')
    expect(source).toContain('isNew={bootcamp.course.id === newestId}')
    expect(source).toContain('ref={catalogue.rootRef}')
  })

  it('يعرض المعسكرات في مسار أفقي قابل للسحب والتنقل بالأزرار', () => {
    const source = read('bootcampScreens.tsx')
    const styles = read('bootcamps.css')

    expect(source).toContain('aria-label="التنقل بين المعسكرات"')
    expect(source).toContain('aria-label="المعسكر السابق"')
    expect(source).toContain('aria-label="المعسكر التالي"')
    expect(source).toContain('className="camp-grid camp-grid--rail"')
    expect(source).toContain('catalogue.pinnedId ?? catalogue.previewId')
    expect(source).toContain('requestAnimationFrame')
    expect(styles).toMatch(/\.camp-grid--rail\s*\{[^}]*overflow-x:\s*auto/s)
    expect(styles).toMatch(
      /\.camp-grid--rail\s*>\s*\.camp-card\s*\{[^}]*flex:\s*0\s+0/s,
    )
    expect(styles).toMatch(/scroll-snap-type:\s*inline\s+proximity/)
  })
})
