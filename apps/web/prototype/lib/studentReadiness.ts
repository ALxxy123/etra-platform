/**
 * تقرير جاهزية شهادة الطالب في واجهة الأدمن — أنواع الردّ وتسمياته ودوال
 * نقيّة تُختبر بلا متصفّح.
 *
 * الحكم نفسه يُحسب في الخادم (`certificate-readiness.ts`)؛ هنا العرض فقط:
 * تسمية الحالة ولونها، وعدّ الجدول، ورسالة جاهزة تُرسل للطالب على واتساب.
 */

export type ReadinessOwner = "STUDENT" | "MENTOR" | "ADMIN"
export type ReadinessStatus =
  | "ISSUED"
  | "REVOKED"
  | "BLOCKED"
  | "MANUAL_OK"
  | "AWAITING_NAME"
  | "READY"
export type CheckState = "PASS" | "FAIL" | "WAIT" | "SKIP"
export type CheckScope = "ALWAYS" | "AUTO_ONLY" | "CLAIM_ONLY"
export type WorkState = "MISSING" | "DRAFT" | "RETURNED" | "SUBMITTED" | "REVIEWED" | "GRADED"
export type SessionState = "ATTENDED" | "ABSENT" | "UPCOMING" | "CANCELLED" | "INVALID_STATUS"

export type ReadinessCounts = {
  requiredTotal: number
  requiredDone: number
  projectsTotal: number
  projectsPassed: number
  sessionsElapsed: number
  sessionsAttended: number
}

/** سطر الجدول — `GET /certificates/admin/bootcamps/:id/readiness`. */
export type ReadinessSummary = {
  enrollmentId: string
  status: ReadinessStatus
  headline: string
  manualIssuable: boolean
  waitingOn: ReadinessOwner[]
  blockers: number
  counts: ReadinessCounts
}

export type ReadinessCheck = {
  key: string
  label: string
  state: CheckState
  scope: CheckScope
  detail: string
  owner: ReadinessOwner | null
}

export type ReadinessWorkItem = {
  id: string
  title: string
  kind: "HOMEWORK" | "PROJECT"
  isRequired: boolean
  maxScore: number
  dueAt: string | null
  state: WorkState
  countsForCertificate: boolean
  blocking: boolean
  owner: ReadinessOwner | null
  note: string
  submission: {
    status: string
    score: number | null
    certificatePassed: boolean | null
    submittedAt: string | null
    reviewedAt: string | null
    feedback: string | null
  } | null
}

export type ReadinessSession = {
  id: string
  title: string
  startAt: string
  endAt: string
  state: SessionState
}

/** التقرير الكامل — `GET /certificates/admin/enrollments/:id/readiness`. */
export type StudentReadinessReport = {
  enrollmentId: string
  course: { id: string; title: string; deliveryMode: string; endsAt: string | null }
  enrollment: {
    status: string
    hasAccess: boolean
    enrolledAt: string
    completedAt: string | null
    expiresAt: string | null
    progressPercent: number
    confirmedName: string | null
    manualPending: boolean
    feedbackAt: string | null
  }
  certificate: { id: string; status: string; certificateNumber: string; issuedAt: string } | null
  readiness: {
    status: ReadinessStatus
    headline: string
    manualIssuable: boolean
    autoIssuable: boolean
    waitingOn: ReadinessOwner[]
    checks: ReadinessCheck[]
    nextSteps: { owner: ReadinessOwner; text: string }[]
    work: ReadinessWorkItem[]
    sessions: ReadinessSession[]
    counts: ReadinessCounts
  }
  student: {
    id: string
    fullName: string | null
    email: string | null
    phone: string | null
    lastLoginAt: string | null
  } | null
  payments: {
    id: string
    status: string
    amount: number
    provider: string
    paidAt: string | null
    refundedAt: string | null
    createdAt: string
  }[]
  quizzes: {
    id: string
    title: string
    passingScore: number
    attempts: number
    bestScore: number | null
    passed: boolean
  }[]
  lessons: { id: string; title: string; moduleTitle: string; status: string }[]
  official: { manual: string | null; automatic: string | null; consistent: boolean }
}

type Tone = "brand" | "success" | "warning" | "error" | "gray" | "info"

export const OWNER_LABELS: Record<ReadinessOwner, string> = {
  STUDENT: "الطالب",
  MENTOR: "المرشد",
  ADMIN: "الإدارة",
}

export const STATUS_LABELS: Record<ReadinessStatus, string> = {
  ISSUED: "صادرة",
  REVOKED: "مسحوبة",
  BLOCKED: "ناقصة",
  MANUAL_OK: "قرارك",
  AWAITING_NAME: "تأكيد الاسم",
  READY: "جاهزة",
}

export function statusTone(status: ReadinessStatus): Tone {
  switch (status) {
    case "ISSUED":
    case "READY":
      return "success"
    case "BLOCKED":
      return "error"
    case "MANUAL_OK":
    case "AWAITING_NAME":
      return "warning"
    case "REVOKED":
      return "gray"
  }
}

export const WORK_STATE_LABELS: Record<WorkState, string> = {
  MISSING: "لم يُسلَّم",
  DRAFT: "مسودة لم تُرسل",
  RETURNED: "أُعيد للتعديل",
  SUBMITTED: "بانتظار المرشد",
  REVIEWED: "مراجعة أوّلية",
  GRADED: "قُيّم نهائياً",
}

export const SESSION_STATE_LABELS: Record<SessionState, string> = {
  ATTENDED: "حضر",
  ABSENT: "غاب",
  UPCOMING: "لم تنتهِ",
  CANCELLED: "ملغاة",
  INVALID_STATUS: "«لم يحضر أحد»",
}

