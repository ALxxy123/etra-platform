import type { ReactNode } from 'react'
import { AlertTriangle, LockKeyhole, LogIn, RotateCcw } from 'lucide-react'
import type { ResourceState } from '../../lib/backendResource'
import { Button } from '../Button/Button'
import { EmptyState } from '../EmptyState/EmptyState'
import { Skeleton } from '../Skeleton/Skeleton'
import './ResourceState.css'

export type DashboardResourceStateProps<T> = {
  state: ResourceState<T>
  emptyTitle: string
  emptyDescription?: string
  emptyAction?: ReactNode
  notFoundTitle?: string
  notFoundDescription?: string
  onRetry: () => void
  children: (data: T) => ReactNode
}

export function DashboardResourceState<T>({
  state,
  emptyTitle,
  emptyDescription,
  emptyAction,
  notFoundTitle = 'العنصر غير موجود',
  notFoundDescription = 'ربما حُذف العنصر أو تغيّر رابطه.',
  onRetry,
  children,
}: DashboardResourceStateProps<T>) {
  if (state.status === 'loading') {
    return (
      <div
        className="dashboard-resource dashboard-resource--loading"
        aria-live="polite"
        aria-label="جارٍ تحميل البيانات"
      >
        <Skeleton variant="title" />
        <Skeleton />
        <Skeleton />
      </div>
    )
  }

  if (state.status === 'empty') {
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
      />
    )
  }

  if (state.status === 'unauthorized') {
    return (
      <EmptyState
        icon={<LogIn size={28} strokeWidth={1.6} aria-hidden />}
        title="انتهت جلسة الدخول"
        description={state.error}
        action={<Button to="/login">تسجيل الدخول</Button>}
      />
    )
  }

  if (state.status === 'forbidden') {
    return (
      <EmptyState
        icon={<LockKeyhole size={28} strokeWidth={1.6} aria-hidden />}
        title="لا تملك صلاحية لعرض هذه البيانات"
        description={state.error}
      />
    )
  }

  if (state.status === 'error' && state.errorStatus === 404) {
    return (
      <EmptyState title={notFoundTitle} description={notFoundDescription} />
    )
  }

  if (state.status === 'error') {
    return (
      <div
        className="dashboard-resource dashboard-resource--error"
        role="alert"
      >
        <AlertTriangle size={28} strokeWidth={1.6} aria-hidden />
        <div>
          <h3>تعذّر تحميل البيانات</h3>
          <p>{state.error}</p>
        </div>
        <Button variant="secondary" onClick={onRetry}>
          <RotateCcw size={16} aria-hidden />
          إعادة المحاولة
        </Button>
      </div>
    )
  }

  return <>{children(state.data)}</>
}
