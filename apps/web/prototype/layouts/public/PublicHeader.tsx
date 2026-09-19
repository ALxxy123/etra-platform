import { Menu, ShoppingBag, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { Logo } from '../../components/Logo/Logo'
import { NATIONAL_DAY_ENABLED, NATIONAL_DAY_CODE } from '../../theme/national-day'
import { logoutEverywhere } from '../../lib/backendClient'
import {
  authedCartCount,
  dashboardPathForRole,
  isEtraSessionAuthed,
  readEtraRole,
  subscribeCart,
  type EtraUserRole,
} from '../../lib/cartStorage'

/*
 * كان هنا مدخل «تجربة التعلّم» يشير إلى `/about#learning-experience`، أي إلى
 * **الصفحة نفسها** التي يشير إليها «عن إترا» — مدخلان في الشريط لوجهة واحدة.
 * والأسوأ أن المرساة تقع على قسم عنوانه «من نحن»، فالتسمية تناقض وجهتها،
 * ولا يوجد في الموقع محتوى يصف تجربة التعلّم أصلاً ليشير إليه.
 */
// المتجر قبل المعسكرات: المتجر يعرض الركائز كلّها، والمعسكرات واحدة منها.
// تقديم المعسكرات كان يقرأ كأن المنصة معسكرات وما عداها تابع.
const primaryLinks = [
  { to: '/', label: 'الرئيسية', end: true },
  { to: '/store/products', label: 'المتجر' },
  { to: '/bootcamps', label: 'المعسكرات' },
  // المدونة كانت في التذييل وحده: محتوىً كامل لا يصل إليه إلا من نزل آخر
  // الصفحة، وهو أوّل ما يقرؤه زائرٌ لم يقرّر الشراء بعد.
  { to: '/blog', label: 'المدونة' },
  { to: '/about', label: 'عن إترا' },
] as const

type PrimaryLinkTo = (typeof primaryLinks)[number]['to']

/**
 * أي مدخل في الشريط يُعلَّم نشطاً لهذا المسار. لا يأخذ `hash`: لم يعد أي مدخل
 * يشير إلى مرساة داخل صفحة، فالمسار وحده يحسم.
 */
export function activePrimaryLinkTo(pathname: string): PrimaryLinkTo | null {
  if (pathname === '/about') return '/about'
  if (pathname === '/') return '/'
  // المتجر يشمل صفحة الدورة المفردة `/courses/:slug` — يفتحها الزائر القادم من
  // بحث أو رابط مُشارَك، والمدخل يجب أن يبقى مُعلَّماً وهو فيها.
  if (pathname === '/store/products' || pathname.startsWith('/courses/'))
    return '/store/products'
  if (pathname === '/bootcamps' || pathname.startsWith('/bootcamps/'))
    return '/bootcamps'
  // المقال المفرد يبقي «المدونة» مُعلَّمة — القارئ فيها لا خارجها.
  if (pathname === '/blog' || pathname.startsWith('/blog/')) return '/blog'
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
  const activePrimaryLink = activePrimaryLinkTo(location.pathname)

  // يُبطل الجلسة على الخادم أيضاً — انظر `logoutEverywhere`.
  const onLogout = async () => {
    setMobileOpen(false)
    await logoutEverywhere()
    navigate('/')
  }

  return (
    <>
      {/*
        كان النصّ «التسجيل متاح للدفعة القادمة»: ادّعاء عن توفّر المقاعد مكتوب
        في الكود، فيظهر حتى حين لا تكون أي دفعة مفتوحة. حالة المقاعد يعرفها
        الباكند وحده، فبقي الشريط تعريفاً بالبرامج لا وعداً بتسجيل مفتوح.
      */}
      <aside className="editorial-announcement" aria-label={NATIONAL_DAY_ENABLED ? 'عروض اليوم الوطني السعودي 96' : 'تعريف بالبرامج'}>
        <div className="editorial-announcement__inner">
          <span>{NATIONAL_DAY_ENABLED ? <><img className="national-day-flag" src="/illustrations/national-day-flag.svg" alt="" width={24} height={16} /> عروض اليوم الوطني 96: خصم يصل إلى 30% على المسارات التقنية | كود: <bdi>{NATIONAL_DAY_CODE}</bdi></> : 'معسكرات وورش وإرشاد بالعربية'}</span>
          <span className="editorial-announcement__separator" aria-hidden>
            ·
          </span>
          <Link to="/store/products">{NATIONAL_DAY_ENABLED ? 'احجز مقعدك' : 'استعرض البرامج'}</Link>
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
