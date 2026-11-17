import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { SOCKET_EVENTS } from '@etra/constants'
import { createAuthenticatedSocket } from '../../lib/socket'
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
  AMBASSADOR_AUDIENCES,
  AMBASSADOR_ETRA_RELATIONS,
  AMBASSADOR_FOLLOWER_RANGES,
  AMBASSADOR_MONTHLY_GOALS,
  AMBASSADOR_OCCUPATIONS,
  AMBASSADOR_PLATFORMS,
  AMBASSADOR_TOPICS,
  AMBASSADOR_WEEKLY_HOURS,
  ambassadorFit,
  ambassadorOptionLabel,
} from '@etra/validators'
import {
  Bookmark,
  Check,
  ClipboardList,
  Copy,
  Download,
  ExternalLink,
  Inbox,
  Landmark,
  Lock,
  Search,
  Settings2,
  Star,
  TrendingUp,
  Unlock,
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
import { readBackendAccessToken } from '../lib/cartStorage'
import { copyText } from '../lib/clipboard'
import { datedFileName, downloadCsv } from '../lib/csv'
import { formatArNumber } from '../lib/formatAr'
import { invalidatePublicSettings } from '../lib/publicSettings'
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
import { AdminAmbassadorAudit, AdminAmbassadorCommunity, AdminAmbassadorInbox } from './adminAmbassadorChat'
import { AdminAmbassadorDiscounts } from './adminAmbassadorDiscounts'
import { AdminAmbassadorPerformance } from './adminAmbassadorPerformance'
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

const TABS = [
  { key: 'overview', label: 'نظرة عامة' },
  { key: 'applications', label: 'طلبات الانضمام' },
  { key: 'ambassadors', label: 'السفراء' },
  { key: 'performance', label: 'الأداء والتفاعل' },
  { key: 'sales', label: 'العمليات' },
  { key: 'payouts', label: 'طلبات الصرف' },
  { key: 'community', label: 'إشراف المجتمع' },
  { key: 'inbox', label: 'محادثات السفراء' },
  { key: 'discounts', label: 'الخصومات الشخصية' },
  { key: 'audit', label: 'سجل البرنامج' },
] as const

type Tab = (typeof TABS)[number]['key']

type Application = {
  id: string
  fullName: string
  email: string
  phone: string | null
  city: string | null
  isAdult: boolean
  occupation: string | null
  platforms: string[]
  primaryLink: string | null
  otherLinks: string | null
  followersRange: string | null
  audienceTypes: string[]
  topics: string[]
  etraRelation: string | null
  hasPriorExperience: boolean
  priorExperience: string | null
  promotionPlan: string | null
  monthlyGoal: string | null
  weeklyHours: string | null
  agreedTerms: boolean
  /** النموذج القديم: الرابط الأساسي والإضافية معاً. */
  channels: string
  audienceSize: string | null
  motivation: string
  status: 'PENDING' | 'APPROVED' | 'REJECTED'
  reviewNote: string | null
  shortlisted: boolean
  rating: number
  internalNote: string | null
  createdAt: string
  user: { email: string; role: string; status: string; fullName: string } | null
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
  const [params, setParams] = useSearchParams()
  const tab = TABS.find(({ key }) => key === params.get('tab'))?.key ?? 'overview'
  const communityTab = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (tab === 'community') {
      communityTab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }, [tab])
  const threadId = params.get('thread')
  const memberCode = params.get('member')?.slice(0, 100) ?? ''
  const applications = useBackendResource<Application[]>({
    path: '/ambassadors/admin/applications',
    initial: [],
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل الطلبات',
  })
  const ambassadors = useBackendResource<AmbassadorRow[]>({
    path: tab === 'performance' ? null : '/ambassadors/admin/overview',
    initial: [],
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل السفراء',
  })
  const sales = useBackendResource<SaleRow[]>({
    path: tab === 'performance' ? null : '/ambassadors/admin/sales',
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
  function setTab(next: Tab) {
    setParams((previous) => {
      const updated = new URLSearchParams(previous)
      if (next === 'overview') updated.delete('tab')
      else updated.set('tab', next)
      if (next !== 'inbox') updated.delete('thread')
      updated.delete('member')
      return updated
    })
  }
  const counts = useBackendResource<{ needsReply: number; openReports: number }>({
    path: '/ambassadors/admin/chat/counts',
    initial: { needsReply: 0, openReports: 0 },
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل عدّادات المحادثات',
  })
  const refreshCounts = counts.retry
  const [chatRevision, setChatRevision] = useState(0)
  useEffect(() => {
    const refresh = () => {
      refreshCounts()
      setChatRevision((revision) => revision + 1)
    }
    let scheduled: number | undefined
    const schedule = () => {
      if (scheduled !== undefined) return
      scheduled = window.setTimeout(() => {
        scheduled = undefined
        refresh()
      }, 350)
    }
    const onMessage = (payload: { scope?: string }) => {
      if (payload?.scope === 'direct') schedule()
    }
    const token = readBackendAccessToken()
    const connection = token ? createAuthenticatedSocket(token) : null
    connection?.socket.on('connect', schedule)
    connection?.socket.on(SOCKET_EVENTS.AMBASSADOR_CHAT_MESSAGE, onMessage)
    connection?.socket.on(SOCKET_EVENTS.AMBASSADOR_CHAT_STATE, schedule)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') schedule()
    }, 30_000)
    return () => {
      window.clearTimeout(scheduled)
      window.clearInterval(timer)
      connection?.stop()
    }
  }, [refreshCounts])
  // حالة التصفية هنا لا في التبويب: القرار يعيد جلب الطلبات فيُعاد تركيب
  // التبويب، ولا يصحّ أن يعود المراجع إلى أول القائمة بعد كل قبول.
  const [appView, setAppView] = useState<AppView>(DEFAULT_APP_VIEW)

  const pendingApps = applications.data.filter((a) => a.status === 'PENDING')
  const openPayouts = payouts.data.filter(isOpenPayout)
  const activeAmbassadors = ambassadors.data.filter((a) => a.isActive)
  const monthSales = ambassadors.data.reduce((sum, a) => sum + a.monthSales, 0)
  const owed = ambassadors.data.reduce((sum, a) => sum + a.available, 0)
  const openAmount = openPayouts.reduce((sum, p) => sum + Number(p.amount), 0)

  const tabCounts: Partial<Record<Tab, number>> = {
    applications: pendingApps.length,
    payouts: openPayouts.length,
    community: counts.data.openReports,
    inbox: counts.data.needsReply,
  }

  return (
    <Container className={tab === 'community' ? 'aap--community' : undefined}>
      <PageHeader
        title="برنامج السفراء"
        meta={tab !== 'community' ? (
          <span>
            الطلبات والسفراء والعمليات والصرف في لوحة واحدة ·{' '}
            عضوية البرنامج مستقلة عن دور الحساب؛ الطالب والمرشد ينضمان بعد قبول طلبهما ·{' '}
            <Link to="/admin/referrals">إحالات الاشتراكات القديمة</Link>
          </span>
        ) : undefined}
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

      {tab !== 'performance' && tab !== 'community' ? <section className="aap-kpis" aria-label="ملخص البرنامج">
        <Kpi icon={<Inbox size={18} />} label="طلبات بانتظار المراجعة" value={formatArNumber(pendingApps.length)} tone={pendingApps.length ? 'warn' : undefined} onClick={() => setTab('applications')} />
        <Kpi icon={<Users size={18} />} label="سفراء نشطون" value={formatArNumber(activeAmbassadors.length)} hint={`من ${formatArNumber(ambassadors.data.length)}`} onClick={() => setTab('ambassadors')} />
        <Kpi icon={<TrendingUp size={18} />} label={`عمليات ${periodLabel(currentRiyadhPeriod())}`} value={formatArNumber(monthSales)} onClick={() => setTab('sales')} />
        <Kpi icon={<Wallet size={18} />} label="مستحقات غير مصروفة" value={<SaudiRiyalAmount amount={owed} />} />
        <Kpi icon={<Landmark size={18} />} label="طلبات صرف مفتوحة" value={<SaudiRiyalAmount amount={openAmount} />} hint={`${formatArNumber(openPayouts.length)} طلب`} tone={openPayouts.length ? 'warn' : undefined} onClick={() => setTab('payouts')} />
      </section> : null}

      <nav className="amb-tabs aap-tabs" aria-label="أقسام البرنامج">
        {TABS.map((t) => (
          <button
            key={t.key}
            ref={t.key === 'community' ? communityTab : undefined}
            type="button"
            aria-pressed={tab === t.key}
            className={tab === t.key ? 'is-active' : undefined}
            onClick={() => setTab(t.key)}
          >
            {t.label}
            {tabCounts[t.key] ? <span className="aap-count">{formatArNumber(tabCounts[t.key] ?? 0)}</span> : null}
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
          {(rows) => <Applications rows={rows} view={appView} onView={setAppView} onChanged={() => { applications.retry(); ambassadors.retry() }} />}
        </DashboardResourceState>
      ) : null}
      {tab === 'ambassadors' ? (
        <DashboardResourceState state={ambassadors} emptyTitle="" onRetry={ambassadors.retry}>
          {(rows) => <Ambassadors rows={rows} onChanged={ambassadors.retry} />}
        </DashboardResourceState>
      ) : null}
      {tab === 'performance' ? <AdminAmbassadorPerformance key={memberCode} initialSearch={memberCode} /> : null}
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
      {tab === 'community' ? <AdminAmbassadorCommunity revision={chatRevision} onCountsChanged={refreshCounts} /> : null}
      {tab === 'inbox' ? (
        <AdminAmbassadorInbox
          key={threadId}
          initialThreadId={threadId}
          revision={chatRevision}
          onCountsChanged={refreshCounts}
        />
      ) : null}
      {tab === 'discounts' ? <AdminAmbassadorDiscounts /> : null}
      {tab === 'audit' ? <AdminAmbassadorAudit /> : null}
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

type AppView = {
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL'
  query: string
  fit: 'ALL' | 'HIGH' | 'MEDIUM' | 'LOW'
  shortlistedOnly: boolean
  sort: 'newest' | 'oldest' | 'fit' | 'rating'
}

const DEFAULT_APP_VIEW: AppView = {
  status: 'PENDING',
  query: '',
  fit: 'ALL',
  shortlistedOnly: false,
  sort: 'newest',
}

const FIT_LEVEL: Record<'HIGH' | 'MEDIUM' | 'LOW', { text: string; className: string }> = {
  HIGH: { text: 'ملاءمة عالية', className: 'is-high' },
  MEDIUM: { text: 'ملاءمة متوسطة', className: 'is-medium' },
  LOW: { text: 'ملاءمة منخفضة', className: 'is-low' },
}

/** طلبات النموذج القديم (قبل الأسئلة المنظّمة) بلا رابط أساسي — لا تُقيَّم. */
const isStructured = (app: Application) => Boolean(app.primaryLink && app.followersRange)

function fitOf(app: Application) {
  return isStructured(app) ? ambassadorFit(app) : null
}

function Applications({
  rows,
  view,
  onView,
  onChanged,
}: {
  rows: Application[]
  view: AppView
  onView: (view: AppView) => void
  onChanged: () => void
}) {
  const [local, setLocal] = useState<Record<string, Partial<Application>>>({})
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const set = (patch: Partial<AppView>) => onView({ ...view, ...patch })

  const merged = useMemo(
    () => rows.map((r) => ({ ...r, ...local[r.id] }) as Application),
    [rows, local],
  )
  const scored = useMemo(() => merged.map((app) => ({ app, fit: fitOf(app) })), [merged])
  const counts = {
    PENDING: merged.filter((r) => r.status === 'PENDING').length,
    APPROVED: merged.filter((r) => r.status === 'APPROVED').length,
    REJECTED: merged.filter((r) => r.status === 'REJECTED').length,
    ALL: merged.length,
  }
  const visible = scored
    .filter(
      ({ app, fit }) =>
        (view.status === 'ALL' || app.status === view.status) &&
        (!view.shortlistedOnly || app.shortlisted) &&
        (view.fit === 'ALL' || fit?.level === view.fit) &&
        matchesQuery(view.query, app.fullName, app.email, app.city, app.channels, app.primaryLink),
    )
    .sort((a, b) => {
      if (view.sort === 'fit') return (b.fit?.score ?? -1) - (a.fit?.score ?? -1)
      if (view.sort === 'rating') return (b.app.rating ?? 0) - (a.app.rating ?? 0)
      const diff = new Date(b.app.createdAt).getTime() - new Date(a.app.createdAt).getTime()
      return view.sort === 'oldest' ? -diff : diff
    })

  async function triage(id: string, patch: { shortlisted?: boolean; rating?: number; internalNote?: string | null }) {
    const before = local[id]
    setLocal((l) => ({ ...l, [id]: { ...l[id], ...patch } }))
    setError('')
    try {
      await backendPatch(`/ambassadors/admin/applications/${id}/triage`, patch)
    } catch (err) {
      setLocal((l) => ({ ...l, [id]: before ?? {} }))
      setError(backendErrorMessage(err, 'تعذّر حفظ التقييم'))
    }
  }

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
      <FormGate />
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
              aria-pressed={view.status === value}
              className={view.status === value ? 'is-active' : undefined}
              onClick={() => set({ status: value })}
            >
              {label} <span className="aap-count aap-count--soft">{formatArNumber(counts[value])}</span>
            </button>
          ))}
        </div>
        <SearchBox value={view.query} onChange={(query) => set({ query })} label="ابحث في الطلبات" placeholder="الاسم، البريد، المدينة، الرابط…" />
      </div>
      <div className="aap-toolbar aap-toolbar--filters">
        <label className="aap-filter">
          <span>الملاءمة</span>
          <select className="etra-input" value={view.fit} onChange={(e) => set({ fit: e.target.value as AppView['fit'] })}>
            <option value="ALL">الكل</option>
            <option value="HIGH">عالية</option>
            <option value="MEDIUM">متوسطة</option>
            <option value="LOW">منخفضة</option>
          </select>
        </label>
        <label className="aap-filter">
          <span>الترتيب</span>
          <select className="etra-input" value={view.sort} onChange={(e) => set({ sort: e.target.value as AppView['sort'] })}>
            <option value="newest">الأحدث أولاً</option>
            <option value="oldest">الأقدم أولاً</option>
            <option value="fit">الأعلى ملاءمة</option>
            <option value="rating">الأعلى تقييماً</option>
          </select>
        </label>
        <label className="aap-switch">
          <input type="checkbox" checked={view.shortlistedOnly} onChange={(e) => set({ shortlistedOnly: e.target.checked })} />
          <Star size={15} aria-hidden /> المرشّحون فقط
        </label>
        <span className="amb-muted aap-toolbar__count">{formatArNumber(visible.length)} طلب</span>
      </div>
      {error ? <p className="amb-alert" role="alert">{error}</p> : null}
      {visible.length ? (
        <div className="aap-cards">
          {visible.map(({ app, fit }) => (
            <ApplicationCard
              key={app.id}
              app={app}
              fit={fit}
              busy={busy === app.id}
              note={notes[app.id] ?? ''}
              onNote={(value) => setNotes((n) => ({ ...n, [app.id]: value }))}
              onTriage={(patch) => void triage(app.id, patch)}
              onReview={(decision) => void review(app.id, decision)}
            />
          ))}
        </div>
      ) : (
        <EmptyLine text={view.query || view.fit !== 'ALL' || view.shortlistedOnly ? 'لا طلبات مطابقة للتصفية.' : 'لا طلبات في هذه القائمة.'} />
      )}
    </>
  )
}

