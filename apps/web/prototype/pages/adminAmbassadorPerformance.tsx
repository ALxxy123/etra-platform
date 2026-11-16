import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Activity,
  CalendarDays,
  MessageCircle,
  RefreshCw,
  Search,
  ShoppingBag,
  Users,
  Wallet,
} from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Avatar } from '../components/Avatar/Avatar'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Modal } from '../components/Modal/Modal'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { SaudiRiyalAmount } from '../components/SaudiRiyalAmount/SaudiRiyalAmount'
import { Table } from '../components/Table/Table'
import { fullTimestamp } from '../lib/ambassadorChat'
import { formatArNumber } from '../lib/formatAr'
import { useBackendResource } from '../lib/useBackendResource'
import { riyadhDate } from './ambassadorModel'
import './admin-ambassador-performance.css'

type Days = '7' | '30' | '90'
type Member = {
  id: string
  code: string
  fullName: string
  email: string
  avatarUrl: string | null
  active: boolean
  sales: number
  revenue: number
  voided: number
  messages: number
  activeDays: number
  previousSales: number
  previousMessages: number
  lastActivityAt: string | null
  inboxThreadId: string | null
  needsReply: boolean
}
type Report = {
  period: {
    days: number
    start: string
    through: string
    previousStart: string
    previousThrough: string
  }
  summary: {
    sales: number
    revenue: number
    voided: number
    messages: number
    engaged: number
    members: number
    needsReply: number
    previousSales: number
    previousRevenue: number
    previousMessages: number
    previousEngaged: number
  }
  trend: Array<{ day: string; sales: number; messages: number }>
  items: Member[]
  page: number
  total: number
  totalPages: number
}

const DAY_LABEL = new Intl.DateTimeFormat('ar-SA', {
  day: 'numeric',
  month: 'short',
  calendar: 'gregory',
  timeZone: 'UTC',
})
const ACTIVITY_OPTIONS = [
  ['all', 'كل أنشطة السفراء'],
  ['engaged', 'لديهم مبيعات أو مشاركة'],
  ['quiet', 'بلا مبيعات أو مشاركة'],
  ['needs-reply', 'ينتظرون رد الإدارة'],
] as const

