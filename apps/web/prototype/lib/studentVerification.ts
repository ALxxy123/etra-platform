/**
 * التوثيق الطلابي في الواجهة — أنواع ودوال خالصة.
 *
 * ⚠️ **لا تحسب هذه الوحدة خصماً ولا تعرفه.** نسبة الخصم تصل من الخادم في
 * `myStatus.discountPct` لغرض العرض فقط، وتطبيقها يجري في `/payments/quote`.
 * أي حساب هنا كان سينتج رقماً ثانياً يخالف ما يُحاسَب به العميل.
 */

export type VerificationMethod = 'UNIVERSITY_EMAIL' | 'MANUAL_PROOF' | null

export type StudentStatus = {
  verified: boolean
  studentEmail: string | null
  verifiedAt: string | null
  verifiedUntil: string | null
  method: VerificationMethod
  university: { id: string; name: string } | null
  /** للعرض فقط — الخصم يُحسب على الخادم. */
  discountPct: number
  pendingProof: {
    id: string
    createdAt: string
    universityNameRaw: string | null
  } | null
}

export type SupportedUniversity = { id: string; name: string; slug: string }

export const NO_UNIVERSITIES: SupportedUniversity[] = []

/**
 * مراحل الشاشة. مشتقّة من حالة الخادم لا محفوظة في الواجهة: حالة محفوظة
 * محلياً تفترق عن الخادم بعد إعادة تحميل، فيرى الموثَّق شاشة إدخال بريد.
 */
export type VerificationStage =
  | 'verified'
  | 'pending-proof'
  | 'awaiting-code'
  | 'unsupported'
  | 'idle'

export function stageOf(
  status: StudentStatus | null,
  local: { codeRequested: boolean; unsupported: boolean },
): VerificationStage {
  if (status?.verified) return 'verified'
  if (status?.pendingProof) return 'pending-proof'
  if (local.unsupported) return 'unsupported'
  if (local.codeRequested) return 'awaiting-code'
  return 'idle'
}

/** تحقّق مبدئي من صيغة البريد قبل إزعاج الخادم. */
export function validateUniversityEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase()
  if (!email) return 'اكتب بريدك الجامعي.'
  // فحص متساهل عمداً: الصرامة هنا ترفض عناوين جامعية مشروعة، والخادم هو
  // من يبتّ في النطاق فعلاً.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return 'صيغة البريد غير صحيحة.'
  }
  return null
}

/** ستّ خانات بالضبط — نفس شرط الخادم. */
export function validateCode(raw: string): string | null {
  const code = raw.trim()
  if (!/^\d{6}$/.test(code)) return 'الرمز ستّة أرقام.'
  return null
}

/**
 * عدّاد التهدئة كنصّ. **١٢٠ ثانية تطابق `RESEND_COOLDOWN_MS` في
 * `student-verification.service.ts`** — أي تغيير هناك يقابله تغيير هنا،
 * وإلا عرضت الواجهة زرّاً يُرفض نداؤه.
 */
export const RESEND_COOLDOWN_SECONDS = 120

export function formatCooldown(seconds: number): string {
  if (seconds <= 0) return ''
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return m > 0 ? `${m}:${String(s).padStart(2, '0')}` : `${s}`
}

/** تاريخ انتهاء الصلاحية بالعربية — أو فراغ إن غاب أو فسد. */
export function formatVerifiedUntil(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('ar-SA', {
    timeZone: 'Asia/Riyadh',
    calendar: 'gregory',
    numberingSystem: 'arab',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date)
}

export function methodLabel(method: VerificationMethod): string {
  if (method === 'UNIVERSITY_EMAIL') return 'بالبريد الجامعي'
  if (method === 'MANUAL_PROOF') return 'بإثبات مُراجَع'
  return ''
}

// ───────────────────────── علامة «طالب موثَّق» ─────────────────────────

/**
 * كم يوماً قبل الانتهاء تتحوّل العلامة إلى تنبيه.
 *
 * التوثيق ينتهي بصمت اليوم: يشتري الطالب بعد الانتهاء بالسعر الكامل ولا يفهم
 * لماذا. شهر يكفي لإعادة التوثيق قبل أن يقع ذلك.
 */
export const EXPIRY_WARNING_DAYS = 30

/** الأيام المتبقّية حتى تاريخ ISO — أو `null` إن غاب أو فسد. */
export function daysUntil(iso: string | null, now: Date = new Date()): number | null {
  if (!iso) return null
  const target = new Date(iso)
  if (Number.isNaN(target.getTime())) return null
  const ms = target.getTime() - now.getTime()
  return Math.ceil(ms / 86_400_000)
}

/**
 * العلامة التي تُعرض للطالب الموثَّق في أنحاء المنصة.
 *
 * ⚠️ **لا تقرّر استحقاقاً.** `status.verified` تأتي من `isStudentActive` على
 * الخادم (تشترط وجود تاريخ انتهاء ولم يمضِ). ما هنا صياغةُ ما قرّره الخادم،
 * والخصم نفسه يُطرح في `PricingService` وحده.
 */
export type StudentMark = {
  tone: 'success' | 'warning'
  /** «طالب جامعي موثَّق» */
  label: string
  /**
   * «خصم ٢٠٪ مفعّل» — النسبة من الخادم لا من نصّ مكتوب. تبقى فارغة إن أوقف
   * الأدمن الخصم: «خصم ٠٪ مفعّل» أسوأ من الصمت، والتوثيق نفسه يبقى صحيحاً.
   */
  discountLabel: string
  /** تنبيه قرب الانتهاء — فارغ ما دامت المدة مريحة. */
  expiryNote: string
}

export function studentMark(
  status: StudentStatus | null,
  now: Date = new Date(),
  formatPercent: (pct: number) => string = (pct) => `${pct}%`,
): StudentMark | null {
  if (!status?.verified) return null

  const discountLabel =
    status.discountPct > 0 && status.discountPct <= 100
      ? `خصم ${formatPercent(status.discountPct)} مفعّل`
      : ''

  const remaining = daysUntil(status.verifiedUntil, now)
  /*
   * الانتهاء اليوم أو غداً ما زال سارياً على الخادم، فالعلامة تُعرض — لكن
   * بنبرة تنبيه. والأيام السالبة لا تصل هنا أصلاً (`verified` كانت ستكون
   * false)، وتُعامل احتياطاً معاملة الوشيك لا معاملة المريح.
   */
  const expiring = remaining !== null && remaining <= EXPIRY_WARNING_DAYS

  return {
    tone: expiring ? 'warning' : 'success',
    label: 'طالب جامعي موثَّق',
    discountLabel,
    expiryNote: expiring ? 'قارب توثيقك على الانتهاء — جدّده ليستمر خصمك.' : '',
  }
}
