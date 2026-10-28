import { DEFAULT_GUIDANCE_BUSINESS_CALENDAR, type GuidanceBusinessCalendar, type GuidanceInquiryMessageKind, type GuidanceInquiryStatus, type GuidanceMilestoneStatus } from '@etra/validators'

/**
 * أسئلة الطالب لمرشده ومستوى الخدمة في الواجهة (§32) — أنواع ردود الخادم ونصوص العرض.
 * العدّاد وموعده والتجاوز يحسبها الخادم بساعات العمل؛ هنا تُعرض كما هي بلا وعد زائد.
 */

export type InquirySla = {
  hours: number
  calendar?: GuidanceBusinessCalendar
  remainingMinutes: number | null
  dueAt: string | null
  overdue: boolean
  firstResponseMinutes: number | null
  escalated: boolean
  breached: boolean
}

export type InquirySummary = {
  id: string
  enrollmentId: string
  subject: string
  status: GuidanceInquiryStatus
  milestoneTitle: string | null
  trackTitle: string
  student: { fullName: string }
  createdAt: string
  updatedAt: string
  sla: InquirySla
  mentor?: string | null
}

export type InquiryMessage = { id: string; kind: GuidanceInquiryMessageKind; body: string; createdAt: string; from: 'STUDENT' | 'MENTOR' }

export type InquiryThread = InquirySummary & { mentor: string | null; canMessage: boolean; messages: InquiryMessage[] }

export type InquiryPackage = { included: boolean; slaHours: number | null; direct: boolean }

export type StudentInquiries = {
  enrollmentId: string
  trackTitle: string
  package: InquiryPackage
  businessCalendar?: GuidanceBusinessCalendar
  milestones: { milestoneId: string; title: string; status: GuidanceMilestoneStatus }[]
  inquiries: InquirySummary[]
  canAsk: boolean
  openLimit: { open: number; max: number }
}

const ar = (n: number) => n.toLocaleString('ar-SA')

export const INQUIRY_TONE: Record<GuidanceInquiryStatus, 'info' | 'warning' | 'success' | 'gray'> = {
  WAITING_MENTOR: 'info',
  WAITING_STUDENT: 'warning',
  ANSWERED: 'success',
  CLOSED: 'gray',
}

/** ساعات العمل المعلنة — تُذكر مع كل مهلة كي لا تُفهم «٤٨ ساعة» يومين. */
export const WORK_HOURS_NOTE = 'يُحسب الموعد وفق تقويم ساعات العمل المثبت مع السؤال.'
const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
export function workHoursNote(calendar: GuidanceBusinessCalendar = DEFAULT_GUIDANCE_BUSINESS_CALENDAR): string {
  const days = [...calendar.days].sort((a, b) => a - b)
  const label = days.length > 1 && days.every((day, i) => i === 0 || day === days[i - 1]! + 1) ? `${WEEKDAYS[days[0]!]}–${WEEKDAYS[days[days.length - 1]!]}` : days.map((day) => WEEKDAYS[day]).join('، ')
  return `ساعات العمل: ${label}، من ${ar(calendar.startHour)} إلى ${ar(calendar.endHour)} بتوقيت الرياض، باستثناء الإجازات المسجّلة.`
}

/** ما تشمله باقة الطالب من أسئلة — بلا وعد بإرشاد على مدار الساعة. */
export function packageNote(pack: InquiryPackage, calendar?: GuidanceBusinessCalendar): string {
  if (!pack.included || !pack.slaHours) return 'باقتك لا تشمل أسئلة للمرشد خارج الجلسات — اطرح أسئلتك في جلستك القادمة.'
  const scope = pack.direct ? 'مراسلة مباشرة مع مرشدك' : 'أسئلة مرتبطة بمراحل خطتك'
  return `باقتك: ${scope}، ويردّ خلال ${ar(pack.slaHours)} ساعة عمل. ${workHoursNote(calendar)}`
}

/** مدة بدقائق العمل للعرض: دقائق تحت الساعة، ثم ساعات. ردٌّ خارج الدوام لا يستهلك دقيقة عمل. */
export function workDuration(minutes: number): string {
  const abs = Math.abs(Math.round(minutes))
  if (abs < 1) return 'أقل من دقيقة عمل'
  if (abs < 60) return `${ar(abs)} دقيقة عمل`
  const hours = Math.round(abs / 60)
  return `${ar(hours)} ساعة عمل`
}

/** ما بقي للمرشد من مهلة الردّ. */
export function remainingText(sla: Pick<InquirySla, 'remainingMinutes' | 'overdue'>): string {
  if (sla.remainingMinutes === null) return ''
  if (sla.overdue) return sla.remainingMinutes < 0 ? `تجاوز المهلة بـ${workDuration(sla.remainingMinutes)}` : 'تجاوز المهلة'
  return `بقي ${workDuration(sla.remainingMinutes)}`
}

/** حال السؤال كما يقرؤه الطالب — `dueLabel` الموعد منسّقاً بتوقيت الرياض. */
export function studentSlaText(inquiry: Pick<InquirySummary, 'status' | 'sla'>, dueLabel: string | null): string {
  switch (inquiry.status) {
    case 'WAITING_MENTOR':
      if (inquiry.sla.overdue) return 'تأخّر الردّ عن مهلته — أُبلغ المشرف ليتابع سؤالك.'
      return dueLabel ? `يردّ مرشدك قبل ${dueLabel}.` : 'عند مرشدك.'
    case 'WAITING_STUDENT':
      return 'مرشدك يحتاج منك معلومة ليجيب — مهلة الردّ متوقفة حتى تجيبه.'
    case 'ANSWERED':
      return inquiry.sla.firstResponseMinutes === null ? 'أُجيب.' : `أُجيب — أول ردّ بعد ${workDuration(inquiry.sla.firstResponseMinutes)}.`
    case 'CLOSED':
      return 'أغلقته.'
  }
}

export const MESSAGE_KIND_LABEL: Record<GuidanceInquiryMessageKind, string> = {
  QUESTION: 'السؤال',
  REPLY: 'إجابة',
  INFO_REQUEST: 'طلب معلومة',
  FOLLOW_UP: 'متابعة',
}
