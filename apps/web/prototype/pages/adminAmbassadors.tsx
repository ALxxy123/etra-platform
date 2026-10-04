import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  Check,
  ClipboardList,
  Copy,
  Download,
  Inbox,
  Landmark,
  Search,
  Settings2,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Container } from '../components/Container/Container'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { SaudiRiyalAmount } from '../components/SaudiRiyalAmount/SaudiRiyalAmount'
import { Table } from '../components/Table/Table'
import { backendErrorMessage, backendPatch } from '../lib/backendClient'
import { copyText } from '../lib/clipboard'
import { datedFileName, downloadCsv } from '../lib/csv'
import { formatArNumber } from '../lib/formatAr'
import { useBackendResource } from '../lib/useBackendResource'
import {
  PAYOUT_STATUS,
  SALE_STATUS,
  currentRiyadhPeriod,
  matchesQuery,
  monthlySeries,
  periodLabel,
  riyadhDate,
  salesCount,
} from './ambassadorModel'
import './admin-tables.css'
import './ambassador-center.css'
import './admin-ambassadors.css'

/**
 * إدارة برنامج السفراء — لوحة تشغيل واحدة.
 *
 * الموارد الأربعة تُجلب هنا مرة وتتشاركها التبويبات: الملخص أعلى الصفحة
 * وشارات التبويبات وقائمة «يحتاج إجراءً» تقرأ الأرقام نفسها، فلا يفترق عدّ
 * عن عدّ. وكل إجراء يعيد جلب ما تغيّر فقط.
 *
 * الشرائح والحدّ الأدنى في «إعدادات المنصة ← برنامج السفراء»، وأهلية كل
 * معسكر في محرّره.
 */

type Tab = 'overview' | 'applications' | 'ambassadors' | 'sales' | 'payouts'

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
  membershipSource: 'APPLICATION' | 'ADMIN_ROLE'
  approvedAt: string | null
}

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

const APP_STATUS: Record<string, { text: string; tone: 'warning' | 'success' | 'gray' }> = {
  PENDING: { text: 'بانتظار المراجعة', tone: 'warning' },
  APPROVED: { text: 'مقبول', tone: 'success' },
  REJECTED: { text: 'معتذَر عنه', tone: 'gray' },
}

const ROLE_LABEL: Record<string, string> = {
  STUDENT: 'طالب',
  MENTOR: 'مرشد',
  AMBASSADOR: 'سفير',
}

const isOpenPayout = (p: PayoutRow) => p.status === 'PENDING' || p.status === 'PROCESSING'

