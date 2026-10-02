import type { GuidanceIntroOutcome, GuidanceIntroStatus } from '@etra/validators'
import { riyadhIso, riyadhParts } from './bootcampScheduleBuilder'

/**
 * نموذج الجلسة التعريفية المجانية (١٥ دقيقة) — للطالب والمضيف. الأوقات تُخزَّن
 * UTC وتُعرض وتُدخل بتوقيت الرياض صراحةً، مهما كان توقيت جهاز المستخدم.
 */

export type IntroSlot = { id: string; startAt: string; endAt: string; hostName: string }

export type IntroStudentBooking = {
  id: string
  status: GuidanceIntroStatus
  reason: string
  createdAt: string
  slot: IntroSlot & { meetingUrl: string | null }
  freeCancellation: boolean
}

export type IntroEligibilityView =
  | { ok: true }
  | { ok: false; reason: 'ALREADY_COMPLETED' | 'OPEN_BOOKING' | 'TOO_MANY_BOOKINGS' }
  | { ok: false; reason: 'COOLDOWN'; until: string }

export type IntroOverview = {
  scope: string
  durationMinutes: number
  cancelHours: number
  cooldownDays: number
  eligibility: IntroEligibilityView
  slots: IntroSlot[]
  bookings: IntroStudentBooking[]
}

export type StaffBooking = {
  id: string
  status: GuidanceIntroStatus
  reason: string
  outcome: GuidanceIntroOutcome | null
  outcomeNotes: string | null
  cancelledAt: string | null
  markedAt: string | null
  createdAt: string
  student: { id: string; fullName: string; email: string }
  slot: { id: string; startAt: string; endAt: string; hostName: string; meetingUrl: string }
}

export type StaffSlot = {
  id: string
  hostId: string
  hostName: string
  startAt: string
  endAt: string
  meetingUrl: string
  cancelledAt: string | null
  bookings: StaffBooking[]
}

const dayFormat = new Intl.DateTimeFormat('ar-SA', {
  timeZone: 'Asia/Riyadh',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})
const timeFormat = new Intl.DateTimeFormat('ar-SA', {
  timeZone: 'Asia/Riyadh',
  hour: 'numeric',
  minute: '2-digit',
})

export const riyadhDayLabel = (iso: string) => dayFormat.format(new Date(iso))
export const riyadhTimeLabel = (iso: string) => timeFormat.format(new Date(iso))

/** المواعيد مجمّعة بيوم الرياض بترتيبها الزمني. */
export function groupSlotsByDay<T extends { startAt: string }>(slots: T[]): { day: string; label: string; slots: T[] }[] {
  const groups = new Map<string, T[]>()
  for (const slot of [...slots].sort((a, b) => a.startAt.localeCompare(b.startAt))) {
    const day = riyadhParts(slot.startAt).date
    groups.set(day, [...(groups.get(day) ?? []), slot])
  }
  return [...groups.entries()].map(([day, items]) => ({ day, label: riyadhDayLabel(items[0]!.startAt), slots: items }))
}

/** سبب عدم الأهلية بالعربية — مرآة رسائل الخادم لعرضها قبل محاولة الحجز. */
export function eligibilityText(eligibility: IntroEligibilityView): string | null {
  if (eligibility.ok) return null
  if (eligibility.reason === 'COOLDOWN') {
    return `يمكنك حجز جلسة مجانية جديدة بعد ${riyadhDayLabel(eligibility.until)} — بسبب غياب أو إلغاء متأخر سابق.`
  }
  if (eligibility.reason === 'ALREADY_COMPLETED') {
    return 'استفدت من جلستك التعريفية المجانية. الجلسات التالية ضمن باقات الإرشاد.'
  }
  if (eligibility.reason === 'TOO_MANY_BOOKINGS') {
    return 'بلغت حدّ حجوزات الجلسة التعريفية خلال ٣٠ يوماً. تواصل مع الدعم إن احتجت موعداً.'
  }
  return null // حجز مفتوح: يُعرض الحجز نفسه بدل رسالة
}

/** ما يعنيه الإلغاء الآن — يُعرض قبل الضغط لا بعده. */
export function cancellationNote(booking: Pick<IntroStudentBooking, 'freeCancellation'>, cancelHours: number, cooldownDays: number): string {
  return booking.freeCancellation
    ? `الإلغاء الآن مجاني (قبل الموعد بـ${cancelHours.toLocaleString('ar-SA')} ساعة أو أكثر).`
    : `الإلغاء الآن يُحتسب متأخراً، ويمنع الحجز المجاني ${cooldownDays.toLocaleString('ar-SA')} يوماً.`
}

/**
 * «10:00، 10:30 , 11:15» في تاريخ بالرياض ⇒ بدايات ISO. يرفض الصيغة الخاطئة
 * والمكرر ليُصحَّح قبل الإرسال.
 */
export function parseSlotTimes(date: string, raw: string): { ok: true; startsAt: string[] } | { ok: false; error: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'اختر التاريخ' }
  const times = raw
    .split(/[,،\s]+/)
    .map((t) => t.trim())
    .filter(Boolean)
  if (times.length === 0) return { ok: false, error: 'اكتب وقتاً واحداً على الأقل مثل 10:00' }
  const invalid = times.find((t) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t))
  if (invalid) return { ok: false, error: `وقت غير صالح: ${invalid} (الصيغة 14:30)` }
  if (new Set(times).size !== times.length) return { ok: false, error: 'يوجد وقت مكرّر' }
  return { ok: true, startsAt: times.map((t) => riyadhIso(date, t)) }
}

/** الموعد بدأ؟ النتيجة تُسجَّل بعده فقط (والخادم يفرض ذلك). */
export function hasStarted(slot: { startAt: string }, now = Date.now()): boolean {
  return now >= new Date(slot.startAt).getTime()
}

/** الحجز الذي يشغل الموعد الآن (محجوز أو مكتمل أو غياب) — للعرض في قائمة المضيف. */
export function activeBooking(slot: StaffSlot): StaffBooking | undefined {
  return slot.bookings.find((b) => b.status === 'BOOKED' || b.status === 'COMPLETED' || b.status === 'NO_SHOW')
}
