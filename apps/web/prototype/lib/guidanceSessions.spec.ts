import { describe, expect, it } from 'vitest'
import { blockedText, cancellationText, creditNote, freeCancellation, outcomeOpen } from './guidanceSessions'

const HOUR = 3_600_000
const now = Date.parse('2026-10-04T10:00:00Z')
const at = (hours: number) => new Date(now + hours * HOUR).toISOString()

describe('blockedText', () => {
  it('«بلا مرشد» لا يَعِد بموعد، والحجز ممكن ⇒ لا نص', () => {
    expect(blockedText('NO_MENTOR')).toContain('لا تبدأ مدة باقتك')
    expect(blockedText(null)).toBeNull()
  })
})

describe('creditNote', () => {
  it.each([
    ['COMPLETED', 'احتُسبت'],
    ['LATE_CANCELLED', 'احتُسبت'],
    ['STUDENT_NO_SHOW', 'احتُسبت'],
    ['CANCELLED', 'عاد رصيدها'],
    ['MENTOR_NO_SHOW', 'عاد رصيدها'],
    ['CANCELLED_BY_STAFF', 'عاد رصيدها'],
  ] as const)('%s ⇒ %s', (status, text) => {
    expect(creditNote(status)).toContain(text)
  })
})

describe('الإلغاء', () => {
  it('مجاني قبل المهلة، ومُحتسب بعدها', () => {
    expect(freeCancellation(at(30), 24, now)).toBe(true)
    expect(freeCancellation(at(5), 24, now)).toBe(false)
    expect(cancellationText(at(5), 24, now)).toContain('يُحتسب')
  })
})

describe('outcomeOpen', () => {
  it('الاكتمال بعد البدء، وغياب الطالب بعد المهلة', () => {
    expect(outcomeOpen('COMPLETED', at(-0.05), 10, now)).toBe(true)
    expect(outcomeOpen('STUDENT_NO_SHOW', at(-0.05), 10, now)).toBe(false)
    expect(outcomeOpen('STUDENT_NO_SHOW', at(-0.5), 10, now)).toBe(true)
  })
})
