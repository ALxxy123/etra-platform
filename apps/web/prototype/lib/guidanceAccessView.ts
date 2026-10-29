import type { MyEnrollment } from './guidancePlans'

const GRACE_MS = 72 * 60 * 60 * 1000
type AccessDates = Pick<MyEnrollment, 'status' | 'startsAt' | 'endsAt' | 'accessOrigin'>

/** UI visibility mirrors current access; the API remains the authority on each request. */
export function enrollmentContentAvailable(enrollment: AccessDates, now = Date.now()): boolean {
  if (['PENDING_PAYMENT', 'PAUSED', 'CANCELLED'].includes(enrollment.status)) return false
  if (enrollment.accessOrigin === 'INTERNAL_GRANT') {
    return !!enrollment.startsAt && !!enrollment.endsAt
      && Date.parse(enrollment.startsAt) <= now && Date.parse(enrollment.endsAt) > now
  }
  return !enrollment.endsAt || Date.parse(enrollment.endsAt) + GRACE_MS > now
}

export function grantWindowLabel(grant: { status: string; startsAt: string; endsAt: string }, now = Date.now()): string {
  if (grant.status !== 'ACTIVE') return 'مسحوب'
  if (Date.parse(grant.startsAt) > now) return 'مجدول — لم يبدأ بعد'
  if (Date.parse(grant.endsAt) <= now) return 'انتهت مدة الوصول'
  return 'وصول قائم'
}