export function AdminAmbassadorProgram() {
  const applications = useBackendResource<Application[]>({
    path: '/ambassadors/admin/applications',
    initial: [],
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل الطلبات',
  })
  const ambassadors = useBackendResource<AmbassadorRow[]>({
    path: '/ambassadors/admin/overview',
    initial: [],
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل السفراء',
  })
  const sales = useBackendResource<SaleRow[]>({
    path: '/ambassadors/admin/sales',
    initial: [],
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل العمليات',
  })
  const payouts = useBackendResource<PayoutRow[]>({
    path: '/ambassadors/admin/payouts',
    initial: [],
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل طلبات الصرف',
  })
  const [tab, setTab] = useState<Tab>('overview')

  const pendingApps = applications.data.filter((a) => a.status === 'PENDING')
  const openPayouts = payouts.data.filter(isOpenPayout)
  const activeAmbassadors = ambassadors.data.filter((a) => a.isActive)
  const monthSales = ambassadors.data.reduce((sum, a) => sum + a.monthSales, 0)
  const owed = ambassadors.data.reduce((sum, a) => sum + a.available, 0)
  const openAmount = openPayouts.reduce((sum, p) => sum + Number(p.amount), 0)

  const TABS: Array<{ key: Tab; label: string; count?: number }> = [
    { key: 'overview', label: 'نظرة عامة' },
    { key: 'applications', label: 'طلبات الانضمام', count: pendingApps.length },
    { key: 'ambassadors', label: 'السفراء' },
    { key: 'sales', label: 'العمليات' },
    { key: 'payouts', label: 'طلبات الصرف', count: openPayouts.length },
  ]

  return (
    <Container>
      <PageHeader
        title="برنامج السفراء"
        meta={
          <span>
            الطلبات والسفراء والعمليات والصرف في لوحة واحدة ·{' '}
            عضوية البرنامج مستقلة عن دور الحساب؛ الطالب والمرشد ينضمان بعد قبول طلبهما ·{' '}
            <Link to="/admin/referrals">إحالات الاشتراكات القديمة</Link>
          </span>
        }
        actions={
          <>
            <Button to="/admin/settings#settings-ambassadors" variant="secondary">
              <Settings2 size={16} aria-hidden /> الشرائح والإعدادات
            </Button>
            <Button to="/ambassador-join" variant="ghost">
              صفحة البرنامج العامة
            </Button>
          </>
        }
      />

      <section className="aap-kpis" aria-label="ملخص البرنامج">
        <Kpi icon={<Inbox size={18} />} label="طلبات بانتظار المراجعة" value={formatArNumber(pendingApps.length)} tone={pendingApps.length ? 'warn' : undefined} onClick={() => setTab('applications')} />
        <Kpi icon={<Users size={18} />} label="سفراء نشطون" value={formatArNumber(activeAmbassadors.length)} hint={`من ${formatArNumber(ambassadors.data.length)}`} onClick={() => setTab('ambassadors')} />
        <Kpi icon={<TrendingUp size={18} />} label={`عمليات ${periodLabel(currentRiyadhPeriod())}`} value={formatArNumber(monthSales)} onClick={() => setTab('sales')} />
        <Kpi icon={<Wallet size={18} />} label="مستحقات غير مصروفة" value={<SaudiRiyalAmount amount={owed} />} />
        <Kpi icon={<Landmark size={18} />} label="طلبات صرف مفتوحة" value={<SaudiRiyalAmount amount={openAmount} />} hint={`${formatArNumber(openPayouts.length)} طلب`} tone={openPayouts.length ? 'warn' : undefined} onClick={() => setTab('payouts')} />
      </section>

      <nav className="amb-tabs aap-tabs" aria-label="أقسام البرنامج">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-pressed={tab === t.key}
            className={tab === t.key ? 'is-active' : undefined}
            onClick={() => setTab(t.key)}
          >
            {t.label}
            {t.count ? <span className="aap-count">{formatArNumber(t.count)}</span> : null}
          </button>
        ))}
      </nav>

      {tab === 'overview' ? (
        <Overview
          pendingApps={pendingApps}
          openPayouts={openPayouts}
          ambassadors={ambassadors.data}
          sales={sales.data}
          onGo={setTab}
        />
      ) : null}
      {tab === 'applications' ? (
        <DashboardResourceState state={applications} emptyTitle="" onRetry={applications.retry}>
          {(rows) => <Applications rows={rows} onChanged={() => { applications.retry(); ambassadors.retry() }} />}
        </DashboardResourceState>
      ) : null}
      {tab === 'ambassadors' ? (
        <DashboardResourceState state={ambassadors} emptyTitle="" onRetry={ambassadors.retry}>
          {(rows) => <Ambassadors rows={rows} onChanged={ambassadors.retry} />}
        </DashboardResourceState>
      ) : null}
      {tab === 'sales' ? (
        <DashboardResourceState state={sales} emptyTitle="" onRetry={sales.retry}>
          {(rows) => <Sales rows={rows} />}
        </DashboardResourceState>
      ) : null}
      {tab === 'payouts' ? (
        <DashboardResourceState state={payouts} emptyTitle="" onRetry={payouts.retry}>
          {(rows) => <Payouts rows={rows} onChanged={() => { payouts.retry(); ambassadors.retry() }} />}
        </DashboardResourceState>
      ) : null}
    </Container>
  )
}

