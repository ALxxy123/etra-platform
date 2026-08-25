import { Menu, ShoppingBag, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { Logo } from '../../components/Logo/Logo'
import {
  authedCartCount,
  dashboardPathForRole,
  isEtraSessionAuthed,
  logoutEtraSession,
  readEtraRole,
  subscribeCart,
  type EtraUserRole,
} from '../../lib/cartStorage'

const primaryLinks = [
  { to: '/', label: 'الرئيسية', end: true },
  { to: '/bootcamps', label: 'المعسكرات' },
  { to: '/store/products', label: 'المتجر' },
  { to: '/about#learning-experience', label: 'تجربة التعلّم' },
  { to: '/about', label: 'عن إترا' },
] as const

type PrimaryLinkTo = (typeof primaryLinks)[number]['to']

export function activePrimaryLinkTo(
  pathname: string,
  hash: string,
): PrimaryLinkTo | null {
  if (pathname === '/about') {
    return hash === '#learning-experience'
      ? '/about#learning-experience'
      : '/about'
  }
  if (pathname === '/') return '/'
  // المتجر يشمل صفحة الدورة المفردة `/courses/:slug` — يفتحها الزائر القادم من
  // بحث أو رابط مُشارَك، والمدخل يجب أن يبقى مُعلَّماً وهو فيها.
  if (pathname === '/store/products' || pathname.startsWith('/courses/'))
    return '/store/products'
  if (pathname === '/bootcamps' || pathname.startsWith('/bootcamps/'))
    return '/bootcamps'
  return null
}

export function PublicHeader() {
  const location = useLocation()
  const navigate = useNavigate()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [sessionAuthed, setSessionAuthed] = useState(false)
  const [userRole, setUserRole] = useState<EtraUserRole>('student')
  const [cartBadgeCount, setCartBadgeCount] = useState(0)

  useEffect(() => {
    const syncSession = () => {
      setSessionAuthed(isEtraSessionAuthed())
      setUserRole(readEtraRole())
      setCartBadgeCount(authedCartCount())
    }

    syncSession()
    return subscribeCart(syncSession)
  }, [])

  useEffect(() => {
    setMobileOpen(false)
  }, [location.key])

  const showCartButton = !sessionAuthed || userRole === 'student'
  const dashboardPath = dashboardPathForRole(userRole)
  const activePrimaryLink = activePrimaryLinkTo(
    location.pathname,
    location.hash,
  )

  const onLogout = () => {
    logoutEtraSession()
    setMobileOpen(false)
    navigate('/')
  }

  return (
    <>
      <aside className="editorial-announcement" aria-label="إعلان التسجيل">
        <div className="editorial-announcement__inner">
          <span>التسجيل متاح للدفعة القادمة</span>
          <span className="editorial-announcement__separator" aria-hidden>
            ·
          </span>
          <Link to="/bootcamps">استكشف المعسكرات</Link>
        </div>
      </aside>

      <header className="editorial-header">
        <div className="editorial-header__inner">
          <NavLink
            to="/"
            aria-label="إترا — الرئيسية"
            className="editorial-header__brand"
          >
            <Logo height={26} />
          </NavLink>

          <nav className="editorial-header__nav" aria-label="التنقل الرئيسي">
            {primaryLinks.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                className={`editorial-header__nav-link${link.to === activePrimaryLink ? ' editorial-header__nav-link--active' : ''}`}
                aria-current={
                  link.to === activePrimaryLink ? 'page' : undefined
                }
              >
                {link.label}
              </Link>
            ))}
          </nav>

          <div className="editorial-header__actions">
            <Link
              className="editorial-header__account"
              to={sessionAuthed ? dashboardPath : '/login'}
            >
              {sessionAuthed ? 'منصتي' : 'تسجيل الدخول'}
            </Link>
            {sessionAuthed ? (
              <button
                type="button"
                className="editorial-header__logout"
                onClick={onLogout}
              >
                تسجيل الخروج
              </button>
            ) : null}
            <Link to="/bootcamps" className="editorial-header__cta">
              استعرض المعسكرات
            </Link>
            {showCartButton ? (
              <Link
                to="/cart"
                className="editorial-header__cart"
                aria-label="السلة"
              >
                <ShoppingBag size={21} strokeWidth={1.8} aria-hidden />
                {cartBadgeCount > 0 ? (
                  <span className="editorial-header__cart-count">
                    {cartBadgeCount.toLocaleString('ar-SA', {
                      maximumFractionDigits: 0,
                    })}
                  </span>
                ) : null}
              </Link>
            ) : null}
          </div>

          <button
            type="button"
            className="editorial-header__menu-button"
            aria-label={mobileOpen ? 'إغلاق قائمة التنقل' : 'فتح قائمة التنقل'}
            aria-expanded={mobileOpen}
            aria-controls="editorial-mobile-navigation"
            onClick={() => setMobileOpen((open) => !open)}
          >
            {mobileOpen ? (
              <X size={25} aria-hidden />
            ) : (
              <Menu size={25} aria-hidden />
            )}
          </button>
        </div>

        <div
          id="editorial-mobile-navigation"
          className="editorial-header__drawer"
          hidden={!mobileOpen}
        >
          <nav
            className="editorial-header__drawer-nav"
            aria-label="التنقل الرئيسي للجوال"
          >
            {primaryLinks.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                className={`editorial-header__drawer-link${link.to === activePrimaryLink ? ' editorial-header__drawer-link--active' : ''}`}
                aria-current={
                  link.to === activePrimaryLink ? 'page' : undefined
                }
              >
                {link.label}
              </Link>
            ))}
          </nav>

          <div className="editorial-header__drawer-actions">
            <Link
              className="editorial-header__drawer-account"
              to={sessionAuthed ? dashboardPath : '/login'}
            >
              {sessionAuthed ? 'منصتي' : 'تسجيل الدخول'}
            </Link>
            <Link to="/bootcamps" className="editorial-header__drawer-cta">
              استعرض المعسكرات
            </Link>
            {showCartButton ? (
              <Link
                to="/cart"
                className="editorial-header__drawer-cart"
                aria-label="السلة"
              >
                <ShoppingBag size={20} strokeWidth={1.8} aria-hidden />
                <span>السلة</span>
                {cartBadgeCount > 0 ? (
                  <span className="editorial-header__drawer-cart-count">
                    {cartBadgeCount.toLocaleString('ar-SA', {
                      maximumFractionDigits: 0,
                    })}
                  </span>
                ) : null}
              </Link>
            ) : null}
            {sessionAuthed ? (
              <button
                type="button"
                className="editorial-header__drawer-logout"
                onClick={onLogout}
              >
                تسجيل الخروج
              </button>
            ) : null}
          </div>
        </div>
      </header>
    </>
  )
}
