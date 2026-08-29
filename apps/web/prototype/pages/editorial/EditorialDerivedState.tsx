import type { ReactNode } from 'react'
import type { ResourceState } from '../../lib/backendResource'

type Props = {
  status: ResourceState<unknown>['status']
  subject: 'tracks' | 'mentors'
  error?: string | null
  hasContent: boolean
  emptyCopy: string
  onRetry: () => void
  children?: ReactNode
}

const loadingCopy = {
  tracks: 'جارٍ تحميل المسارات',
  mentors: 'جارٍ تحميل المرشدين',
} as const

const fallbackError = {
  tracks: 'تعذّر تحميل المسارات. حاول مجدداً.',
  mentors: 'تعذّر تحميل المرشدين. حاول مجدداً.',
} as const

export function EditorialDerivedState({
  status,
  subject,
  error,
  hasContent,
  emptyCopy,
  onRetry,
  children,
}: Props) {
  if (status === 'loading') {
    return (
      <div
        className="editorial-resource editorial-resource--loading editorial-derived-state"
        aria-label={loadingCopy[subject]}
        aria-live="polite"
      >
        {[0, 1, 2].map((row) => (
          <span
            key={row}
            className="editorial-resource__loading-row"
            aria-hidden
          />
        ))}
      </div>
    )
  }

  if (
    status === 'error' ||
    status === 'unauthorized' ||
    status === 'forbidden'
  ) {
    return (
      <div
        className="editorial-resource editorial-resource--error editorial-derived-state"
        role="alert"
      >
        <p>{error ?? fallbackError[subject]}</p>
        <button type="button" onClick={onRetry}>
          إعادة المحاولة
        </button>
      </div>
    )
  }

  if (status === 'success' && hasContent) return children

  return (
    <p className="editorial-preparation-state" role="status">
      {emptyCopy}
    </p>
  )
}
