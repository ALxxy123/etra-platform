import { Outlet } from 'react-router-dom'
import { useGuidanceAvailabilityState } from '../../lib/guidanceAvailability'
import { NotFoundPage } from '../sharedScreens'

/**
 * حارس كل مسارات «إرشاد إترا» في الواجهة (العامة والطالب والمرشد والأدمن).
 *
 * والإرشاد مطفأ تُعرض صفحة 404 العادية للموقع — لا «قريباً» ولا اسم الميزة —
 * فمن يكتب الرابط لا يعرف أن شيئاً موجوداً. الخادم يرفض المسارات نفسها بـ404
 * أصلاً (`GuidanceKillSwitchGuard`)؛ هذا يمنع الواجهة من كشف ما يرفضه.
 * لا شيء يُرسم قبل وصول الرد، ولا تُحمَّل حزمة الصفحة نفسها قبله.
 */
export function GuidanceGate() {
  const state = useGuidanceAvailabilityState()
  if (state === 'checking') return null
  return state === 'on' ? <Outlet /> : <NotFoundPage />
}
