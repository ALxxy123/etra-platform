import { describe, expect, it } from 'vitest'
import { greetingFor, journeyDoneCount, learningJourney } from './studentHomeModel'

describe('student learning journey', () => {
  it('marks the first unmet stage as current and later ones as upcoming', () => {
    const steps = learningJourney({
      enrolled: 1,
      started: true,
      submitted: 0,
      graded: 0,
      certificates: 0,
    })
    expect(steps.map((s) => s.state)).toEqual([
      'done',
      'done',
      'current',
      'upcoming',
      'upcoming',
    ])
    expect(journeyDoneCount(steps)).toBe(2)
  })

  it('starts a new student at enrolment and finishes with every stage done', () => {
    const fresh = learningJourney({
      enrolled: 0,
      started: false,
      submitted: 0,
      graded: 0,
      certificates: 0,
    })
    expect(fresh[0]?.state).toBe('current')
    const complete = learningJourney({
      enrolled: 2,
      started: true,
      submitted: 3,
      graded: 2,
      certificates: 1,
    })
    expect(complete.every((s) => s.state === 'done')).toBe(true)
  })

  it('never claims a stage the data does not prove', () => {
    const steps = learningJourney({
      enrolled: 1,
      started: false,
      submitted: 0,
      graded: 0,
      certificates: 1,
    })
    expect(steps.find((s) => s.key === 'certify')?.state).toBe('done')
    expect(steps.find((s) => s.key === 'learn')?.state).toBe('current')
  })

  it('greets by Riyadh time', () => {
    expect(greetingFor(new Date('2026-10-04T05:00:00Z'))).toBe('صباح الخير')
    expect(greetingFor(new Date('2026-10-04T15:00:00Z'))).toBe('مساء الخير')
  })
})
