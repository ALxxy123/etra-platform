import type { GuidanceMilestoneStatus, GuidanceProjectStatus, GuidanceRiskSeverity, GuidanceRiskType } from '@etra/validators';

/**
 * اكتشاف التعثّر (§33) — دوال نقيّة.
 *
 * القواعد الأولية: غياب نشاط سبعة أيام، ثلاث محاولات غير ناجحة، غياب جلستين، إكمال سريع مع
 * ضعف الأدلة، وتأخّر المشروع عن موعده. هذه إشارات للفريق وليست حكماً على قدرات الطالب أو
 * التزامه. لكل حدث مفتاح: الحدث نفسه لا يولّد تنبيهاً ثانياً ولو أُغلق الأول.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const RIYADH_OFFSET = 3 * HOUR;

export const INACTIVITY_DAYS = 7;
export const FAILED_ATTEMPTS = 3;
export const MISSED_SESSIONS = 2;
/** تسليم أول قبل مرور هذه النسبة من الوقت المقدَّر للمرحلة يُعدّ سريعاً. */
export const RUSH_RATIO = 0.1;
export const PROJECT_LATE_HIGH_DAYS = 7;
/** موعد المتابعة الافتراضي بعد فتح التنبيه. */
export const FOLLOW_UP_DAYS = 3;

export interface RiskFacts {
  /** بدء مدة الباقة (اعتماد الخطة). */
  startsAt: Date | null;
  /** آخر ما فعله الطالب نفسه: بدء مرحلة، تسليم، سؤال، حضور جلسة. */
  lastActivityAt: Date | null;
  /** تسليمات تنتظر مراجعة المرشد. */
  pendingReviews: number;
  /** اعتراضات تنتظر البتّ. */
  openAppeals: number;
  milestones: {
    milestoneId: string;
    title: string;
    status: GuidanceMilestoneStatus;
    /** مراجعات انتهت بطلب تعديل. */
    failedReviews: number;
    attemptsUsed: number;
    attemptsAllowed: number;
    estimatedHours: number;
    startedAt: Date | null;
    firstSubmittedAt: Date | null;
    firstDecision: 'PASSED' | 'CHANGES_REQUESTED' | null;
  }[];
  /** جلسات غاب عنها الطالب. */
  missedSessions: { id: string; startAt: Date }[];
  project: { id: string; status: GuidanceProjectStatus; dueAt: Date | null } | null;
}

export interface RiskEvidence {
  label: string;
  value: string;
}

export interface RiskSignal {
  type: GuidanceRiskType;
  severity: GuidanceRiskSeverity;
  reason: string;
  evidence: RiskEvidence[];
  dedupeKey: string;
}

/** اليوم بتوقيت الرياض `YYYY-MM-DD`. */
export const riyadhDay = (at: Date) => new Date(at.getTime() + RIYADH_OFFSET).toISOString().slice(0, 10);

const ar = (n: number) => n.toLocaleString('ar-SA');
const dayFormat = new Intl.DateTimeFormat('ar-SA', { timeZone: 'Asia/Riyadh', weekday: 'long', day: 'numeric', month: 'long' });
/** اليوم كما يقرؤه الفريق. */
const dayLabel = (at: Date) => dayFormat.format(at);

const days = (n: number) => (n === 1 ? 'يوماً واحداً' : n === 2 ? 'يومين' : n <= 10 ? `${ar(n)} أيام` : `${ar(n)} يوماً`);

/**
 * أيام بلا نشاط بين لحظتين، بلا الأيام المستثناة (إجازات طويلة، عطل عام في المنصة):
 * الفترات المجمّدة لا تُحسب على الطالب.
 */
export function inactiveDays(since: Date, now: Date, excluded: ReadonlySet<string>): number {
  const whole = Math.floor((now.getTime() - since.getTime()) / DAY);
  if (whole <= 0) return 0;
  let skipped = 0;
  for (let i = 1; i <= whole; i += 1) {
    if (excluded.has(riyadhDay(new Date(since.getTime() + i * DAY)))) skipped += 1;
  }
  return whole - skipped;
}

const STUDENT_MILESTONE: readonly GuidanceMilestoneStatus[] = ['AVAILABLE', 'IN_PROGRESS', 'CHANGES_REQUESTED'];
const STUDENT_PROJECT: readonly GuidanceProjectStatus[] = ['ASSIGNED', 'DESIGN_CHANGES', 'BUILDING', 'CHANGES_REQUESTED'];

