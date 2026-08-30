import type { Bootcamp } from './bootcamps'

/**
 * صورة غلاف المعسكر — **مصدر حقيقة واحد**.
 *
 * ## العطل الذي عالجه هذا الملف
 *
 * كانت الواجهة العامة لا تقرأ `course.thumbnailUrl` إطلاقاً، بل ترسم صورة
 * مخزونة تُختار بمطابقة كلمات في عنوان المعسكر (`programmeStillLife`). فيرفع
 * الأدمن بوستر المعسكر ويحفظه بنجاح، ثم يرى الزائر صورة عامة لا علاقة لها به.
 *
 * ولم يكن ذلك خطأً برمجياً بل **سياسة مقصودة** («لا صور بشر») فرضها
 * `bootcamp-media-policy.spec.ts` بمنع `thumbnailUrl` صراحةً. والسياسة كانت
 * صحيحة يوم لم يكن للمعسكرات أغلفة مصمَّمة؛ وبعد أن صار الأدمن يرفعها صارت
 * تُلغي عمله.
 *
 * ## القاعدة الآن
 *
 * الغلاف المرفوع هو الأصل دائماً. والصورة المنسَّقة **احتياط لا بديل**: لا
 * تُعرض إلا حين لا يوجد غلاف فعلاً.
 */

/** أغلفة إترا المنسَّقة — تُستعمل حين لا غلاف مرفوعاً. */
const CURATED = {
  security: '/editorial/etra-security-fallback.webp',
  mobile: '/editorial/etra-mobile-fallback.webp',
  interface: '/editorial/etra-interface-fallback.webp',
  product: '/editorial/etra-product-fallback.webp',
  data: '/editorial/etra-data-fallback.webp',
  code: '/editorial/etra-code-fallback.webp',
} as const

export type BootcampCover = {
  src: string
  /** هل هذا غلاف المعسكر الحقيقي أم احتياط منسَّق؟ */
  isUploaded: boolean
  alt: string
}

/**
 * احتياط يناسب مجال المعسكر — أفضل من صورة واحدة لكل شيء، وأصدق من ادّعاء
 * أنها غلاف المعسكر.
 */
function curatedFor(title: string, level: string): string {
  const context = `${title} ${level}`.toLowerCase()
  if (/(أمن|امن|security|cyber)/.test(context)) return CURATED.security
  if (/(جوال|mobile|تطبيقات)/.test(context)) return CURATED.mobile
  if (/(واجه|interface|design system|ui)/.test(context)) return CURATED.interface
  if (/(منتج|product|ux|تجربة المستخدم)/.test(context)) return CURATED.product
  if (/(بيانات|data|تحليل|analytics)/.test(context)) return CURATED.data
  return CURATED.code
}

/**
 * غلاف المعسكر كما يُعرض.
 *
 * `thumbnailUrl` أولاً دائماً. والفراغ أو المسافات وحدها تُعامَل غياباً — حقل
 * نصّي فارغ في القاعدة ليس صورة.
 */
export function bootcampCover(bootcamp: Bootcamp): BootcampCover {
  const uploaded = bootcamp.course.thumbnailUrl?.trim()

  if (uploaded) {
    return {
      src: uploaded,
      isUploaded: true,
      // نصّ بديل يصف المعسكر لا الصورة: القارئ يريد أن يعرف ما هذا العنصر.
      alt: `غلاف ${bootcamp.course.title}`,
    }
  }

  return {
    src: curatedFor(bootcamp.course.title, bootcamp.course.level),
    isUploaded: false,
    alt: `صورة تعبيرية لمعسكر ${bootcamp.course.title}`,
  }
}
