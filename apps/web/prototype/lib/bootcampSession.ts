/**
 * حالة جلسة المعسكر للطالب المشترك.
 *
 * دالّة خالصة تأخذ «الآن» وسيطاً بدل قراءة الساعة بنفسها: بلا ذلك لا يمكن
 * اختبار «قبل الجلسة بربع ساعة» إلا بتزييف وقت النظام.
 *
 * ولا تُخزَّن الحالة في القاعدة: جلسة «قادمة» محفوظة تصير كاذبة بمرور الوقت
 * وحده بلا أن يكتب أحد شيئاً — وهذا هو سبب حساب حالة المعسكر نفسه اشتقاقاً.
 */

import { formatArNumber } from "./formatAr";

export type BootcampSession = {
  id: string;
  title: string;
  description?: string | null;
  startAt?: string | null;
  endAt?: string | null;
  status?: string | null;
  summary?: string | null;
  recordingUrl?: string | null;
  hasAutoRecording?: boolean;
  meetingUrl?: string | null;
  /**
   * حضور الطالب نفسه. `null` = لا صفّ مشاركة له في الجلسة. غائب في الردود
   * التي لا تخصّ طالباً بعينه.
   */
  attended?: boolean | null;
  /** رابط الجلسة موجود لكن الخادم يحجبه حتى نافذة الدخول. */
  hasMeetingLink?: boolean;
  /** EXTERNAL (رابط/ديسكورد) أو ETRA_LIVE (فصل إترا المباشر المدمج). */
  delivery?: "EXTERNAL" | "ETRA_LIVE";
};

export type SessionState =
  /** لم يُحدَّد لها موعد بعد. */
  | "UNSCHEDULED"
  | "UPCOMING"
  /** الموعد قريب — رابط الدخول يُفتح الآن. */
  | "SOON"
  | "RUNNING"
  | "ENDED"
  /** ألغاها المرشد. */
  | "CANCELLED";

/**
 * يُفتح رابط الدخول قبل الموعد بربع ساعة.
 *
 * الطالب يصل مبكّراً عادةً ليطمئنّ أن الصوت يعمل. ورابط لا يظهر إلا في
 * الثانية الأولى يجعل كل جلسة تبدأ بارتباك.
 */
const JOIN_OPENS_MS = 15 * 60 * 1000;

export function sessionState(
  session: BootcampSession,
  now: Date = new Date(),
): SessionState {
  if (session.status === "CANCELLED") return "CANCELLED";
  if (!session.startAt) return "UNSCHEDULED";

  const start = new Date(session.startAt).getTime();
  if (Number.isNaN(start)) return "UNSCHEDULED";

  /*
   * نهاية مفقودة أو غير صالحة: تُفترض ساعتان — أشيع طول لجلسة معسكر.
   *
   * و«غير صالحة» تشمل نهايةً **قبل** البداية: خطأ إدخال يقع حين يضبط المرشد
   * التاريخين ثم يعدّل أحدهما. وبلا هذا الحارس تُقرأ الجلسة «انتهت» أبداً
   * وإن لم تبدأ بعد، فيُحرم الطالب من رابط الدخول ولا يفهم لماذا.
   */
  const declaredEnd = session.endAt ? new Date(session.endAt).getTime() : NaN;
  const end =
    Number.isFinite(declaredEnd) && declaredEnd > start
      ? declaredEnd
      : start + 2 * 60 * 60 * 1000;
  const current = now.getTime();

  if (current >= end) return "ENDED";
  if (current >= start) return "RUNNING";
  if (start - current <= JOIN_OPENS_MS) return "SOON";
  return "UPCOMING";
}

/** هل يُعرض زرّ الدخول؟ */
export function canJoin(state: SessionState): boolean {
  return state === "RUNNING" || state === "SOON";
}

export const SESSION_STATE_LABELS: Record<
  SessionState,
  { text: string; tone: "brand" | "success" | "warning" | "gray" }
> = {
  UNSCHEDULED: { text: "الموعد يُعلن قريباً", tone: "gray" },
  UPCOMING: { text: "قادمة", tone: "brand" },
  SOON: { text: "تبدأ قريباً", tone: "warning" },
  RUNNING: { text: "جارية الآن", tone: "success" },
  ENDED: { text: "انتهت", tone: "gray" },
  CANCELLED: { text: "أُلغيت", tone: "gray" },
};

/**
 * الجلسة التالية التي تستحقّ إبرازها.
 *
 * الجارية أولاً ثم أقرب قادمة. والمنتهية لا تُبرز مهما قربت: الطالب يريد أن
 * يعرف إلى أين يذهب لا أين كان.
 */
export function nextSession(
  sessions: BootcampSession[],
  now: Date = new Date(),
): BootcampSession | null {
  const live = sessions.find((s) => sessionState(s, now) === "RUNNING");
  if (live) return live;

  const ahead = sessions
    .filter((s) => {
      const state = sessionState(s, now);
      return state === "SOON" || state === "UPCOMING";
    })
    .sort(
      (a, b) =>
        new Date(a.startAt ?? 0).getTime() - new Date(b.startAt ?? 0).getTime(),
    );

  return ahead[0] ?? null;
}

// ---------------------------------------------------------------------------
// خريطة المعسكر
// ---------------------------------------------------------------------------

