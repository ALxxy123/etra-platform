/**
 * نموذج إنشاء المعسكر وتعديله — تحويلات وتحقّق، بلا React.
 *
 * منفصل عن الشاشة لأن فيه ثلاثة قرارات تخطئ بصمت لو بقيت داخل JSX:
 * توقيت الرياض، وما يُرسل `null` وما يُرسل نصاً فارغاً، ومرآة قيود القاعدة.
 */

import { formatArNumber } from './formatAr'
import { MAX_BOOTCAMP_PARTNERS, type PartnershipType } from './partners'

export type BootcampDeliveryMode = 'LIVE' | 'RECORDED'

/** شريك في نموذج المعسكر — ترتيب المصفوفة هو ترتيب العرض. */
export type BootcampPartnerLink = { partnerId: string; clientId?: string; type: PartnershipType; name?: string; logoUrl?: string | null; originalName?: string; originalLogoUrl?: string | null }

/** سؤال شائع كما يكتبه الأدمن — ترتيب المصفوفة هو ترتيب العرض. */
export type BootcampFaq = { question: string; answer: string }

export type BootcampFormValues = {
  title: string
  slug: string
  shortDescription: string
  description: string
  thumbnailUrl: string
  price: string
  compareAtPrice: string
  durationHours: string
  seats: string
  /** قيم `datetime-local` — دائماً بتوقيت الرياض لا بتوقيت جهاز الأدمن */
  startsAt: string
  endsAt: string
  enrollmentClosesAt: string
  discordUrl: string
  mentorId: string
  level: string
  status: string
  /** `LIVE` جلسات بمواعيد، `RECORDED` محتوى جاهز بلا مواعيد. */
  deliveryMode: BootcampDeliveryMode
  /** معروض ولا يُشترى بعد. */
  comingSoon: boolean
  /** يمنح شهادة إتمام — تظهر للزائر في تفاصيل المعسكر ويُصدرها النظام عند الإتمام. */
  hasCertificate: boolean
  /** يُحتسب شراؤه عبر رابط سفير في شرائح عمولته. */
  ambassadorEligible: boolean
  /**
   * مميزات المعسكر — سطر لكل ميزة كما يكتبها الأدمن في textarea.
   * تُحوَّل إلى مصفوفة في الحمولة، والفراغ يعني «بلا مميزات».
   */
  features: string
  faqs: BootcampFaq[]
  partners: BootcampPartnerLink[]
  /**
   * تأكيد الأدمن أن «معتمد من» قائمٌ على اتفاق فعلي. لا يُرسل للخادم — هو
   * وقفة قبل الحفظ: الاعتماد ادّعاء يحاسَب عليه، لا صياغة تسويقية.
   */
  accreditationConfirmed: boolean
}

export const EMPTY_BOOTCAMP_FORM: BootcampFormValues = {
  title: '',
  slug: '',
  shortDescription: '',
  description: '',
  thumbnailUrl: '',
  price: '0',
  compareAtPrice: '',
  durationHours: '',
  seats: '',
  startsAt: '',
  endsAt: '',
  enrollmentClosesAt: '',
  discordUrl: '',
  mentorId: '',
  level: 'INTERMEDIATE',
  status: 'DRAFT',
  deliveryMode: 'LIVE',
  comingSoon: false,
  hasCertificate: true,
  ambassadorEligible: true,
  features: '',
  faqs: [],
  partners: [],
  accreditationConfirmed: false,
}

/**
 * السعودية على +03:00 طوال السنة بلا توقيت صيفي، فالإزاحة ثابتة ولا تحتاج
 * مكتبة مناطق زمنية.
 *
 * ولماذا الرياض لا جهاز الأدمن: الموعد يُعرض للطالب بتوقيت الرياض في كل
 * مكان. لو قُرئ ما يكتبه الأدمن بتوقيت جهازه لكتب أدمن مسافر «١٠ صباحاً»
 * فبدأ المعسكر عند الطالب العاشرة إلا كذا — بلا أن يظهر الخطأ لأحد.
 */