function ApplicationCard({
  app,
  fit,
  busy,
  note,
  onNote,
  onTriage,
  onReview,
}: {
  app: Application
  fit: ReturnType<typeof ambassadorFit> | null
  busy: boolean
  note: string
  onNote: (value: string) => void
  onTriage: (patch: { shortlisted?: boolean; rating?: number; internalNote?: string | null }) => void
  onReview: (decision: 'APPROVED' | 'REJECTED') => void
}) {
  const [internal, setInternal] = useState(app.internalNote ?? '')
  const label = (list: ReadonlyArray<{ value: string; label: string }>, value: string | null) =>
    value ? ambassadorOptionLabel(list, value) : '—'
  const labels = (list: ReadonlyArray<{ value: string; label: string }>, values: string[] | null) =>
    values?.length ? values.map((v) => ambassadorOptionLabel(list, v)).join('، ') : '—'
  const links = (app.otherLinks ?? '')
    .split(/\s+/)
    .map((l) => l.trim())
    .filter((l) => /^https?:\/\//i.test(l))

  return (
    <article className={`amb-panel aap-app ${app.shortlisted ? 'is-shortlisted' : ''}`.trim()} aria-label={`طلب ${app.fullName}`}>
      <header>
        <span className="aap-avatar" aria-hidden>{app.fullName.trim().slice(0, 1)}</span>
        <div>
          <h2>{app.fullName}</h2>
          <p className="amb-muted">
            <span dir="ltr">{app.email}</span>
            {app.phone ? <> · <span dir="ltr">{app.phone}</span></> : null}
            {app.city ? ` · ${app.city}` : ''}
            {app.occupation ? ` · ${label(AMBASSADOR_OCCUPATIONS, app.occupation)}` : ''}
          </p>
          <p className="aap-app__account">
            {app.user
              ? `له حساب في إترا (${ROLE_LABEL[app.user.role] ?? app.user.role}) — تُضاف إليه لوحة السفير عند القبول`
              : 'لا حساب بهذا البريد — يُنشأ حساب ويصله رابط تعيين كلمة المرور عند القبول'}
            {' · '}قُدّم {riyadhDate(app.createdAt)}
          </p>
        </div>
        <div className="aap-app__badges">
          <Badge tone={APP_STATUS[app.status]!.tone}>{APP_STATUS[app.status]!.text}</Badge>
          {fit ? (
            <span className={`aap-fit ${FIT_LEVEL[fit.level].className}`} title="مؤشر استرشادي من إجابات المتقدّم — القرار لك">
              <strong>{formatArNumber(fit.score)}</strong>/{formatArNumber(100)} · {FIT_LEVEL[fit.level].text}
            </span>
          ) : (
            <span className="aap-fit is-legacy">نموذج قديم</span>
          )}
        </div>
      </header>

      {isStructured(app) ? (
        <>
          <div className="aap-facts">
            <span><Users size={14} aria-hidden /> {label(AMBASSADOR_FOLLOWER_RANGES, app.followersRange)}</span>
            <span>{labels(AMBASSADOR_PLATFORMS, app.platforms)}</span>
            <span>⏱ {label(AMBASSADOR_WEEKLY_HOURS, app.weeklyHours)}</span>
            <span>🎯 {label(AMBASSADOR_MONTHLY_GOALS, app.monthlyGoal)}</span>
          </div>
          <a className="aap-primary-link" href={app.primaryLink!} target="_blank" rel="noopener noreferrer nofollow" dir="ltr">
            <ExternalLink size={14} aria-hidden /> {app.primaryLink}
          </a>
          <details className="aap-answers">
            <summary>كامل الإجابات ومؤشر الملاءمة</summary>
            <div className="aap-answers__grid">
              <section>
                <h3>الجمهور والقنوات</h3>
                <dl className="amb-app-fields">
                  <dt>القنوات</dt>
                  <dd>{labels(AMBASSADOR_PLATFORMS, app.platforms)}</dd>
                  <dt>حجم الجمهور</dt>
                  <dd>{label(AMBASSADOR_FOLLOWER_RANGES, app.followersRange)}</dd>
                  <dt>الجمهور</dt>
                  <dd>{labels(AMBASSADOR_AUDIENCES, app.audienceTypes)}</dd>
                  <dt>المجالات</dt>
                  <dd>{labels(AMBASSADOR_TOPICS, app.topics)}</dd>
                  {links.length ? (
                    <>
                      <dt>روابط أخرى</dt>
                      <dd className="aap-links">
                        {links.map((l) => (
                          <a key={l} href={l} target="_blank" rel="noopener noreferrer nofollow" dir="ltr">{l}</a>
                        ))}
                      </dd>
                    </>
                  ) : null}
                </dl>
              </section>
              <section>
                <h3>الخبرة والخطة</h3>
                <dl className="amb-app-fields">
                  <dt>علاقته بإترا</dt>
                  <dd>{label(AMBASSADOR_ETRA_RELATIONS, app.etraRelation)}</dd>
                  <dt>خبرة سابقة</dt>
                  <dd>{app.hasPriorExperience ? app.priorExperience || 'نعم' : 'لا'}</dd>
                  <dt>خطة الترويج</dt>
                  <dd>{app.promotionPlan || '—'}</dd>
                  <dt>الدافع</dt>
                  <dd>{app.motivation}</dd>
                  <dt>الإقرارات</dt>
                  <dd>{app.isAdult ? '١٨+ ✓' : '—'} · {app.agreedTerms ? 'الشروط والترويج الصادق ✓' : '—'}</dd>
                </dl>
              </section>
              {fit ? (
                <section className="aap-fit-breakdown">
                  <h3>تفصيل مؤشر الملاءمة</h3>
                  <ul>
                    {fit.signals.map((s) => (
                      <li key={s.label}>
                        <span>{s.label}</span>
                        <span className="aap-bar" aria-hidden><span style={{ width: `${s.max ? (s.points / s.max) * 100 : 0}%` }} /></span>
                        <small>{formatArNumber(s.points)}/{formatArNumber(s.max)}</small>
                      </li>
                    ))}
                  </ul>
                  <p className="amb-muted">مؤشر استرشادي من الإجابات وحدها — افتح الرابط وتحقّق قبل القرار.</p>
                </section>
              ) : null}
            </div>
          </details>
        </>
      ) : (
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
        </dl>
      )}

      {app.reviewNote ? (
        <p className="aap-review-note"><strong>ملاحظة القرار:</strong> {app.reviewNote}</p>
      ) : null}

      <div className="aap-triage" aria-label="تقييم داخلي">
        <div className="aap-stars" role="group" aria-label="تقييمك للطلب">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              aria-label={`${formatArNumber(n)} من ٥`}
              aria-pressed={(app.rating ?? 0) >= n}
              className={(app.rating ?? 0) >= n ? 'is-on' : undefined}
              onClick={() => onTriage({ rating: app.rating === n ? 0 : n })}
            >
              <Star size={18} aria-hidden />
            </button>
          ))}
        </div>
        <button
          type="button"
          className={`aap-shortlist ${app.shortlisted ? 'is-on' : ''}`.trim()}
          aria-pressed={app.shortlisted}
          onClick={() => onTriage({ shortlisted: !app.shortlisted })}
        >
          <Bookmark size={15} aria-hidden /> {app.shortlisted ? 'مرشّح' : 'رشّح للقبول'}
        </button>
        <input
          className="etra-input aap-internal"
          placeholder="ملاحظة داخلية للفريق (لا تصل للمتقدّم)"
          aria-label={`ملاحظة داخلية على طلب ${app.fullName}`}
          value={internal}
          onChange={(e) => setInternal(e.target.value)}
          onBlur={() => {
            if (internal.trim() !== (app.internalNote ?? '').trim()) onTriage({ internalNote: internal.trim() || null })
          }}
        />
      </div>

      {app.status === 'PENDING' ? (
        <div className="amb-form__actions">
          <input
            className="etra-input"
            style={{ flex: '1 1 260px' }}
            placeholder="سبب الاعتذار (يصل للمتقدّم بالبريد) — مطلوب عند الاعتذار"
            aria-label={`ملاحظة على طلب ${app.fullName}`}
            value={note}
            onChange={(e) => onNote(e.target.value)}
          />
          <Button disabled={busy} onClick={() => onReview('APPROVED')}>
            <Check size={16} aria-hidden /> قبول سفيراً
          </Button>
          <Button variant="secondary" disabled={busy || !note.trim()} onClick={() => onReview('REJECTED')}>
            اعتذار
          </Button>
        </div>
      ) : null}
    </article>
  )
}

