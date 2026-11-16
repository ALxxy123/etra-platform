import { useEffect, useState, type FormEvent } from 'react'
import { Search } from 'lucide-react'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Modal } from '../components/Modal/Modal'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { SaudiRiyalAmount } from '../components/SaudiRiyalAmount/SaudiRiyalAmount'
import { Table } from '../components/Table/Table'
import { fullTimestamp } from '../lib/ambassadorChat'
import {
  backendErrorMessage,
  backendPatch,
  backendPost,
} from '../lib/backendClient'
import { formatArNumber } from '../lib/formatAr'
import { useBackendResource } from '../lib/useBackendResource'
import { AuditList } from './adminAmbassadorChat'

const BASE = '/ambassadors/admin/personal-discounts'
const SCOPES = {
  ALL: 'جميع المشتريات التي تقبل الكوبونات',
  COURSES: 'المعسكرات والدورات',
  SPECIFIC_COURSES: 'معسكرات محددة',
} as const

type Policy = {
  enabled: boolean
  percent: number
  maxUses: number
  combineWithStudentDiscount: boolean
}

type Coupon = {
  id: string
  code: string
  percent: number
  isActive: boolean
  status: string
  statusText: string
  maxUses: number | null
  expiresAt: string | null
  scope: keyof typeof SCOPES
  courseIds: string[]
  ambassador: { fullName: string; email: string } | null
  uses: number
  totalDiscount: number
  unauthorizedAttempts: number
}

type CouponPage = {
  items: Coupon[]
  policy: Policy
  missing: number
  page: number
  totalPages: number
}
type Redemption = {
  id: string
  createdAt: string
  discountAmount: number
  payment: { description: string | null; status: string; amount: number }
}
type Detail = {
  redemptions: Redemption[]
  events: Parameters<typeof AuditList>[0]['rows']
}
type Dialog =
  | { kind: 'policy'; policy: Policy }
  | { kind: 'edit'; coupon: Coupon }
  | { kind: 'details'; coupon: Coupon }

const DEFAULT_PAGE: CouponPage = {
  policy: {
    enabled: false,
    percent: 25,
    maxUses: 0,
    combineWithStudentDiscount: false,
  },
  items: [],
  missing: 0,
  page: 1,
  totalPages: 1,
}

const PAYMENT_STATUS: Record<string, string> = {
  PENDING: 'بانتظار الدفع',
  PAID: 'مدفوع',
  FAILED: 'فشل الدفع',
  REFUNDED: 'مسترد',
  CANCELLED: 'ملغى',
}

