import { describe, expect, it } from 'vitest'
import {
  formatPostDate,
  postCover,
  postSummary,
  readingMinutes,
  type ApiBlogPost,
} from './blogData'

function post(overrides: Partial<ApiBlogPost> = {}): ApiBlogPost {
  return {
    id: 'post-1',
    title: 'مقال',
    slug: 'article',
    content: 'كلمة '.repeat(400).trim(),
    ...overrides,
  }
}

describe('readingMinutes', () => {
  it('derives the estimate from the text instead of trusting a stored field', () => {
    // حقل يكتبه الأدمن يتقادم حين يوسّع المقال ولا يحدّثه.
    expect(readingMinutes('كلمة '.repeat(400))).toBe(2)
    expect(readingMinutes('كلمة '.repeat(1000))).toBe(5)
  })

  it('never reports zero minutes', () => {
    // «٠ دقيقة قراءة» عبارة بلا معنى.
    for (const content of ['', '   ', 'كلمة']) {
      expect(readingMinutes(content)).toBeGreaterThanOrEqual(1)
    }
  })
})

describe('postCover', () => {
  it('prefers the uploaded cover, as bootcamp covers do', () => {
    const url = 'https://files.etra.sa/blog/cover.webp'
    expect(postCover(post({ coverImageUrl: url }))).toBe(url)
  })

  it('treats blank and whitespace as no cover at all', () => {
    for (const coverImageUrl of [null, undefined, '', '   ']) {
      expect(postCover(post({ coverImageUrl }))).toMatch(/^\/editorial\//)
    }
  })

  it('keeps the same fallback for the same post every render', () => {
    // العشوائية تُومض القائمة عند كل تصيير، والثبات يجعل المقال يُعرف بصورته.
    const a = postCover(post({ id: 'abc' }))
    const b = postCover(post({ id: 'abc' }))
    expect(a).toBe(b)
  })
})

describe('postSummary', () => {
  it('uses the excerpt when the author wrote one', () => {
    expect(postSummary(post({ excerpt: '  ملخّص المؤلّف  ' }))).toBe(
      'ملخّص المؤلّف',
    )
  })

  it('falls back to the opening of the body', () => {
    const summary = postSummary(
      post({ excerpt: null, content: 'أول جملة في المقال.' }),
    )
    expect(summary).toBe('أول جملة في المقال.')
  })

  it('never cuts a word in half', () => {
    const summary = postSummary(
      post({ excerpt: null, content: 'كلمة '.repeat(200) }),
      50,
    )

    expect(summary.endsWith('…')).toBe(true)
    // القطع عند مسافة: «الص…» تُقرأ خطأً مطبعياً لا اختصاراً.
    expect(summary.replace('…', '').trimEnd()).toMatch(/كلمة$/)
  })
})

describe('formatPostDate', () => {
  it('pins to Riyadh with Arabic-Indic digits like the rest of the platform', () => {
    const text = formatPostDate('2026-09-07T15:00:00.000Z')
    expect(text).toContain('٧')
    expect(text).toContain('سبتمبر')
  })

  it('returns nothing for a missing or unreadable date', () => {
    for (const value of [null, undefined, '', 'ليس تاريخاً']) {
      expect(formatPostDate(value)).toBe('')
    }
  })
})
