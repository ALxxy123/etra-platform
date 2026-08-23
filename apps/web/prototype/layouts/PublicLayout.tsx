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
      {!isDashboardPath ? <PublicHeader /> : null}
      <main className="public-main">
        <Outlet />
      </main>
      {!hidePublicFooter ? <PublicFooter /> : null}
      <PublicChatWidget />
    </div>
  )
}