export function AdminAmbassadorDiscounts() {
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [syncing, setSyncing] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(query.trim())
      setPage(1)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [query])

  const params = new URLSearchParams({ page: String(page) })
  if (search) params.set('search', search)
  const resource = useBackendResource<CouponPage>({
    path: `${BASE}?${params}`,
    initial: DEFAULT_PAGE,
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل خصومات السفراء',
  })

  async function sync() {
    setSyncing(true)
    setError(null)
    setNotice(null)
    try {
      const result = await backendPost<{ created: number }>(`${BASE}/sync`, {})
      setNotice(
        `الأكواد الصادرة في هذه المزامنة: ${formatArNumber(result.created)}`,
      )
      resource.retry()
    } catch (cause) {
      setError(backendErrorMessage(cause, 'تعذّرت مزامنة الأكواد'))
    } finally {
      setSyncing(false)
    }
  }

  return (
    <section className="aad" aria-label="خصومات السفراء الشخصية">
      <div className="aad__toolbar">
        <label className="aap-search">
          <Search size={16} aria-hidden />
          <input
            type="search"
            aria-label="البحث عن كود أو سفير"
            placeholder="ابحث بالكود أو اسم السفير أو بريده…"
            maxLength={100}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <div className="aad__actions">
          <Button
            variant="secondary"
            disabled={resource.status !== 'success'}
            onClick={() =>
              setDialog({ kind: 'policy', policy: resource.data.policy })
            }
          >
            سياسة الخصم
          </Button>
          <Button
            disabled={syncing || resource.status !== 'success'}
            onClick={() => void sync()}
          >
            {syncing ? 'جارٍ إصدار الأكواد…' : 'مزامنة الأكواد'}
          </Button>
        </div>
      </div>
      {notice ? (
        <p className="aac__notice" role="status">
          {notice}
        </p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      <DashboardResourceState
        state={resource}
        emptyTitle=""
        onRetry={resource.retry}
      >
        {({ items, policy, missing, page: currentPage, totalPages }) => (
          <>
            <p className="amb-muted">
              {policy.enabled
                ? `الخصم متاح · النسبة الافتراضية ${formatArNumber(policy.percent)}٪`
                : 'الخصم الشخصي موقوف على مستوى البرنامج'}
              {missing
                ? ` · ${formatArNumber(missing)} سفير نشط بانتظار إصدار كوده`
                : ''}
            </p>
            {items.length ? (
              <Table
                rows={items}
                rowKey={(row) => row.id}
                columns={[
                  {
                    key: 'ambassador',
                    header: 'السفير',
                    render: (row) => (
                      <>
                        <strong>
                          {row.ambassador?.fullName ?? 'حساب محذوف'}
                        </strong>
                        <br />
                        <bdi>{row.ambassador?.email}</bdi>
                      </>
                    ),
                  },
                  {
                    key: 'code',
                    header: 'الكود',
                    render: (row) => <bdi>{row.code}</bdi>,
                  },
                  {
                    key: 'status',
                    header: 'الخصم والحالة',
                    render: (row) => (
                      <>
                        <span>{formatArNumber(row.percent)}٪</span>{' '}
                        <Badge
                          tone={row.status === 'ACTIVE' ? 'success' : 'gray'}
                        >
                          {row.statusText}
                        </Badge>
                      </>
                    ),
                  },
                  {
                    key: 'uses',
                    header: 'الاستخدامات',
                    render: (row) => formatArNumber(row.uses),
                  },
                  {
                    key: 'saved',
                    header: 'المبلغ المخفّض',
                    render: (row) => (
                      <SaudiRiyalAmount amount={row.totalDiscount} />
                    ),
                  },
                  {
                    key: 'attempts',
                    header: 'محاولات مرفوضة',
                    render: (row) => formatArNumber(row.unauthorizedAttempts),
                  },
                  {
                    key: 'actions',
                    header: 'الإجراءات',
                    render: (row) => (
                      <div className="aad__actions">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            setDialog({ kind: 'details', coupon: row })
                          }
                        >
                          السجل
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            setDialog({ kind: 'edit', coupon: row })
                          }
                        >
                          تعديل
                        </Button>
                      </div>
                    ),
                  },
                ]}
              />
            ) : (
              <p className="aap-empty">
                {search
                  ? 'لا أكواد تطابق البحث.'
                  : 'لم تصدر أكواد خصم شخصية بعد.'}
              </p>
            )}
            {totalPages > 1 ? (
              <div className="aai__pager">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={currentPage <= 1}
                  onClick={() => setPage(currentPage - 1)}
                >
                  السابق
                </Button>
                <span>
                  {formatArNumber(currentPage)} من {formatArNumber(totalPages)}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage(currentPage + 1)}
                >
                  التالي
                </Button>
              </div>
            ) : null}
          </>
        )}
      </DashboardResourceState>
      {dialog?.kind === 'details' ? (
        <CouponDetails coupon={dialog.coupon} onClose={() => setDialog(null)} />
      ) : dialog ? (
        <DiscountEditor
          dialog={dialog}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setNotice(
              dialog.kind === 'policy'
                ? 'حُفظت سياسة الخصم.'
                : 'حُفظت إعدادات الكود.',
            )
            resource.retry()
            setDialog(null)
          }}
        />
      ) : null}
    </section>
  )
}