export function AdminAmbassadorPerformance({
  initialSearch,
}: {
  initialSearch: string
}) {
  const [days, setDays] = useState<Days>('30')
  const [query, setQuery] = useState(initialSearch)
  const [search, setSearch] = useState(initialSearch.trim())
  const [membership, setMembership] = useState('all')
  const [activity, setActivity] = useState('all')
  const [sort, setSort] = useState('sales')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<Member | null>(null)
  const directory = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(query.trim())
      setPage(1)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [query])

  const params = new URLSearchParams({
    days,
    search,
    membership,
    activity,
    sort,
    page: String(page),
  })
  const report = useBackendResource<Report | null>({
    path: `/ambassadors/admin/performance?${params}`,
    initial: null,
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل أداء السفراء',
  })
  const [snapshot, setSnapshot] = useState<Report | null>(null)
  useEffect(() => {
    if (report.status === 'success') setSnapshot(report.data)
  }, [report.status, report.data])
  const current = report.data ?? snapshot
  const totals = current?.period.days === Number(days) ? current : null

  return (
    <section className="amb-performance" aria-label="الأداء والتفاعل">
      <header className="amb-performance__head">
        <div>
          <h2>الأداء والتفاعل</h2>
          <p>تابع المبيعات المؤهلة ومشاركة كل سفير في المجتمع خلال الفترة.</p>
        </div>
        <div className="amb-performance__head-actions">
          <div
            className="amb-performance__switch"
            role="group"
            aria-label="الفترة الزمنية"
          >
            {(['7', '30', '90'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={days === value}
                onClick={() => {
                  setDays(value)
                  setPage(1)
                }}
              >
                {formatArNumber(Number(value))}{' '}
                {value === '7' ? 'أيام' : 'يومًا'}
              </button>
            ))}
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={report.status === 'loading'}
            onClick={report.retry}
          >
            <RefreshCw size={15} aria-hidden /> تحديث التقرير
          </Button>
        </div>
      </header>

      {totals ? (
        <PerformanceOverview
          report={totals}
          onNeedsReply={() => {
            setQuery('')
            setSearch('')
            setMembership('all')
            setActivity('needs-reply')
            setPage(1)
            directory.current?.scrollIntoView({ block: 'start' })
          }}
        />
      ) : null}

      <section
        ref={directory}
        className="amb-panel amb-performance__directory"
        aria-label="أداء كل سفير"
      >
        <div className="amb-panel__head">
          <h3>أداء كل سفير</h3>
          {report.data ? (
            <span className="amb-muted">
              {formatArNumber(report.data.total)} نتيجة
            </span>
          ) : null}
        </div>
        <div className="amb-performance__filters">
          <label className="aap-search">
            <Search size={17} aria-hidden />
            <input
              type="search"
              aria-label="ابحث عن سفير"
              placeholder="الاسم أو البريد أو رمز الإحالة"
              maxLength={100}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <label>
            العضوية
            <select
              className="etra-input"
              aria-label="العضوية"
              value={membership}
              onChange={(event) => {
                setMembership(event.target.value)
                setPage(1)
              }}
            >
              <option value="all">كل العضويات</option>
              <option value="active">نشطة</option>
              <option value="suspended">غير نشطة</option>
            </select>
          </label>
          <label>
            النشاط
            <select
              className="etra-input"
              aria-label="النشاط"
              value={activity}
              onChange={(event) => {
                setActivity(event.target.value)
                setPage(1)
              }}
            >
              {ACTIVITY_OPTIONS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            الترتيب
            <select
              className="etra-input"
              aria-label="الترتيب"
              value={sort}
              onChange={(event) => {
                setSort(event.target.value)
                setPage(1)
              }}
            >
              <option value="sales">أعلى المبيعات</option>
              <option value="revenue">أعلى التحصيل</option>
              <option value="messages">أكثر مشاركة</option>
              <option value="recent">أحدث نشاط</option>
            </select>
          </label>
        </div>
        <DashboardResourceState
          state={report}
          emptyTitle="لا يوجد سفراء"
          onRetry={report.retry}
        >
          {(data) =>
            data ? (
              data.items.length ? (
                <>
                  <MemberResults members={data.items} onSelect={setSelected} />
                  {data.totalPages > 1 ? (
                    <nav
                      aria-label="صفحات أداء السفراء"
                      className="amb-performance__pager"
                    >
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={data.page === 1}
                        onClick={() => setPage(data.page - 1)}
                      >
                        السابق
                      </Button>
                      <span>
                        {formatArNumber(data.page)} من{' '}
                        {formatArNumber(data.totalPages)}
                      </span>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={data.page === data.totalPages}
                        onClick={() => setPage(data.page + 1)}
                      >
                        التالي
                      </Button>
                    </nav>
                  ) : null}
                </>
              ) : (
                <p className="aap-empty">
                  لا يوجد سفراء يطابقون البحث والفلاتر.
                </p>
              )
            ) : null
          }
        </DashboardResourceState>
      </section>

      {selected && totals ? (
        <MemberDetail
          member={selected}
          period={totals.period}
          onClose={() => setSelected(null)}
        />
      ) : null}
    </section>
  )
}

function PerformanceOverview({
  report,
  onNeedsReply,
}: {
  report: Report
  onNeedsReply: () => void
}) {
  const { period, summary } = report
  return (
    <>
      <div className="amb-performance__range" aria-label="نطاق التقرير">
        <CalendarDays size={16} aria-hidden />
        <span>
          <time dateTime={period.start}>{riyadhDate(period.start)}</time> إلى{' '}
          <time dateTime={period.through}>{riyadhDate(period.through)}</time>
        </span>
        <span className="amb-muted">
          الفترة السابقة {riyadhDate(period.previousStart)} إلى{' '}
          {riyadhDate(period.previousThrough)} · توقيت الرياض
        </span>
      </div>
      <div className="amb-performance__metrics" aria-label="مؤشرات البرنامج">
        <Metric
          icon={<ShoppingBag size={19} />}
          label="عمليات مؤهلة"
          value={formatArNumber(summary.sales)}
          previous={formatArNumber(summary.previousSales)}
          note={`${formatArNumber(summary.voided)} عملية ملغاة أو مستردة`}
        />
        <Metric
          icon={<Wallet size={19} />}
          label="المبالغ المحصّلة"
          value={<SaudiRiyalAmount amount={summary.revenue} />}
          previous={<SaudiRiyalAmount amount={summary.previousRevenue} />}
        />
        <Metric
          icon={<MessageCircle size={19} />}
          label="رسائل المجتمع"
          value={formatArNumber(summary.messages)}
          previous={formatArNumber(summary.previousMessages)}
        />
        <Metric
          icon={<Users size={19} />}
          label="سفراء تفاعلوا"
          value={`${formatArNumber(summary.engaged)} من ${formatArNumber(summary.members)}`}
          previous={formatArNumber(summary.previousEngaged)}
          note="عملية مؤهلة أو مشاركة في المجتمع"
        />
      </div>
      <section
        className="amb-panel amb-performance__trend"
        aria-label="اتجاه نشاط السفراء"
      >
        <Trend points={report.trend} />
      </section>
      {summary.needsReply > 0 ? (
        <div className="amb-performance__follow-up">
          <MessageCircle size={19} aria-hidden />
          <p>
            <strong>{formatArNumber(summary.needsReply)}</strong> من السفراء
            ينتظرون رد الإدارة الآن
          </p>
          <Button size="sm" variant="secondary" onClick={onNeedsReply}>
            عرض من ينتظرون ردًا
          </Button>
        </div>
      ) : null}
    </>
  )
}

