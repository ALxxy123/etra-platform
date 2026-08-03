import { useEffect } from 'react'
import { BrowserRouter, useLocation } from 'react-router-dom'
import { AppRoutes } from './AppRoutes'
import { trackPageview } from '../lib/analytics'

export default function App() {
  return (
    <BrowserRouter>
      <PageviewTracker />
      <AppRoutes />
    </BrowserRouter>
  )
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
