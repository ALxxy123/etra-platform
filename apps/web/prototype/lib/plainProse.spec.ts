import { describe, expect, it } from 'vitest'
import { parsePlainProse } from './plainProse'

describe('parsePlainProse', () => {
  it('reads the shape an admin actually types', () => {
    // هذا نصّ معسكر الذكاء الاصطناعي كما كتبه الأدمن فعلاً.
    const blocks = parsePlainProse(
      [
        'صُمم المعسكر ليمنحك معرفة تطبيقية.',
        '',
        'خلال المعسكر ستتعرّف على:',
        '- أساسيات الذكاء الاصطناعي وتعلّم الآلة.',
        '- تجهيز البيانات وتحليلها قبل بناء النماذج.',
        '• معالجة اللغة الطبيعية NLP.',
        '',
        'مناسب لـ: الطلاب وحديثي التخرج.',
      ].join('\n'),
    )

    expect(blocks).toEqual([
      { kind: 'paragraph', text: 'صُمم المعسكر ليمنحك معرفة تطبيقية.' },
      { kind: 'heading', text: 'خلال المعسكر ستتعرّف على' },
      {
        kind: 'list',
        items: [
          'أساسيات الذكاء الاصطناعي وتعلّم الآلة.',
          'تجهيز البيانات وتحليلها قبل بناء النماذج.',
          'معالجة اللغة الطبيعية NLP.',
        ],
      },
      { kind: 'paragraph', text: 'مناسب لـ: الطلاب وحديثي التخرج.' },
    ])
  })

  it('joins wrapped lines into one paragraph', () => {
    // سطر مكسور في المحرّر ليس فقرتين.
    expect(parsePlainProse('جملة طويلة\nتُكمل هنا.')).toEqual([
      { kind: 'paragraph', text: 'جملة طويلة تُكمل هنا.' },
    ])
  })

  it('does not promote a long sentence that happens to end in a colon', () => {
    // ترقية جملة عنواناً تكسر تسلسل العناوين للقارئ الآلي.
    const long = `${'كلمة '.repeat(30)}:`
    const blocks = parsePlainProse(long)

    expect(blocks[0]?.kind).toBe('paragraph')
  })

  it('separates a list from the paragraph above it without a blank line', () => {
    const blocks = parsePlainProse('تمهيد.\n- أولى\n- ثانية')

    expect(blocks.map((b) => b.kind)).toEqual(['paragraph', 'list'])
  })

  it('returns nothing for empty, blank, or missing text', () => {
    for (const value of [null, undefined, '', '   \n\n  ']) {
      expect(parsePlainProse(value)).toEqual([])
    }
  })
})

it('renders explicit Markdown headings without interpreting HTML', () => {
  expect(
    parsePlainProse('## محاور المعسكر\nنص الوصف\n\n<script>alert(1)</script>'),
  ).toEqual([
    { kind: 'heading', text: 'محاور المعسكر' },
    { kind: 'paragraph', text: 'نص الوصف' },
    { kind: 'paragraph', text: '<script>alert(1)</script>' },
  ])
})
