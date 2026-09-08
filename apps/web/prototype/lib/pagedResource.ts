/**
 * فكّ استجابة مُرقَّمة إلى مصفوفة عناصرها.
 *
 * الخادم يُعيد `{ items, total, page, pageSize, totalPages }` لكل مسار قائمة
 * طويلة (`PaginatedResult`)، بينما `useBackendResource` يُسلّم الجسم كما هو.
 * فكانت شاشة الإشعارات تنادي `.map` على كائن وتنهار، و«آخر نشاط» في الرئيسية
 * يقرأ `.length` من كائن فيراه `undefined` ويظهر فارغاً أبداً.
 *
 * تقبل المصفوفة المجرّدة أيضاً، فتبقى صالحة لو أُلغي ترقيم مسار لاحقاً.
 */
export function pageItems<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[]
  if (
    raw &&
    typeof raw === 'object' &&
    Array.isArray((raw as { items?: unknown }).items)
  ) {
    return (raw as { items: T[] }).items
  }
  return []
}

/** الصفحة كما يبنيها `buildPaginatedResult` في الخادم. */
export type ResourcePage<T> = {
  items: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

/**
 * هل نتراجع صفحةً لأن الحالية أُفرغت؟
 *
 * يحدث حين يُنهي المستخدم آخر عنصر في صفحةٍ ليست الأولى (مراجعة آخر تسليم
 * مثلاً): الجلب التالي يعيدها فارغة، فلا محتوى ولا زرّ «التالي» يعمل.
 *
 * دالّة نقيّة لأن شروطها الثلاثة هي مكمن الخطأ، وكلٌّ منها يمنع عطلاً بعينه:
 *   - `status === 'success'` وحدها: لا نتراجع أثناء التحميل (وإلا تراجعنا
 *     على `initial` الفارغ عند أول جلب فقفزنا صفحات بلا سبب)، ولا عند خطأ
 *     شبكة (الصفحة قد تكون عامرة والنداء وحده فشل).
 *   - `page > 1`: الأولى منتهى التراجع — وهو ما يمنع الحلقة اللانهائية.
 *   - `itemCount === 0`: صفحة فيها عنصر واحد باقٍ لا تُترك.
 */
export function shouldStepBackAfterEmptyPage(params: {
  status: string
  page: number
  itemCount: number
}): boolean {
  return (
    params.status === 'success' && params.page > 1 && params.itemCount === 0
  )
}

/**
 * الاستجابة المُرقَّمة **بمرافقاتها** لا بعناصرها وحدها.
 *
 * `pageItems` تكفي شاشةً تعرض قائمة؛ أمّا شاشةٌ فيها «صفحة س من ص» فتحتاج
 * `totalPages` كذلك. والنوع المُعاد يُلزم الشاشة بـ`.items` صراحةً — فلا
 * يبقى سبيل إلى `.map` على كائن الصفحة، وهو الانهيار الذي وُجدت `pageItems`
 * لأجله أصلاً.
 *
 * تتسامح مع مصفوفة مجرّدة (مسار لم يُرقَّم بعد، أو نسخة خادم أقدم أثناء
 * النشر) فتصفها صفحةً واحدة — فلا تنكسر الشاشة في تلك اللحظة.
 */
export function pageOf<T>(raw: unknown, fallbackPageSize = 20): ResourcePage<T> {
  const items = pageItems<T>(raw)
  const meta = (
    raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  ) as Partial<ResourcePage<T>>

  const pageSize =
    typeof meta.pageSize === 'number' && meta.pageSize > 0
      ? meta.pageSize
      : fallbackPageSize
  const total = typeof meta.total === 'number' ? meta.total : items.length

  return {
    items,
    total,
    page: typeof meta.page === 'number' && meta.page > 0 ? meta.page : 1,
    pageSize,
    totalPages:
      typeof meta.totalPages === 'number'
        ? meta.totalPages
        : Math.ceil(total / pageSize),
  }
}
