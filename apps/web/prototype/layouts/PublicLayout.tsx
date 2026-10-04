import { Suspense } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { PublicChatWidget } from '../components/PublicChatWidget/PublicChatWidget'
import { RouteFallback } from '../lib/lazyRoute'
import './PublicLayout.css'
import { PublicFooter } from './public/PublicFooter'
import { PublicHeader } from './public/PublicHeader'
import { NATIONAL_DAY_ENABLED } from '../theme/national-day'
import './public/public-shell.css'

const AUTH_NO_FOOTER_PATHS = new Set(['/login', '/register', '/reset-password'])

const DASHBOARD_ROOTS = ['/student', '/mentor', '/ambassador', '/admin']

export function PublicLayout() {
  const location = useLocation()
  // مطابقة بالمقطع لا بالبادئة: `/mentor-join` و`/ambassador-join` صفحتان
  // عامّتان تبدآن بحروف `/mentor` و`/ambassador`، وكانتا تُعامَلان لوحةً
  // فتُصيَّران بلا ترويسة الموقع ولا تذييله.
  const isDashboardPath = DASHBOARD_ROOTS.some(
    (root) => location.pathname === root || location.pathname.startsWith(`${root}/`),
  )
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
    <div data-national-home={NATIONAL_DAY_ENABLED && location.pathname === '/' ? '' : undefined} className={isDashboardPath ? 'public-layout public-layout--dash' : 'public-layout'}>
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
      {/*
        حدّ التحميل داخل الغلاف لا فوقه: الرأس والتذييل باقيان والشاشة وحدها
        تُجلب. واللوحات لها حدّها الخاص داخل `DashboardLayout` فتبقى قائمتها.
      */}
      {isDashboardPath ? (
        <div className="public-main">
          <Suspense fallback={<RouteFallback />}>
            <Outlet />
          </Suspense>
        </div>
      ) : (
        <main id="main-content" className="public-main public-main--site">
          <Suspense fallback={<RouteFallback />}>
            <Outlet />
          </Suspense>
        </main>
      )}
      {!hidePublicFooter ? <PublicFooter /> : null}
      <PublicChatWidget />
    </div>
  )
}
