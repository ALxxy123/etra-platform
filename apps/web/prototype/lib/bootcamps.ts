/**
 * المعسكرات كما يعيدها الخادم.
 *
 * الحالة والمقاعد والاسترداد كلها **محسوبة على الخادم** لا هنا: الوقت في
 * متصفّح الزائر قد يكون خاطئاً أو مُعدَّلاً، ومعسكر «مفتوح التسجيل» بحساب
 * جهازه وحده يعني ضغطة شراء ترتدّ بخطأ.
 */

import { formatArNumber } from './formatAr'
import type { BootcampPartner } from './partners'

export type BootcampState =
  | 'UNSCHEDULED'
  /** مسجّل بلا مواعيد — يبدأه المشتري فوراً. */
  | 'AVAILABLE'
  | 'UPCOMING'
  | 'RUNNING'
  | 'ENDED'

export type BootcampDeliveryMode = 'LIVE' | 'RECORDED'

export type BootcampMentor = {
  id: string
  fullName: string
  avatarUrl: string | null
  /** نبذة الأدمن عن المرشد — تُعرض في صفحة المرشدين الرئيسية. */
  bio?: string | null
  /**
   * نشره الأدمن في صفحة «مرشدو إترا». قد يغيب من استجابة قديمة، وعندها
   * لا يُعرض: صمتُ الباكند ليس إذناً بالنشر.
   */
  publishedOnLanding?: boolean
}

export type BootcampReview = {
  id: string
  /** الاسم الأول وحده — ما وافق الخرّيج على نشره. */
  name: string
  rating: number
  text: string
  writtenAt: string
}

export type Bootcamp = {
  state: BootcampState
  enrollmentOpen: boolean
  closedReason: 'SOLD_OUT' | 'ENROLLMENT_CLOSED' | null
  seatsLeft: number | null
  seatsTaken: number
  refundable: boolean
  mentor: BootcampMentor | null
  /**
   * الجهات الشريكة بترتيب العرض. اختيارية: استجابة أقدم من الحقل لا تحملها،
   * وغيابها يُقرأ «بلا شريك» — لا تُخترع شراكة.
   */
  partners?: BootcampPartner[]
  curriculum?: Array<{
    id: string
    title: string
    lessons: Array<{
      id: string
      title: string
      durationSeconds: number
      /** درس معاينة مجانية يُفتح بلا حساب؛ غيابه (استجابة أقدم) = ليس معاينة. */
      isPreview?: boolean
    }>
  }>
  /**
   * تقييم الخرّيجين من استبيان الختام — يحسبه الخادم ولا يرسله إلا إذا بلغت
   * الردود حدّ النشر. غيابه أو `null` = لا يُعرض شيء.
   */
  rating?: { average: number; count: number; skillsFullyPercent: number } | null
  /**
   * آراء كتبها الخرّيجون للنشر واعتمدها الأدمن — صفحة التفاصيل فقط. الخادم
   * يرسل أحدثها بحدّ، و`reviewsTotal` عدد المعتمد كله. غيابها = لا قسم.
   */
  reviews?: BootcampReview[]
  reviewsTotal?: number
  /** لا يصل إلا لمن اشترى */
  discordUrl: string | null
  course: {
    id: string
    /** قد يغيب من استجابة قديمة؛ عندها لا تُخترع شارة «جديد». */
    createdAt?: string
    title: string
    slug: string
    shortDescription: string | null
    description: string | null
    thumbnailUrl: string | null
    price: string | number
    compareAtPrice: string | number | null
    isFree: boolean
    level: string
    durationMinutes: number
    startsAt: string | null
    endsAt: string | null
    seats: number | null
    /**
     * اختياريان: استجابة خادم أقدم من الحقلين لا تحملهما، ولا يصحّ أن نخترع
     * لها نوعاً. الغياب يُقرأ `LIVE` و`false` — وهو ما كان عليه كل معسكر.
     */
    deliveryMode?: BootcampDeliveryMode | null
    comingSoon?: boolean | null
    /**
     * مميزات المعسكر كما يكتبها الأدمن. اختيارية: استجابة قديمة لا تحملها
     * ولا يُعرض قسمٌ فارغ لغيابها.
     */
    features?: string[] | null
    /** الأسئلة الشائعة بترتيب الأدمن — غيابها يعني بلا قسم. */
    faqs?: Array<{ question: string; answer: string }> | null
    /**
     * هل يمنح المعسكر شهادة إتمام؟ اختياري لاستجابة أقدم من الحقل، وغيابه
     * لا يُقرأ «نعم» في العرض: لا نَعِد الزائر بما لم يقله الخادم.
     */
    hasCertificate?: boolean | null
    /**
     * موضعه في ترتيب الأدمن لواجهة العرض. `null` = بلا ترتيب يدوي (يأتي بعد
     * المرتَّبة). اختياري لاستجابة أقدم من الحقل. القائمة تصل مرتّبة من
     * الخادم أصلاً؛ الحقل لا يُقرأ إلا في شاشة الترتيب.
     */
    catalogPosition?: number | null
    /**
     * الحقول أدناه يعيدها الخادم لكل معسكر، ولا تُقرأ إلا في لوحتي الأدمن
     * والمرشد — الصفحة العامة لا تعرض مسودّة ولا موعد إقفال.
     */
    status?: string
    kind?: string
    mentorId?: string | null
    enrollmentClosesAt?: string | null
    discordUrl?: string | null
  }
}

