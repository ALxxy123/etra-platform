import type { Bootcamp } from './bootcamps'

/**
 * تصفية المعسكرات وبحثها — **دالّة خالصة** تُختبر وحدها.
 *
 * التصفية على العميل لا الخادم: نقطة `/courses/bootcamps` تعيد المعسكرات
 * المنشورة كلّها في طلب واحد، وعددها بالعشرات لا بالآلاف. فطلب شبكة لكل
 * ضغطة حرف يبطئ التجربة ولا يشتري شيئاً. وإن تجاوز العدد المئات فمكان
 * التصفية يعود إلى الخادم مع ترقيم صفحات.
 */

/**
 * تسوية النصّ العربي قبل المقارنة.
 *
 * بدونها يفشل البحث عند أول همزة: من يكتب «امن» لا يجد «أمن السيبراني»،
 * ومن يكتب «تجربه» لا يجد «تجربة المستخدم». وهذه أشيع أخطاء الكتابة
 * العربية على لوحات المفاتيح، لا حالات نادرة.
 */
export function normalizeArabic(value: string): string {
  return (
    value
      .trim()
      .toLowerCase()
      // التشكيل والتطويل: زينة كتابية لا تغيّر الكلمة.
      .replace(/[ً-ْـ]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      // مسافات متعدّدة تُوحَّد حتى لا يفشل اللصق من مستند.
      .replace(/\s+/g, ' ')
  )
}

export type BootcampFilters = {
  query: string
  /** `null` يعني كل المستويات. */
  level: string | null
  /** المفتوح للتسجيل وحده. */
  openOnly: boolean
}

export const NO_FILTERS: BootcampFilters = {
  query: '',
  level: null,
  openOnly: false,
}

export function hasActiveFilters(filters: BootcampFilters): boolean {
  return (
    filters.query.trim() !== '' || filters.level !== null || filters.openOnly
  )
}

export function filterBootcamps(
  rows: Bootcamp[],
  filters: BootcampFilters,
): Bootcamp[] {
  const needle = normalizeArabic(filters.query)

  return rows.filter((row) => {
    if (filters.openOnly && !row.enrollmentOpen) return false
    if (filters.level !== null && row.course.level !== filters.level) {
      return false
    }
    if (needle === '') return true

    // العنوان والوصف والمرشد: القارئ قد يبحث بأيّها.
    const haystack = normalizeArabic(
      [
        row.course.title,
        row.course.shortDescription ?? '',
        row.mentor?.fullName ?? '',
      ].join(' '),
    )
    return haystack.includes(needle)
  })
}

const LEVEL_LABELS: Record<string, string> = {
  BEGINNER: 'مبتدئ',
  INTERMEDIATE: 'متوسط',
  ADVANCED: 'متقدم',
}

export type LevelOption = { value: string; label: string; count: number }

/**
 * المستويات الموجودة **فعلاً** في المعسكرات المحمّلة.
 *
 * لا تُعرض قائمة ثابتة بثلاثة مستويات: خيار يعطي صفر نتيجة دائماً يُوهم أن
 * هناك ما يُكتشف ثم يخذل من ضغطه. والقاعدة نفسها التي تمنع تلفيق العرض.
 */
export function availableLevels(rows: Bootcamp[]): LevelOption[] {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const level = row.course.level
    if (!level) continue
    counts.set(level, (counts.get(level) ?? 0) + 1)
  }

  return Array.from(counts.entries())
    .map(([value, count]) => ({
      value,
      label: LEVEL_LABELS[value] ?? value,
      count,
    }))
    .sort((a, b) => {
      const order = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED']
      return order.indexOf(a.value) - order.indexOf(b.value)
    })
}
