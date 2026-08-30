import { formatArNumber, formatArPercent } from '../lib/formatAr'

/**
 * بطاقة منتج في الكتالوج. **كل حقل هنا مصدره الباكند** — ما لا تعرفه قاعدة
 * البيانات لا يُعرض. الحقول الاختيارية تعني «غير محدّد» فتُخفى في الواجهة،
 * ولا تُعوَّض بقيمة مختلَقة (كانت المدة تُملأ بساعة والمدرّب باسم المنصّة).
 *
 * لا تقييم ولا عدد مراجعات: لا يوجد جدول مراجعات في المخطّط، وعرض نجوم
 * لمنتج بلا نظام تقييم ادّعاء كاذب أمام المشتري.
 */
export type PrototypeCourse = {
  id: string
  /** تاريخ إنشاء سجل المنتج كما يعيده الباكند؛ لا يُستبدل بترتيب العرض. */
  createdAt?: string
  /** المعرّف النصّي في الرابط العام `/courses/:slug` — مصدره الباكند. */
  slug: string
  /** مجال المحتوى من جدول التصنيفات. غائب حتى يسنده الأدمن. */
  domain?: string
  title: string
  progress: number
  /** نوع المنتج الحقيقي من `kind` في الباكند — لا يُشتقّ من السعر. */
  filterKey: 'course' | 'bootcamp'
  cardBadge: string
  thumbnailUrl?: string
  gradient: 'a' | 'b' | 'c' | 'd'
  priceSar: number
  /**
   * السعر قبل الخصم كما ضبطه الأدمن.
   *
   * حلّ محلّ نسبة خصم محسوبة مسبقاً لم تُقرأ في أي شاشة: النسبة تتناقض مع
   * السعرين إن تغيّر أحدهما، والمصدر الصحيح السعران أنفسهما.
   */
  compareAtPriceSar?: number
  /** غائبة حين `durationMinutes = 0` في الباكند. */
  durationHours?: number
  durationLabel?: string
  summary?: string
  detailBullets: string[]
}

export const sampleCourses: PrototypeCourse[] = []

export const domains: Array<{ name: string; desc: string }> = []

/**
 * أرقام تُحدَّث من الباكند وحده. حُذف منها «٤ أدوار مفعلة» و«١ بوابة دفع»:
 * مقاييس بنية داخلية لا معنى لها لزائر صفحة تسويقية، وثابتة في الكود.
 */
export const statsLanding: Array<{
  value: string
  label: string
  prefix?: string
}> = [
  { value: '0', label: 'دورة منشورة', prefix: '' },
  { value: '0', label: 'مقال منشور', prefix: '' },
]

export const trustLine = 'البيانات المعروضة مرتبطة بالباكند'

export function replaceCourses(courses: PrototypeCourse[]) {
  sampleCourses.splice(0, sampleCourses.length, ...courses)

  // الدورات بلا تصنيف مسنَد لا تُنتج مجالاً وهمياً — تُستبعد حتى يسنده الأدمن.
  const nextDomains = Array.from(
    new Set(
      courses
        .map((course) => course.domain)
        .filter((name): name is string => Boolean(name)),
    ),
  ).map((name) => ({ name, desc: `مسار ${name} في منصة إترا` }))
  domains.splice(0, domains.length, ...nextDomains)

  statsLanding[0] = {
    value: formatArNumber(courses.length),
    label: 'دورة منشورة',
    prefix: '',
  }
}

export function setPublishedBlogCount(count: number) {
  statsLanding[1] = {
    value: formatArNumber(count),
    label: 'مقال منشور',
    prefix: '',
  }
}

export { formatArNumber, formatArPercent }