function Metric({
  icon,
  label,
  value,
  previous,
  note,
}: {
  icon: ReactNode
  label: string
  value: ReactNode
  previous: ReactNode
  note?: string
}) {
  return (
    <article className="aap-kpi">
      <span className="aap-kpi__icon" aria-hidden>
        {icon}
      </span>
      <span className="aap-kpi__label">{label}</span>
      <strong>{value}</strong>
      <small>الفترة السابقة {previous}</small>
      {note ? <small>{note}</small> : null}
    </article>
  )
}

function Trend({ points }: { points: Report['trend'] }) {
  const [metric, setMetric] = useState<'sales' | 'messages'>('sales')
  const label = metric === 'sales' ? 'العمليات المؤهلة' : 'رسائل المجتمع'
  const chart = useMemo(
    () =>
      points.map((point) => ({
        ...point,
        date: DAY_LABEL.format(new Date(point.day)),
      })),
    [points],
  )
  return (
    <>
      <div className="amb-panel__head">
        <h3>
          <Activity size={19} aria-hidden /> اتجاه النشاط اليومي
        </h3>
        <div
          className="amb-performance__switch"
          role="group"
          aria-label="مؤشر الرسم"
        >
          <button
            type="button"
            aria-pressed={metric === 'sales'}
            onClick={() => setMetric('sales')}
          >
            المبيعات
          </button>
          <button
            type="button"
            aria-pressed={metric === 'messages'}
            onClick={() => setMetric('messages')}
          >
            المشاركة
          </button>
        </div>
      </div>
      {chart.some((point) => point[metric] > 0) ? (
        <div className="amb-performance__chart" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chart}
              accessibilityLayer
              margin={{ top: 9, right: 8, bottom: 4, left: -15 }}
            >
              <CartesianGrid vertical={false} stroke="var(--amb-line)" />
              <XAxis
                dataKey="date"
                axisLine={false}
                tickLine={false}
                fontSize={11}
                minTickGap={22}
              />
              <YAxis
                allowDecimals={false}
                axisLine={false}
                tickLine={false}
                fontSize={11}
                tickFormatter={(value: number) => formatArNumber(value)}
              />
              <Tooltip
                cursor={{ fill: 'var(--bg-table-hover)' }}
                wrapperStyle={{ direction: 'rtl' }}
              />
              <Bar
                dataKey={metric}
                name={label}
                fill={
                  metric === 'sales' ? 'var(--amb-brand)' : 'var(--amb-brand-2)'
                }
                radius={[4, 4, 0, 0]}
                maxBarSize={32}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="aap-empty">لا توجد {label} في هذه الفترة.</p>
      )}
    </>
  )
}

