/**
 * منطق عرض أداء المعسكر — خارج JSX ليُختبر، على عرف `bootcampForm.ts`.
 *
 * أعلام الخطر **يحسبها الباكند** ولا تُعاد هنا: نسخة ثانية من العتبات في
 * الواجهة تعني رقمين يفترقان يوم يتغيّر أحدهما. ما هنا عرضٌ لها وترشيحٌ بها.
 */

import { normalizeArabic } from './bootcampFilters'
import { formatArNumber } from './formatAr'

export type RiskFlag =
  | 'NO_ATTENDANCE'
  | 'LOW_ATTENDANCE'
  | 'UNPAID'
  | 'DORMANT'

export type BootcampParticipant = {
  enrollmentId: string
  student: { id: string; fullName: string | null; email: string | null }
  attended: number
  totalSessions: number
  attendanceRate: number
  hasPaid: boolean
  hasAccess: boolean
  enrollmentStatus: string
  enrolledAt: string | null
  progressPercent: number
  lastLoginAt: string | null
  certificate: { id: string; status: string } | null
  riskFlags: RiskFlag[]
}

const RISK_LABELS: Record<RiskFlag, string> = {
  NO_ATTENDANCE: 'لم يحضر شيئاً',
  LOW_ATTENDANCE: 'حضور منخفض',
  UNPAID: 'بلا دفعة',
  DORMANT: 'خامل',
}

export function riskLabel(flag: RiskFlag): string {
  return RISK_LABELS[flag] ?? flag
}

/** «٧ من ١٠ — ٧٠٪»، و«لا جلسات بعد» حين لا مقام. */
export function attendanceText(attended: number, total: number, rate: number): string {
  if (total === 0) return 'لا جلسات بعد'
  return `${formatArNumber(attended)} من ${formatArNumber(total)} — ${formatArNumber(rate)}٪`
}

/**
 * لون النسبة. العتبات هنا عرضٌ بحت (متى تحمرّ الخانة) لا قرار — قرار «من
 * يستحقّ الشهادة» يبقى للأدمن، وقرار «من مُعرَّض للخطر» للباكند.
 */
export function rateTone(rate: number): 'success' | 'warning' | 'error' {
  if (rate >= 75) return 'success'
  if (rate >= 50) return 'warning'
  return 'error'
}

export type ParticipantFilter = 'ALL' | 'ACTIVE' | 'REVOKED' | 'AT_RISK'

export const PARTICIPANT_FILTERS: Array<[ParticipantFilter, string]> = [
  ['ALL', 'الكل'],
  ['ACTIVE', 'لهم وصول'],
  ['REVOKED', 'مسحوبون'],
  ['AT_RISK', 'معرّضون للخطر'],
]

export function filterParticipants(
  rows: BootcampParticipant[],
  filter: ParticipantFilter,
  query: string,
): BootcampParticipant[] {
  const byState = rows.filter((row) => {
    if (filter === 'ACTIVE') return row.hasAccess
    if (filter === 'REVOKED') return !row.hasAccess
    if (filter === 'AT_RISK') return row.riskFlags.length > 0
    return true
  })

  const needle = normalizeArabic(query)
  if (!needle) return byState
  return byState.filter((row) =>
    normalizeArabic(
      [row.student.fullName ?? '', row.student.email ?? ''].join(' '),
    ).includes(needle),
  )
}

/** صفوف CSV للمسجّلين — بترتيب أعمدة الجدول نفسه. */
export const PARTICIPANT_CSV_HEADERS = [
  'الاسم',
  'البريد',
  'تاريخ التسجيل',
  'الحضور',
  'إجمالي الجلسات',
  'نسبة الحضور',
  'التقدّم',
  'دفع',
  'الوصول',
  'الشهادة',
  'أعلام الخطر',
]

export function participantCsvRows(
  rows: BootcampParticipant[],
): Array<Array<string | number>> {
  return rows.map((row) => [
    row.student.fullName ?? '',
    row.student.email ?? '',
    row.enrolledAt ? row.enrolledAt.slice(0, 10) : '',
    row.attended,
    row.totalSessions,
    row.attendanceRate,
    row.progressPercent,
    row.hasPaid ? 'نعم' : 'لا',
    row.hasAccess ? 'مفتوح' : 'مسحوب',
    row.certificate ? (row.certificate.status === 'REVOKED' ? 'مسحوبة' : 'صادرة') : 'لا',
    row.riskFlags.map(riskLabel).join(' · '),
  ])
}

export type CurvePoint = {
  id: string
  title: string
  startAt: string
  status: string
  expected: number
  attended: number
}

/**
 * أسوأ جلسة حضوراً — الجملة تحت المنحنى. تتجاهل ما لا مشاركين فيه أصلاً:
 * جلسةٌ لم يُسجَّل لها أحد ليست «أسوأ حضوراً»، وتسميتها كذلك تضلّل.
 */
export function worstSession(points: CurvePoint[]): CurvePoint | null {
  const counted = points.filter((p) => p.expected > 0)
  if (counted.length === 0) return null
  return counted.reduce((worst, p) =>
    p.attended / p.expected < worst.attended / worst.expected ? p : worst,
  )
}

/**
 * هل التسجيل مقفل زمنياً الآن؟ يقرؤها الزرّ ليعرف أيعرض «إقفال» أم «إعادة فتح».
 * `null` = لا موعد إغلاق = مفتوح.
 */
export function enrollmentClosed(
  enrollmentClosesAt: string | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!enrollmentClosesAt) return false
  const at = new Date(enrollmentClosesAt)
  return !Number.isNaN(at.getTime()) && at <= now
}
