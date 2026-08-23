import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const file = resolve(import.meta.dirname, 'LandingPage.tsx')

describe('approved ETRA homepage content', () => {
  it('introduces ETRA before rendering live bootcamps', () => {
    const source = readFileSync(file, 'utf8')
    const aboutIndex = source.indexOf('تعلّم التقنية بمسار واضح')
    const bootcampIndex = source.indexOf('المعسكرات القادمة')
    expect(aboutIndex).toBeGreaterThan(-1)
    expect(bootcampIndex).toBeGreaterThan(aboutIndex)
  })

  it('uses the real public bootcamp endpoint and no fake trust claims', () => {
    const source = readFileSync(file, 'utf8')
    expect(source).toContain("path: '/courses/bootcamps'")
    expect(source).toContain("path: '/courses?pageSize=24'")
    expect(source).not.toContain('آلاف المتعلّمين')
    expect(source).not.toContain('★★★★★')
    expect(source).not.toContain('avatarUrl')
  })

  it('keeps the approved full-page section order', () => {
    const source = readFileSync(file, 'utf8')
    const ordered = [
      'المؤشرات الحية',
      'المسارات الاحترافية',
      'كيف نتعلّم في إترا؟',
      'الدورات والمعسكرات',
      'مرشدين ممارسين',
      'إترا للشركات',
      'تجارب متعلمي إترا',
      'جاهز تبدأ رحلتك التقنية؟',
    ]
    let cursor = -1
    for (const label of ordered) {
      const next = source.indexOf(label)
      expect(next).toBeGreaterThan(cursor)
      cursor = next
    }
  })
})