function Kpi({
  icon,
  label,
  value,
  hint,
  tone,
  onClick,
}: {
  icon: React.ReactNode
  label: string
  value: React.ReactNode
  hint?: string
  tone?: 'warn'
  onClick?: () => void
}) {
  const body = (
    <>
      <span className="aap-kpi__icon" aria-hidden>{icon}</span>
      <span className="aap-kpi__label">{label}</span>
      <strong>{value}</strong>
      {hint ? <small>{hint}</small> : null}
    </>
  )
  const className = `aap-kpi ${tone === 'warn' ? 'is-warn' : ''}`.trim()
  return onClick ? (
    <button type="button" className={className} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className={className}>{body}</div>
  )
}

// ─────────────────────────────── نظرة عامة ───────────────────────────────

function Overview({
  pendingApps,
  openPayouts,
  ambassadors,
  sales,
  onGo,
}: {
  pendingApps: Application[]
  openPayouts: PayoutRow[]
  ambassadors: AmbassadorRow[]
  sales: SaleRow[]
  onGo: (tab: Tab) => void
}) {
  const period = currentRiyadhPeriod()
  const leaders = [...ambassadors]
    .filter((a) => a.monthSales > 0)
    .sort((a, b) => b.monthSales - a.monthSales)
    .slice(0, 5)
  const top = Math.max(...leaders.map((a) => a.monthSales), 1)
  const monthCount = ambassadors.reduce((sum, a) => sum + a.monthSales, 0)
  const series = monthlySeries(sales, period, monthCount)
  const todo = pendingApps.length + openPayouts.length

  return (
    <div className="aap-overview">
      <section className="amb-panel" aria-label="يحتاج إجراءً">
        <div className="amb-panel__head">
          <h2>يحتاج إجراءً</h2>
          <span className={`amb-chip ${todo ? 'is-warn' : ''}`.trim()}>{todo ? formatArNumber(todo) : 'لا شيء'}</span>
        </div>
        {todo ? (
          <ul className="aap-todo">
            {pendingApps.slice(0, 4).map((app) => (
              <li key={app.id}>
                <ClipboardList size={18} aria-hidden />
                <div>
                  <strong>طلب انضمام: {app.fullName}</strong>
                  <small>{riyadhDate(app.createdAt)} · {app.channels.slice(0, 60)}</small>
                </div>
                <button type="button" className="amb-link-btn" onClick={() => onGo('applications')}>مراجعة</button>
              </li>
            ))}
            {openPayouts.slice(0, 4).map((p) => (
              <li key={p.id}>
                <Landmark size={18} aria-hidden />
                <div>
                  <strong>
                    صرف <SaudiRiyalAmount amount={Number(p.amount)} /> — {p.ambassador.user.fullName}
                  </strong>
                  <small>{PAYOUT_STATUS[p.status]?.text} · منذ {riyadhDate(p.createdAt)}</small>
                </div>
                <button type="button" className="amb-link-btn" onClick={() => onGo('payouts')}>تنفيذ</button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="amb-muted">لا طلبات انضمام ولا صرف معلّقة. كل شيء محدّث ✓</p>
        )}
      </section>

      <section className="amb-panel" aria-label="متصدرو الشهر">
        <div className="amb-panel__head">
          <h2>متصدرو {periodLabel(period)}</h2>
          <button type="button" className="amb-link-btn" onClick={() => onGo('ambassadors')}>كل السفراء</button>
        </div>
        {leaders.length ? (
          <ol className="aap-leaders">
            {leaders.map((a, i) => (
              <li key={a.id}>
                <span className="aap-rank">{formatArNumber(i + 1)}</span>
                <div>
                  <strong>{a.user.fullName}</strong>
                  <span className="aap-bar" aria-hidden><span style={{ width: `${(a.monthSales / top) * 100}%` }} /></span>
                </div>
                <span className="aap-leaders__num">
                  {salesCount(a.monthSales)}
                  <small><SaudiRiyalAmount amount={a.monthTierAmount} /></small>
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="amb-muted">لا عمليات عبر الروابط هذا الشهر بعد.</p>
        )}
      </section>

      <section className="amb-panel aap-overview__wide" aria-label="عمليات البرنامج آخر ستة أشهر">
        <div className="amb-panel__head">
          <h2>عمليات البرنامج آخر ٦ أشهر</h2>
          <span className="amb-muted">المحتسبة عبر كل الروابط</span>
        </div>
        <div className="amb-chart" role="img" aria-label={series.map((s) => `${s.label} ${s.sales}`).join('، ')}>
          <ResponsiveContainer>
            <BarChart data={series} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(82,52,183,0.1)" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} reversed />
              <YAxis allowDecimals={false} tickFormatter={(v: number) => formatArNumber(v)} tick={{ fontSize: 12 }} axisLine={false} tickLine={false} orientation="right" width={28} />
              <Tooltip cursor={{ fill: 'rgba(82,52,183,0.06)' }} formatter={(v) => [`${formatArNumber(Number(v))} عملية`, 'المحتسبة']} />
              <Bar dataKey="sales" fill="#5234b7" radius={[8, 8, 0, 0]} maxBarSize={48} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  )
}

// ─────────────────────────────── الطلبات ───────────────────────────────

function Applications({ rows, onChanged }: { rows: Application[]; onChanged: () => void }) {
  const [status, setStatus] = useState<'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL'>('PENDING')
  const [query, setQuery] = useState('')
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const counts = {
    PENDING: rows.filter((r) => r.status === 'PENDING').length,
    APPROVED: rows.filter((r) => r.status === 'APPROVED').length,
    REJECTED: rows.filter((r) => r.status === 'REJECTED').length,
    ALL: rows.length,
  }
  const visible = rows.filter(
    (r) =>
      (status === 'ALL' || r.status === status) &&
      matchesQuery(query, r.fullName, r.user.email, r.city, r.channels),
  )

  async function review(id: string, decision: 'APPROVED' | 'REJECTED') {
    setBusy(id)
    setError('')
    try {
      await backendPatch(`/ambassadors/admin/applications/${id}`, {
        decision,
        ...(notes[id]?.trim() ? { note: notes[id]!.trim() } : {}),
      })
      onChanged()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر حفظ القرار'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <div className="aap-toolbar">
        <div className="amb-tabs" role="group" aria-label="تصفية الطلبات">
          {(
            [
              ['PENDING', 'بانتظار المراجعة'],
              ['APPROVED', 'المقبولة'],
              ['REJECTED', 'المعتذَر عنها'],
              ['ALL', 'الكل'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={status === value}
              className={status === value ? 'is-active' : undefined}
              onClick={() => setStatus(value)}
            >
              {label} <span className="aap-count aap-count--soft">{formatArNumber(counts[value])}</span>
            </button>
          ))}
        </div>
        <SearchBox value={query} onChange={setQuery} label="ابحث في الطلبات" placeholder="الاسم، البريد، المدينة…" />
      </div>
      {error ? <p className="amb-alert" role="alert">{error}</p> : null}
      {visible.length ? (
        <div className="aap-cards">
          {visible.map((app) => (
            <article key={app.id} className="amb-panel aap-app">
              <header>
                <span className="aap-avatar" aria-hidden>{app.fullName.trim().slice(0, 1)}</span>
                <div>
                  <h2>{app.fullName}</h2>
                  <p className="amb-muted">
                    <span dir="ltr">{app.user.email}</span>
                    {app.phone ? <> · <span dir="ltr">{app.phone}</span></> : null}
                    {app.city ? ` · ${app.city}` : ''} · {ROLE_LABEL[app.user.role] ?? app.user.role}
                  </p>
                </div>
                <Badge tone={APP_STATUS[app.status]!.tone}>{APP_STATUS[app.status]!.text}</Badge>
              </header>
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
                <dt>تاريخ الطلب</dt>
                <dd>{riyadhDate(app.createdAt)}</dd>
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
            </article>
          ))}
        </div>
      ) : (
        <EmptyLine text={query ? 'لا طلبات مطابقة للبحث.' : 'لا طلبات في هذه القائمة.'} />
      )}
    </>
  )
}

// ─────────────────────────────── السفراء ───────────────────────────────

function Ambassadors({ rows, onChanged }: { rows: AmbassadorRow[]; onChanged: () => void }) {
  const [query, setQuery] = useState('')
  const [state, setState] = useState<'all' | 'active' | 'suspended'>('all')
  const [sort, setSort] = useState<'month' | 'total' | 'earned' | 'newest'>('month')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const visible = useMemo(() => {
    const filtered = rows.filter(
      (r) =>
        (state === 'all' || (state === 'active') === r.isActive) &&
        matchesQuery(query, r.user.fullName, r.user.email, r.code),
    )
    const key: Record<typeof sort, (r: AmbassadorRow) => number> = {
      month: (r) => r.monthSales,
      total: (r) => r.totalSales,
      earned: (r) => r.earned,
      newest: (r) => new Date(r.createdAt).getTime(),
    }
    return [...filtered].sort((a, b) => key[sort](b) - key[sort](a))
  }, [rows, query, state, sort])

  async function toggle(row: AmbassadorRow) {
    setBusy(row.id)
    setError('')
    try {
      await backendPatch(`/ambassadors/admin/profiles/${row.id}/active`, { isActive: !row.isActive })
      onChanged()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر تحديث الحالة'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <div className="aap-toolbar">
        <SearchBox value={query} onChange={setQuery} label="ابحث في السفراء" placeholder="الاسم، البريد، الرمز…" />
        <select className="etra-input aap-select" aria-label="حالة السفير" value={state} onChange={(e) => setState(e.target.value as typeof state)}>
          <option value="all">كل الحالات</option>
          <option value="active">النشطون</option>
          <option value="suspended">الموقوفون</option>
        </select>
        <select className="etra-input aap-select" aria-label="ترتيب السفراء" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
          <option value="month">الأكثر عمليات هذا الشهر</option>
          <option value="total">الأكثر عمليات إجمالاً</option>
          <option value="earned">الأعلى مستحقات</option>
          <option value="newest">الأحدث انضماماً</option>
        </select>
        <Button
          variant="secondary"
          disabled={!visible.length}
          onClick={() =>
            downloadCsv(
              datedFileName('etra-ambassadors'),
              ['السفير', 'البريد', 'الرمز', 'الحساب', 'الحالة', 'عمليات الشهر', 'عمولة الشهر', 'كل العمليات', 'المستحق', 'المحوَّل', 'المتاح', 'حساب بنكي'],
              visible.map((r) => [
                r.user.fullName, r.user.email, r.code, ROLE_LABEL[r.user.role] ?? r.user.role,
                r.isActive ? 'نشط' : 'موقوف', r.monthSales, r.monthTierAmount, r.totalSales,
                r.earned, r.paid, r.available, r.bankComplete ? 'نعم' : 'لا',
              ]),
            )
          }
        >
          <Download size={16} aria-hidden /> تصدير
        </Button>
      </div>
      {error ? <p className="amb-alert" role="alert">{error}</p> : null}
      <p className="amb-muted" role="status">
        {formatArNumber(visible.length)} سفير
      </p>
      {visible.length ? (
        <Table
          rowKey={(r) => r.id}
          rows={visible}
          columns={[
            {
              key: 'name',
              header: 'عضو البرنامج',
              render: (r) => (
                <span className="aap-person">
                  <span className="aap-avatar aap-avatar--sm" aria-hidden>{r.user.fullName.trim().slice(0, 1)}</span>
                  <span>
                    <strong>{r.user.fullName}</strong>
                    <small dir="ltr">{r.user.email}</small>
                    <small dir="ltr">{r.code}</small>
                  </span>
                </span>
              ),
            },
            { key: 'role', header: 'دور الحساب الأساسي', render: (r) => ROLE_LABEL[r.user.role] ?? r.user.role },
            {
              key: 'membership',
              header: 'اعتماد العضوية',
              render: (r) => <span><span>{r.membershipSource === 'APPLICATION' ? 'طلب مقبول' : 'تعيين إداري'}</span>{r.approvedAt ? <small>{riyadhDate(r.approvedAt)}</small> : null}</span>,
            },
            {
              key: 'month',
              header: 'هذا الشهر',
              render: (r) => (
                <span className="aap-month">
                  {formatArNumber(r.monthSales)} · <SaudiRiyalAmount amount={r.monthTierAmount} />
                </span>
              ),
            },
            { key: 'total', header: 'كل العمليات', render: (r) => formatArNumber(r.totalSales) },
            { key: 'earned', header: 'المستحق', render: (r) => <SaudiRiyalAmount amount={r.earned} /> },
            { key: 'available', header: 'المتاح', render: (r) => <SaudiRiyalAmount amount={r.available} /> },
            {
              key: 'bank',
              header: 'البنك',
              render: (r) => <Badge tone={r.bankComplete ? 'success' : 'gray'}>{r.bankComplete ? 'مضاف' : 'غير مضاف'}</Badge>,
            },
            {
              key: 'state',
              header: 'الحالة',
              render: (r) => <Badge tone={r.isActive ? 'success' : 'gray'}>{r.isActive ? 'نشط' : 'موقوف'}</Badge>,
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
        <EmptyLine text={rows.length ? 'لا سفراء مطابقون.' : 'لا سفراء بعد — اقبل أول طلب من «طلبات الانضمام».'} />
      )}
    </>
  )
}

// ─────────────────────────────── العمليات ───────────────────────────────

function Sales({ rows }: { rows: SaleRow[] }) {
  const [period, setPeriod] = useState('all')
  const [ambassador, setAmbassador] = useState('all')
  const [status, setStatus] = useState('all')
  const periods = [...new Set(rows.map((r) => r.period))]
  const codes = [...new Map(rows.map((r) => [r.ambassador.code, r.ambassador.user.fullName])).entries()]
  const visible = rows.filter(
    (r) =>
      (period === 'all' || r.period === period) &&
      (ambassador === 'all' || r.ambassador.code === ambassador) &&
      (status === 'all' || r.status === status),
  )
  const active = visible.filter((r) => r.status === 'ACTIVE')
  const collected = active.reduce((sum, r) => sum + r.amount, 0)

  return (
    <>
      <div className="aap-toolbar">
        <select className="etra-input aap-select" aria-label="الشهر" value={period} onChange={(e) => setPeriod(e.target.value)}>
          <option value="all">كل الأشهر</option>
          {periods.map((p) => <option key={p} value={p}>{periodLabel(p)}</option>)}
        </select>
        <select className="etra-input aap-select" aria-label="السفير" value={ambassador} onChange={(e) => setAmbassador(e.target.value)}>
          <option value="all">كل السفراء</option>
          {codes.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
        <select className="etra-input aap-select" aria-label="حالة العملية" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="all">كل الحالات</option>
          <option value="ACTIVE">المحتسبة</option>
          <option value="VOIDED">المستردّة</option>
        </select>
        <Button
          variant="secondary"
          disabled={!visible.length}
          onClick={() =>
            downloadCsv(
              datedFileName('etra-ambassador-sales'),
              ['التاريخ', 'الشهر', 'السفير', 'الرمز', 'المعسكر', 'المشتري', 'بريد المشتري', 'المحصَّل', 'الحالة'],
              visible.map((r) => [
                r.paidAt, r.period, r.ambassador.user.fullName, r.ambassador.code, r.courseTitle ?? '',
                r.buyer?.fullName ?? '', r.buyer?.email ?? '', r.amount, SALE_STATUS[r.status]?.text ?? r.status,
              ]),
            )
          }
        >
          <Download size={16} aria-hidden /> تصدير
        </Button>
      </div>
      <div className="amb-summary aap-summary">
        <div><span>العمليات المعروضة</span><strong>{formatArNumber(visible.length)}</strong></div>
        <div><span>المحتسبة</span><strong>{formatArNumber(active.length)}</strong></div>
        <div><span>المستردّة</span><strong>{formatArNumber(visible.length - active.length)}</strong></div>
        <div className="is-primary"><span>المحصَّل من المحتسبة</span><strong><SaudiRiyalAmount amount={collected} /></strong></div>
      </div>
      {visible.length ? (
        <Table
          rowKey={(r) => r.id}
          rows={visible}
          columns={[
            { key: 'date', header: 'التاريخ', render: (r) => riyadhDate(r.paidAt) },
            { key: 'ambassador', header: 'السفير', render: (r) => <span>{r.ambassador.user.fullName} <small dir="ltr">({r.ambassador.code})</small></span> },
            { key: 'course', header: 'المعسكر', render: (r) => r.courseTitle ?? '—' },
            { key: 'buyer', header: 'المشتري', render: (r) => r.buyer?.fullName ?? '—' },
            { key: 'amount', header: 'المحصَّل', render: (r) => <SaudiRiyalAmount amount={r.amount} /> },
            {
              key: 'status',
              header: 'الحالة',
              render: (r) => <Badge tone={SALE_STATUS[r.status]?.tone ?? 'gray'}>{SALE_STATUS[r.status]?.text ?? r.status}</Badge>,
            },
          ]}
        />
      ) : (
        <EmptyLine text={rows.length ? 'لا عمليات مطابقة للتصفية.' : 'لا عمليات عبر روابط السفراء بعد.'} />
      )}
    </>
  )
}

// ─────────────────────────────── الصرف ───────────────────────────────

function Payouts({ rows, onChanged }: { rows: PayoutRow[]; onChanged: () => void }) {
  const [filter, setFilter] = useState<'open' | 'PAID' | 'FAILED' | 'all'>('open')
  const [input, setInput] = useState<Record<string, string>>({})
  const [confirming, setConfirming] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const visible = rows.filter((p) =>
    filter === 'open' ? isOpenPayout(p) : filter === 'all' ? true : p.status === filter,
  )
  const counts = {
    open: rows.filter(isOpenPayout).length,
    PAID: rows.filter((p) => p.status === 'PAID').length,
    FAILED: rows.filter((p) => p.status === 'FAILED').length,
    all: rows.length,
  }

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
      setConfirming(null)
      onChanged()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر تحديث الطلب'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <div className="aap-toolbar">
        <div className="amb-tabs" role="group" aria-label="تصفية طلبات الصرف">
          {(
            [
              ['open', 'المفتوحة'],
              ['PAID', 'المحوَّلة'],
              ['FAILED', 'المرفوضة'],
              ['all', 'الكل'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              className={filter === value ? 'is-active' : undefined}
              onClick={() => setFilter(value)}
            >
              {label} <span className="aap-count aap-count--soft">{formatArNumber(counts[value])}</span>
            </button>
          ))}
        </div>
      </div>
      {error ? <p className="amb-alert" role="alert">{error}</p> : null}
      {visible.length ? (
        <div className="aap-cards">
          {visible.map((p) => {
            const open = isOpenPayout(p)
            const value = input[p.id]?.trim() ?? ''
            return (
              <article key={p.id} className={`amb-panel aap-payout ${open ? 'is-open' : ''}`.trim()}>
                <header>
                  <div>
                    <strong className="aap-payout__amount">
                      <SaudiRiyalAmount amount={Number(p.amount)} />
                    </strong>
                    <p className="amb-muted">
                      {p.ambassador.user.fullName} · <span dir="ltr">{p.ambassador.code}</span> · طُلب في {riyadhDate(p.createdAt)}
                    </p>
                  </div>
                  <Badge tone={PAYOUT_STATUS[p.status]?.tone ?? 'warning'}>{PAYOUT_STATUS[p.status]?.text ?? p.status}</Badge>
                </header>
                <div className="aap-bankline">
                  <span><small>صاحب الحساب</small>{p.accountName ?? '—'}</span>
                  <span><small>البنك</small>{p.bankName ?? '—'}</span>
                  <span className="aap-bankline__iban">
                    <small>الآيبان</small>
                    <span dir="ltr">{p.iban ?? 'بلا آيبان'}</span>
                    {p.iban ? <CopyIban iban={p.iban} /> : null}
                  </span>
                </div>
                {p.reference ? <p className="amb-muted">مرجع التحويل: <span dir="ltr">{p.reference}</span></p> : null}
                {p.note ? <p className="amb-muted">ملاحظة: {p.note}</p> : null}
                {open ? (
                  <div className="amb-form__actions">
                    <input
                      className="etra-input"
                      style={{ flex: '1 1 260px' }}
                      placeholder="مرجع التحويل البنكي، أو سبب الرفض"
                      aria-label={`مرجع أو سبب لطلب ${p.ambassador.user.fullName}`}
                      value={input[p.id] ?? ''}
                      onChange={(e) => {
                        setInput((current) => ({ ...current, [p.id]: e.target.value }))
                        setConfirming(null)
                      }}
                    />
                    {p.status === 'PENDING' ? (
                      <Button variant="secondary" disabled={busy === p.id} onClick={() => void act(p.id, 'approve')}>
                        اعتماد
                      </Button>
                    ) : null}
                    {confirming === p.id ? (
                      <Button disabled={busy === p.id} onClick={() => void act(p.id, 'paid')}>
                        <Check size={16} aria-hidden /> تأكيد: حُوّل بمرجع {value}
                      </Button>
                    ) : (
                      <Button disabled={busy === p.id || !value} onClick={() => setConfirming(p.id)}>
                        تم التحويل
                      </Button>
                    )}
                    <Button variant="ghost" disabled={busy === p.id || !value} onClick={() => void act(p.id, 'reject')}>
                      رفض
                    </Button>
                  </div>
                ) : null}
              </article>
            )
          })}
        </div>
      ) : (
        <EmptyLine text={filter === 'open' ? 'لا طلبات صرف مفتوحة ✓' : 'لا طلبات في هذه القائمة.'} />
      )}
    </>
  )
}

function CopyIban({ iban }: { iban: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="aap-iconbtn"
      aria-label="نسخ الآيبان"
      onClick={async () => {
        if (await copyText(iban)) {
          setCopied(true)
          window.setTimeout(() => setCopied(false), 1800)
        }
      }}
    >
      {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
    </button>
  )
}

// ─────────────────────────────── مساعدات ───────────────────────────────

function SearchBox({
  value,
  onChange,
  label,
  placeholder,
}: {
  value: string
  onChange: (value: string) => void
  label: string
  placeholder: string
}) {
  return (
    <label className="aap-search">
      <Search size={16} aria-hidden />
      <input type="search" aria-label={label} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}

function EmptyLine({ text }: { text: string }) {
  return (
    <div className="aap-empty">
      <Inbox size={22} aria-hidden />
      <p>{text}</p>
    </div>
  )
}
