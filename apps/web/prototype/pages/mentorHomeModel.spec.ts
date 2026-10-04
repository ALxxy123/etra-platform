import { describe, expect, it } from 'vitest'
import {
  orderUpcomingSessions,
  sessionStatusLabel,
  startsIn,
} from './mentorHomeModel'

const NOW = new Date('2026-10-04T09:00:00Z')

describe('mentor home model', () => {
  it('puts the earliest scheduled session first and skips cancelled ones', () => {
    const sessions = [
      { id: 'c', title: 'لاحقة', status: 'SCHEDULED', startAt: '2026-10-06T09:00:00Z' },
      { id: 'x', title: 'ملغاة', status: 'CANCELLED', startAt: '2026-10-04T10:00:00Z' },
      { id: 'b', title: 'التالية', status: 'SCHEDULED', startAt: '2026-10-05T09:00:00Z' },
    ]
    const { next, rest } = orderUpcomingSessions(sessions)
    expect(next?.id).toBe('b')
    expect(rest.map((s) => s.id)).toEqual(['x', 'c'])
    expect(orderUpcomingSessions([]).next).toBeNull()
  })

  it('labels server statuses in Arabic and never leaks the raw code', () => {
    expect(sessionStatusLabel('SCHEDULED')).toBe('مجدولة')
    expect(sessionStatusLabel('NO_SHOW')).toBe('لم تُحضر')
    expect(sessionStatusLabel('SOMETHING_NEW')).toBe('غير محددة')
  })

  it('says how long until the next session', () => {
    expect(startsIn('2026-10-04T08:59:00Z', NOW)).toBe('بدأت الآن')
    expect(startsIn('2026-10-04T09:20:00Z', NOW)).toContain('٢٠')
    expect(startsIn('2026-10-04T12:00:00Z', NOW)).toContain('٣')
    expect(startsIn('2026-10-06T09:00:00Z', NOW)).toBe('بعد الغد')
  })
})
