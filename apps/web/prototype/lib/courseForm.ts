/**
 * نموذج إنشاء الدورة وتعديلها — تحويلات وتحقّق، بلا React.
 *
 * منفصل عن الشاشة لأن فيه قرارين يخطئان بصمت لو بقيا داخل JSX: ما يُرسل
 * `null` (يمسح) وما يُحذف من الطلب (يُقرأ «لا تغيّره»)، ومرآة قيود المخطّط.
 *
 * موازٍ لـ`bootcampForm.ts` عمداً: المعسكر والدورة نفس الجدول بـ`kind` مختلف.
 */

export type CourseFormValues = {
  title: string
  slug: string
  shortDescription: string
  description: string
  thumbnailUrl: string
  promoVideoUrl: string
  price: string
  compareAtPrice: string
  /** المدة بالساعات كما يكتبها الأدمن — تُحوَّل لدقائق عند الإرسال. */
  durationHours: string
  categoryId: string
  isFree: boolean
  level: string
  language: string
  status: string
}

export const EMPTY_COURSE_FORM: CourseFormValues = {
  title: '',
  slug: '',
  shortDescription: '',
  description: '',
  thumbnailUrl: '',
  promoVideoUrl: '',
  price: '0',
  compareAtPrice: '',
  durationHours: '',
  categoryId: '',
  isFree: false,
  level: 'BEGINNER',
  language: 'ar',
  status: 'DRAFT',
}

/** دورة كما يعيدها `GET /courses/admin`. */
export type AdminCourseRow = {
  id: string
  title: string
  slug?: string
  shortDescription?: string | null
  description?: string | null
  thumbnailUrl?: string | null
  promoVideoUrl?: string | null
  status: string
  kind?: string
  price?: number | string | null
  compareAtPrice?: number | string | null
  durationMinutes?: number | null
  categoryId?: string | null
  isFree?: boolean
  level?: string
  language?: string
}

export function courseToForm(course: AdminCourseRow): CourseFormValues {
  const minutes = course.durationMinutes ?? 0
  return {
    title: course.title ?? '',
    slug: course.slug ?? '',
    shortDescription: course.shortDescription ?? '',
    description: course.description ?? '',
    thumbnailUrl: course.thumbnailUrl ?? '',
    promoVideoUrl: course.promoVideoUrl ?? '',
    price: String(Number(course.price ?? 0)),
    compareAtPrice:
      course.compareAtPrice === null || course.compareAtPrice === undefined
        ? ''
        : String(Number(course.compareAtPrice)),
    // صفر يعني «غير محدّدة» فيبقى الحقل فارغاً لا «٠».
    durationHours: minutes > 0 ? String(Math.round(minutes / 60)) : '',
    categoryId: course.categoryId ?? '',
    isFree: course.isFree ?? false,
    level: course.level ?? 'BEGINNER',
    language: course.language ?? 'ar',
    status: course.status ?? 'DRAFT',
  }
}

export function validateCourseForm(form: CourseFormValues): string | null {
  if (form.title.trim().length < 3) return 'عنوان المعسكر مطلوب (٣ أحرف على الأقل).'
  if (!/^[a-z0-9-]{3,200}$/.test(form.slug.trim())) {
    return 'الـ slug يجب أن يكون أحرفاً إنجليزية صغيرة وأرقاماً وشرطات (٣ فأكثر).'
  }
  const price = Number(form.price)
  if (Number.isNaN(price) || price < 0) return 'السعر يجب أن يكون رقماً غير سالب.'
  if (form.status === 'PUBLISHED' && !form.durationHours.trim()) return 'عدد ساعات المعسكر مطلوب قبل النشر ويظهر في المنتج والشهادة.'
  if (form.durationHours.trim()) {
    const hours = Number(form.durationHours)
    if (Number.isNaN(hours) || hours <= 0) return 'المدة يجب أن تكون رقماً موجباً.'
  }
  if (form.compareAtPrice.trim()) {
    const compare = Number(form.compareAtPrice)
    if (Number.isNaN(compare) || compare <= 0) {
      return 'سعر الشطب يجب أن يكون رقماً موجباً.'
    }
    // مرآة قيد CHECK في القاعدة: عرضٌ سعرُ شطبه أقلّ من السعر كذبٌ معروض.
    if (compare <= price) return 'سعر الشطب يجب أن يكون أعلى من السعر الفعلي.'
  }
  if (!form.isFree && price === 0) {
    return 'معسكر بسعر صفر يجب أن يُعلَّم «مجاني» صراحةً.'
  }
  return null
}

/**
 * جسم الطلب. الحقول النصّية الفارغة تُرسَل `null` لتمسح قيمة قائمة — لو
 * حُذفت لقُرئت «لا تغيّرها»، فلا يستطيع الأدمن نزع غلاف ولا وصف.
 */
export function coursePayload(form: CourseFormValues) {
  const hours = form.durationHours.trim() ? Number(form.durationHours) : 0
  return {
    title: form.title.trim(),
    slug: form.slug.trim(),
    shortDescription: form.shortDescription.trim() || undefined,
    description: form.description.trim() || undefined,
    thumbnailUrl: form.thumbnailUrl.trim() || null,
    promoVideoUrl: form.promoVideoUrl.trim() || null,
    price: Number(form.price) || 0,
    compareAtPrice: form.compareAtPrice.trim() ? Number(form.compareAtPrice) : null,
    durationMinutes: Math.round(hours * 60),
    categoryId: form.categoryId || null,
    isFree: form.isFree,
    level: form.level,
    language: form.language.trim() || 'ar',
    status: form.status,
    kind: 'COURSE' as const,
  }
}
