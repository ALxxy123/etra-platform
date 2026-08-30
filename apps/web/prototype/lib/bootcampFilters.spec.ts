import { describe, expect, it } from 'vitest'
import {
  NO_FILTERS,
  availableLevels,
  filterBootcamps,
  hasActiveFilters,
  normalizeArabic,
} from './bootcampFilters'
import type { Bootcamp } from './bootcamps'

function bootcamp(
  course: Partial<Bootcamp['course']> = {},
  extra: Partial<Bootcamp> = {},
): Bootcamp {
  return {
    state: 'UPCOMING',
    enrollmentOpen: true,
    closedReason: null,
    seatsLeft: 8,
    seatsTaken: 12,
    refundable: true,
    mentor: null,
    discordUrl: null,
    ...extra,
    course: {
      id: 'c1',
      title: 'معسكر',
      slug: 'camp',
      shortDescription: null,
      description: null,
      thumbnailUrl: null,
      price: 590,
      compareAtPrice: null,
      isFree: false,
      level: 'BEGINNER',
      durationMinutes: 1200,
      startsAt: null,
      endsAt: null,
      seats: 20,
      ...course,
    },
  }
}

describe('normalizeArabic', () => {
  it('folds the spellings people actually type', () => {
    // هذه أشيع أخطاء الكتابة العربية، لا حالات نادرة.
    expect(normalizeArabic('أمن')).toBe(normalizeArabic('امن'))
    expect(normalizeArabic('تجربة')).toBe(normalizeArabic('تجربه'))
    expect(normalizeArabic('مُعَسْكَر')).toBe(normalizeArabic('معسكر'))
    expect(normalizeArabic('علي')).toBe(normalizeArabic('على'))
    expect(normalizeArabic('  ذكاء   اصطناعي ')).toBe('ذكاء اصطناعي')
  })
})

describe('filterBootcamps', () => {
  const rows = [
    bootcamp({ title: 'معسكر الأمن السيبراني', level: 'ADVANCED' }),
    bootcamp(
      { title: 'معسكر تجربة المستخدم', level: 'BEGINNER' },
      { enrollmentOpen: false },
    ),
    bootcamp({
      title: 'معسكر تحليل البيانات',
      level: 'INTERMEDIATE',
      shortDescription: 'لوحات ومؤشّرات',
    }),
  ]

  it('returns everything when no filter is set', () => {
    expect(filterBootcamps(rows, NO_FILTERS)).toHaveLength(3)
    expect(hasActiveFilters(NO_FILTERS)).toBe(false)
  })

  it('finds a hamza-less spelling of a hamza title', () => {
    const found = filterBootcamps(rows, { ...NO_FILTERS, query: 'امن' })

    expect(found).toHaveLength(1)
    expect(found[0]?.course.title).toBe('معسكر الأمن السيبراني')
  })

  it('searches the summary and the mentor, not the title alone', () => {
    expect(
      filterBootcamps(rows, { ...NO_FILTERS, query: 'مؤشرات' }),
    ).toHaveLength(1)

    const withMentor = [
      bootcamp(
        { title: 'معسكر' },
        { mentor: { id: 'm1', fullName: 'سارة الغامدي', avatarUrl: null } },
      ),
    ]
    expect(
      filterBootcamps(withMentor, { ...NO_FILTERS, query: 'الغامدي' }),
    ).toHaveLength(1)
  })

  it('combines level, openness, and query', () => {
    expect(
      filterBootcamps(rows, { ...NO_FILTERS, openOnly: true }),
    ).toHaveLength(2)
    expect(
      filterBootcamps(rows, { ...NO_FILTERS, level: 'ADVANCED' }),
    ).toHaveLength(1)
    expect(
      filterBootcamps(rows, {
        query: 'معسكر',
        level: 'BEGINNER',
        openOnly: true,
      }),
    ).toHaveLength(0)
  })
})

describe('availableLevels', () => {
  it('offers only levels that exist in the loaded data', () => {
    // خيار يعطي صفر نتيجة دائماً يُوهم أن هناك ما يُكتشف ثم يخذل من ضغطه.
    const levels = availableLevels([
      bootcamp({ level: 'BEGINNER' }),
      bootcamp({ level: 'BEGINNER' }),
      bootcamp({ level: 'ADVANCED' }),
    ])

    expect(levels).toEqual([
      { value: 'BEGINNER', label: 'مبتدئ', count: 2 },
      { value: 'ADVANCED', label: 'متقدم', count: 1 },
    ])
  })

  it('has nothing to offer for an empty catalogue', () => {
    expect(availableLevels([])).toEqual([])
  })
})
