import { Fragment, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { AnnouncementBanner } from '../components/AnnouncementBanner/AnnouncementBanner'
import { NationalDayBadge } from '../theme/NationalDayBadge'
import { lazyNamed, RouteFallback } from '../lib/lazyRoute'
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Home, LogOut, Menu, X } from 'lucide-react'
import {
  ensureSessionRestored,
  firstName,
  logoutEverywhere,
  useBackendUser,
} from '../lib/backendClient'
import {
  dashboardPathForRole,
  isEtraSessionAuthed,
  readEtraRole,
} from '../lib/cartStorage'
import { filterNavByFeatures, navGroupsForPath, type NavGroup } from '../nav/config'
import { useGuidanceAvailability } from '../lib/guidanceAvailability'
import { useNetworkLabAuthoringAccess } from '../lib/networkLabAccess'
import { useGuidanceLabAuthoringAccess } from '../lib/guidanceLabAccess'
import { useStudentWalletCapabilities } from '../lib/studentWalletAvailability'
import { useLiveAvailability } from '../lib/liveClassroom'
import './DashboardLayout.css'
import { AdminNavigation } from '../nav/AdminNavigation'
import { AmbassadorTabBar, StudentTabBar } from '../nav/StudentTabBar'
import { Logo } from '../components/Logo/Logo'
import { workspaceCrumbs } from '../nav/adminNavigationModel'
import './admin-workspace.css'
import './student-workspace.css'
import '../theme/admin-dark.css'
import { useAdminTheme } from '../theme/useAdminTheme'
import { AdminThemeSwitch } from '../theme/AdminThemeSwitch'

// ألوان الصفحات الداكنة المولَّدة تُجلب عند أول تفعيل للوضع الداكن فقط.
const AdminDarkStyles = lazyNamed(() => import('../theme/AdminDarkStyles'), 'AdminDarkStyles')

const ROLE_LABELS: Record<string, string> = {
  student: 'لوحة الطالب',
  mentor: 'لوحة المرشد',
  ambassador: 'لوحة السفير',
  admin: 'لوحة الإدارة',
  finance: 'لوحة المالية',
}

/**
 * مساحات العمل التشغيلية تتشارك هوية واحدة (`admin-workspace.css`): علامة في
 * رأس الشريط، بحث في الأقسام، مجموعات قابلة للطي، ومسار صفحة أعلى المحتوى.
 * كل الأدوار التشغيلية تتشارك الهوية نفسها.
 */
const WORKSPACES: Record<string, { root: string; brand: string; crumb: string; searchLabel: string }> = {
  admin: { root: '/admin', brand: 'مساحة الإدارة', crumb: 'الإدارة', searchLabel: 'ابحث في أقسام الإدارة' },
  student: { root: '/student', brand: 'مساحة الطالب', crumb: 'الطالب', searchLabel: 'ابحث في أقسام الطالب' },
  ambassador: { root: '/ambassador', brand: 'مساحة السفير', crumb: 'السفير', searchLabel: 'ابحث في أقسام السفير' },
  mentor: { root: '/mentor', brand: 'مساحة المرشد', crumb: 'المرشد', searchLabel: 'ابحث في أقسام المرشد' },
}

function SidebarNav({ groups, onNavigate }: { groups: NavGroup[]; onNavigate?: () => void }) {
  return (
    <>
      {groups.map((group) => (
        <div key={group.title} className="dash-nav-group">
          <p className="dash-nav-group__title" aria-hidden>
            {group.title}
          </p>
          <div className="dash-nav-group__items">
            {group.items.map((item) => {
              const Icon = item.icon
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={
                    item.to === '/student' ||
                    item.to === '/mentor' ||
                    item.to === '/ambassador' ||
                    item.to === '/admin' || item.to === '/finance'
                  }
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    `dash-sidebar__link ${isActive ? 'dash-sidebar__link--active' : ''}`.trim()
                  }
                >
                  <span className="dash-sidebar__icon">
                    <Icon size={18} strokeWidth={1.8} aria-hidden />
                  </span>
                  <span className="dash-sidebar__label">{item.label}</span>
                </NavLink>
              )
            })}
          </div>
        </div>
      ))}
    </>
  )
}

