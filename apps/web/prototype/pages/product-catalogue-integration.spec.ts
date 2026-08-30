import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (name: string) =>
  readFileSync(resolve(import.meta.dirname, name), 'utf8')

describe('public catalogue page wiring', () => {
  it('يحسب جديد في المتجر من المصدر قبل القائمة المصفاة', () => {
    const source = read('storePublicPages.tsx')

    expect(source).toContain('newestPublishedId(sourceCourses)')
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
})
