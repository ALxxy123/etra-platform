import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Card } from '../components/Card/Card'
import { Container } from '../components/Container/Container'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { SaudiRiyalAmount } from '../components/SaudiRiyalAmount/SaudiRiyalAmount'
import { Table } from '../components/Table/Table'
import { backendErrorMessage, backendPatch } from '../lib/backendClient'
import { formatArNumber } from '../lib/formatAr'
import { useBackendResource } from '../lib/useBackendResource'
import { PAYOUT_STATUS, periodLabel, riyadhDate, SALE_STATUS } from './ambassadorModel'
import './admin-tables.css'
import './ambassador-center.css'

/**
 * إدارة برنامج السفراء: طلبات الانضمام، والسفراء بأرقامهم، والعمليات عبر
 * روابطهم، وطلبات الصرف حتى التحويل بمرجع. الشرائح والحدّ الأدنى في
 * «إعدادات المنصة ← برنامج السفراء»، وأهلية كل معسكر في محرّره.
 */

type Tab = 'applications' | 'ambassadors' | 'sales' | 'payouts'

const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'applications', label: 'طلبات الانضمام' },
  { key: 'ambassadors', label: 'السفراء' },
  { key: 'sales', label: 'العمليات' },
  { key: 'payouts', label: 'طلبات الصرف' },
]

export function AdminAmbassadorProgram() {
  const [tab, setTab] = useState<Tab>('applications')
  return (
    <Container>
      <PageHeader
        title="برنامج السفراء"
        meta={
          <span>
            الشرائح والحدّ الأدنى للصرف من{' '}
            <Link to="/admin/settings#settings-ambassadors">إعدادات المنصة</Link>، وأهلية كل
            معسكر من محرّره. <Link to="/admin/referrals">إحالات الاشتراكات القديمة</Link>.
          </span>
        }
      />
      <nav className="amb-tabs" aria-label="أقسام البرنامج" style={{ marginBottom: 18 }}>
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-pressed={tab === t.key}
            className={tab === t.key ? 'is-active' : undefined}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {tab === 'applications' ? <Applications /> : null}
      {tab === 'ambassadors' ? <Ambassadors /> : null}
      {tab === 'sales' ? <Sales /> : null}
      {tab === 'payouts' ? <Payouts /> : null}
    </Container>
  )
}

// ───────────────────────────── الطلبات ─────────────────────────────

type Application = {
  id: string
  fullName: string
  phone: string | null
  city: string | null
  channels: string
  audienceSize: string | null
  motivation: string
  status: 'PENDING' | 'APPROVED' | 'REJECTED'
  reviewNote: string | null
  createdAt: string
  user: { email: string; role: string; fullName: string }
}

const APP_STATUS: Record<string, { text: string; tone: 'warning' | 'success' | 'gray' }> = {
  PENDING: { text: 'بانتظار المراجعة', tone: 'warning' },
  APPROVED: { text: 'مقبول', tone: 'success' },
  REJECTED: { text: 'معتذَر عنه', tone: 'gray' },
}

