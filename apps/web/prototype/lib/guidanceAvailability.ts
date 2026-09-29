import { useEffect, useState } from 'react'
import { backendGet } from './backendClient'

/**
 * إتاحة «إرشاد إترا» كما يحسبها الخادم (`GET /guidance-availability`): مفتاح
 * الإيقاف العام أو معاينة معزولة. الإخفاء في الواجهة عرضٌ فقط — مسارات
 * الإرشاد في الخادم تردّ 404 والمفتاح مطفأ مهما عرضت الواجهة.
 *
 * طلب واحد لكل تحميل صفحة، والافتراضي «مطفأ» حتى يصل الرد وعند أي فشل:
 * ظهور رابط لميزة مطفأة أسوأ من تأخّر ظهوره لحظة.
 */
let pending: Promise<boolean> | null = null

export function fetchGuidanceAvailability(): Promise<boolean> {
  pending ??= backendGet<{ available?: boolean }>('/guidance-availability', false)
    .then((body) => body?.available === true)
    .catch(() => {
      pending = null
      return false
    })
  return pending
}

export function useGuidanceAvailability(): boolean {
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    let alive = true
    fetchGuidanceAvailability().then((value) => {
      if (alive) setAvailable(value)
    })
    return () => {
      alive = false
    }
  }, [])
  return available
}
