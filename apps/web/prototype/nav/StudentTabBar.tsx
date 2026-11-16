import { Link, useLocation } from 'react-router-dom'
import { CalendarDays, Headset, Home, LayoutGrid, MessagesSquare, Route, Wallet } from 'lucide-react'
import { activeWorkspacePath } from './adminNavigationModel'
import type { NavGroup } from './config'

/**
 * شريط سفلي للطالب على الجوال: أكثر ما يُفتح على بُعد إبهام، و«المزيد» يفتح
 * القائمة الكاملة نفسها — لا قسم يختفي، كل الأقسام في الدرج كما كانت.
 */
const TABS = [
  { to: '/student', label: 'الرئيسية', icon: Home },
  { to: '/student/bootcamps', label: 'معسكراتي', icon: CalendarDays },
  { to: '/student/progress-map', label: 'تقدّمي', icon: Route },
  { to: '/student/community', label: 'المجتمع', icon: MessagesSquare },
] as const

/**
 * السفير: أكثر ما يُفتح في الشريط (الرئيسية، العمولات، المجتمع، الإدارة)،
 * و«المزيد» يفتح القائمة الكاملة نفسها — روابطي وخصمي وبيانات الصرف فيها.
 * يستعمل أنماط شريط الطالب نفسها (`.student-tabbar`) لهوية واحدة.
 */
const AMBASSADOR_TABS = [
  { to: '/ambassador', label: 'الرئيسية', icon: Home },
  { to: '/ambassador/earnings', label: 'العمولات', icon: Wallet },
  { to: '/ambassador/community', label: 'المجتمع', icon: MessagesSquare },
  { to: '/ambassador/contact', label: 'الإدارة', icon: Headset },
] as const

export function AmbassadorTabBar({
  groups,
  menuOpen,
  onMore,
}: {
  groups: NavGroup[]
  menuOpen: boolean
  onMore: () => void
}) {
  const { pathname } = useLocation()
  const active = activeWorkspacePath(pathname, groups, '/ambassador')
  const inTabs = AMBASSADOR_TABS.some((tab) => tab.to === active)
  return (
    <nav className="student-tabbar" aria-label="التنقل السريع">
      {AMBASSADOR_TABS.map(({ to, label, icon: Icon }) => (
        <Link
          key={to}
          to={to}
          className={active === to ? 'is-active' : undefined}
          aria-current={active === to ? 'page' : undefined}
        >
          <Icon size={21} strokeWidth={1.9} aria-hidden />
          <span>{label}</span>
        </Link>
      ))}
      <button
        type="button"
        className={!inTabs || menuOpen ? 'is-active' : undefined}
        aria-expanded={menuOpen}
        aria-controls="dash-drawer"
        onClick={onMore}
      >
        <LayoutGrid size={21} strokeWidth={1.9} aria-hidden />
        <span>المزيد</span>
      </button>
    </nav>
  )
}

export function StudentTabBar({
  groups,
  menuOpen,
  onMore,
}: {
  groups: NavGroup[]
  menuOpen: boolean
  onMore: () => void
}) {
  const { pathname } = useLocation()
  const active = activeWorkspacePath(pathname, groups, '/student')
  const inTabs = TABS.some((tab) => tab.to === active)
  return (
    <nav className="student-tabbar" aria-label="التنقل السريع">
      {TABS.map(({ to, label, icon: Icon }) => (
        <Link
          key={to}
          to={to}
          className={active === to ? 'is-active' : undefined}
          aria-current={active === to ? 'page' : undefined}
        >
          <Icon size={21} strokeWidth={1.9} aria-hidden />
          <span>{label}</span>
        </Link>
      ))}
      <button
        type="button"
        className={!inTabs || menuOpen ? 'is-active' : undefined}
        aria-expanded={menuOpen}
        aria-controls="dash-drawer"
        onClick={onMore}
      >
        <LayoutGrid size={21} strokeWidth={1.9} aria-hidden />
        <span>المزيد</span>
      </button>
    </nav>
  )
}