/**
 * حالة عقدة الجلسة في الخريطة — `sessionState` مفصَّلةً لما يراه الطالب:
 * «مقفلة» قبل يومها، و«اليوم» في يومها قبل فتح الدخول، ثم «تبدأ قريباً» و«مباشر».
 */
export type RoadmapState =
  | "UNSCHEDULED"
  | "LOCKED"
  | "TODAY"
  | "SOON"
  | "LIVE"
  | "ENDED"
  | "CANCELLED";

/** اليوم التقويمي بتوقيت الرياض (YYYY-MM-DD) — «اليوم» يُقاس بيوم الطالب لا بـUTC. */
export function riyadhDay(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Riyadh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function roadmapState(
  session: BootcampSession,
  now: Date = new Date(),
): RoadmapState {
  const state = sessionState(session, now);
  if (state === "RUNNING") return "LIVE";
  if (state !== "UPCOMING") return state;
  const start = new Date(session.startAt as string);
  return riyadhDay(start) === riyadhDay(now) ? "TODAY" : "LOCKED";
}

/** الوقت الباقي على البدء بالمللي ثانية، أو `null` لجلسة بلا موعد صالح. */
export function msUntilStart(
  session: BootcampSession,
  now: Date = new Date(),
): number | null {
  if (!session.startAt) return null;
  const start = new Date(session.startAt).getTime();
  return Number.isFinite(start) ? start - now.getTime() : null;
}

const ar = formatArNumber;

/** صيغة العدد العربية: مفرد، مثنّى، جمع (٣–١٠)، تمييز مفرد (١١ فأكثر). */
function counted(
  n: number,
  forms: { one: string; two: string; few: string; many: string },
): string {
  if (n === 1) return forms.one;
  if (n === 2) return forms.two;
  if (n >= 3 && n <= 10) return `${ar(n)} ${forms.few}`;
  return `${ar(n)} ${forms.many}`;
}

const DAYS = { one: "يوم", two: "يومان", few: "أيام", many: "يوماً" };
const HOURS = { one: "ساعة", two: "ساعتان", few: "ساعات", many: "ساعة" };
const MINUTES = { one: "دقيقة", two: "دقيقتان", few: "دقائق", many: "دقيقة" };

/**
 * «٣ أيام و٤ ساعات» · «٥ ساعات و١٢ دقيقة» · «١٢ دقيقة» · «أقل من دقيقة».
 *
 * وحدتان على الأكثر: «يومان و٣ ساعات و١٤ دقيقة» دقّةٌ لا يحتاجها أحد قبل
 * يومين، وتجعل السطر يرتجف كل دقيقة. وبعد ثلاثة أيام تكفي الأيام وحدها.
 */
export function formatCountdown(ms: number): string {
  const totalMinutes = Math.max(0, Math.floor(ms / 60_000));
  if (totalMinutes < 1) return "أقل من دقيقة";
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days >= 3) return counted(days, DAYS);
  if (days > 0) {
    return hours ? `${counted(days, DAYS)} و${counted(hours, HOURS)}` : counted(days, DAYS);
  }
  if (hours > 0) {
    return minutes
      ? `${counted(hours, HOURS)} و${counted(minutes, MINUTES)}`
      : counted(hours, HOURS);
  }
  return counted(minutes, MINUTES);
}

/**
 * رقم أسبوع الجلسة من أول جلسة في المعسكر (الأسبوع ١ يبدأ بيومها).
 * الأيام تُعدّ بتوقيت الرياض، فجلسة ١١ مساءً لا تنزلق إلى أسبوع آخر.
 */
export function sessionWeek(
  session: BootcampSession,
  firstStartAt: string | null | undefined,
): number {
  if (!session.startAt || !firstStartAt) return 1;
  const toDay = (iso: string) => {
    const [y, m, d] = riyadhDay(new Date(iso)).split("-").map(Number);
    return Date.UTC(y!, m! - 1, d!) / 86_400_000;
  };
  return Math.floor((toDay(session.startAt) - toDay(firstStartAt)) / 7) + 1;
}

/**
 * أقرب لحظة قادمة تتبدّل فيها حالة جلسةٍ ما (فتح الدخول، البدء، الانتهاء).
 * منها يعرف العدّاد متى يسرّع إيقاعه، بدل مؤقّت كل ثانية طوال اليوم.
 */
export function nextBoundary(
  sessions: BootcampSession[],
  now: Date = new Date(),
): number | null {
  const current = now.getTime();
  let next: number | null = null;
  for (const session of sessions) {
    if (session.status === "CANCELLED" || !session.startAt) continue;
    const start = new Date(session.startAt).getTime();
    const declaredEnd = session.endAt ? new Date(session.endAt).getTime() : NaN;
    const end = Number.isFinite(declaredEnd) && declaredEnd > start ? declaredEnd : start + 2 * 60 * 60 * 1000;
    for (const moment of [start - JOIN_OPENS_MS, start, end]) {
      if (Number.isFinite(moment) && moment > current && (next === null || moment < next)) next = moment;
    }
  }
  return next;
}

/** عدد الجلسات المنتهية — لمؤشّر التقدّم. */
export function completedCount(
  sessions: BootcampSession[],
  now: Date = new Date(),
): number {
  return sessions.filter((s) => sessionState(s, now) === "ENDED").length;
}
