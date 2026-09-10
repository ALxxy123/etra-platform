'use client'

import { useEffect } from 'react'
import App from '../../prototype/App'
import { restoreEtraSession } from '../../prototype/lib/cartStorage'

/**
 * التطبيق يُرسم فوراً — لا ينتظر أي نداء شبكة.
 *
 * كان يحبس الرسم الأول خلف `GET /courses` (شاشة «جاري تحميل إترا...» حتى
 * يعود الرد أو يفشل، بلا مهلة) ليملأ مصفوفتين لا تقرؤهما أي شاشة. كل شاشة
 * تجلب ما تحتاجه بنفسها وتعرض حالة تحميلها في مكانها.
 */
export default function PrototypeClient() {
  useEffect(() => {
    restoreEtraSession()
  }, [])

  return <App />
}