const RIYADH_OFFSET_MS = 3 * 60 * 60 * 1000

/** ISO ← حقل `datetime-local` مقروءاً بتوقيت الرياض. */
export function riyadhInputToIso(local: string): string | null {
  const value = local.trim()
  if (!value) return null
  const withSeconds = value.length === 16 ? `${value}:00` : value
  const date = new Date(`${withSeconds}.000+03:00`)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/** حقل `datetime-local` ← ISO، معروضاً بتوقيت الرياض. */
export function isoToRiyadhInput(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Date(date.getTime() + RIYADH_OFFSET_MS).toISOString().slice(0, 16)
}

const SLUG_PATTERN = /^[a-z0-9-]+$/

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * أول خطأ يمنع الحفظ، أو `null`.
 *
 * أكثره **مرآة لقيود CHECK في القاعدة**: القاعدة ترفض الصفّ المخالف برسالة
 * Postgres إنجليزية لا تُعرض لأحد، فالأدمن يرى «تعذّر الحفظ» بلا سبب.
 * الفحص هنا يسمّي السبب؛ والقاعدة تبقى الحارس الحقيقي.
 */
export function validateBootcampForm(form: BootcampFormValues): string | null {
  if (form.title.trim().length < 3) return 'العنوان مطلوب (٣ أحرف فأكثر).'
  const slug = form.slug.trim()
  if (slug.length < 3 || !SLUG_PATTERN.test(slug)) {
    return 'الـ slug مطلوب: أحرف إنجليزية صغيرة وأرقام وشرطات فقط.'
  }

  const price = Number(form.price)
  if (!Number.isFinite(price) || price < 0) return 'السعر رقم غير سالب.'
  const hours = Number(form.durationHours)
  if (form.status === 'PUBLISHED' && (!Number.isFinite(hours) || hours <= 0)) return 'عدد ساعات المعسكر مطلوب قبل النشر.'

  if (form.compareAtPrice.trim()) {
    const compareAt = Number(form.compareAtPrice)
    if (!Number.isFinite(compareAt) || compareAt <= 0) {
      return 'سعر الشطب رقم موجب.'
    }
    // قيد `courses_compare_at_above_price` — شطب أقل من السعر عرض كاذب
    if (compareAt <= price) return 'سعر الشطب يجب أن يكون أعلى من السعر الحالي.'
  }

  if (form.seats.trim()) {
    const seats = Number(form.seats)
    // قيد `courses_seats_positive`
    if (!Number.isInteger(seats) || seats <= 0) {
      return 'المقاعد عدد صحيح موجب — اتركه فارغاً لمقاعد بلا حدّ.'
    }
  }

  // المعسكر المسجّل لا مواعيد جلسات له، والنموذج يُخفي حقلَي البداية والنهاية
  // في وضعه — ففحصهما هنا يرفض حفظاً بسبب حقل لا يراه الأدمن أصلاً.
  if (form.deliveryMode !== 'RECORDED') {
    const startsAt = riyadhInputToIso(form.startsAt)
    const endsAt = riyadhInputToIso(form.endsAt)
    if (form.startsAt.trim() && !startsAt) return 'تاريخ البداية غير صالح.'
    if (form.endsAt.trim() && !endsAt) return 'تاريخ النهاية غير صالح.'
    // نهاية بلا بداية لا ترفضها القاعدة، لكن الحالة تبقى «غير مجدول» أبداً
    // مهما مرّ الوقت — فالنهاية وحدها لا تُقرأ إطلاقاً.
    if (endsAt && !startsAt) return 'حدّد تاريخ البداية قبل تاريخ النهاية.'
    // قيد `courses_dates_ordered`
    if (startsAt && endsAt && endsAt < startsAt) {
      return 'تاريخ النهاية قبل تاريخ البداية.'
    }
  }
  if (
    form.enrollmentClosesAt.trim() &&
    !riyadhInputToIso(form.enrollmentClosesAt)
  ) {
    return 'تاريخ إقفال التسجيل غير صالح.'
  }

  if (form.discordUrl.trim() && !isHttpUrl(form.discordUrl.trim())) {
    return 'رابط ديسكورد يجب أن يبدأ بـ https://'
  }

  // مرآة سقوف المُحقِّق: أن يعرف الأدمن الخطأ هنا بأسمائه لا برفض غامض من
  // الخادم. الأسطر الفارغة تُتجاهل — سطر فارغ في وسط القائمة ليس خطأه.
  const features = parseFeatures(form.features)
  if (features.length > 12) return 'المميزات ١٢ سطراً كأقصى حدّ.'
  if (features.some((f) => f.length > 120)) {
    return 'كل ميزة ١٢٠ حرفاً كأحد أقصى — اجعلها سطراً قصيراً.'
  }

  const faqError = validateFaqs(form.faqs)
  if (faqError) return faqError

  return validatePartnerLinks(form)
}

/** الصفّ الفارغ كلياً يُهمل عند الحفظ؛ نصف الصفّ خطأ يُسمّى. مرآة `course.schema`. */
export function validateFaqs(faqs: BootcampFaq[]): string | null {
  const filled = cleanFaqs(faqs)
  if (filled.length > 15) return 'الأسئلة الشائعة ١٥ سؤالاً كأقصى حدّ.'
  for (const [index, faq] of faqs.entries()) {
    const q = faq.question.trim()
    const a = faq.answer.trim()
    if (!q && !a) continue
    const label = `السؤال ${formatArNumber(index + 1)}`
    if (q.length < 3) return `${label}: اكتب نصّ السؤال (٣ أحرف فأكثر).`
    if (q.length > 200) return `${label}: السؤال ٢٠٠ حرف كأقصى حدّ.`
    if (a.length < 2) return `${label}: اكتب جوابه أو احذف السؤال.`
    if (a.length > 1500) return `${label}: الجواب ١٥٠٠ حرف كأقصى حدّ.`
  }
  return null
}

/** الأسئلة المعتمدة: مقصوصة، والصفوف الفارغة محذوفة. */
export function cleanFaqs(faqs: BootcampFaq[]): BootcampFaq[] {
  return faqs
    .map(({ question, answer }) => ({ question: question.trim(), answer: answer.trim() }))
    .filter((faq) => faq.question || faq.answer)
}

/** مرآة `bootcampPartnersSchema` — ومعها تأكيد الاعتماد الذي لا يعرفه الخادم. */
export function validatePartnerLinks(
  form: Pick<BootcampFormValues, 'partners' | 'accreditationConfirmed'>,
): string | null {
  for (const link of form.partners) {
    if (link.name !== undefined && (link.name.trim().length < 2 || link.name.trim().length > 120)) return 'اسم الجهة مطلوب، من حرفين إلى ١٢٠ حرفاً.'
    if (link.name !== undefined && !link.logoUrl && (!link.partnerId || link.originalLogoUrl)) return 'ارفع شعار الجهة قبل حفظ المعسكر.'
  }
  const ids = form.partners.map((link) => link.partnerId.trim())
  if (form.partners.some((link) => !link.partnerId.trim() && link.name === undefined)) return 'اختر الجهة في كل صفّ شريك، أو احذف الصفّ الفارغ.'
  if (ids.length > MAX_BOOTCAMP_PARTNERS) {
    return `الشركاء ${formatArNumber(MAX_BOOTCAMP_PARTNERS)} كأقصى حدّ — أكثر منهم لا يتّسع له رأس البطاقة.`
  }
  if (new Set(ids.filter(Boolean)).size !== ids.filter(Boolean).length) return 'الجهة نفسها مضافة مرتين.'
  if (
    form.partners.some((link) => link.type === 'ACCREDITATION') &&
    !form.accreditationConfirmed
  ) {
    return 'أكّد أن اعتماد الجهة قائم على اتفاق فعلي قبل الحفظ.'
  }
  return null
}

/**
 * أسطر المميزات كما كتبها الأدمن ← قائمة نظيفة.
 *
 * الأسطر الفارغة تُهمل، وكل سطر يُقصّ أطرافه. فيلمسّ الأدمن مسح ميزةٍ
 * بترك سطر فارغ مكانها، بل تُحذف فعلاً — والقائمة الفارغة كلها تعني
 * «بلا مميزات» فتُرسل مصفوفة فارغة تمسح القائمة القديمة في الخادم.
 */
export function parseFeatures(raw: string): string[] {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
}

/**
 * جسم الطلب لـ`POST /courses` و`PATCH /courses/:id` معاً.
 *
 * الفرق بين `null` و`''` هنا مقصود لا اعتباطاً: حقول المعسكر معرَّفة
 * `nullable` فيمسحها `null`، وحقول النصّ الحرّ معرَّفة نصّاً فيمسحها النصّ
 * الفارغ. إرسال `null` لحقل نصّي يرتدّ بخطأ تحقّق، وإرسال `''` لحقل تاريخ
 * كذلك — فلا يصحّ توحيدهما.
 */
export function bootcampPayload(
  form: BootcampFormValues,
): Record<string, unknown> {
  const price = Number(form.price) || 0
  const trimmed = (value: string) => value.trim()
  const recorded = form.deliveryMode === 'RECORDED'

  return {
    kind: 'BOOTCAMP',
    title: trimmed(form.title),
    slug: trimmed(form.slug),
    shortDescription: trimmed(form.shortDescription),
    description: trimmed(form.description),
    thumbnailUrl: trimmed(form.thumbnailUrl) || null,
    price,
    // مشتقّ لا خانة مستقلّة: خانة «مجاني» مع سعر ٣٣٠ تناقض يظهر للعميل
    // سعراً ويمرّره بلا دفع.
    isFree: price === 0,
    level: form.level,
    status: form.status,
    compareAtPrice: trimmed(form.compareAtPrice)
      ? Number(form.compareAtPrice)
      : null,
    durationMinutes: form.durationHours.trim() ? Math.round(Number(form.durationHours) * 60) : 0,
    seats: trimmed(form.seats) ? Number(form.seats) : null,
    mentorId: trimmed(form.mentorId) || null,
    deliveryMode: form.deliveryMode,
    comingSoon: form.comingSoon,
    hasCertificate: form.hasCertificate,
    ambassadorEligible: form.ambassadorEligible,
    // مصفوفة دائماً لا undefined: الطلب القادم بميزاتٍ فارغة يعني «امسحها»
    // لا «لا تغيّرها» — وإلا تعذّر على الأدمن نزع ميزة كتبها سابقاً.
    features: parseFeatures(form.features),
    // مصفوفة دائماً كالمميزات: الفارغة تمسح الأسئلة القديمة.
    faqs: cleanFaqs(form.faqs),
    /*
     * المسجّل يُصفَّر تاريخاه صراحةً لا يُتركان.
     *
     * الحقلان مخفيّان في وضعه، فلو حُفظت قيمة قديمة عند التحويل من «مباشر»
     * لبقيت في القاعدة تُحسب منها الحالة — فيصير معسكر «متاح فوراً» عند
     * الأدمن و«ينطلق ٨ ديسمبر» عند الزائر، بفارقٍ لا يظهر في أي شاشة.
     */
    startsAt: recorded ? null : riyadhInputToIso(form.startsAt),
    endsAt: recorded ? null : riyadhInputToIso(form.endsAt),
    enrollmentClosesAt: riyadhInputToIso(form.enrollmentClosesAt),
    discordUrl: trimmed(form.discordUrl) || null,
    // مصفوفة دائماً: الفارغة تفكّ الشركاء، وغيابها كان سيُبقي شراكة نزعها الأدمن.
    partners: form.partners.map(({ partnerId, type }) => ({
      partnerId: partnerId.trim(),
      type,
    })),
  }
}

type BootcampLike = {
  mentor?: { id: string } | null
  partners?: Array<{ id: string; type: PartnershipType; name?: string; logoUrl?: string | null }> | null
  course: {
    title: string
    slug: string
    shortDescription?: string | null
    description?: string | null
    thumbnailUrl?: string | null
    price: string | number
    compareAtPrice?: string | number | null
    durationMinutes?: number | null
    seats?: number | null
    startsAt?: string | null
    endsAt?: string | null
    enrollmentClosesAt?: string | null
    discordUrl?: string | null
    mentorId?: string | null
    level?: string | null
    status?: string | null
    deliveryMode?: string | null
    comingSoon?: boolean | null
    hasCertificate?: boolean | null
    ambassadorEligible?: boolean | null
    features?: string[] | null
    faqs?: BootcampFaq[] | null
  }
}

/** يملأ النموذج من معسكر قائم للتعديل. */
export function bootcampToForm(bootcamp: BootcampLike): BootcampFormValues {
  const { course } = bootcamp
  return {
    title: course.title,
    slug: course.slug,
    shortDescription: course.shortDescription ?? '',
    description: course.description ?? '',
    thumbnailUrl: course.thumbnailUrl ?? '',
    price: String(Number(course.price)),
    compareAtPrice:
      course.compareAtPrice === null || course.compareAtPrice === undefined
        ? ''
        : String(Number(course.compareAtPrice)),
    durationHours: course.durationMinutes && course.durationMinutes > 0 ? String(Number((course.durationMinutes / 60).toFixed(2))) : '',
    seats:
      course.seats === null || course.seats === undefined
        ? ''
        : String(course.seats),
    startsAt: isoToRiyadhInput(course.startsAt),
    endsAt: isoToRiyadhInput(course.endsAt),
    enrollmentClosesAt: isoToRiyadhInput(course.enrollmentClosesAt),
    discordUrl: course.discordUrl ?? '',
    mentorId: course.mentorId ?? bootcamp.mentor?.id ?? '',
    level: course.level ?? 'INTERMEDIATE',
    status: course.status ?? 'DRAFT',
    // استجابة قديمة بلا الحقل تعني معسكراً أُنشئ قبل وجوده — وكلّها كانت
    // مباشرة. الافتراض هنا هو نفسه الافتراض في القاعدة والمُحقِّق.
    deliveryMode: course.deliveryMode === 'RECORDED' ? 'RECORDED' : 'LIVE',
    comingSoon: course.comingSoon === true,
    // استجابة قديمة بلا الحقل = معسكر يُصدر شهادته، وهو افتراض القاعدة. العكس
    // هنا يعني أن حفظ تعديلٍ على العنوان وحده يوقف شهادات المعسكر بصمت.
    hasCertificate: course.hasCertificate !== false,
    // استجابة بلا الحقل = مؤهَّل، وهو افتراض القاعدة.
    ambassadorEligible: course.ambassadorEligible !== false,
    // استجابة قديمة بلا الحقل = معسكر بلا مميزات، وهو ما كان عليه.
    features: Array.isArray(course.features) ? course.features.join('\n') : '',
    faqs: Array.isArray(course.faqs) ? course.faqs.map(({ question, answer }) => ({ question, answer })) : [],
    partners: (bootcamp.partners ?? []).map(({ id, type, name, logoUrl }) => ({ partnerId: id, type, name, logoUrl, originalName: name, originalLogoUrl: logoUrl })),
    // اعتمادٌ محفوظ سبق تأكيده عند إضافته — لا يُطلب مع كل تعديل عنوان.
    accreditationConfirmed: (bootcamp.partners ?? []).some(
      (partner) => partner.type === 'ACCREDITATION',
    ),
  }
}
