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

/**
 * مدّة الدفعة بالأيام للمعسكرات القصيرة وبالأسابيع للأطول، أو `null` إن تعذّر حسابها.
 *
 * المدّة مشتقّة من التاريخين لا مخزَّنة، فغيابهما يعني أنها غير معروفة — و`null`
 * تترك للمستدعي إخفاء الصفّ. «المدة تُعلن قريباً» كانت تَعِد بإعلانٍ لا يأتي على
 * معسكر مسجّل لا مواعيد له.
 */
export function formatCohortDuration(bootcamp: Bootcamp): string | null {
  const { startsAt, endsAt } = bootcamp.course
  if (!startsAt || !endsAt) return null
  const start = new Date(startsAt).getTime()
  const end = new Date(endsAt).getTime()
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return null
  }
  const dayMs = 24 * 60 * 60 * 1000
  // أيام التقويم بتوقيت الرياض، شاملة يومَي البداية والنهاية.
  const riyadhOffsetMs = 3 * 60 * 60 * 1000
  const days = Math.floor((end + riyadhOffsetMs) / dayMs)
    - Math.floor((start + riyadhOffsetMs) / dayMs) + 1
  if (days <= 7) {
    if (days === 1) return 'يوم واحد'
    if (days === 2) return 'يومان'
    return `${days.toLocaleString('ar-SA')} أيام`
  }
  const weeks = Math.max(
    1,
    Math.round((end - start) / (7 * 24 * 60 * 60 * 1000)),
  )
  return `${weeks.toLocaleString('ar-SA')} أسابيع`
}

export function bootcampPrimaryAction(bootcamp: Bootcamp): string {
  if (bootcamp.enrollmentOpen) return 'اكتشف المعسكر'
  if (bootcamp.closedReason === 'SOLD_OUT') return 'اكتملت المقاعد'
  return 'أُغلق التسجيل'
}
