import type { ResourceState } from '../../lib/backendResource'

type Props = {
  status: Exclude<ResourceState<unknown>['status'], 'success'>
  error?: string | null
  onRetry?: () => void
}

export function BootcampResourceState({ status, error, onRetry }: Props) {
  if (status === 'loading') {
    return (
      <div
        className="editorial-resource editorial-resource--loading"
        aria-label="جارٍ تحميل المعسكرات"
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

  if (status === 'empty') {
    return (
      <div
        className="editorial-resource editorial-resource--empty"
        role="status"
      >
        <p>لا توجد معسكرات معلنة الآن — سنعرض الدفعة القادمة هنا فور نشرها.</p>
      </div>
    )
  }

  return (
    <div className="editorial-resource editorial-resource--error" role="alert">
      <p>{error ?? 'تعذّر تحميل المعسكرات. حاول مجدداً.'}</p>
      {onRetry ? (
        <button type="button" onClick={onRetry}>
          إعادة المحاولة
        </button>
      ) : null}
    </div>
  )
}
