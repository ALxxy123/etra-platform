/**
 * حالة جلسة المعسكر للطالب المشترك.
 *
 * دالّة خالصة تأخذ «الآن» وسيطاً بدل قراءة الساعة بنفسها: بلا ذلك لا يمكن
 * اختبار «قبل الجلسة بربع ساعة» إلا بتزييف وقت النظام.
 *
 * ولا تُخزَّن الحالة في القاعدة: جلسة «قادمة» محفوظة تصير كاذبة بمرور الوقت
 * وحده بلا أن يكتب أحد شيئاً — وهذا هو سبب حساب حالة المعسكر نفسه اشتقاقاً.
 */

export type BootcampSession = {
  id: string;
  title: string;
  description?: string | null;
  startAt?: string | null;
  endAt?: string | null;
  status?: string | null;
  summary?: string | null;
  recordingUrl?: string | null;
  meetingUrl?: string | null;
  /**
   * حضور الطالب نفسه. `null` = لا صفّ مشاركة له في الجلسة. غائب في الردود
   * التي لا تخصّ طالباً بعينه.
   */
  attended?: boolean | null;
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

/** عدد الجلسات المنتهية — لمؤشّر التقدّم. */
export function completedCount(
  sessions: BootcampSession[],
  now: Date = new Date(),
): number {
  return sessions.filter((s) => sessionState(s, now) === "ENDED").length;
}