export function DashboardLayout() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const guidanceAvailable = useGuidanceAvailability()
  const walletCapabilities = useStudentWalletCapabilities()
  const role = readEtraRole()
  // Server returns admin=false unless the private live switch and allowlist include this admin.
  const live = useLiveAvailability()
  const networkLabs = useNetworkLabAuthoringAccess(role === 'mentor' || role === 'student')
  const networkStudio = useNetworkLabAuthoringAccess(role === 'mentor' && guidanceAvailable, '/network-labs/studio/access')
  const guidanceLabs = useGuidanceLabAuthoringAccess(role === 'mentor' && guidanceAvailable)
  const navGroups = useMemo(
    () => filterNavByFeatures(navGroupsForPath(pathname), {
      guidance: guidanceAvailable,
      networkLabs,
      networkStudio,
      guidanceLabs,
      studentWallet: walletCapabilities.status === 'success' && walletCapabilities.data.visible,
      adminWallet: walletCapabilities.status === 'success' && walletCapabilities.data.canReadAdmin === true,
      liveRooms: live.admin,
    }),
    [pathname, guidanceAvailable, networkLabs, networkStudio, guidanceLabs, walletCapabilities.status, walletCapabilities.data.visible, walletCapabilities.data.canReadAdmin, live.admin],
  )
  const expectedPrefix = `/${role}`
  const [drawerOpen, setDrawerOpen] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  // فوق العودة المبكّرة أدناه: الخطّافات لا تُستدعى شرطياً.
  const user = useBackendUser()
  // الوضع الداكن لمساحة الأدمن وحدها؛ بقية الأدوار تبقى على مظهرها.
  const adminTheme = useAdminTheme(role === 'admin')

  /*
   * قبل الحكم بأن الزائر غير مسجَّل: جرّب استعادة الجلسة.
   *
   * `isEtraSessionAuthed` يقرأ `sessionStorage` وهو يموت بإغلاق التبويب، بينما
   * كعكة التحديث صالحة أسبوعاً. فكان الطالب العائد يُطرد إلى `/login` وجلسته
   * حيّة — يسجّل دخوله كل مرة يفتح فيها المنصّة. الحالة الثالثة (`checking`)
   * هي ما يمنع الطرد قبل أن نعرف.
   */
  const [authState, setAuthState] = useState<'checking' | 'in' | 'out'>(() =>
    isEtraSessionAuthed() ? 'in' : 'checking',
  )

  useEffect(() => {
    if (authState !== 'checking') return
    let alive = true
    ensureSessionRestored().then((ok) => {
      if (alive) setAuthState(ok ? 'in' : 'out')
    })
    return () => {
      alive = false
    }
  }, [authState])

  useEffect(() => {
    setDrawerOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!drawerOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawerOpen(false)
        menuButtonRef.current?.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = ''
    }
  }, [drawerOpen])

  if (authState === 'checking') {
    return (
      <div className="dash-session-check" role="status" aria-live="polite">
        جارٍ التحقق من جلستك…
      </div>
    )
  }

  if (authState === 'out') {
    // الوجهة تُحفظ ليعود المستخدم إلى ما قصده بعد الدخول، لا إلى لوحته العامة.
    const here = `${pathname}${search}`
    return <Navigate to={`/login?next=${encodeURIComponent(here)}`} replace />
  }

  if (!pathname.startsWith(expectedPrefix)) {
    return <Navigate to={dashboardPathForRole(role)} replace />
  }

  const roleLabel = ROLE_LABELS[role] ?? 'لوحة إترا'
  const workspace = WORKSPACES[role]
  const renderNav = (onNavigate?: () => void) =>
    workspace ? (
      <AdminNavigation
        groups={navGroups}
        root={workspace.root}
        searchLabel={workspace.searchLabel}
        onNavigate={onNavigate}
      />
    ) : (
      <SidebarNav groups={navGroups} onNavigate={onNavigate} />
    )
  // الاسم الأول وحده يكفي للتعريف، ولا يفيض عن عرض الشريط.
  const userName = firstName(user?.fullName) || 'حسابك'

  // `logoutEverywhere` لا `logoutEtraSession`: الثاني ينظّف المتصفّح وحده
  // ويترك كعكة التحديث وصفّها في القاعدة صالحَين أسبوعاً.
  const onLogout = async () => {
    setDrawerOpen(false)
    await logoutEverywhere()
    navigate('/')
  }

  return (
    <div className={`dash-shell ${workspace ? `admin-workspace ${role}-workspace` : ''}`.trim()}>
      {role === 'admin' && adminTheme.theme === 'dark' ? (
        <Suspense fallback={null}>
          <AdminDarkStyles />
        </Suspense>
      ) : null}
      <a className="skip-link" href="#main-content">
        تخطَّ إلى المحتوى
      </a>

      <div className="dash-mobile-bar">
        <button
          ref={menuButtonRef}
          type="button"
          className="dash-mobile-bar__menu"
          aria-label={drawerOpen ? 'إغلاق قائمة التنقل' : 'فتح قائمة التنقل'}
          aria-expanded={drawerOpen}
          aria-controls="dash-drawer"
          onClick={() => setDrawerOpen((open) => !open)}
        >
          {drawerOpen ? <X size={22} strokeWidth={1.8} aria-hidden /> : <Menu size={22} strokeWidth={1.8} aria-hidden />}
        </button>
        <span className="dash-mobile-bar__title">{roleLabel}</span>
        <button type="button" className="dash-mobile-bar__logout" onClick={onLogout}>
          <LogOut size={18} strokeWidth={1.8} aria-hidden />
          خروج
        </button>
      </div>

      <div className="dash-body">
        <aside className="dash-sidebar" aria-label="القائمة الجانبية">
          {workspace ? (
            <Link to={workspace.root} className="admin-workspace-brand">
              <Logo height={28} />
              <span>{workspace.brand}</span>
            </Link>
          ) : null}
          <nav className="dash-sidebar__nav" aria-label={`${roleLabel} — أقسام`}>
            {renderNav()}
          </nav>

          {/*
            تذييل الشريط الجانبي. كان زرّا الخروج الوحيدان داخل `dash-mobile-bar`
            و`dash-drawer`، وكلاهما `display:none` فوق 1023px — فلا سبيل لأي دور
            أن يسجّل خروجه على سطح المكتب. والأدمن أسوأ المتضرّرين: مساراته كلها
            تحت `/admin`، ولا مدخل هنا يعيده للموقع العام، فيبقى الحلّ الوحيد
            تعديل شريط العنوان يدوياً.
          */}
          <div className="dash-sidebar__footer">
            <div className="dash-sidebar__identity">
              <span className="dash-sidebar__identity-name">{userName}</span>
              <span className="dash-sidebar__identity-role">{roleLabel}</span>
            </div>
            <Link to="/" className="dash-sidebar__site-link">
              <Home size={16} strokeWidth={1.8} aria-hidden />
              الموقع العام
            </Link>
            <button type="button" className="dash-sidebar__logout" onClick={onLogout}>
              <LogOut size={16} strokeWidth={1.8} aria-hidden />
              تسجيل الخروج
            </button>
          </div>
        </aside>

        {drawerOpen ? (
          <div className="dash-drawer-backdrop" aria-hidden onClick={() => setDrawerOpen(false)} />
        ) : null}
        <div
          id="dash-drawer"
          className={`dash-drawer ${drawerOpen ? 'dash-drawer--open' : ''}`.trim()}
          role="dialog"
          aria-modal="true"
          aria-label="قائمة التنقل"
        >
          <div className="dash-drawer__head">
            <span className="dash-drawer__title">{roleLabel}</span>
            <button
              type="button"
              className="dash-drawer__close"
              aria-label="إغلاق القائمة"
              onClick={() => {
                setDrawerOpen(false)
                menuButtonRef.current?.focus()
              }}
            >
              <X size={20} strokeWidth={1.8} aria-hidden />
            </button>
          </div>
          <nav className="dash-sidebar__nav dash-drawer__nav" aria-label={`${roleLabel} — الأقسام`}>
            {renderNav(() => setDrawerOpen(false))}
          </nav>
          <button type="button" className="dash-drawer__logout" onClick={onLogout}>
            <LogOut size={18} strokeWidth={1.8} aria-hidden />
            تسجيل الخروج
          </button>
        </div>

        <div className="dash-main-wrap">
          {workspace ? (
            <div className="admin-workspace-bar">
              <nav aria-label="مسار الصفحة">
                <Link to={workspace.root}>{workspace.crumb}</Link>
                {workspaceCrumbs(pathname, navGroups, workspace.root).map((crumb) => (
                  <Fragment key={crumb.label}>
                    <span aria-hidden>/</span>
                    {crumb.to ? (
                      <Link to={crumb.to}>{crumb.label}</Link>
                    ) : (
                      <span aria-current="page">{crumb.label}</span>
                    )}
                  </Fragment>
                ))}
              </nav>
              <div className="admin-workspace-tools">
                {role === 'admin' ? (
                  <AdminThemeSwitch value={adminTheme.preference} onChange={adminTheme.setPreference} />
                ) : null}
                <Link to="/" className="admin-workspace-site">
                  <Home size={16} aria-hidden />
                  عرض المنصة
                </Link>
              </div>
            </div>
          ) : null}
          <div className="national-day-dashboard"><NationalDayBadge /></div>
          <main id="main-content" className="dash-content">
            {/*
              الإعلانات أعلى المحتوى في كل لوحة: الخادم يرشّحها بدور القارئ
              وبتاريخ سريانها، فما يصل هنا معنيّ به وسارٍ الآن.
            */}
            <AnnouncementBanner />
            {/* الشاشة تُجلب عند فتحها — القائمة الجانبية والرأس باقيان. */}
            <Suspense fallback={<RouteFallback />}>
              <Outlet />
            </Suspense>
          </main>
        </div>
      </div>
      {role === 'student' ? (
        <StudentTabBar
          groups={navGroups}
          menuOpen={drawerOpen}
          onMore={() => setDrawerOpen((open) => !open)}
        />
      ) : null}
      {role === 'ambassador' ? (
        <AmbassadorTabBar
          groups={navGroups}
          menuOpen={drawerOpen}
          onMore={() => setDrawerOpen((open) => !open)}
        />
      ) : null}
    </div>
  )
}