function MemberResults({
  members,
  onSelect,
}: {
  members: Member[]
  onSelect: (member: Member) => void
}) {
  const details = (member: Member) => (
    <Button
      size="sm"
      variant="secondary"
      aria-label={`تفاصيل ${member.fullName}`}
      onClick={() => onSelect(member)}
    >
      التفاصيل
    </Button>
  )
  return (
    <>
      <div className="amb-performance__table">
        <Table
          rows={members}
          rowKey={(member) => member.id}
          columns={[
            {
              key: 'name',
              header: 'السفير',
              render: (member) => <MemberName member={member} />,
            },
            {
              key: 'sales',
              header: 'العمليات',
              render: (member) => formatArNumber(member.sales),
            },
            {
              key: 'revenue',
              header: 'المحصّل',
              render: (member) => <SaudiRiyalAmount amount={member.revenue} />,
            },
            {
              key: 'messages',
              header: 'رسائل المجتمع',
              render: (member) => formatArNumber(member.messages),
            },
            {
              key: 'last',
              header: 'آخر نشاط في الفترة',
              render: (member) =>
                member.lastActivityAt ? riyadhDate(member.lastActivityAt) : '—',
            },
            { key: 'details', header: 'التفاصيل', render: details },
          ]}
        />
      </div>
      <ul className="amb-performance__cards" aria-label="نتائج السفراء">
        {members.map((member) => (
          <li key={member.id}>
            <MemberName member={member} />
            <dl className="amb-performance__values">
              <div>
                <dt>العمليات</dt>
                <dd>{formatArNumber(member.sales)}</dd>
              </div>
              <div>
                <dt>المحصّل</dt>
                <dd>
                  <SaudiRiyalAmount amount={member.revenue} />
                </dd>
              </div>
              <div>
                <dt>رسائل المجتمع</dt>
                <dd>{formatArNumber(member.messages)}</dd>
              </div>
            </dl>
            {details(member)}
          </li>
        ))}
      </ul>
    </>
  )
}

function MemberName({ member }: { member: Member }) {
  return (
    <div className="amb-performance__member">
      <Avatar
        name={member.fullName}
        src={member.avatarUrl ?? undefined}
        size="sm"
      />
      <div>
        <strong>{member.fullName}</strong>
        <small>
          <bdi>{member.code}</bdi>
        </small>
        <div className="amb-performance__badges">
          <Badge tone={member.active ? 'success' : 'gray'}>
            {member.active ? 'عضوية نشطة' : 'عضوية غير نشطة'}
          </Badge>
          {member.needsReply ? <Badge tone="warning">ينتظر ردًا</Badge> : null}
        </div>
      </div>
    </div>
  )
}

function MemberDetail({
  member,
  period,
  onClose,
}: {
  member: Member
  period: Report['period']
  onClose: () => void
}) {
  return (
    <Modal
      open
      title={`أداء ${member.fullName}`}
      size="lg"
      onClose={onClose}
      footer={
        member.inboxThreadId ? (
          <Button
            to={`/admin/ambassadors?tab=inbox&thread=${member.inboxThreadId}`}
            onClick={onClose}
          >
            افتح المحادثة
          </Button>
        ) : undefined
      }
    >
      <div className="amb-performance__detail">
        <MemberName member={member} />
        <p className="amb-muted">
          <bdi>{member.email}</bdi>
        </p>
        <p className="amb-muted">
          {riyadhDate(period.start)} إلى {riyadhDate(period.through)}
        </p>
        <dl className="amb-performance__values">
          <div>
            <dt>عمليات مؤهلة</dt>
            <dd>{formatArNumber(member.sales)}</dd>
            <dd className="amb-muted">
              سابقًا {formatArNumber(member.previousSales)}
            </dd>
          </div>
          <div>
            <dt>مبالغ محصّلة</dt>
            <dd>
              <SaudiRiyalAmount amount={member.revenue} />
            </dd>
          </div>
          <div>
            <dt>عمليات ملغاة أو مستردة</dt>
            <dd>{formatArNumber(member.voided)}</dd>
          </div>
          <div>
            <dt>رسائل المجتمع</dt>
            <dd>{formatArNumber(member.messages)}</dd>
            <dd className="amb-muted">
              سابقًا {formatArNumber(member.previousMessages)}
            </dd>
          </div>
          <div>
            <dt>أيام المشاركة في المجتمع</dt>
            <dd>{formatArNumber(member.activeDays)}</dd>
          </div>
          <div>
            <dt>آخر نشاط في الفترة</dt>
            <dd>
              {member.lastActivityAt
                ? fullTimestamp(member.lastActivityAt)
                : 'لا نشاط مسجّل'}
            </dd>
          </div>
        </dl>
      </div>
    </Modal>
  )
}
