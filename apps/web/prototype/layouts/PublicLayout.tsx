import { Outlet, useLocation } from 'react-router-dom'
import { PublicChatWidget } from '../components/PublicChatWidget/PublicChatWidget'
import './PublicLayout.css'
import { PublicFooter } from './public/PublicFooter'
import { PublicHeader } from './public/PublicHeader'
import './public/public-shell.css'

const AUTH_NO_FOOTER_PATHS = new Set(['/login', '/register', '/reset-password'])

export function PublicLayout() {
  const location = useLocation()
  const isDashboardPath =
    location.pathname.startsWith('/student') ||
    location.pathname.startsWith('/mentor') ||
    location.pathname.startsWith('/ambassador') ||
    location.pathname.startsWith('/admin')
  const hidePublicFooter =
    AUTH_NO_FOOTER_PATHS.has(location.pathname) || isDashboardPath
  /*
   * لوحات التحكّم تُصيَّر داخل هذا التخطيط أيضاً، فلا يصلح تمييزها
   * بـ`.public-layout` وحدها. المُعدِّلان أدناه هما ما يسمح بإعطاء صفحات
   * الموقع عرض الإطار التحريري وورقه، وترك اللوحات على قماشها وعرضها.
   *
   * و`--dash` يُزيل الخلفية الورقية البيجيّة التي يفرضها
   * `theme/public-editorial.css` على `.public-layout` (وهي محمَّلة بعد
   * `PublicLayout.css` عمداً ليطغى الورق على الأبيض). صحيحة للموقع العام،
   * خاطئة للوحة: كانت تظهر شريطاً بيجاً أسفلها.
   */
  return (
    <div className={isDashboardPath ? 'public-layout public-layout--dash' : 'public-layout'}>
      {/*
        `DashboardLayout` يُصيّر `<main id="main-content">` ورابط تخطٍّ خاصّين
        به. فلو صيّرناهما هنا أيضاً لنتج على كل صفحة لوحة عنصرا `<main>`
        متداخلان (والمواصفة تسمح بواحد) ومعرّف مكرّر يجعل رابط التخطّي يقفز
        إلى الغلاف لا إلى المحتوى. فيتنازل الغلاف عنهما للوحة.
      */}
      {!isDashboardPath ? (
        <a className="skip-link" href="#main-content">
          تخطَّ إلى المحتوى
        </a>
      ) : null}
      {!isDashboardPath ? <PublicHeader /> : null}
      {isDashboardPath ? (
        <div className="public-main">
          <Outlet />
        </div>
      ) : (
        <main id="main-content" className="public-main public-main--site">
          <Outlet />
        </main>
      )}
      {!hidePublicFooter ? <PublicFooter /> : null}
      <PublicChatWidget />
    </div>
  )
}
