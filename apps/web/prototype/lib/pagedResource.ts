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
