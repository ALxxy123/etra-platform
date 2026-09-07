import { describe, expect, it } from 'vitest'
import { verificationCountdown } from './verificationCountdown'
describe('verification countdown', () => {
  const now = Date.parse('2026-09-07T12:00:00Z')
  it('shows days, hours and minutes', () => {
    expect(verificationCountdown('2026-09-08T14:03:00Z', now)).toBe(
      'متبقي 1 يوم و2 ساعة و3 دقيقة',
    )
  })
  it('expires at the exact boundary and afterwards', () => {
    for (const offset of [0, 1, 86400000]) {
      expect(verificationCountdown('2026-09-07T12:00:00Z', now + offset)).toBe(
        'انتهى التفعيل — الخصم غير متاح',
      )
    }
  })
  it('does not invent eligibility for missing or invalid dates', () => {
    expect(verificationCountdown(null, now)).toBe('غير متاح')
    expect(verificationCountdown('invalid', now)).toBe('غير متاح')
  })
})
