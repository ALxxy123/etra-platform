import { useEffect } from 'react'
import { BrowserRouter, useLocation } from 'react-router-dom'
import { AppRoutes } from './AppRoutes'
import { trackPageview } from '../lib/analytics'

export default function App() {
  return (
    <BrowserRouter>
      <PageviewTracker />
      <HashScroller />
      <AppRoutes />
    </BrowserRouter>
  )
}

/**
 * ينقل العرض إلى المرساة عند الانتقال إلى `/مسار#قسم`.
 *
 * المتصفّح يتولّى المراسي داخل الصفحة الواحدة وحدها. أمّا الانتقال بين صفحتين
 * عبر الموجّه فلا تحميل فيه، فلا يقفز المتصفّح إلى شيء — ورابط يَعِد بقسم ثم
 * يُنزل الزائر في أعلى الصفحة وعدٌ لا يُوفى.
 *
 * ولا يُمسّ الانتقال بلا مرساة: إضافة تمرير إلى الأعلى هناك تغيير سلوك أوسع
 * من هذا الإصلاح.
 */
function HashScroller() {
  const { pathname, hash } = useLocation()

  useEffect(() => {
    if (!hash) return
    const id = decodeURIComponent(hash.slice(1))
    // العنصر قد لا يكون في الشجرة بعد عند أول تصيير للمسار الجديد
    const frame = requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({ block: 'start' })
    })
    return () => cancelAnimationFrame(frame)
  }, [pathname, hash])

  return null
}

/**
 * الموجّه في المتصفح لا يُعيد تحميل الصفحة، فالالتقاط التلقائي للزيارات يسجّل
 * زيارة واحدة للجلسة كلها ويجعل قمع التحويل بلا معنى. هنا تُرسل زيارة عند كل
 * تغيّر مسار فعلي.
 */
function PageviewTracker() {
  const { pathname, search } = useLocation()

  useEffect(() => {
    trackPageview(pathname + search)
  }, [pathname, search])

  return null
}