/** على الطالب خطوة الآن — لا ينتظر مرشده ولا الإدارة. */
export function studentHasStep(f: RiskFacts): boolean {
  if (f.pendingReviews > 0 || f.openAppeals > 0) return false;
  const milestone = f.milestones.some((m) => STUDENT_MILESTONE.includes(m.status) && (m.status !== 'CHANGES_REQUESTED' || m.attemptsUsed < m.attemptsAllowed));
  return milestone || (f.project !== null && STUDENT_PROJECT.includes(f.project.status));
}

function inactivity(f: RiskFacts, now: Date, excluded: ReadonlySet<string>): RiskSignal | null {
  const since = f.lastActivityAt ?? f.startsAt;
  // من ينتظر مرشده ليس غائباً: الغياب يُحسب حين تكون الخطوة على الطالب.
  if (!since || !studentHasStep(f)) return null;
  const idle = inactiveDays(since, now, excluded);
  if (idle < INACTIVITY_DAYS) return null;
  const weeks = Math.floor(idle / INACTIVITY_DAYS);
  return {
    type: 'INACTIVITY',
    severity: weeks >= 2 ? 'HIGH' : 'ATTENTION',
    reason: `لا نشاط من الطالب منذ ${days(idle)}`,
    evidence: [
      // من لم ينشط منذ اعتماد خطته لا «آخر نشاط» له: العدّ من بدء المدة.
      { label: f.lastActivityAt ? 'آخر نشاط' : 'بدء المدة — بلا نشاط بعده', value: dayLabel(since) },
      { label: 'أيام بلا نشاط', value: ar(idle) },
    ],
    // أسبوع غياب جديد حدثٌ جديد: يُنبَّه مرة لكل أسبوع لا مرة لكل فحص.
    dedupeKey: `inactivity:${riyadhDay(since)}:w${weeks}`,
  };
}

function failedAttempts(f: RiskFacts): RiskSignal | null {
  const stuck = f.milestones
    .filter((m) => m.status !== 'PASSED' && m.failedReviews >= FAILED_ATTEMPTS)
    .sort((a, b) => b.failedReviews - a.failedReviews)[0];
  if (!stuck) return null;
  const exhausted = stuck.attemptsUsed >= stuck.attemptsAllowed;
  return {
    type: 'FAILED_ATTEMPTS',
    severity: exhausted ? 'HIGH' : 'ATTENTION',
    reason: `${ar(stuck.failedReviews)} محاولات غير ناجحة في «${stuck.title}»`,
    evidence: [
      { label: 'المرحلة', value: stuck.title },
      { label: 'محاولات طُلب تعديلها', value: ar(stuck.failedReviews) },
      { label: 'المحاولات', value: `${ar(stuck.attemptsUsed)} من ${ar(stuck.attemptsAllowed)}` },
    ],
    dedupeKey: `failed:${stuck.milestoneId}:${stuck.failedReviews}`,
  };
}

function missedSessions(f: RiskFacts): RiskSignal | null {
  if (f.missedSessions.length < MISSED_SESSIONS) return null;
  const latest = [...f.missedSessions].sort((a, b) => b.startAt.getTime() - a.startAt.getTime())[0]!;
  const count = f.missedSessions.length;
  return {
    type: 'MISSED_SESSIONS',
    severity: count > MISSED_SESSIONS ? 'HIGH' : 'ATTENTION',
    reason: count === 2 ? 'غاب الطالب عن جلستين' : `غاب الطالب عن ${ar(count)} جلسات`,
    evidence: [
      { label: 'جلسات غاب عنها', value: ar(count) },
      { label: 'آخر غياب', value: dayLabel(latest.startAt) },
    ],
    dedupeKey: `missed:${latest.id}`,
  };
}