function Applications() {
  const [status, setStatus] = useState('PENDING')
  const rows = useBackendResource<Application[]>({
    path: `/ambassadors/admin/applications${status ? `?status=${status}` : ''}`,
    initial: [],
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل الطلبات',
  })
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')

  async function review(id: string, decision: 'APPROVED' | 'REJECTED') {
    setBusy(id)
    setError('')
    try {
      await backendPatch(`/ambassadors/admin/applications/${id}`, {
        decision,
        ...(notes[id]?.trim() ? { note: notes[id]!.trim() } : {}),
      })
      rows.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر حفظ القرار'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <div className="amb-tabs" role="group" aria-label="تصفية الطلبات" style={{ marginBottom: 12 }}>
        {[['PENDING', 'بانتظار المراجعة'], ['APPROVED', 'المقبولة'], ['REJECTED', 'المعتذَر عنها'], ['', 'الكل']].map(
          ([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={status === value}
              className={status === value ? 'is-active' : undefined}
              onClick={() => setStatus(value!)}
            >
              {label}
            </button>
          ),
        )}
      </div>
      {error ? <p className="amb-alert" role="alert">{error}</p> : null}
      <DashboardResourceState state={rows} emptyTitle="" onRetry={rows.retry}>
        {(list) =>
          list.length ? (
            <div style={{ display: 'grid', gap: 12 }}>
              {list.map((app) => (
                <Card key={app.id} className="amb-panel">
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <div>
                      <h2>{app.fullName}</h2>
                      <p className="amb-muted">
                        <span dir="ltr">{app.user.email}</span>
                        {app.phone ? <> · <span dir="ltr">{app.phone}</span></> : null}
                        {app.city ? ` · ${app.city}` : ''} · {riyadhDate(app.createdAt)}
                      </p>
                    </div>
                    <Badge tone={APP_STATUS[app.status]!.tone}>{APP_STATUS[app.status]!.text}</Badge>
                  </div>
                  <dl className="amb-app-fields">
                    <dt>أين سيشارك</dt>
                    <dd>{app.channels}</dd>
                    {app.audienceSize ? (
                      <>
                        <dt>حجم الجمهور</dt>
                        <dd>{app.audienceSize}</dd>
                      </>
                    ) : null}
                    <dt>الدافع</dt>
                    <dd>{app.motivation}</dd>
                    {app.reviewNote ? (
                      <>
                        <dt>ملاحظة المراجعة</dt>
                        <dd>{app.reviewNote}</dd>
                      </>
                    ) : null}
                  </dl>
                  {app.status === 'PENDING' ? (
                    <div className="amb-form__actions">
                      <input
                        className="etra-input"
                        style={{ flex: '1 1 260px' }}
                        placeholder="سبب الاعتذار (يصل للمتقدّم) — مطلوب عند الاعتذار"
                        aria-label={`ملاحظة على طلب ${app.fullName}`}
                        value={notes[app.id] ?? ''}
                        onChange={(e) => setNotes((n) => ({ ...n, [app.id]: e.target.value }))}
                      />
                      <Button disabled={busy === app.id} onClick={() => void review(app.id, 'APPROVED')}>
                        قبول وإنشاء رمز
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={busy === app.id || !notes[app.id]?.trim()}
                        onClick={() => void review(app.id, 'REJECTED')}
                      >
                        اعتذار
                      </Button>
                    </div>
                  ) : null}
                </Card>
              ))}
            </div>
          ) : (
            <p className="amb-muted">لا طلبات في هذه القائمة.</p>
          )
        }
      </DashboardResourceState>
    </>
  )
}

// ───────────────────────────── السفراء ─────────────────────────────

type AmbassadorRow = {
  id: string
  code: string
  isActive: boolean
  createdAt: string
  user: { fullName: string; email: string; role: string }
  monthSales: number
  monthTierAmount: number
  totalSales: number
  earned: number
  paid: number
  available: number
  bankComplete: boolean
}

const ROLE_LABEL: Record<string, string> = {
  STUDENT: 'طالب',
  MENTOR: 'مرشد',
  AMBASSADOR: 'سفير',
}

function Ambassadors() {
  const rows = useBackendResource<AmbassadorRow[]>({
    path: '/ambassadors/admin/overview',
    initial: [],
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل السفراء',
  })
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')

  async function toggle(row: AmbassadorRow) {
    setBusy(row.id)
    setError('')
    try {
      await backendPatch(`/ambassadors/admin/profiles/${row.id}/active`, { isActive: !row.isActive })
      rows.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر تحديث الحالة'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      {error ? <p className="amb-alert" role="alert">{error}</p> : null}
      <DashboardResourceState state={rows} emptyTitle="" onRetry={rows.retry}>
        {(list) =>
          list.length ? (
            <Table
              rowKey={(r) => r.id}
              rows={list}
              columns={[
                {
                  key: 'name',
                  header: 'السفير',
                  render: (r) => (
                    <span style={{ display: 'grid' }}>
                      <strong>{r.user.fullName}</strong>
                      <small dir="ltr">{r.code}</small>
                    </span>
                  ),
                },
                { key: 'role', header: 'الحساب', render: (r) => ROLE_LABEL[r.user.role] ?? r.user.role },
                {
                  key: 'month',
                  header: 'هذا الشهر',
                  render: (r) => (
                    <span>
                      {formatArNumber(r.monthSales)} · <SaudiRiyalAmount amount={r.monthTierAmount} />
                    </span>
                  ),
                },
                { key: 'total', header: 'كل العمليات', render: (r) => formatArNumber(r.totalSales) },
                { key: 'earned', header: 'المستحق', render: (r) => <SaudiRiyalAmount amount={r.earned} /> },
                { key: 'paid', header: 'المحوَّل', render: (r) => <SaudiRiyalAmount amount={r.paid} /> },
                {
                  key: 'state',
                  header: 'الحالة',
                  render: (r) => (
                    <Badge tone={r.isActive ? 'success' : 'gray'}>{r.isActive ? 'نشط' : 'موقوف'}</Badge>
                  ),
                },
                {
                  key: 'actions',
                  header: '',
                  render: (r) => (
                    <Button size="sm" variant="ghost" disabled={busy === r.id} onClick={() => void toggle(r)}>
                      {r.isActive ? 'إيقاف' : 'تفعيل'}
                    </Button>
                  ),
                },
              ]}
            />
          ) : (
            <p className="amb-muted">لا سفراء بعد — اقبل أول طلب من «طلبات الانضمام».</p>
          )
        }
      </DashboardResourceState>
    </>
  )
}

// ───────────────────────────── العمليات ─────────────────────────────

type SaleRow = {
  id: string
  period: string
  paidAt: string
  amount: number
  status: string
  courseTitle: string | null
  ambassador: { code: string; user: { fullName: string } }
  buyer: { fullName: string; email: string } | null
}

function Sales() {
  const rows = useBackendResource<SaleRow[]>({
    path: '/ambassadors/admin/sales',
    initial: [],
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل العمليات',
  })
  return (
    <DashboardResourceState state={rows} emptyTitle="" onRetry={rows.retry}>
      {(list) =>
        list.length ? (
          <Table
            rowKey={(r) => r.id}
            rows={list}
            columns={[
              { key: 'date', header: 'التاريخ', render: (r) => riyadhDate(r.paidAt) },
              { key: 'period', header: 'الشهر', render: (r) => periodLabel(r.period) },
              {
                key: 'ambassador',
                header: 'السفير',
                render: (r) => `${r.ambassador.user.fullName} (${r.ambassador.code})`,
              },
              { key: 'course', header: 'المعسكر', render: (r) => r.courseTitle ?? '—' },
              { key: 'buyer', header: 'المشتري', render: (r) => r.buyer?.fullName ?? '—' },
              { key: 'amount', header: 'المحصَّل', render: (r) => <SaudiRiyalAmount amount={r.amount} /> },
              {
                key: 'status',
                header: 'الحالة',
                render: (r) => (
                  <Badge tone={SALE_STATUS[r.status]?.tone ?? 'gray'}>{SALE_STATUS[r.status]?.text ?? r.status}</Badge>
                ),
              },
            ]}
          />
        ) : (
          <p className="amb-muted">لا عمليات عبر روابط السفراء بعد.</p>
        )
      }
    </DashboardResourceState>
  )
}

// ───────────────────────────── الصرف ─────────────────────────────

type PayoutRow = {
  id: string
  amount: string | number
  status: string
  reference: string | null
  note: string | null
  accountName: string | null
  bankName: string | null
  iban: string | null
  createdAt: string
  ambassador: { code: string; user: { fullName: string; email: string } }
}

function Payouts() {
  const rows = useBackendResource<PayoutRow[]>({
    path: '/ambassadors/admin/payouts',
    initial: [],
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل طلبات الصرف',
  })
  const [input, setInput] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')

  async function act(id: string, action: 'approve' | 'paid' | 'reject') {
    setBusy(id)
    setError('')
    const value = input[id]?.trim()
    try {
      await backendPatch(
        `/ambassadors/admin/payouts/${id}/${action}`,
        action === 'paid' ? { reference: value } : action === 'reject' ? { note: value } : {},
      )
      setInput((current) => ({ ...current, [id]: '' }))
      rows.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر تحديث الطلب'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      {error ? <p className="amb-alert" role="alert">{error}</p> : null}
      <DashboardResourceState state={rows} emptyTitle="" onRetry={rows.retry}>
        {(list) =>
          list.length ? (
            <div style={{ display: 'grid', gap: 12 }}>
              {list.map((p) => {
                const open = p.status === 'PENDING' || p.status === 'PROCESSING'
                return (
                  <Card key={p.id} className="amb-panel">
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                      <div>
                        <h2>
                          <SaudiRiyalAmount amount={Number(p.amount)} /> — {p.ambassador.user.fullName}
                        </h2>
                        <p className="amb-muted">
                          طُلب في {riyadhDate(p.createdAt)} · {p.accountName ?? '—'} · {p.bankName ?? '—'} ·{' '}
                          <span dir="ltr">{p.iban ?? 'بلا آيبان'}</span>
                        </p>
                        {p.reference ? <p className="amb-muted">مرجع التحويل: <span dir="ltr">{p.reference}</span></p> : null}
                        {p.note ? <p className="amb-muted">ملاحظة: {p.note}</p> : null}
                      </div>
                      <Badge tone={PAYOUT_STATUS[p.status]?.tone ?? 'warning'}>
                        {PAYOUT_STATUS[p.status]?.text ?? p.status}
                      </Badge>
                    </div>
                    {open ? (
                      <div className="amb-form__actions">
                        <input
                          className="etra-input"
                          style={{ flex: '1 1 260px' }}
                          placeholder="مرجع التحويل البنكي، أو سبب الرفض"
                          aria-label={`مرجع أو سبب لطلب ${p.ambassador.user.fullName}`}
                          value={input[p.id] ?? ''}
                          onChange={(e) => setInput((current) => ({ ...current, [p.id]: e.target.value }))}
                        />
                        {p.status === 'PENDING' ? (
                          <Button variant="secondary" disabled={busy === p.id} onClick={() => void act(p.id, 'approve')}>
                            اعتماد
                          </Button>
                        ) : null}
                        <Button disabled={busy === p.id || !input[p.id]?.trim()} onClick={() => void act(p.id, 'paid')}>
                          تم التحويل
                        </Button>
                        <Button
                          variant="ghost"
                          disabled={busy === p.id || !input[p.id]?.trim()}
                          onClick={() => void act(p.id, 'reject')}
                        >
                          رفض
                        </Button>
                      </div>
                    ) : null}
                  </Card>
                )
              })}
            </div>
          ) : (
            <p className="amb-muted">لا طلبات صرف.</p>
          )
        }
      </DashboardResourceState>
    </>
  )
}
