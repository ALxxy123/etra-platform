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
  /**
   * الوصف الكامل كما كتبه الأدمن — لصفحة المنتج وحدها.
   *
   * كان `mapCourse` يُسقطه ويحتفظ بالملخّص، فصفحة الدورة لا تملك ما تعرضه
   * غير سطرٍ واحد مهما كتب الأدمن.
   */
  description?: string
  /** «مبتدئ / متوسط / متقدم» جاهزةً للعرض. */
  levelLabel?: string
  mentorName?: string
  detailBullets: string[]
}

export const sampleCourses: PrototypeCourse[] = []

export const domains: Array<{ name: string; desc: string }> = []

/*
 * حُذف `statsLanding` («دورة منشورة» و«مقال منشور»).
 *
 * عدّادٌ صادق لكنه ضارّ: منصّة ناشئة تعلن «١ دورة منشورة، ١ مقال منشور» في
 * صفحة التعريف بها تُضعف نفسها بأرقامها. والرقم الأول كان طول الصفحة الأولى
 * (٢٤ كحدّ أقصى) لا العدد الكلّي، فيكذب أيضاً يوم تكثر الدورات.
 */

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
}

export { formatArNumber, formatArPercent }
