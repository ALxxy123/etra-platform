/**
 * المعسكرات كما يعيدها الخادم.
 *
 * الحالة والمقاعد والاسترداد كلها **محسوبة على الخادم** لا هنا: الوقت في
 * متصفّح الزائر قد يكون خاطئاً أو مُعدَّلاً، ومعسكر «مفتوح التسجيل» بحساب
 * جهازه وحده يعني ضغطة شراء ترتدّ بخطأ.
 */

export type BootcampState = 'UNSCHEDULED' | 'UPCOMING' | 'RUNNING' | 'ENDED'

export type BootcampMentor = {
  id: string
  fullName: string
  avatarUrl: string | null
}

export type Bootcamp = {
  state: BootcampState
  enrollmentOpen: boolean
  closedReason: 'SOLD_OUT' | 'ENROLLMENT_CLOSED' | null
  seatsLeft: number | null
  seatsTaken: number
  refundable: boolean
  mentor: BootcampMentor | null
  /** لا يصل إلا لمن اشترى */
  discordUrl: string | null
  course: {
    id: string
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
    numberingSystem: 'latn',
  }).format(new Date(iso))
}

export function formatBootcampRange(bootcamp: Bootcamp): string {
  const { startsAt, endsAt } = bootcamp.course
  if (!startsAt) return 'التواريخ قريباً'
  const from = formatBootcampDate(startsAt)
  return endsAt ? `${from} — ${formatBootcampDate(endsAt)}` : from
}

/** ما يظهر على البطاقة: الحالة أولاً، فالندرة، فالخصم. */
export function bootcampBadge(
  bootcamp: Bootcamp,
): { text: string; tone: 'brand' | 'success' | 'warning' | 'gray' } | null {
  if (bootcamp.state === 'RUNNING') return { text: 'جارٍ الآن', tone: 'success' }
  if (bootcamp.state === 'ENDED') return { text: 'مسجَّل — تسجيلات', tone: 'gray' }
  if (bootcamp.closedReason === 'SOLD_OUT') {
    return { text: 'اكتملت المقاعد', tone: 'gray' }
  }
  if (bootcamp.closedReason === 'ENROLLMENT_CLOSED') {
    return { text: 'أُغلق التسجيل', tone: 'gray' }
  }
  // الندرة تُذكر حين تكون حقيقية فقط — «باقي مقعدان» وهي ٤٠ تُفقد الثقة.
  if (bootcamp.seatsLeft !== null && bootcamp.seatsLeft <= 5) {
    return { text: `باقي ${bootcamp.seatsLeft} مقاعد`, tone: 'warning' }
  }
  const off = discountPercent(bootcamp)
  return off ? { text: `خصم ${off}%`, tone: 'brand' } : null
}
