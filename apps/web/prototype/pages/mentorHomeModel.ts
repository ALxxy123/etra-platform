/**
 * منطق لوحة المرشد الرئيسية — نقيّ ليُختبر بلا متصفّح.
 */

export type HomeSession = {
  id: string
  title: string
  status: string
  startAt: string
  endAt?: string | null
}

const SESSION_STATUS: Record<string, string> = {
  SCHEDULED: 'مجدولة',
  COMPLETED: 'منتهية',
  CANCELLED: 'ملغاة',
  NO_SHOW: 'لم تُحضر',
}

/** الحالة كما يقرؤها المرشد — لا رمز الخادم (`SCHEDULED`). */
export function sessionStatusLabel(status: string): string {
  return SESSION_STATUS[status] ?? 'غير محددة'
}

/**
 * الجلسة التالية أولاً ثم ما بعدها بترتيب زمني. الملغاة لا تتصدّر: المرشد
 * يحتاج أن يعرف ما سيحضره فعلاً.
 */
export function orderUpcomingSessions<T extends HomeSession>(
  sessions: T[],
): { next: T | null; rest: T[] } {
  const sorted = [...sessions].sort(
    (a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime(),
  )
  const next = sorted.find((session) => session.status === 'SCHEDULED') ?? null
  return { next, rest: sorted.filter((session) => session !== next) }
}

const RIYADH = 'Asia/Riyadh'

export function formatRiyadhDateTime(value: string | Date): string {
  return new Intl.DateTimeFormat('ar-SA', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: RIYADH,
    calendar: 'gregory',
  }).format(new Date(value))
}

export function formatRiyadhToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('ar-SA', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: RIYADH,
    calendar: 'gregory',
  }).format(now)
}

/** «بعد ٣ ساعات» / «الآن» — لتعرف كم بقي على الجلسة التالية بنظرة. */
export function startsIn(startAt: string, now: Date = new Date()): string {
  const minutes = Math.round(
    (new Date(startAt).getTime() - now.getTime()) / 60_000,
  )
  if (minutes <= 0) return 'بدأت الآن'
  const rtf = new Intl.RelativeTimeFormat('ar-SA', { numeric: 'auto' })
  if (minutes < 60) return rtf.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (hours < 24) return rtf.format(hours, 'hour')
  return rtf.format(Math.round(hours / 24), 'day')
}