export function sessionTone(state: SessionState): Tone {
  if (state === "ATTENDED") return "success"
  if (state === "ABSENT" || state === "INVALID_STATUS") return "error"
  if (state === "UPCOMING") return "info"
  return "gray"
}

export const CHECK_ICONS: Record<CheckState, string> = {
  PASS: "✓",
  FAIL: "✕",
  WAIT: "…",
  SKIP: "—",
}

export const SCOPE_NOTES: Record<CheckScope, string | null> = {
  ALWAYS: null,
  AUTO_ONLY: "يتجاوزه زرّ «تسليم شهادة»",
  CLAIM_ONLY: "لاستلام الطالب بنفسه فقط",
}

/** سطر قصير في خلية الجدول: الحالة، وعلى من الخطوة إن كانت ناقصة. */
export function summaryLine(row: ReadinessSummary): string {
  if (row.status === "BLOCKED" && row.waitingOn.length)
    return `على ${row.waitingOn.map((o) => OWNER_LABELS[o]).join(" و")}`
  if (row.status === "MANUAL_OK") return "الحضور أو الدروس ناقصة"
  if (row.status === "AWAITING_NAME") return "ينتظر تأكيد الاسم"
  return ""
}

export type ReadinessBucket = "READY" | "ADMIN" | "STUDENT" | "MENTOR" | "ISSUED"

export const BUCKET_LABELS: [ReadinessBucket, string][] = [
  ["READY", "جاهزة للإصدار"],
  ["ADMIN", "تنتظر قرارك"],
  ["STUDENT", "تنتظر الطالب"],
  ["MENTOR", "تنتظر المرشد"],
  ["ISSUED", "صادرة"],
]

/** في أيّ صندوق يقع الطالب — صفّ واحد قد يقع في أكثر من صندوق. */
export function inBucket(row: ReadinessSummary, bucket: ReadinessBucket): boolean {
  switch (bucket) {
    case "ISSUED":
      return row.status === "ISSUED"
    case "READY":
      return row.status === "READY"
    case "ADMIN":
      return row.status === "MANUAL_OK" || (row.status === "BLOCKED" && row.waitingOn.includes("ADMIN"))
    case "STUDENT":
      return row.status === "AWAITING_NAME" || (row.status === "BLOCKED" && row.waitingOn.includes("STUDENT"))
    case "MENTOR":
      return row.status === "BLOCKED" && row.waitingOn.includes("MENTOR")
  }
}

export function bucketCounts(rows: ReadinessSummary[]): Record<ReadinessBucket, number> {
  const counts = { READY: 0, ADMIN: 0, STUDENT: 0, MENTOR: 0, ISSUED: 0 }
  for (const row of rows)
    for (const [bucket] of BUCKET_LABELS) if (inBucket(row, bucket)) counts[bucket] += 1
  return counts
}

/**
 * رسالة جاهزة تُرسل للطالب (واتساب أو بريد): ما الذي عليه هو بالتحديد، وما
 * الذي ينتظر غيره — بلا مصطلحات داخلية ولا أسماء حالات.
 */
export function studentMessage(report: StudentReadinessReport): string {
  const name = report.student?.fullName?.trim().split(/\s+/)[0]
  const greeting = name ? `مرحباً ${name}،` : "مرحباً،"
  const course = `«${report.course.title}»`
  const { readiness } = report

  if (readiness.status === "ISSUED")
    return `${greeting}\nشهادتك في ${course} صادرة ✅ تجدها في صفحة «شهاداتي» على المنصة.`
  if (readiness.status === "AWAITING_NAME")
    return `${greeting}\nشهادتك في ${course} جاهزة 🎉 بقي أن تؤكّد اسمك المطبوع من صفحة «شهاداتي» على المنصة لتصدر فوراً.`
  if (readiness.status === "READY" || readiness.status === "MANUAL_OK")
    return `${greeting}\nراجعنا ملفّك في ${course}: كل المطلوب منك مكتمل، ونصدر شهادتك الآن.`
  if (readiness.status === "REVOKED")
    return `${greeting}\nشهادتك في ${course} مسحوبة. تواصل معنا لمعرفة التفاصيل.`

  const mine = readiness.work.filter((w) => w.blocking && w.owner === "STUDENT")
  const mentor = readiness.work.filter((w) => w.blocking && w.owner === "MENTOR")
  const lines = [greeting, `راجعنا ملفّك في ${course} على المنصة:`]
  if (mine.length) {
    lines.push("", "المطلوب منك:")
    for (const item of mine) {
      const why =
        item.state === "RETURNED"
          ? `أعاده المرشد للتعديل${item.submission?.feedback ? ` (ملاحظته: ${item.submission.feedback.trim()})` : ""} — عدّله وأعد إرساله`
          : item.state === "DRAFT"
            ? "بدأته ولم تضغط «إرسال»"
            : "لم يصلنا تسليمه على المنصة"
      lines.push(`• ${item.title}: ${why}`)
    }
    lines.push("", "التسليم يكون من صفحة «الواجبات والاختبارات» في المنصة — الإرسال خارجها لا يُحتسب.")
  }
  if (mentor.length) {
    lines.push(
      "",
      `${mentor.map((m) => `«${m.title}»`).join("، ")} ${mentor.length > 1 ? "وصلت وتنتظر" : "وصل وينتظر"} تقييم المرشد — نتابع معه.`,
    )
  }
  if (!mine.length && !mentor.length) lines.push("", "بقيت إجراءات إدارية من جهتنا، ونبلغك فور انتهائها.")
  else if (mine.length) lines.push("", "بعدها تصدر شهادتك مباشرة بإذن الله.")
  return lines.join("\n")
}
