import { describe, expect, it } from 'vitest'
import { enrollmentContentAvailable, grantWindowLabel } from './guidanceAccessView'

const now = Date.parse('2026-10-29T09:00:00Z')
const hour = 3_600_000
const enrollment = { status: 'ACTIVE' as const, startsAt: new Date(now - hour).toISOString(), endsAt: new Date(now + hour).toISOString(), accessOrigin: 'PURCHASE' }

describe('Guidance access visibility', () => {
  it('hides content for paused and cancelled enrollments while keeping their data intact', () => {
    expect(enrollmentContentAvailable({ ...enrollment, status: 'PAUSED' }, now)).toBe(false)
    expect(enrollmentContentAvailable({ ...enrollment, status: 'CANCELLED' }, now)).toBe(false)
    expect(enrollmentContentAvailable(enrollment, now)).toBe(true)
  })
  it('permits paid content during the grace window and closes it exactly at72hours', () => {
    const expired = { ...enrollment, status: 'EXPIRED' as const, endsAt: new Date(now - 72 * hour).toISOString() }
    expect(enrollmentContentAvailable(expired, now - 1)).toBe(true)
    expect(enrollmentContentAvailable(expired, now)).toBe(false)
  })
  it('gives administrative grants neither early access nor a paid grace window', () => {
    const trial = { ...enrollment, accessOrigin: 'INTERNAL_GRANT' }
    expect(enrollmentContentAvailable(trial, now)).toBe(true)
    expect(enrollmentContentAvailable({ ...trial, startsAt: new Date(now + 1).toISOString() }, now)).toBe(false)
    expect(enrollmentContentAvailable({ ...trial, endsAt: new Date(now).toISOString() }, now)).toBe(false)
  })
  it('distinguishes scheduled, current, expired and revoked grants independently of the saved ACTIVE flag', () => {
    expect(grantWindowLabel(enrollment, now)).toBe('وصول قائم')
    expect(grantWindowLabel({ ...enrollment, startsAt: new Date(now + 1).toISOString() }, now)).toBe('مجدول — لم يبدأ بعد')
    expect(grantWindowLabel({ ...enrollment, endsAt: new Date(now).toISOString() }, now)).toBe('انتهت مدة الوصول')
    expect(grantWindowLabel({ ...enrollment, status: 'REVOKED' }, now)).toBe('مسحوب')
  })
})
