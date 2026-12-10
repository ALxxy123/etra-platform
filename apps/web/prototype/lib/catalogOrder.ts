import type { Bootcamp } from './bootcamps'

/**
 * منطق ترتيب واجهة المعسكرات — دوال نقيّة بلا DOM، مختبَرة وحدها.
 *
 * الشاشة (`adminBootcampCatalogOrder.tsx`) تحرّك معرّفات فقط؛ كل ما يقرّر
 * «أين يقع العنصر» هنا، فالسحب بالفأرة واللمس ولوحة المفاتيح والأزرار تمرّ
 * كلها بالدالة نفسها ولا تتباعد.
 */

/** ينقل العنصر من موضع إلى آخر ويعيد مصفوفة جديدة. موضع خارج الحدود يُقصّ. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = items.slice()
  if (from < 0 || from >= next.length) return next
  const target = Math.max(0, Math.min(next.length - 1, to))
  if (target === from) return next
  const [item] = next.splice(from, 1)
  next.splice(target, 0, item as T)
  return next
}

/** هل يختلف الترتيبان؟ يحدّد تفعيل «حفظ». */
export function orderChanged(a: readonly string[], b: readonly string[]): boolean {
  return a.length !== b.length || a.some((id, index) => id !== b[index])
}

/**
 * الموضع الذي يقع فيه عنصر مسحوب: عدد العناصر الأخرى التي يقع منتصفها فوق
 * منتصف العنصر المسحوب. يستقبل المنتصفات بالترتيب الحالي مع العنصر المسحوب
 * في مكانه، ويتجاهله.
 */
export function dropIndex(
  midpoints: readonly number[],
  draggedIndex: number,
  draggedCenter: number,
): number {
  let index = 0
  midpoints.forEach((mid, i) => {
    if (i !== draggedIndex && mid < draggedCenter) index += 1
  })
  return index
}

export type QuickSort = 'startsSoonest' | 'newest' | 'bestSelling' | 'discount'

export const QUICK_SORTS: ReadonlyArray<[QuickSort, string]> = [
  ['startsSoonest', 'الأقرب بداية أولاً'],
  ['newest', 'الأحدث إضافة أولاً'],
  ['bestSelling', 'الأكثر مبيعاً أولاً'],
  ['discount', 'الأعلى خصماً أولاً'],
]

const time = (iso: string | null | undefined) =>
  iso ? new Date(iso).getTime() : Number.NaN

function discount(bootcamp: Bootcamp): number {
  const price = Number(bootcamp.course.price)
  const compare = Number(bootcamp.course.compareAtPrice)
  if (!Number.isFinite(compare) || !Number.isFinite(price) || compare <= price) return 0
  return (compare - price) / compare
}

/**
 * ترتيب سريع مقترح — يُطبَّق على المسودّة لا يُحفظ حتى يضغط الأدمن «حفظ».
 * الترتيب مستقرّ: المتساويان يبقيان كما كانا، فلا تتبدّل بطاقات بلا سبب.
 */
export function quickSort(bootcamps: readonly Bootcamp[], kind: QuickSort): Bootcamp[] {
  const indexed = bootcamps.map((bootcamp, index) => ({ bootcamp, index }))
  const key = (bootcamp: Bootcamp): number => {
    switch (kind) {
      case 'startsSoonest': {
        const t = time(bootcamp.course.startsAt)
        return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t
      }
      case 'newest': {
        const t = time(bootcamp.course.createdAt)
        return Number.isNaN(t) ? Number.POSITIVE_INFINITY : -t
      }
      case 'bestSelling':
        return -bootcamp.seatsTaken
      case 'discount':
        return -discount(bootcamp)
    }
  }
  return indexed
    .sort((a, b) => key(a.bootcamp) - key(b.bootcamp) || a.index - b.index)
    .map(({ bootcamp }) => bootcamp)
}
