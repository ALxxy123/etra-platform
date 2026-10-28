import {
  GUIDANCE_DIRECT_MESSAGING_KEY,
  GUIDANCE_RESPONSE_HOURS_KEY,
  guidanceEntitlementListSchema,
  guidanceBusinessCalendarSnapshotSchema,
  DEFAULT_GUIDANCE_BUSINESS_CALENDAR,
  type GuidanceInquiryStatus,
} from '@etra/validators';
import { addBusinessMinutes, businessMinutesBetween } from './business-hours';

/**
 * عدّاد مستوى الخدمة لسؤال الطالب (§32) — دوال نقيّة.
 *
 * العدّاد يعمل ما دام السؤال «عند المرشد»، بساعات العمل وحدها. طلب المرشد معلومةً لازمة
 * يوقفه (ويحفظ ما مضى)، وردّ الطالب يستأنفه. الردّ المفيد ينهي الدورة؛ ومتابعة الطالب
 * بعده تبدأ دورة جديدة بمهلتها.
 */

export interface PackageInquiries {
  /** الباقة تشمل أسئلة للمرشد بمهلة ردّ. */
  included: boolean;
  slaHours: number | null;
  /** مراسلة مباشرة: السؤال بلا ربط بمرحلة. */
  direct: boolean;
}

export function packageInquiries(snapshot: unknown): PackageInquiries {
  const parsed = guidanceEntitlementListSchema.safeParse(snapshot);
  const value = (key: string) => (parsed.success ? (parsed.data.find((e) => e.key === key)?.value ?? 0) : 0);
  const hours = value(GUIDANCE_RESPONSE_HOURS_KEY);
  return { included: hours > 0, slaHours: hours > 0 ? hours : null, direct: value(GUIDANCE_DIRECT_MESSAGING_KEY) > 0 };
}

export interface InquiryClock {
  status: GuidanceInquiryStatus;
  /** Immutable calendar snapshot on new inquiries; absent on historical records. */
  businessCalendar?: unknown;
  slaMinutes: number;
  cycleStartedAt: Date | null;
  cycleElapsedMinutes: number;
  firstReplyAt: Date | null;
  firstResponseMinutes: number | null;
  escalatedAt: Date | null;
  breachedAt: Date | null;
}

export type ClockPatch = Partial<Omit<InquiryClock, 'slaMinutes' | 'businessCalendar'>>;

export function inquiryCalendar(c: InquiryClock, holidays: ReadonlySet<string>) {
  const parsed = guidanceBusinessCalendarSnapshotSchema.safeParse(c.businessCalendar);
  return parsed.success ? { calendar: parsed.data, holidays: new Set(parsed.data.holidays) } : { calendar: DEFAULT_GUIDANCE_BUSINESS_CALENDAR, holidays };
}

const elapsed = (c: InquiryClock, now: Date, holidays: ReadonlySet<string>) => {
  const frozen = inquiryCalendar(c, holidays);
  return c.cycleElapsedMinutes + (c.cycleStartedAt ? businessMinutesBetween(c.cycleStartedAt, now, frozen.holidays, frozen.calendar) : 0);
};

export interface ClockView {
  elapsedMinutes: number;
  /** ما بقي من المهلة بدقائق العمل — سالب بعد تجاوزها. */
  remainingMinutes: number;
  /** اللحظة التي تكتمل عندها المهلة — هي الموعد المعروض للطالب. */
  dueAt: Date;
  /**
   * مرّت لحظة الموعد. تُقاس باللحظة لا بدقائق العمل: موعدٌ عند نهاية الدوام يُعدّ متجاوزاً
   * بعدها مباشرة، لا في صباح يوم العمل التالي حين تبدأ الدقائق بالزيادة.
   */
  overdue: boolean;
}

/** حال العدّاد الآن — `null` والسؤال ليس عند المرشد. */
export function clockView(c: InquiryClock, now: Date, holidays: ReadonlySet<string>): ClockView | null {
  if (c.status !== 'WAITING_MENTOR' || !c.cycleStartedAt) return null;
  const elapsedMinutes = elapsed(c, now, holidays);
  const frozen = inquiryCalendar(c, holidays);
  const dueAt = addBusinessMinutes(c.cycleStartedAt, Math.max(0, c.slaMinutes - c.cycleElapsedMinutes), frozen.holidays, frozen.calendar);
  return { elapsedMinutes, remainingMinutes: c.slaMinutes - elapsedMinutes, dueAt, overdue: now.getTime() > dueAt.getTime() };
}

/** يُصعَّد قبل تجاوز الحدّ: حين يبقى ربع المهلة، وساعة عمل على الأقل. */
export const escalationThreshold = (slaMinutes: number) => Math.max(60, Math.round(slaMinutes * 0.25));

/** ما يلزم المشرف الآن: تصعيد قبل الحدّ، أو تسجيل التجاوز — كلٌّ مرة واحدة للدورة. */
export function escalationDue(c: InquiryClock, now: Date, holidays: ReadonlySet<string>): 'BREACH' | 'ESCALATE' | null {
  const view = clockView(c, now, holidays);
  if (!view) return null;
  if (view.overdue && !c.breachedAt) return 'BREACH';
  if (view.remainingMinutes <= escalationThreshold(c.slaMinutes) && !c.escalatedAt) return 'ESCALATE';
  return null;
}

/** ردّ المرشد المفيد ينهي الدورة ويُسجَّل زمن أول ردّ؛ طلب المعلومة يوقف العدّاد ويحفظ ما مضى. */
export function afterMentorMessage(c: InquiryClock, kind: 'REPLY' | 'INFO_REQUEST', now: Date, holidays: ReadonlySet<string>): ClockPatch | null {
  if (c.status === 'CLOSED') return null;
  if (kind === 'INFO_REQUEST') {
    if (c.status !== 'WAITING_MENTOR') return null;
    return { status: 'WAITING_STUDENT', cycleStartedAt: null, cycleElapsedMinutes: elapsed(c, now, holidays) };
  }
  // توضيح إضافي بعد الإجابة لا يغيّر العدّاد؛ والردّ والسؤال عند الطالب لا يُعدّ إجابة عن سؤال لم يكتمل.
  if (c.status !== 'WAITING_MENTOR') return c.status === 'ANSWERED' ? {} : null;
  const minutes = elapsed(c, now, holidays);
  const late = clockView(c, now, holidays)?.overdue ?? false;
  return {
    status: 'ANSWERED',
    cycleStartedAt: null,
    cycleElapsedMinutes: 0,
    escalatedAt: null,
    firstReplyAt: c.firstReplyAt ?? now,
    firstResponseMinutes: c.firstResponseMinutes ?? minutes,
    breachedAt: c.breachedAt ?? (late ? now : null),
  };
}

/** رسالة الطالب تعيد السؤال إلى المرشد: استئناف بعد طلب معلومة، أو دورة جديدة بعد إجابة. */
export function afterStudentMessage(c: InquiryClock, now: Date): ClockPatch | null {
  switch (c.status) {
    case 'CLOSED':
      return null;
    case 'WAITING_MENTOR':
      return {};
    case 'WAITING_STUDENT':
      return { status: 'WAITING_MENTOR', cycleStartedAt: now };
    case 'ANSWERED':
      return { status: 'WAITING_MENTOR', cycleStartedAt: now, cycleElapsedMinutes: 0, escalatedAt: null };
  }
}
