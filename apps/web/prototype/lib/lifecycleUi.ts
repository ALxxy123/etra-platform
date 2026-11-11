/**
 * عرض مدة الوصول وحالات رسائل الرحلة — منطق نقي بلا React، فيُختبر مباشرة.
 *
 * القاعدة: لا نعرض ما لا يعرفه الخادم. «قبِلها المزوّد» ليست «وصلت»، والتسجيل
 * القديم بلا مدة لا يُنسب إليه تاريخ انتهاء.
 */

export type EnrollmentAccess = {
  accessStartsAt?: string | null
  expiresAt?: string | null
  accessPolicyVersion?: string | null
  hasAccess?: boolean
  accessExpired?: boolean
}

const DAY_MS = 86_400_000

export function formatRiyadhDate(value: string): string {
  return new Intl.DateTimeFormat('ar-SA', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Riyadh',
    calendar: 'gregory',
    numberingSystem: 'arab',
  }).format(new Date(value))
}

export function formatRiyadhDateTime(value: string): string {
  return new Intl.DateTimeFormat('ar-SA', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Riyadh',
    calendar: 'gregory',
    numberingSystem: 'arab',
  }).format(new Date(value))
}

export type AccessSummary = {
  kind: 'active' | 'ending' | 'expired' | 'legacy'
  label: string
  /** الأيام المتبقية (بالتقريب للأعلى) — للتسجيل الساري ذي المدة */
  daysLeft: number | null
}

/**
 * سطر حالة الوصول. «ينتهي قريباً» في آخر ١٤ يوماً — المدة نفسها التي تبدأ
 * عندها رسائل التذكير، فلا تقول الواجهة شيئاً ويقول البريد غيره.
 */
export function accessSummary(access: EnrollmentAccess, now = new Date()): AccessSummary {
  if (!access.expiresAt) {
    return { kind: 'legacy', label: 'وصولك وفق شروط تسجيلك السابق', daysLeft: null }
  }
  const date = formatRiyadhDate(access.expiresAt)
  const left = new Date(access.expiresAt).getTime() - now.getTime()
  if (access.accessExpired || left <= 0) {
    return { kind: 'expired', label: `انتهى الوصول في ${date}`, daysLeft: null }
  }
  const daysLeft = Math.ceil(left / DAY_MS)
  if (daysLeft <= 14) {
    return {
      kind: 'ending',
      label: `ينتهي الوصول في ${date} — ${daysLabel(daysLeft)}`,
      daysLeft,
    }
  }
  return { kind: 'active', label: `ينتهي الوصول في ${date}`, daysLeft }
}

/** «بقي يوم واحد» / «بقي يومان» / «بقي ٥ أيام» / «بقي ١٢ يوماً». */
export function daysLabel(days: number): string {
  const n = days.toLocaleString('ar-SA')
  if (days === 1) return 'بقي يوم واحد'
  if (days === 2) return 'بقي يومان'
  if (days <= 10) return `بقي ${n} أيام`
  return `بقي ${n} يوماً`
}

export type LifecycleStatus =
  | 'SCHEDULED'
  | 'PROCESSING'
  | 'ACCEPTED'
  | 'DRY_RUN'
  | 'CANCELLED'
  | 'FAILED'
  | 'UNCERTAIN'

type Tone = 'brand' | 'success' | 'warning' | 'error' | 'gray' | 'info'

export const LIFECYCLE_STATUS: Record<LifecycleStatus, { label: string; tone: Tone; hint: string }> = {
  SCHEDULED: { label: 'مجدولة', tone: 'info', hint: 'تنتظر موعدها أو دورها في المعالج.' },
  PROCESSING: { label: 'قيد الإرسال', tone: 'info', hint: 'محجوزة لعامل الإرسال الآن.' },
  ACCEPTED: {
    label: 'قبِلها المزوّد',
    tone: 'success',
    hint: 'قبِلها مزوّد البريد. لا يعني ذلك بالضرورة وصولها إلى صندوق المستلم.',
  },
  DRY_RUN: { label: 'محاكاة', tone: 'gray', hint: 'اجتازت فحوص الأهلية في وضع المحاكاة ولم تُرسل.' },
  CANCELLED: { label: 'أُلغيت', tone: 'gray', hint: 'لم تعد مستحقة وقت الإرسال — السبب في العمود المجاور.' },
  FAILED: { label: 'فشلت', tone: 'error', hint: 'رفضها المزوّد بعد استنفاد المحاولات. يمكن إعادتها.' },
  UNCERTAIN: {
    label: 'نتيجة ملتبسة',
    tone: 'warning',
    hint: 'انقطع الاتصال بعد بدء الإرسال — قد تكون وصلت. راجع سجل المزوّد قبل أي إعادة.',
  },
}

export function lifecycleStatusLabel(status: string): string {
  return LIFECYCLE_STATUS[status as LifecycleStatus]?.label ?? status
}

export const LIFECYCLE_CATEGORY: Record<string, { label: string; tone: Tone }> = {
  SERVICE: { label: 'خدمة', tone: 'brand' },
  REMINDER: { label: 'تذكير', tone: 'info' },
  MOTIVATION: { label: 'متابعة', tone: 'warning' },
}

export const LIFECYCLE_MODE: Record<string, { label: string; tone: Tone; description: string }> = {
  off: {
    label: 'متوقف',
    tone: 'gray',
    description:
      'لا يُكتشف شيء ولا يُرسل شيء. شغّله بضبط LIFECYCLE_MODE على الخادم: dry-run للمحاكاة أولاً ثم live.',
  },
  'dry-run': {
    label: 'محاكاة بلا إرسال',
    tone: 'warning',
    description:
      'تُنشأ الرسائل وتُفحص أهليتها وتظهر في السجل بحالة «محاكاة»، ولا يُستدعى مزوّد البريد. راجع الأعداد ثم انتقل إلى live.',
  },
  live: {
    label: 'إرسال فعلي',
    tone: 'success',
    description: 'الرسائل تُرسل للمستخدمين وفق القواعد المفعّلة أدناه.',
  },
}

export type PreferenceKey = 'reminders' | 'motivation' | 'news'

export const PREFERENCE_COPY: Array<{ key: PreferenceKey; title: string; description: string }> = [
  {
    key: 'reminders',
    title: 'تذكيرات التعلّم والشراء',
    description: 'تشمل المهام والجلسات والتسجيلات وعمليات الشراء غير المكتملة. ينطبق هذا الاختيار أيضًا على تذكير واتساب الذي توافق عليه عند الدفع.',
  },
  {
    key: 'motivation',
    title: 'رسائل المتابعة والملخص الأسبوعي',
    description:
      'تذكير لطيف إن توقّف تعلّمك، وملخص واحد كل أحد لتقدّمك في معسكراتك. لا تزيد على رسالة في اليوم وثلاث في الأسبوع.',
  },
  {
    key: 'news',
    title: 'إعلانات المنصة بالبريد',
    description: 'الإعلانات التي تنشرها إدارة إترا. تبقى ظاهرة لك داخل المنصة في كل الأحوال.',
  },
]

export function preferenceTitle(key: string): string {
  return PREFERENCE_COPY.find((item) => item.key === key)?.title ?? 'هذه الرسائل'
}