function rushed(f: RiskFacts): RiskSignal | null {
  const quick = f.milestones
    .filter((m) => {
      if (m.status === 'PASSED' || m.firstDecision !== 'CHANGES_REQUESTED' || !m.startedAt || !m.firstSubmittedAt) return false;
      return m.firstSubmittedAt.getTime() - m.startedAt.getTime() < m.estimatedHours * HOUR * RUSH_RATIO;
    })
    .sort((a, b) => b.firstSubmittedAt!.getTime() - a.firstSubmittedAt!.getTime())[0];
  if (!quick) return null;
  const minutes = Math.max(1, Math.round((quick.firstSubmittedAt!.getTime() - quick.startedAt!.getTime()) / 60_000));
  return {
    type: 'RUSHED_WEAK_EVIDENCE',
    severity: 'ATTENTION',
    reason: `سُلّمت «${quick.title}» بعد ${ar(minutes)} دقيقة من بدئها وطُلب تعديلها`,
    evidence: [
      { label: 'المرحلة', value: quick.title },
      { label: 'من البدء إلى التسليم', value: `${ar(minutes)} دقيقة` },
      { label: 'الوقت المقدَّر', value: `${ar(quick.estimatedHours)} ساعة` },
    ],
    dedupeKey: `rushed:${quick.milestoneId}`,
  };
}

function projectLate(f: RiskFacts, now: Date): RiskSignal | null {
  const p = f.project;
  if (!p?.dueAt || !STUDENT_PROJECT.includes(p.status)) return null;
  const late = Math.floor((now.getTime() - p.dueAt.getTime()) / DAY);
  if (late < 1) return null;
  return {
    type: 'PROJECT_LATE',
    severity: late >= PROJECT_LATE_HIGH_DAYS ? 'HIGH' : 'ATTENTION',
    reason: `تأخّر تسليم المشروع النهائي ${days(late)} عن موعده`,
    evidence: [
      { label: 'الموعد المتفق عليه', value: dayLabel(p.dueAt) },
      { label: 'أيام التأخّر', value: ar(late) },
    ],
    dedupeKey: `project-late:${p.id}:${riyadhDay(p.dueAt)}`,
  };
}

/** إشارات التعثّر القائمة الآن في اشتراك واحد — إشارة واحدة على الأكثر لكل نوع. */
export function detectRisks(f: RiskFacts, now: Date, excluded: ReadonlySet<string> = new Set()): RiskSignal[] {
  return [inactivity(f, now, excluded), failedAttempts(f), missedSessions(f), rushed(f), projectLate(f, now)].filter((s): s is RiskSignal => s !== null);
}

/** موعد المتابعة الافتراضي. */
export const defaultFollowUp = (now: Date) => new Date(now.getTime() + FOLLOW_UP_DAYS * DAY);

/** يوم المتابعة الذي اختاره المالك ← لحظته: ٩ صباحاً بتوقيت الرياض. */
export const followUpInstant = (day: string) => new Date(`${day}T06:00:00.000Z`);

/** أقصى تأجيل للمتابعة. */
export const FOLLOW_UP_MAX_DAYS = 30;

export function followUpBlock(day: string, now: Date): 'PAST' | 'TOO_FAR' | null {
  const at = followUpInstant(day);
  if (Number.isNaN(at.getTime()) || riyadhDay(at) <= riyadhDay(now)) return 'PAST';
  return at.getTime() - now.getTime() > FOLLOW_UP_MAX_DAYS * DAY ? 'TOO_FAR' : null;
}

/**
 * ما يصل الطالب: لغة مساعدة واضحة بخطوة يستطيعها — بلا تسمية «تعثّر» ولا درجة خطورة (§33).
 */
export const STUDENT_NUDGE: Record<GuidanceRiskType, { title: string; message: string }> = {
  INACTIVITY: {
    title: 'خطوتك التالية بانتظارك',
    message: 'افتح «إرشادي» لترى خطوتك التالية — وإن أوقفك شيء فمرشدك جاهز ليساعدك.',
  },
  FAILED_ATTEMPTS: {
    title: 'مرشدك يراجع معك هذه المرحلة',
    message: 'تكرار المحاولة جزء من التعلّم. سيتواصل معك مرشدك بخطوة تقرّبك من اجتيازها.',
  },
  MISSED_SESSIONS: {
    title: 'لنجد موعداً يناسبك',
    message: 'فاتتك جلسات مع مرشدك. اختر من «جلساتي مع المرشد» موعداً يناسب وقتك.',
  },
  RUSHED_WEAK_EVIDENCE: {
    title: 'خذ وقتك في هذه المرحلة',
    message: 'راجع ملاحظات مرشدك ومعايير القبول قبل إعادة التسليم — الدليل الواضح يختصر المحاولات.',
  },
  PROJECT_LATE: {
    title: 'موعد مشروعك مرّ',
    message: 'إن احتجت وقتاً أو تبسيطاً فاكتب لمرشدك — يُعدَّل الموعد بما يناسب ظرفك.',
  },
};
