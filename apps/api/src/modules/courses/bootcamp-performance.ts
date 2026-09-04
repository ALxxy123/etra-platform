/**
 * مقاييس أداء المعسكر وأعلام الخطر — دوال نقيّة على نمط `bootcamp-status.ts`.
 *
 * بلا Prisma ولا Nest ليُختبر كل عَلَم وكل عتبة بلا قاعدة بيانات. والعتبات
 * ثوابت مصدَّرة لا أرقام مبعثرة: عتبةٌ مدفونة في شرط لا يجدها من يريد
 * تغييرها، ولا يستطيع الاختبار أن يشهد عليها.
 */

/** ما يستدعي نظرة الأدمن في صفّ طالب. */
export type RiskFlag =
  /** لم يحضر أي جلسة منقضية */
  | 'NO_ATTENDANCE'
  /** حضر لكن دون العتبة */
  | 'LOW_ATTENDANCE'
  /** مسجّل بلا دفعة `PAID` على معسكر مدفوع */
  | 'UNPAID'
  /** لم يدخل المنصة منذ مدّة، والمعسكر جارٍ */
  | 'DORMANT';

/** دون هذه النسبة يُعدّ الحضور متعثّراً. */
export const LOW_ATTENDANCE_THRESHOLD = 50;

/** بعد هذه المدّة بلا دخول يُعدّ الطالب خاملاً. */
export const DORMANT_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ParticipantMetrics {
  attended: number;
  totalSessions: number;
  attendanceRate: number;
  hasPaid: boolean;
  hasAccess: boolean;
  lastLoginAt: Date | null;
}

/**
 * أعلام صفٍّ واحد. المسحوب وصوله لا يُوسم بشيء: غيابه نتيجة قرارٍ اتُّخذ،
 * لا مشكلةٌ تُكتشف — ووسمه بالأحمر يغرق الجدول بضجيج عن أشخاص خرجوا.
 */
export function riskFlags(
  row: ParticipantMetrics,
  bootcampRunning: boolean,
  now: Date = new Date(),
): RiskFlag[] {
  if (!row.hasAccess) return [];

  const flags: RiskFlag[] = [];

  // بلا جلسات منقضية لا حكم: معسكر لم يبدأ ليس فيه متغيّب.
  if (row.totalSessions > 0) {
    if (row.attended === 0) flags.push('NO_ATTENDANCE');
    else if (row.attendanceRate < LOW_ATTENDANCE_THRESHOLD) {
      flags.push('LOW_ATTENDANCE');
    }
  }

  if (!row.hasPaid) flags.push('UNPAID');

  /*
   * الخمول يُقاس أثناء الجريان وحده. طالبٌ في معسكر انتهى قبل شهرين لم
   * «يهجر» شيئاً، ووسمه يحوّل كل معسكر قديم إلى قائمة حمراء لا تعني شيئاً.
   */
  if (bootcampRunning) {
    const last = row.lastLoginAt;
    if (!last || now.getTime() - last.getTime() > DORMANT_DAYS * DAY_MS) {
      flags.push('DORMANT');
    }
  }

  return flags;
}

/** نسبة مئوية صحيحة، و`0` حين لا مقام — لا `NaN` يصل إلى الواجهة. */
export function percent(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

/**
 * نسبة إشغال المقاعد. `null` حين لا حدّ للمقاعد: معسكر بلا سقف لا إشغال له،
 * وعرض «١٠٠٪» أو «٠٪» عنه كذبٌ في الاتجاهين.
 */
export function occupancyRate(
  seatsTaken: number,
  seats: number | null,
): number | null {
  return seats === null || seats <= 0 ? null : percent(seatsTaken, seats);
}

export interface MentorSessionRow {
  status: string;
  endAt: Date;
  recordingUrl: string | null;
  summary: string | null;
}

export interface MentorDiscipline {
  /** الجلسات التي مضى وقتها — مقام كل ما تحته */
  elapsedSessions: number;
  /** منها ما أعلن المرشد إنهاءه */
  closedRate: number;
  /** منها ما رُفع تسجيله */
  recordedRate: number;
  /** منها ما كُتب ملخّصه */
  summarizedRate: number;
}

/**
 * التزام المرشد بما يتعاقد عليه: يُنهي الجلسة، ويرفع تسجيلها، ويكتب ملخّصها.
 * كلّها محسوبة من صفوف موجودة — لا حقل جديد ولا تتبّع إضافي.
 */
export function mentorDiscipline(
  sessions: MentorSessionRow[],
  now: Date = new Date(),
): MentorDiscipline {
  const elapsed = sessions.filter(
    (s) => s.status !== 'CANCELLED' && (s.status === 'COMPLETED' || s.endAt < now),
  );
  const total = elapsed.length;
  return {
    elapsedSessions: total,
    closedRate: percent(
      elapsed.filter((s) => s.status === 'COMPLETED').length,
      total,
    ),
    recordedRate: percent(elapsed.filter((s) => s.recordingUrl).length, total),
    summarizedRate: percent(elapsed.filter((s) => s.summary).length, total),
  };
}

/** متوسط نسب الحضور. `0` لقائمة فارغة — لا قسمة على صفر. */
export function averageAttendance(rates: number[]): number {
  if (rates.length === 0) return 0;
  return Math.round(rates.reduce((sum, r) => sum + r, 0) / rates.length);
}
