import { useBackendUser } from './backendClient'
import { formatArNumber } from './formatAr'
import { useBackendResource } from './useBackendResource'

/**
 * عروض الكاش باك لقائمة المعسكرات — من `GET /student-wallet/cashback/catalog`.
 *
 * الخادم يقرّر كل شيء (المفتاحان، الإطلاق التدريجي، الاستثناء، القاعدة الخاصة،
 * السقف) بالدوال نفسها التي يجمّد بها الشراء مكافأته؛ الواجهة تعرض فقط.
 * والمبلغ «حتى»: محسوب على سعر القائمة، والكوبون أو خصم الطالب ينقصانه.
 */
export type CashbackCatalogOffer = { rateBps: number; maxAwardMinor: string; capMinor: string | null }
export type CashbackCatalog = { enabled: boolean; delayDays: number | null; offers: Record<string, CashbackCatalogOffer> }

const OFF: CashbackCatalog = { enabled: false, delayDays: null, offers: {} }

/**
 * الزائر يقرأ العرض العام، والمسجَّل يقرأ عرضه هو (يشمله الإطلاق التدريجي إن
 * كان في قائمة الاختبار). وأي فشل يعني «لا عرض» بصمت: شارةٌ ترويجية لا يجوز
 * أن تكسر قائمة المعسكرات.
 */
export function useCashbackCatalog(): CashbackCatalog {
  const user = useBackendUser()
  const resource = useBackendResource<CashbackCatalog>({
    path: user ? '/student-wallet/cashback/catalog/me' : '/student-wallet/cashback/catalog',
    auth: Boolean(user),
    initial: OFF,
    isEmpty: () => false,
    errorMessage: '',
  })
  return resource.status === 'success' && resource.data?.enabled ? resource.data : OFF
}

/** ٥٠٠ ← «٥٪»، و٢٥٠ ← «٢٫٥٪» — لا تقريب يرفع ٢٫٥ إلى ٣. */
export function formatCashbackRate(rateBps: number): string {
  return `${formatArNumber(rateBps / 100, { maximumFractionDigits: 2 })}٪`
}

/** عدد الأيام بصيغته العربية: يوم واحد، يومين، ٣ أيام، ١٤ يوماً. */
export function formatDays(days: number): string {
  if (days === 1) return 'يوم واحد'
  if (days === 2) return 'يومين'
  if (days >= 3 && days <= 10) return `${formatArNumber(days)} أيام`
  return `${formatArNumber(days)} يوماً`
}
