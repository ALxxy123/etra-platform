/**
 * جمع كل صفحات مسارٍ مُرقَّم — لتصديرٍ لا يصحّ أن يعرض جزءاً من الحقيقة.
 *
 * ## لماذا لا يكفي `data.rows`
 *
 * زرّ «تصدير CSV» في لوحة أرباح المرشد كان يُصدّر `rows` كما وصلت، وكانت
 * تحمل التاريخ كلّه. وبعد ترقيم المسار صارت تحمل صفحةً واحدة — فالزرّ نفسه
 * يُنتج ملفاً ناقصاً **بصمت**، وهو أسوأ من زرٍّ لا يعمل: المرشد يفتح الملف
 * فيرى أرقاماً أقلّ من أرباحه ولا شيء يقول له إنها ناقصة.
 *
 * ## القرارات المثبَّتة هنا
 *
 * - **سقف صريح**: `pageCap`. تجاوزُه يرمي — لا يقتطع. الاقتطاع الصامت هو
 *   بالضبط العطل الذي جئنا نمنعه.
 * - **كل شيء أو لا شيء**: فشل صفحةٍ في المنتصف يرمي، فلا يبدأ تنزيل ناقص.
 * - **تقدّم مرئي**: `onProgress` بعد كل صفحة، ليعرف المنتظر أين وصل.
 * - **تتابع لا توازٍ**: صفحةٌ بعد صفحة. التوازي هنا يفتح عشرات الطلبات
 *   دفعةً على مسارٍ تقريري ثقيل بلا مكسب يُذكر لملفٍ يُنزَّل مرّة.
 */
export type PagedBody<T> = {
  rows: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

/** سقف صفحات التصدير — ٥٠ صفحة × ١٠٠ صفّ = ٥٬٠٠٠ صفّ. */
export const EXPORT_PAGE_CAP = 50

export class ExportTooLargeError extends Error {
  constructor(readonly totalPages: number) {
    super(
      `السجلّ أكبر من حدّ التصدير (${totalPages} صفحة). صدّر على فترات أو اطلب تصديراً من الإدارة.`,
    )
    this.name = 'ExportTooLargeError'
  }
}

export async function collectAllPages<T>(params: {
  /** يجلب صفحةً واحدة. يرمي عند الفشل — ولا يُبتلع الخطأ هنا. */
  fetchPage: (page: number) => Promise<PagedBody<T>>
  onProgress?: (loaded: number, total: number) => void
  pageCap?: number
}): Promise<T[]> {
  const cap = params.pageCap ?? EXPORT_PAGE_CAP
  const collected: T[] = []

  let page = 1
  let totalPages = 1
  do {
    const body = await params.fetchPage(page)
    totalPages = Math.max(1, body.totalPages)

    // الفحص بعد الصفحة الأولى: حجم السجلّ لا يُعرف قبل سؤال الخادم.
    if (totalPages > cap) throw new ExportTooLargeError(totalPages)

    collected.push(...body.rows)
    params.onProgress?.(collected.length, body.total)
    page += 1
  } while (page <= totalPages)

  return collected
}
