import { useEffect, useId, useState } from 'react'
import { Check, Search } from 'lucide-react'
import { DashboardResourceState } from '../../components/ResourceState/ResourceState'
import { useBackendResource } from '../../lib/useBackendResource'

export interface PickerAccount {
  id: string
  fullName: string
  email: string
  avatarUrl?: string | null
}

/**
 * Pick an existing account from a ready list instead of typing an email: the list
 * loads at once, the filter narrows it on the server, and the choice is a radio group.
 */
export function AccountPicker<T extends PickerAccount>({ label, hint, path, value, onChange, emptyTitle, tag, disabled }: {
  label: string
  hint?: string
  /** Endpoint that lists accounts and accepts `?q=` to narrow them. */
  path: string
  value: string
  onChange: (account: T | null) => void
  emptyTitle: string
  /** Optional status shown on each card (for example an existing grant). */
  tag?: (account: T) => { text: string; tone: 'info' | 'success' | 'warning' } | null
  disabled?: boolean
}) {
  const id = useId()
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 250)
    return () => clearTimeout(timer)
  }, [query])
  const accounts = useBackendResource<T[]>({
    path: search ? `${path}?q=${encodeURIComponent(search)}` : path,
    initial: [],
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل الحسابات.',
  })
  const selected = accounts.status === 'success' ? accounts.data.find((row) => row.id === value) : undefined

  return (
    <div className="account-picker">
      <div className="account-picker__head">
        <span className="account-picker__label" id={`${id}-label`}>{label}</span>
        {hint && <span className="account-picker__hint">{hint}</span>}
      </div>
      <label className="account-picker__filter">
        <Search size={16} aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="صفِّ القائمة بالاسم أو البريد"
          aria-label={`تصفية: ${label}`}
          disabled={disabled}
        />
      </label>
      <DashboardResourceState state={accounts} onRetry={accounts.retry} emptyTitle={search ? 'لا حساب يطابق هذا البحث' : emptyTitle}>
        {(rows) => (
          <>
            <div className="account-picker__list" role="radiogroup" aria-labelledby={`${id}-label`}>
              {rows.map((row) => {
                const checked = row.id === value
                const status = tag?.(row) ?? null
                return (
                  <button
                    key={row.id}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    className={`account-picker__item${checked ? ' is-selected' : ''}`}
                    onClick={() => onChange(checked ? null : row)}
                    disabled={disabled}
                  >
                    <span className="account-picker__avatar" aria-hidden>
                      {row.avatarUrl ? <img src={row.avatarUrl} alt="" loading="lazy" /> : (row.fullName.trim()[0] ?? '؟')}
                    </span>
                    <span className="account-picker__text">
                      <bdi className="account-picker__name">{row.fullName}</bdi>
                      <bdi className="account-picker__email">{row.email}</bdi>
                    </span>
                    {status && <span className={`account-picker__tag account-picker__tag--${status.tone}`}>{status.text}</span>}
                    <span className="account-picker__check" aria-hidden>{checked && <Check size={14} strokeWidth={3} />}</span>
                  </button>
                )
              })}
            </div>
            <p className="account-picker__count">
              {rows.length >= 60 ? 'تظهر أول ٦٠ نتيجة — اكتب جزءاً من الاسم أو البريد للتضييق.' : `${rows.length.toLocaleString('ar-SA')} حساب`}
            </p>
          </>
        )}
      </DashboardResourceState>
      <p className="account-picker__selected" role="status">
        {selected ? <>المختار: <strong><bdi>{selected.fullName}</bdi></strong></> : value ? 'الحساب المختار خارج نتائج التصفية الحالية.' : 'لم تختر حساباً بعد.'}
      </p>
    </div>
  )
}