/**
 * مفتاح نموذج الانضمام من مكان المراجعة نفسه — نفس إعداد «إعدادات المنصة»
 * (`registration.ambassadorOpen`)، فلا يفترق المكانان.
 */
function FormGate() {
  const settings = useBackendResource<Array<{ key: string; value: string | number | boolean }>>({
    path: '/settings/admin',
    initial: [],
    isEmpty: () => false,
    errorMessage: 'تعذّر قراءة حالة النموذج',
  })
  const [override, setOverride] = useState<{ open: boolean; note: string } | null>(null)
  const [draftNote, setDraftNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (settings.status !== 'success') return null
  const stored = {
    open: settings.data.find((s) => s.key === 'registration.ambassadorOpen')?.value !== false,
    note: String(settings.data.find((s) => s.key === 'registration.ambassadorClosedNote')?.value ?? ''),
  }
  const state = override ?? stored
  const note = draftNote ?? state.note

  async function save(open: boolean) {
    setBusy(true)
    setError('')
    try {
      await backendPatch('/settings/admin', {
        'registration.ambassadorOpen': open,
        'registration.ambassadorClosedNote': note.trim(),
      })
      setOverride({ open, note: note.trim() })
      setDraftNote(null)
      invalidatePublicSettings()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر تحديث حالة النموذج'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={`amb-panel aap-gate ${state.open ? 'is-open' : 'is-closed'}`} aria-label="حالة نموذج الانضمام">
      <div className="aap-gate__status">
        <span className="aap-gate__dot" aria-hidden />
        <div>
          <strong>{state.open ? 'نموذج الانضمام مفتوح' : 'نموذج الانضمام مغلق'}</strong>
          <small>
            {state.open
              ? 'يظهر في صفحة البرنامج والتذييل ولوحات الحسابات، ويستقبل الخادم الطلبات.'
              : 'مخفيّ من الموقع ويرفض الخادم أي طلب جديد. السفراء الحاليون لا يتأثرون.'}
          </small>
        </div>
      </div>
      <input
        className="etra-input aap-gate__note"
        placeholder="رسالة تظهر للزوار عند الإغلاق (اختياري)"
        aria-label="رسالة الإغلاق"
        maxLength={300}
        value={note}
        onChange={(e) => setDraftNote(e.target.value)}
      />
      <div className="aap-gate__actions">
        {draftNote !== null && draftNote.trim() !== state.note ? (
          <Button variant="ghost" disabled={busy} onClick={() => void save(state.open)}>حفظ الرسالة</Button>
        ) : null}
        <Button variant={state.open ? 'secondary' : 'primary'} disabled={busy} onClick={() => void save(!state.open)}>
          {state.open ? <><Lock size={15} aria-hidden /> إغلاق النموذج</> : <><Unlock size={15} aria-hidden /> فتح النموذج</>}
        </Button>
      </div>
      {error ? <p className="amb-alert" role="alert">{error}</p> : null}
    </section>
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
                <div className="aap-row-actions">
                  <Button size="sm" variant="secondary" to={`/admin/ambassadors?tab=performance&member=${encodeURIComponent(r.code)}`} aria-label={`عرض أداء ${r.user.fullName}`}>الأداء</Button>
                  <Button size="sm" variant="ghost" disabled={busy === r.id} onClick={() => void toggle(r)}>
                    {r.isActive ? 'إيقاف' : 'تفعيل'}
                  </Button>
                </div>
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
