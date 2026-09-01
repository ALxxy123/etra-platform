import type { Bootcamp } from './bootcamps'
import type { ResourceState } from './backendResource'

type DetailResourceStatus = ResourceState<unknown>['status']
type DetailResourceView =
  'loading' | 'success' | 'empty' | 'error' | 'not-found'

export function bootcampDetailResourceView(
  status: DetailResourceStatus,
  errorStatus: number | null,
): DetailResourceView {
  if (status === 'empty' || (status === 'error' && errorStatus === 404)) {
    return 'not-found'
  }
  if (status === 'unauthorized' || status === 'forbidden') return 'error'
  return status
}

export function selectEditorialBootcamps(rows: Bootcamp[]): {
  featured: Bootcamp | null
  supporting: Bootcamp[]
} {
  const featured =
    rows.find(
      (row) =>
        row.enrollmentOpen &&
        (row.state === 'UPCOMING' || row.state === 'RUNNING'),
    ) ??
    rows[0] ??
    null

  return {
    featured,
    supporting: featured
      ? rows.filter((row) => row.course.id !== featured.course.id).slice(0, 2)
      : [],
  }
}

export function formatCohortDuration(bootcamp: Bootcamp): string {
  const { startsAt, endsAt } = bootcamp.course
  if (!startsAt || !endsAt) return 'المدة تُعلن قريباً'
  const start = new Date(startsAt).getTime()
  const end = new Date(endsAt).getTime()
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return 'المدة تُعلن قريباً'
  }
  const weeks = Math.max(
    1,
    Math.round((end - start) / (7 * 24 * 60 * 60 * 1000)),
  )
  return `${weeks.toLocaleString('ar-SA')} أسابيع`
}

export function bootcampPrimaryAction(bootcamp: Bootcamp): string {
  if (bootcamp.enrollmentOpen) return 'اكتشف المعسكر'
  if (bootcamp.closedReason === 'COMING_SOON') return 'قريباً'
  if (bootcamp.closedReason === 'SOLD_OUT') return 'اكتملت المقاعد'
  return 'أُغلق التسجيل'
}
