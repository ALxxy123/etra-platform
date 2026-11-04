import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { ensureSessionRestored } from '../lib/backendClient'
import { dashboardPathForRole, isEtraSessionAuthed, readEtraRole } from '../lib/cartStorage'

/**
 * إطار الغرف المباشرة: صفحة كاملة بلا شريط اللوحة الجانبي (منتج اتصال مستقل)،
 * بقواعد الجلسة نفسها التي تطبّقها `DashboardLayout`: استعادة الجلسة قبل الحكم،
 * ثم التحقّق من أن المسار يخصّ دور المستخدم. الضيف (`?guest=1`) لا يحتاج جلسة؛
 * صلاحيته يقرّرها الخادم من مفتاحه وحده.
 */
export function RoomLayout({ role, children }: { role?: 'student' | 'mentor' | 'admin'; children: ReactNode }) {
  const { pathname, search } = useLocation()
  const [params] = useSearchParams()
  const guest = !role && params.get('guest') === '1'
  const [state, setState] = useState<'checking' | 'in' | 'out'>(() =>
    guest || isEtraSessionAuthed() ? 'in' : 'checking',
  )
  useEffect(() => {
    if (state !== 'checking') return
    let alive = true
    void ensureSessionRestored().then((ok) => {
      if (alive) setState(ok ? 'in' : 'out')
    })
    return () => {
      alive = false
    }
  }, [state])

  if (state === 'checking') {
    return (
      <div className="dash-session-check" role="status" aria-live="polite">
        جارٍ التحقق من جلستك…
      </div>
    )
  }
  if (state === 'out') return <Navigate to={`/login?next=${encodeURIComponent(`${pathname}${search}`)}`} replace />
  if (role && readEtraRole() !== role) return <Navigate to={dashboardPathForRole(readEtraRole())} replace />
  return <>{children}</>
}
