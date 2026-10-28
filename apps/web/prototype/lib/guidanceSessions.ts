import {
  GUIDANCE_SESSION_CREDIT,
  type GuidanceEnrollmentStatus,
  type GuidanceSessionPurpose,
  type GuidanceSessionStatus,
} from '@etra/validators'

/**
 * جلسات الباقة في الواجهة — أنواع ردود الخادم ونصوص بلا حالة. القرار (الحجز،
 * الاستهلاك، التحرير) للخادم؛ هنا ما يُقال للطالب والمرشد عنه.
 */

export type SessionBlock = 'NOT_ACTIVE' | 'NO_MENTOR' | 'OPEN_BOOKING' | 'NO_CREDIT' | null

export type StudentSession = {
  id: string
  purpose: GuidanceSessionPurpose
  status: GuidanceSessionStatus
  startAt: string
  endAt: string
  agenda: string
  rescheduleCount: number
  summary: string | null
  nextSteps: string | null
  meetingUrl: string | null
  cancelReason: string | null
}

export type StudentSessionsView = {
  enrollmentId: string
  status: GuidanceEnrollmentStatus
  trackTitle: string
  minutesLimit: number
  mentor: { id: string; firstName: string } | null
  balance: { granted: number; reserved: number; consumed: number; available: number } | null
  diagnosisDone: boolean
  sessions: StudentSession[]
  blocked: SessionBlock
  slots: { id: string; startAt: string; endAt: string; minutes: number }[]
  nextPurpose: GuidanceSessionPurpose
  nextPurposeLabel: string
  cancelHours: number
  minLeadHours: number
}

export type MentorSlot = {
  id: string
  startAt: string
  endAt: string
  minutes: number
  meetingUrl: string
  cancelledAt: string | null
  session: {
    id: string
    status: GuidanceSessionStatus
    purpose: GuidanceSessionPurpose
    agenda: string
    enrollmentId: string
    student: { fullName: string }
    trackTitle: string
  } | null
}

export type MentorSlotsView = { slots: MentorSlot[]; graceMinutes: number; canOpenSlots: boolean }

export type SessionDetailView = {
  id: string
  enrollmentId: string
  purpose: GuidanceSessionPurpose
  status: GuidanceSessionStatus
  startAt: string
  endAt: string
  agenda: string
  meetingUrl: string
  summary: string | null
  nextSteps: string | null
  internalNotes: string | null
  student: { id: string; fullName: string; email: string }
  track: { title: string }
  package: { name: string }
  brief: unknown
  graceMinutes: number
  history: {
    id: string
    purpose: GuidanceSessionPurpose
    status: GuidanceSessionStatus
    startAt: string
    summary: string | null
    nextSteps: string | null
  }[]
}

export type AdminSession = {
  id: string
  status: GuidanceSessionStatus
  purpose: GuidanceSessionPurpose
  startAt: string
  student: { fullName: string }
  mentor: { fullName: string }
  trackTitle: string
}

const ar = (n: number) => n.toLocaleString('ar-SA')

/** لماذا لا يحجز الطالب الآن — بلا وعد بموعد لا يعرفه الخادم. */
export function blockedText(block: SessionBlock): string | null {
  switch (block) {
    case 'NO_MENTOR':
      return 'لم يُعيَّن لك مرشد بعد. نُبلغك فور تعيينه، ولا تبدأ مدة باقتك قبل اعتماد خطتك.'
    case 'NOT_ACTIVE':
      return 'اشتراكك لا يسمح بحجز جلسات الآن.'
    case 'OPEN_BOOKING':
      return 'لديك جلسة محجوزة. أكملها أو ألغِها قبل حجز غيرها — ويمكنك نقلها لموعد آخر.'
    case 'NO_CREDIT':
      return 'استُهلكت جلسات باقتك. يبقى مرشدك متاحاً لمراجعة أعمالك وفق باقتك.'
    default:
      return null
  }
}

/** أثر المآل في الرصيد كما يقرؤه الطالب. */
export function creditNote(status: GuidanceSessionStatus): string | null {
  if (status === 'BOOKED') return 'محجوزة من رصيدك — تُستهلك عند اكتمالها.'
  return GUIDANCE_SESSION_CREDIT[status] === 'CONSUME' ? 'احتُسبت من رصيد باقتك.' : 'لم تُحتسب — عاد رصيدها لباقتك.'
}

/** هل يكون الإلغاء الآن مجانياً؟ (الخادم يقرّر عند الطلب.) */
export function freeCancellation(startAt: string, cancelHours: number, now = Date.now()): boolean {
  return new Date(startAt).getTime() - now >= cancelHours * 3_600_000
}

export function cancellationText(startAt: string, cancelHours: number, now = Date.now()): string {
  return freeCancellation(startAt, cancelHours, now)
    ? `الإلغاء وإعادة الجدولة مجانيان حتى ${ar(cancelHours)} ساعة قبل الموعد.`
    : `أقل من ${ar(cancelHours)} ساعة على الموعد: الإلغاء الآن يُحتسب من رصيدك، وإعادة الجدولة غير متاحة.`
}

/** متى يسجّل المرشد النتيجة — يعكس قاعدة الخادم ليُعطَّل الزر لا ليُقرَّر به. */
export function outcomeOpen(outcome: 'COMPLETED' | 'STUDENT_NO_SHOW', startAt: string, graceMinutes: number, now = Date.now()): boolean {
  return now >= new Date(startAt).getTime() + (outcome === 'STUDENT_NO_SHOW' ? graceMinutes * 60_000 : 0)
}