function CouponDetails({
  coupon,
  onClose,
}: {
  coupon: Coupon
  onClose: () => void
}) {
  const detail = useBackendResource<Detail>({
    path: `${BASE}/${coupon.id}`,
    initial: { redemptions: [], events: [] },
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل سجل الكود',
  })
  return (
    <Modal
      open
      size="lg"
      title={`سجل الخصم · ${coupon.code}`}
      onClose={onClose}
    >
      <DashboardResourceState
        state={detail}
        emptyTitle=""
        onRetry={detail.retry}
      >
        {({ redemptions, events }) => (
          <div className="aad__details">
            <strong>أحدث الاستخدامات</strong>
            {redemptions.length ? (
              <Table
                rows={redemptions}
                rowKey={(row) => row.id}
                columns={[
                  {
                    key: 'date',
                    header: 'التاريخ',
                    render: (row) => fullTimestamp(row.createdAt),
                  },
                  {
                    key: 'payment',
                    header: 'العملية',
                    render: (row) => row.payment.description ?? 'طلب شراء',
                  },
                  {
                    key: 'discount',
                    header: 'الخصم',
                    render: (row) => (
                      <SaudiRiyalAmount amount={row.discountAmount} />
                    ),
                  },
                  {
                    key: 'total',
                    header: 'المبلغ',
                    render: (row) => (
                      <SaudiRiyalAmount amount={row.payment.amount} />
                    ),
                  },
                  {
                    key: 'status',
                    header: 'حالة الدفع',
                    render: (row) =>
                      PAYMENT_STATUS[row.payment.status] ?? row.payment.status,
                  },
                ]}
              />
            ) : (
              <p className="amb-muted">لا توجد استخدامات مسجّلة.</p>
            )}
            <strong>التعديلات ومحاولات الاستخدام غير المصرّح بها</strong>
            <AuditList rows={events} empty="لا إجراءات مسجّلة لهذا الكود." />
          </div>
        )}
      </DashboardResourceState>
    </Modal>
  )
}

