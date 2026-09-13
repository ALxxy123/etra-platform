import { describe, expect, it } from 'vitest'
import type { Bootcamp } from './bootcamps'
import {
  bootcampDetailResourceView,
  bootcampPrimaryAction,
  formatCohortDuration,
  selectEditorialBootcamps,
} from './bootcampEditorial'

function row(id: string, overrides: Partial<Bootcamp> = {}): Bootcamp {
  return {
    state: 'UPCOMING',
    enrollmentOpen: true,
    closedReason: null,
    seatsLeft: 18,
    seatsTaken: 2,
    refundable: true,
    mentor: null,
    discordUrl: null,
    ...overrides,
    course: {
      id,
      title: `معسكر ${id}`,
      slug: id,
      shortDescription: null,
      description: null,
      thumbnailUrl: null,
      price: 330,
      compareAtPrice: null,
      isFree: false,
      level: 'BEGINNER',
      durationMinutes: 0,
      startsAt: '2026-09-07T15:00:00.000Z',
      endsAt: '2026-10-05T15:00:00.000Z',
      seats: 20,
    },
  }
}

describe('editorial bootcamp selection', () => {
  it('features the first open upcoming or running cohort', () => {
    const ended = row('ended', { state: 'ENDED' })
    const open = row('open')
    const third = row('third')
    expect(selectEditorialBootcamps([ended, open, third])).toEqual({
      featured: open,
      supporting: [ended, third],
    })
  })

  it('falls back to the first published cohort', () => {
    const first = row('first', { state: 'ENDED', enrollmentOpen: false })
    expect(selectEditorialBootcamps([first])).toEqual({
      featured: first,
      supporting: [],
    })
  })
})

describe('editorial bootcamp copy', () => {
  it('derives cohort weeks from server dates', () => {
    expect(formatCohortDuration(row('duration'))).toBe('٤ أسابيع')
  })

  it('shows a three-day cohort in days instead of rounding up to a week', () => {
    const bootcamp = row('three-days')
    bootcamp.course.startsAt = '2026-09-13T15:00:00Z'
    bootcamp.course.endsAt = '2026-09-15T18:00:00Z'
    expect(formatCohortDuration(bootcamp)).toBe('٣ أيام')
    bootcamp.course.startsAt = '2026-09-15T15:00:00Z'
    bootcamp.course.endsAt = '2026-09-17T15:00:00Z'
    expect(formatCohortDuration(bootcamp)).toBe('٣ أيام')
  })

  it('counts calendar days in Riyadh, including both endpoints', () => {
    const bootcamp = row('calendar-days')
    bootcamp.course.startsAt = '2026-09-14T22:00:00Z'
    bootcamp.course.endsAt = '2026-09-16T22:00:00Z'
    expect(formatCohortDuration(bootcamp)).toBe('٣ أيام')
    bootcamp.course.endsAt = '2026-09-15T19:00:00Z'
    expect(formatCohortDuration(bootcamp)).toBe('يوم واحد')
    bootcamp.course.endsAt = '2026-09-15T22:00:00Z'
    expect(formatCohortDuration(bootcamp)).toBe('يومان')
  })

  it('never fabricates duration without both dates', () => {
    const bootcamp = row('unscheduled')
    bootcamp.course.endsAt = null
    // `null` لا نصّ انتظار: المستدعي يُخفي الصفّ بدل أن يَعِد بإعلان.
    expect(formatCohortDuration(bootcamp)).toBeNull()
  })

  it('uses backend closure reason for the primary action', () => {
    expect(bootcampPrimaryAction(row('open'))).toBe('اكتشف المعسكر')
    expect(
      bootcampPrimaryAction(
        row('sold', {
          enrollmentOpen: false,
          closedReason: 'SOLD_OUT',
          seatsLeft: 0,
        }),
      ),
    ).toBe('اكتملت المقاعد')
  })
})

describe('bootcamp detail resource view', () => {
  it('renders backend 404 as not-found while other failures remain retryable errors', () => {
    expect(bootcampDetailResourceView('error', 404)).toBe('not-found')
    expect(bootcampDetailResourceView('error', 500)).toBe('error')
    expect(bootcampDetailResourceView('empty', null)).toBe('not-found')
    expect(bootcampDetailResourceView('unauthorized', 401)).toBe('error')
    expect(bootcampDetailResourceView('forbidden', 403)).toBe('error')
  })
})