/** نسبة الخصم للشارة — تُحسب ولا تُخزَّن حتى لا تتناقض مع السعرين. */
export function discountPercent(bootcamp: Bootcamp): number | null {
  const price = Number(bootcamp.course.price)
  const compareAt = Number(bootcamp.course.compareAtPrice ?? 0)
  if (!compareAt || compareAt <= price) return null
  return Math.round(((compareAt - price) / compareAt) * 100)
}

/** «٨ ديسمبر» — بتوقيت الرياض دائماً: الموعد واحد لا يتغيّر بجهاز القارئ. */
export function formatBootcampDate(iso: string | null): string {
  if (!iso) return ''
  return new Intl.DateTimeFormat('ar-SA', {
    day: 'numeric',
    month: 'long',
    timeZone: 'Asia/Riyadh',
    calendar: 'gregory',
    numberingSystem: 'arab',
  }).format(new Date(iso))
}

/** «٨ ديسمبر ٨:٠٠ م» — للجداول واللوحات حيث الساعة تفرق. */
export function formatBootcampDateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('ar-SA', {
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Riyadh',
    calendar: 'gregory',
    numberingSystem: 'arab',
  }).format(date)
}

/** هل هذا معسكر محتواه مسجّل جاهز؟ */
export function isRecordedBootcamp(bootcamp: Bootcamp): boolean {
  return bootcamp.course.deliveryMode === 'RECORDED'
}

/**
 * مدى مواعيد المعسكر، أو `null` إن لم يضبط الأدمن تاريخ بداية.
 *
 * `null` لا نصّاً بديلاً: «التواريخ قريباً» على معسكر مسجّل انتظارٌ لا ينتهي —
 * لا مواعيد له أصلاً — وعلى معسكر مباشر لم يُجدول بعدُ وعدٌ لا يقابله شيء.
 * والمستدعي هو من يقرّر: يُخفي الصفّ كلَّه بدل أن يملأه بانتظار.
 */
export function formatBootcampRange(bootcamp: Bootcamp): string | null {
  const { startsAt, endsAt } = bootcamp.course
  if (!startsAt) return null
  const from = formatBootcampDate(startsAt)
  return endsAt ? `${from} — ${formatBootcampDate(endsAt)}` : from
}

/** ما يظهر على البطاقة: الحالة أولاً، فالندرة، فالخصم. */
export function bootcampBadge(
  bootcamp: Bootcamp,
): { text: string; tone: 'brand' | 'success' | 'warning' | 'gray' } | null {
  // «قريباً» شارة إعلان لا إقفال — التسجيل المبكر مفتوح فيها. تسبق شارات
  // الحالة لأنها قرار الأدمن، لكن إن أُقفل التسجيل فعلاً (مقاعد/موعد) فالإقفال
  // أهمّ للزائر من الإعلان.
  if (bootcamp.course.comingSoon && bootcamp.enrollmentOpen) {
    return { text: 'قريباً', tone: 'brand' }
  }
  if (bootcamp.state === 'RUNNING') return { text: 'جارٍ الآن', tone: 'success' }
  /*
   * «متاح الآن» للمسجّل أصلاً، و«مسجَّل — تسجيلات» لمباشرٍ انتهى بثّه.
   * النصّان متمايزان عمداً: الأول منتج مكتمل صُمّم ليُشاهَد بالوتيرة الذاتية،
   * والثاني أثرٌ لجلسات فاتت — ولو تشابها لظنّ المشتري أنه فاته شيء.
   */
  if (bootcamp.state === 'AVAILABLE') {
    return { text: 'مسجّل — متاح الآن', tone: 'success' }
  }
  if (bootcamp.state === 'ENDED') return { text: 'مسجَّل — تسجيلات', tone: 'gray' }
  if (bootcamp.closedReason === 'SOLD_OUT') {
    return { text: 'اكتملت المقاعد', tone: 'gray' }
  }
  if (bootcamp.closedReason === 'ENROLLMENT_CLOSED') {
    return { text: 'أُغلق التسجيل', tone: 'gray' }
  }
  // الندرة تُذكر حين تكون حقيقية فقط — «باقي مقعدان» وهي ٤٠ تُفقد الثقة.
  // الرقم بالأرقام العربية كبقيّة الصفحة: شارةٌ بـ«3» فوق بطاقةٍ بـ«٣» تبدو
  // كأنها من موقعين.
  if (bootcamp.seatsLeft !== null && bootcamp.seatsLeft <= 5) {
    return {
      text: `باقي ${formatArNumber(bootcamp.seatsLeft)} مقاعد`,
      tone: 'warning',
    }
  }
  const off = discountPercent(bootcamp)
  return off ? { text: `خصم ${off}%`, tone: 'brand' } : null
}
