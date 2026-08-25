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
  return (
    <div className="public-layout">
      <a className="skip-link" href="#main-content">
        تخطَّ إلى المحتوى
      </a>
      {!isDashboardPath ? <PublicHeader /> : null}
      {/*
        لوحات التحكّم تُصيَّر داخل هذا التخطيط أيضاً، فلا يصلح تمييز صفحات
        الموقع العام بـ`.public-layout` وحدها. هذا المُعدِّل هو ما يسمح بإعطاء
        الصفحات العامة عرض الإطار التحريري الواسع، وترك اللوحات على عرضها.
      */}
      <main
        id="main-content"
        className={isDashboardPath ? 'public-main' : 'public-main public-main--site'}
      >
        <Outlet />
      </main>
      {!hidePublicFooter ? <PublicFooter /> : null}
      <PublicChatWidget />
    </div>
  )
}