function DiscountEditor({
  dialog,
  onClose,
  onSaved,
}: {
  dialog: Exclude<Dialog, { kind: 'details' }>
  onClose: () => void
  onSaved: () => void
}) {
  const policy = dialog.kind === 'policy' ? dialog.policy : null
  const coupon = dialog.kind === 'edit' ? dialog.coupon : null
  const [scope, setScope] = useState<Coupon['scope']>(coupon?.scope ?? 'ALL')
  const [courses, setCourses] = useState(coupon?.courseIds ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const catalog = useBackendResource<
    Array<{ course: { id: string; title: string } }>
  >({
    path:
      coupon && scope === 'SPECIFIC_COURSES'
        ? '/courses/bootcamps/admin/list'
        : null,
    initial: [],
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل قائمة المعسكرات',
  })

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    const expiresAt = String(data.get('expiresAt') ?? '')
    const reason = String(data.get('reason') ?? '').trim()
    if (reason.length < 3) {
      setError('اكتب سبب التعديل بثلاثة أحرف على الأقل.')
      return
    }
    if (coupon && scope === 'SPECIFIC_COURSES' && !courses.length) {
      setError('اختر معسكراً واحداً على الأقل.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const fields = {
        percent: Number(data.get('percent')),
        maxUses: Number(data.get('maxUses')),
        reason,
      }
      if (coupon) {
        await backendPatch(`${BASE}/${coupon.id}`, {
          ...fields,
          isActive: data.has('enabled'),
          scope,
          courseIds: scope === 'SPECIFIC_COURSES' ? courses : [],
          expiresAt: expiresAt ? `${expiresAt}T23:59:59.999+03:00` : null,
        })
      } else {
        await backendPatch(`${BASE}/policy`, {
          ...fields,
          enabled: data.has('enabled'),
          combineWithStudentDiscount: data.has('combine'),
          applyToExisting: data.has('applyToExisting'),
        })
      }
      onSaved()
    } catch (cause) {
      setError(backendErrorMessage(cause, 'تعذّر حفظ إعدادات الخصم'))
    } finally {
      setBusy(false)
    }
  }

  const expiryDate = coupon?.expiresAt
    ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Riyadh' }).format(
        new Date(coupon.expiresAt),
      )
    : ''
  return (
    <Modal
      open
      title={coupon ? `تعديل الكود · ${coupon.code}` : 'سياسة الخصم الشخصي'}
      onClose={() => {
        if (!busy) onClose()
      }}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            إلغاء
          </Button>
          <Button
            type="submit"
            form="ambassador-discount-editor"
            disabled={
              busy ||
              (scope === 'SPECIFIC_COURSES' && catalog.status !== 'success')
            }
          >
            {busy ? 'جارٍ الحفظ…' : 'حفظ'}
          </Button>
        </>
      }
    >
      <form
        id="ambassador-discount-editor"
        className="aad__form"
        onSubmit={(event) => void save(event)}
      >
        <label className="aad__wide">
          <input
            name="enabled"
            type="checkbox"
            defaultChecked={coupon?.isActive ?? policy?.enabled}
          />{' '}
          {coupon ? 'الكود مفعّل' : 'الخصم الشخصي مفعّل'}
        </label>
        <label className="aad__field">
          نسبة الخصم (%)
          <input
            name="percent"
            type="number"
            min="1"
            max="100"
            step="0.01"
            defaultValue={coupon?.percent ?? policy?.percent}
            required
          />
        </label>
        <label className="aad__field">
          حد الاستخدام (٠ = بلا حد)
          <input
            name="maxUses"
            type="number"
            min="0"
            max="10000"
            defaultValue={coupon?.maxUses ?? policy?.maxUses ?? 0}
            required
          />
        </label>
        {coupon ? (
          <>
            <label className="aad__field">
              نطاق الخصم
              <select
                value={scope}
                onChange={(event) =>
                  setScope(event.target.value as Coupon['scope'])
                }
              >
                {Object.entries(SCOPES).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="aad__field">
              آخر يوم للاستخدام بتوقيت الرياض
              <input name="expiresAt" type="date" defaultValue={expiryDate} />
            </label>
            {scope === 'SPECIFIC_COURSES' ? (
              <div className="aad__wide">
                <DashboardResourceState
                  state={catalog}
                  emptyTitle="لا معسكرات متاحة"
                  onRetry={catalog.retry}
                >
                  {(items) => (
                    <label className="aad__field">
                      المعسكرات المؤهلة (حتى ٥٠)
                      <select
                        multiple
                        size={6}
                        value={courses}
                        onChange={(event) =>
                          setCourses(
                            Array.from(
                              event.target.selectedOptions,
                              (option) => option.value,
                            ),
                          )
                        }
                        required
                      >
                        {items.map(({ course }) => (
                          <option key={course.id} value={course.id}>
                            {course.title}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </DashboardResourceState>
              </div>
            ) : null}
          </>
        ) : (
          <>
            <label className="aad__wide">
              <input
                name="combine"
                type="checkbox"
                defaultChecked={policy?.combineWithStudentDiscount}
              />{' '}
              السماح بجمعه مع خصم الطالب
            </label>
            <label className="aad__wide">
              <input name="applyToExisting" type="checkbox" /> تطبيق النسبة وحد
              الاستخدام على جميع الأكواد القائمة
            </label>
          </>
        )}
        <label className="aad__field aad__wide">
          سبب التعديل
          <textarea
            name="reason"
            rows={3}
            minLength={3}
            maxLength={300}
            required
          />
        </label>
        {error ? (
          <p role="alert" className="amb-chat-dialog__error aad__wide">
            {error}
          </p>
        ) : null}
      </form>
    </Modal>
  )
}
