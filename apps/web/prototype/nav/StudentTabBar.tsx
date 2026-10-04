import { Link, useLocation } from 'react-router-dom'
import { CalendarDays, Home, Landmark, LayoutGrid, Link2, MessagesSquare, Route, Wallet } from 'lucide-react'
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
 * السفير: أقسامه الأربعة كلها في الشريط — لا «المزيد»، فلا شيء مخفيّ خلفه.
 * يستعمل أنماط شريط الطالب نفسها (`.student-tabbar`) لهوية واحدة.
 */
const AMBASSADOR_TABS = [
  { to: '/ambassador', label: 'الرئيسية', icon: Home },
  { to: '/ambassador/links', label: 'روابطي', icon: Link2 },
  { to: '/ambassador/earnings', label: 'العمولات', icon: Wallet },
  { to: '/ambassador/profile', label: 'الصرف', icon: Landmark },
] as const

export function AmbassadorTabBar({ groups }: { groups: NavGroup[] }) {
  const { pathname } = useLocation()
  const active = activeWorkspacePath(pathname, groups, '/ambassador')
  return (
    <nav className="student-tabbar student-tabbar--four" aria-label="التنقل السريع">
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
