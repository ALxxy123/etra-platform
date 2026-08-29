import { useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  Activity,
  BadgePercent,
  Ban,
  CalendarDays,
  CalendarRange,
  ChartColumn,
  CheckCircle2,
  DoorOpen,
  Hourglass,
  Landmark,
  ReceiptText,
  RefreshCcw,
  Repeat,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Undo2,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  Pie,
  PieChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Card } from '../components/Card/Card'
import { Container } from '../components/Container/Container'
import { InputField, SelectField, TextAreaField } from '../components/InputField/InputField'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { StatCard } from '../components/StatCard/StatCard'
import { Table } from '../components/Table/Table'
import {
  backendDelete,
  backendErrorMessage,
  backendPatch,
  backendPost,
  useBackendData,
} from '../lib/backendClient'
import { uploadFileToStorage } from '../lib/storageUpload'
import type { CourseCategory } from './adminCategories'
import {
  EMPTY_COURSE_FORM,
  courseToForm,
  coursePayload,
  validateCourseForm,
  type AdminCourseRow,
  type CourseFormValues,
} from '../lib/courseForm'
import { datedFileName, downloadCsv } from '../lib/csv'
import { formatArCurrency, formatArNumber } from '../lib/formatAr'

type AdminPaymentSummary = {
  todayRevenue: number
  monthRevenue: number
  yearRevenue: number
  totalRevenue: number
  paidCount: number
  todayPaidCount: number
  monthPaidCount: number
  yearPaidCount: number
  pendingCount: number
  failedCount: number
}

type AdminUserSummary = {
  totalUsers: number
  activeUsers: number
  pendingUsers: number
  suspendedUsers: number
  byRole: { students: number; mentors: number; ambassadors: number; admins: number }
}

type AdminPayment = {
  id: string
  amount: number
  status: string
  type: string
  createdAt: string
  user?: { fullName?: string | null; email?: string | null } | null
  course?: { title?: string | null } | null
  subscription?: { plan?: string | null } | null
}

type AdminUser = {
  id: string
  fullName: string
  email: string
  role: string
  status: string
}

type AdminPaginated<T> = {
  items: T[]
  total: number
}

type AdminCourse = AdminCourseRow

type AdminAmbassador = {
  id: string
  commissionPerSubscription?: number | string | null
  user?: { fullName?: string | null; email?: string | null; status?: string | null } | null
  _count?: { referrals?: number; payouts?: number }
}

const revenue: Array<{ m: string; v: number }> = []
const PIE_COLORS = ['#5234B7', '#9E59CD', '#C4B5FD']
const EMPTY_PAYMENT_SUMMARY: AdminPaymentSummary = {
  todayRevenue: 0,
  monthRevenue: 0,
  yearRevenue: 0,
  totalRevenue: 0,
  paidCount: 0,
  todayPaidCount: 0,
  monthPaidCount: 0,
  yearPaidCount: 0,
  pendingCount: 0,
  failedCount: 0,
}
const EMPTY_USER_SUMMARY: AdminUserSummary = {
  totalUsers: 0,
  activeUsers: 0,
  pendingUsers: 0,
  suspendedUsers: 0,
  byRole: { students: 0, mentors: 0, ambassadors: 0, admins: 0 },
}
const EMPTY_PAYMENTS: AdminPayment[] = []
const EMPTY_USERS: AdminPaginated<AdminUser> = { items: [], total: 0 }
const EMPTY_COURSES: AdminPaginated<AdminCourse> = { items: [], total: 0 }
const EMPTY_AMBASSADORS: AdminAmbassador[] = []

function useAdminData() {
  return {
    paymentSummary: useBackendData('/payments/admin/summary', EMPTY_PAYMENT_SUMMARY),
    userSummary: useBackendData('/users/admin/summary', EMPTY_USER_SUMMARY),
    payments: useBackendData('/payments/admin', EMPTY_PAYMENTS),
    users: useBackendData('/users?pageSize=100', EMPTY_USERS),
    courses: useBackendData('/courses/admin?pageSize=100', EMPTY_COURSES),
    ambassadors: useBackendData('/ambassadors/admin', EMPTY_AMBASSADORS),
  }
}

function roleLabel(role: string) {
  if (role === 'ADMIN') return 'إدارة'
  if (role === 'MENTOR') return 'مرشد'
  if (role === 'AMBASSADOR') return 'سفير'
  return 'طالب'
}

function statusLabel(status: string) {
  if (status === 'PAID') return 'مدفوع'
  if (status === 'ACTIVE') return 'نشط'
  if (status === 'PENDING') return 'معلق'
  if (status === 'FAILED') return 'فشل'
  if (status === 'SUSPENDED') return 'موقوف'
  return status
}

function AdminEmpty({ text }: { text: string }) {
  return <p className="etra-small" style={{ margin: 0, fontWeight: 700 }}>{text}</p>
}

export function AdminHome() {
  const { paymentSummary, userSummary, courses } = useAdminData()
  const rolePie = [
    { name: 'طلاب', value: userSummary.byRole.students },
    { name: 'مرشدون', value: userSummary.byRole.mentors },
    { name: 'سفراء', value: userSummary.byRole.ambassadors },
  ].filter((item) => item.value > 0)

  return (
    <Container>
      <PageHeader title="لوحة تحكم إترا" actions={<Button variant="secondary">تصدير تقرير</Button>} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }} className="dash-grid-4">
        <StatCard icon={<Wallet size={18} strokeWidth={1.8} aria-hidden />} label="إيرادات اليوم" value={formatArCurrency(paymentSummary.todayRevenue)} />
        <StatCard icon={<CalendarDays size={18} strokeWidth={1.8} aria-hidden />} label="إيرادات الشهر" value={formatArCurrency(paymentSummary.monthRevenue)} />
        <StatCard icon={<CalendarRange size={18} strokeWidth={1.8} aria-hidden />} label="إيرادات السنة" value={formatArCurrency(paymentSummary.yearRevenue)} />
        <StatCard icon={<TrendingUp size={18} strokeWidth={1.8} aria-hidden />} label="عمليات مدفوعة" value={formatArNumber(paymentSummary.paidCount)} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16, marginTop: 16 }} className="dash-grid-4">
        <StatCard icon={<Users size={18} strokeWidth={1.8} aria-hidden />} label="إجمالي المستخدمين" value={formatArNumber(userSummary.totalUsers)} />
        <StatCard icon={<Hourglass size={18} strokeWidth={1.8} aria-hidden />} label="بانتظار التفعيل" value={formatArNumber(userSummary.pendingUsers)} />
        <StatCard icon={<Activity size={18} strokeWidth={1.8} aria-hidden />} label="النشطون" value={formatArNumber(userSummary.activeUsers)} />
        <StatCard icon={<Ban size={18} strokeWidth={1.8} aria-hidden />} label="الموقوفون" value={formatArNumber(userSummary.suspendedUsers)} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 24, marginTop: 24 }} className="dash-two-col">
        <Card style={{ height: 300 }}>
          <h2 className="etra-h4">اتجاه الإيرادات</h2>
          <ResponsiveContainer>
            <AreaChart data={revenue}>
              <defs>
                <linearGradient id="revFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#5234B7" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#5234B7" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
              <XAxis dataKey="m" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Area type="monotone" dataKey="v" stroke="#5234B7" fill="url(#revFill)" />
            </AreaChart>
          </ResponsiveContainer>
        </Card>
        <Card style={{ height: 300 }}>
          <h2 className="etra-h4">توزيع المستخدمين</h2>
          <ResponsiveContainer>
            <PieChart>
              <Pie data={rolePie} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={90}>
                {rolePie.map((item, i) => (
                  <Cell key={item.name} fill={PIE_COLORS[i % PIE_COLORS.length] ?? '#5234B7'} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        </Card>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, marginTop: 24 }} className="dash-two-col">
        <Card>
          <h2 className="etra-h4">أفضل ٥ دورات</h2>
          <Table
            rowKey={(r) => r.t}
            columns={[
              { key: 't', header: 'الدورة', render: (r) => r.t },
              { key: 'e', header: 'التسجيلات', render: (r) => r.e },
              { key: 'r', header: 'الإيراد', render: (r) => r.r },
            ]}
            rows={courses.items.slice(0, 5).map((course) => ({ t: course.title, e: '—', r: formatArCurrency(Number(course.price ?? 0)) }))}
          />
          {!courses.items.length ? <AdminEmpty text="لا توجد دورات منشورة بعد." /> : null}
        </Card>
        <Card>
          <h2 className="etra-h4">إجراءات معلقة</h2>
          <p className="etra-small">{formatArNumber(userSummary.pendingUsers)} مستخدمين بانتظار التفعيل + {formatArNumber(paymentSummary.pendingCount)} مدفوعات معلقة</p>
          <Button variant="ghost" style={{ marginTop: 12 }}>
            عرض
          </Button>
        </Card>
      </div>
    </Container>
  )
}

type MentorRevenueRow = {
  mentorId: string | null
  name: string
  email: string | null
  courses: number
  sales: number
  revenue: number
  mentorShare: number
  platformShare: number
}

type MentorRevenueReport = {
  mentorSharePct: number
  items: MentorRevenueRow[]
  totalRevenue: number
  totalMentorShare: number
}

const EMPTY_MENTOR_REVENUE: MentorRevenueReport = {
  mentorSharePct: 0,
  items: [],
  totalRevenue: 0,
  totalMentorShare: 0,
}

export function AdminFinance() {
  const [days, setDays] = useState(365)
  const { paymentSummary } = useAdminData()

  const query = useMemo(() => {
    const to = new Date()
    const from = new Date(to.getTime() - days * 86_400_000)
    return `from=${from.toISOString()}&to=${to.toISOString()}`
  }, [days])

  const report = useBackendData(`/reports/admin/mentors?${query}`, EMPTY_MENTOR_REVENUE)

  function exportCsv() {
    downloadCsv(
      datedFileName('etra-mentor-revenue'),
      ['المرشد', 'البريد', 'الدورات', 'المبيعات', 'الإيراد', 'حصة المرشد', 'حصة المنصة'],
      report.items.map((row) => [
        row.name,
        row.email ?? '',
        row.courses,
        row.sales,
        row.revenue,
        row.mentorShare,
        row.platformShare,
      ]),
    )
  }

  return (
    <Container>
      <PageHeader
        title="نظرة مالية"
        actions={
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {[30, 90, 365].map((option) => (
              <Button
                key={option}
                size="sm"
                variant={option === days ? 'primary' : 'ghost'}
                onClick={() => setDays(option)}
              >
                {option === 365 ? 'آخر سنة' : `آخر ${formatArNumber(option)} يوماً`}
              </Button>
            ))}
            <Button size="sm" variant="secondary" disabled={!report.items.length} onClick={exportCsv}>
              تصدير CSV
            </Button>
          </div>
        }
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }} className="dash-grid-4">
        <StatCard icon={<Wallet size={18} strokeWidth={1.8} aria-hidden />} label="إيراد الفترة" value={formatArCurrency(report.totalRevenue)} />
        <StatCard
          icon={<Users size={18} strokeWidth={1.8} aria-hidden />}
          label={`حصة المرشدين (${formatArNumber(report.mentorSharePct)}٪)`}
          value={formatArCurrency(report.totalMentorShare)}
        />
        <StatCard
          icon={<Landmark size={18} strokeWidth={1.8} aria-hidden />}
          label="حصة المنصة"
          value={formatArCurrency(report.totalRevenue - report.totalMentorShare)}
        />
        <StatCard icon={<TrendingUp size={18} strokeWidth={1.8} aria-hidden />} label="إجمالي الإيراد التاريخي" value={formatArCurrency(paymentSummary.totalRevenue)} />
      </div>

      <p className="etra-small" style={{ marginTop: 16 }}>
        النسبة تُضبط من «إعدادات المنصة» ← حصة المرشد، وتُحتسب على مبيعات دورات كل
        مرشد (الدورات التي أنشأها).
      </p>

      <div style={{ marginTop: 16 }}>
        <Table
          rowKey={(r) => r.mentorId ?? 'platform'}
          columns={[
            { key: 'n', header: 'المرشد', render: (r) => r.name },
            { key: 'c', header: 'دورات مُباعة', render: (r) => formatArNumber(r.courses) },
            { key: 's', header: 'عدد المبيعات', render: (r) => formatArNumber(r.sales) },
            { key: 't', header: 'إجمالي الإيراد', render: (r) => formatArCurrency(r.revenue) },
            { key: 'm', header: 'حصة المرشد', render: (r) => formatArCurrency(r.mentorShare) },
            { key: 'p', header: 'حصة المنصة', render: (r) => formatArCurrency(r.platformShare) },
          ]}
          rows={report.items}
        />
        {!report.items.length ? (
          <AdminEmpty text="لا مبيعات دورات في هذه الفترة." />
        ) : null}
      </div>
    </Container>
  )
}

export function AdminTransactions() {
  const [reloadKey, setReloadKey] = useState(0)
  const payments = useBackendData('/payments/admin', EMPTY_PAYMENTS, true, reloadKey)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  /**
   * استرداد بطلب من الإدارة. سياسة الاسترداد معلنة في «الشروط» ولم يكن لها
   * زرّ ينفّذها — كان لا بدّ من الدخول للوحة البوابة يدوياً.
   */
  async function refund(payment: AdminPayment) {
    const amount = formatArCurrency(Number(payment.amount ?? 0))
    const who = payment.user?.fullName ?? payment.user?.email ?? 'العميل'
    if (!window.confirm(`استرداد ${amount} إلى ${who}؟ سيُسحب الوصول المرتبط بهذه العملية.`)) {
      return
    }
    setBusyId(payment.id)
    setError(null)
    try {
      await backendPost(`/payments/admin/${payment.id}/refund`, {
        reason: 'REQUESTED_BY_CUSTOMER',
      })
      setReloadKey((k) => k + 1)
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر تنفيذ الاسترداد.'))
    } finally {
      setBusyId(null)
    }
  }

  const rows = payments.map((payment) => ({
    id: payment.id.slice(0, 8),
    st: payment.user?.fullName ?? payment.user?.email ?? 'مستخدم',
    p: payment.course?.title ?? (payment.subscription?.plan === 'YEARLY' ? 'اشتراك سنوي' : payment.type === 'SUBSCRIPTION' ? 'اشتراك شهري' : 'منتج'),
    a: formatArCurrency(Number(payment.amount ?? 0)),
    s: statusLabel(payment.status),
    payment,
  }))

  function exportCsv() {
    downloadCsv(
      datedFileName('etra-transactions'),
      ['المعرّف', 'العميل', 'البريد', 'المنتج', 'المبلغ', 'الحالة', 'التاريخ'],
      payments.map((payment) => [
        payment.id,
        payment.user?.fullName ?? '',
        payment.user?.email ?? '',
        payment.course?.title ?? (payment.type === 'SUBSCRIPTION' ? 'اشتراك' : 'منتج'),
        Number(payment.amount ?? 0),
        statusLabel(payment.status),
        payment.createdAt,
      ]),
    )
  }

  return (
    <Container>
      <PageHeader
        title="المعاملات"
        actions={
          <Button variant="secondary" disabled={!payments.length} onClick={exportCsv}>
            تصدير CSV
          </Button>
        }
      />
      <Table
        rowKey={(r) => r.id}
        columns={[
          { key: 'id', header: '#', render: (r) => r.id },
          { key: 'st', header: 'الطالب', render: (r) => r.st },
          { key: 'p', header: 'المنتج', render: (r) => r.p },
          { key: 'a', header: 'المبلغ', render: (r) => r.a },
          { key: 's', header: 'الحالة', render: (r) => <Badge tone={r.s === 'مدفوع' || r.s === 'نشط' ? 'success' : r.s === 'فشل' ? 'error' : 'warning'}>{r.s}</Badge> },
          {
            key: 'act',
            header: 'إجراء',
            // الاسترداد للمدفوعة وحدها: البوابة ترفض غيرها، فإظهار الزرّ
            // عليها يَعِد بما لا يمكن تنفيذه.
            render: (r) =>
              r.payment.status === 'PAID' ? (
                <Button
                  variant="secondary"
                  disabled={busyId !== null}
                  onClick={() => void refund(r.payment)}
                >
                  {busyId === r.payment.id ? 'جارٍ…' : 'استرداد'}
                </Button>
              ) : (
                <span className="admin-muted">—</span>
              ),
          },
        ]}
        rows={rows}
      />
      {error ? (
        <p className="admin-error-line" role="alert">
          {error}
        </p>
      ) : null}
      {!rows.length ? <AdminEmpty text="لا توجد معاملات مسجّلة بعد." /> : null}
    </Container>
  )
}

type AdminPayout = {
  id: string
  amount: number | string
  currency: string
  status: string
  reference?: string | null
  paidAt?: string | null
  createdAt: string
  ambassador?: { user?: { fullName?: string | null; email?: string | null } | null } | null
}

const EMPTY_PAYOUTS: AdminPayout[] = []

const PAYOUT_STATUS_LABELS: Record<string, string> = {
  PENDING: 'بانتظار الموافقة',
  PROCESSING: 'قيد التحويل',
  PAID: 'مدفوع',
  FAILED: 'مرفوض/فشل',
}

function payoutTone(status: string): 'success' | 'warning' | 'error' | 'info' {
  if (status === 'PAID') return 'success'
  if (status === 'PROCESSING') return 'info'
  if (status === 'FAILED') return 'error'
  return 'warning'
}

export function AdminPayouts() {
  const [reloadKey, setReloadKey] = useState(0)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const payouts = useBackendData('/ambassadors/admin/payouts', EMPTY_PAYOUTS, true, reloadKey)

  async function act(id: string, action: 'approve' | 'paid' | 'reject') {
    setBusyId(id)
    setError(null)
    try {
      await backendPatch(`/ambassadors/admin/payouts/${id}/${action}`, undefined)
      setReloadKey((k) => k + 1)
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر تحديث حالة الطلب.'))
    } finally {
      setBusyId(null)
    }
  }

  function exportCsv() {
    downloadCsv(
      datedFileName('etra-payouts'),
      ['السفير', 'البريد', 'المبلغ', 'العملة', 'الحالة', 'المرجع', 'تاريخ الإنشاء', 'تاريخ الصرف'],
      payouts.map((p) => [
        p.ambassador?.user?.fullName ?? '',
        p.ambassador?.user?.email ?? '',
        Number(p.amount),
        p.currency,
        PAYOUT_STATUS_LABELS[p.status] ?? p.status,
        p.reference ?? '',
        p.createdAt,
        p.paidAt ?? '',
      ]),
    )
  }

  return (
    <Container>
      <PageHeader
        title="مدفوعات السفراء"
        actions={
          <Button variant="secondary" disabled={!payouts.length} onClick={exportCsv}>
            تصدير CSV
          </Button>
        }
      />
      {error ? <AdminEmpty text={error} /> : null}
      <Table
        rowKey={(r) => r.id}
        columns={[
          { key: 'n', header: 'السفير', render: (r) => r.ambassador?.user?.fullName ?? r.ambassador?.user?.email ?? 'سفير' },
          { key: 'a', header: 'المبلغ', render: (r) => formatArCurrency(Number(r.amount)) },
          {
            key: 's',
            header: 'الحالة',
            render: (r) => <Badge tone={payoutTone(r.status)}>{PAYOUT_STATUS_LABELS[r.status] ?? r.status}</Badge>,
          },
          { key: 'r', header: 'المرجع', render: (r) => r.reference ?? '—' },
          {
            key: 'x',
            header: '',
            render: (r) => (
              <div style={{ display: 'flex', gap: 6 }}>
                {r.status === 'PENDING' ? (
                  <Button size="sm" variant="primary" disabled={busyId === r.id} onClick={() => act(r.id, 'approve')}>
                    موافقة
                  </Button>
                ) : null}
                {r.status === 'PROCESSING' ? (
                  <Button size="sm" variant="primary" disabled={busyId === r.id} onClick={() => act(r.id, 'paid')}>
                    تأكيد الصرف
                  </Button>
                ) : null}
                {r.status !== 'PAID' && r.status !== 'FAILED' ? (
                  <Button size="sm" variant="ghost" disabled={busyId === r.id} onClick={() => act(r.id, 'reject')}>
                    رفض
                  </Button>
                ) : null}
              </div>
            ),
          },
        ]}
        rows={payouts}
      />
      {!payouts.length ? <AdminEmpty text="لا توجد طلبات صرف مسجّلة بعد." /> : null}
    </Container>
  )
}

type ReportOverview = {
  revenue: number
  orders: number
  averageOrderValue: number
  discountGiven: number
  refundedAmount: number
  refundedCount: number
  newCustomers: number
  revenueChangePct: number | null
  ordersChangePct: number | null
  conversionRatePct: number
  paymentStatusCounts: { paid: number; pending: number; failed: number; refunded: number }
}

type RevenuePoint = { bucket: string; revenue: number; orders: number }
type TopCourseRow = { courseId: string | null; title: string; revenue: number; sales: number }
type CouponReportRow = {
  couponId: string | null
  code: string
  usesInRange: number
  revenue: number
  discountGiven: number
}
type CouponReport = {
  items: CouponReportRow[]
  totalDiscountGiven: number
  totalRevenueWithCoupon: number
}
type SubscriptionsReport = {
  activeCount: number
  mrr: number
  newInRange: number
  cancelledInRange: number
  churnRatePct: number
  renewalRevenue: number
  renewalCount: number
  byPlan: Array<{ plan: string; count: number; revenue: number }>
}

const EMPTY_OVERVIEW: ReportOverview = {
  revenue: 0,
  orders: 0,
  averageOrderValue: 0,
  discountGiven: 0,
  refundedAmount: 0,
  refundedCount: 0,
  newCustomers: 0,
  revenueChangePct: null,
  ordersChangePct: null,
  conversionRatePct: 0,
  paymentStatusCounts: { paid: 0, pending: 0, failed: 0, refunded: 0 },
}
const EMPTY_SERIES: RevenuePoint[] = []
const EMPTY_TOP_COURSES: TopCourseRow[] = []
const EMPTY_COUPON_REPORT: CouponReport = {
  items: [],
  totalDiscountGiven: 0,
  totalRevenueWithCoupon: 0,
}
const EMPTY_SUBSCRIPTIONS: SubscriptionsReport = {
  activeCount: 0,
  mrr: 0,
  newInRange: 0,
  cancelledInRange: 0,
  churnRatePct: 0,
  renewalRevenue: 0,
  renewalCount: 0,
  byPlan: [],
}

const REPORT_RANGES = [
  { days: 7, label: 'آخر ٧ أيام', granularity: 'day' },
  { days: 30, label: 'آخر ٣٠ يوماً', granularity: 'day' },
  { days: 90, label: 'آخر ٣ أشهر', granularity: 'week' },
  { days: 365, label: 'آخر سنة', granularity: 'month' },
] as const

type ReportRange = (typeof REPORT_RANGES)[number]

/** نمو من صفر لا نسبة له — الـAPI يرسل null، فنعرضه «جديد» بلا اتجاه كاذب. */
function changeTrend(pct: number | null): { direction: 'up' | 'down'; text: string } | undefined {
  if (pct === null) return undefined
  const sign = pct > 0 ? '+' : ''
  return {
    direction: pct >= 0 ? 'up' : 'down',
    text: `${sign}${formatArNumber(pct)}٪ عن الفترة السابقة`,
  }
}

function bucketLabel(iso: string, granularity: string): string {
  const date = new Date(iso)
  if (granularity === 'month') {
    return date.toLocaleDateString('ar-SA', { month: 'short', year: 'numeric' })
  }
  return date.toLocaleDateString('ar-SA', { day: 'numeric', month: 'short' })
}

export function AdminReports() {
  const [range, setRange] = useState<ReportRange>(REPORT_RANGES[1])

  // المدى يُحسب مرة لكل اختيار: تاريخ جديد في كل تصيير يبدّل مسار الطلب
  // بلا نهاية فيدخل الخطّاف في حلقة جلب.
  const query = useMemo(() => {
    const to = new Date()
    const from = new Date(to.getTime() - range.days * 86_400_000)
    return `from=${from.toISOString()}&to=${to.toISOString()}&granularity=${range.granularity}`
  }, [range.days, range.granularity])

  const overview = useBackendData(`/reports/admin/overview?${query}`, EMPTY_OVERVIEW)
  const series = useBackendData(`/reports/admin/revenue?${query}`, EMPTY_SERIES)
  const topCourses = useBackendData(`/reports/admin/top-courses?${query}&limit=10`, EMPTY_TOP_COURSES)
  const coupons = useBackendData(`/reports/admin/coupons?${query}`, EMPTY_COUPON_REPORT)
  const subscriptions = useBackendData(`/reports/admin/subscriptions?${query}`, EMPTY_SUBSCRIPTIONS)

  const chartData = series.map((point) => ({
    label: bucketLabel(point.bucket, range.granularity),
    revenue: point.revenue,
  }))

  return (
    <Container>
      <PageHeader
        title="التقارير"
        actions={
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {REPORT_RANGES.map((option) => (
              <Button
                key={option.days}
                size="sm"
                variant={option.days === range.days ? 'primary' : 'ghost'}
                onClick={() => setRange(option)}
              >
                {option.label}
              </Button>
            ))}
          </div>
        }
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }} className="dash-grid-4">
        <StatCard
          icon={<Wallet size={18} strokeWidth={1.8} aria-hidden />}
          label="الإيراد"
          value={formatArCurrency(overview.revenue)}
          trend={changeTrend(overview.revenueChangePct)}
        />
        <StatCard
          icon={<ReceiptText size={18} strokeWidth={1.8} aria-hidden />}
          label="عدد العمليات"
          value={formatArNumber(overview.orders)}
          trend={changeTrend(overview.ordersChangePct)}
        />
        <StatCard
          icon={<ChartColumn size={18} strokeWidth={1.8} aria-hidden />}
          label="متوسط قيمة العملية"
          value={formatArCurrency(overview.averageOrderValue)}
        />
        <StatCard
          icon={<CheckCircle2 size={18} strokeWidth={1.8} aria-hidden />}
          label="نسبة إتمام الدفع"
          value={`${formatArNumber(overview.conversionRatePct)}٪`}
        />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16, marginTop: 16 }} className="dash-grid-4">
        <StatCard icon={<BadgePercent size={18} strokeWidth={1.8} aria-hidden />} label="خصومات ممنوحة" value={formatArCurrency(overview.discountGiven)} />
        <StatCard icon={<Undo2 size={18} strokeWidth={1.8} aria-hidden />} label="مبالغ مستردّة" value={formatArCurrency(overview.refundedAmount)} />
        <StatCard icon={<UserPlus size={18} strokeWidth={1.8} aria-hidden />} label="عملاء جدد" value={formatArNumber(overview.newCustomers)} />
        <StatCard
          icon={<Repeat size={18} strokeWidth={1.8} aria-hidden />}
          label="الإيراد الشهري المتكرر"
          value={formatArCurrency(subscriptions.mrr)}
        />
      </div>

      <Card style={{ marginTop: 24 }}>
        <h2 className="etra-h4">منحنى الإيراد</h2>
        <div style={{ height: 260, marginTop: 12 }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="label" />
              <YAxis />
              <Tooltip formatter={(value: number) => formatArCurrency(value)} />
              <Area type="monotone" dataKey="revenue" stroke="#5234B7" fill="#C4B5FD" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        {!chartData.some((point) => point.revenue > 0) ? (
          <AdminEmpty text="لا مبيعات مسجّلة في هذه الفترة." />
        ) : null}
      </Card>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, marginTop: 24 }} className="dash-two-col">
        <Card>
          <h2 className="etra-h4">الأكثر مبيعاً</h2>
          <Table
            rowKey={(r) => r.courseId ?? r.title}
            columns={[
              { key: 't', header: 'الدورة', render: (r) => r.title },
              { key: 's', header: 'المبيعات', render: (r) => formatArNumber(r.sales) },
              { key: 'r', header: 'الإيراد', render: (r) => formatArCurrency(r.revenue) },
            ]}
            rows={topCourses}
          />
          {!topCourses.length ? <AdminEmpty text="لا مبيعات دورات في هذه الفترة." /> : null}
        </Card>

        <Card>
          <h2 className="etra-h4">أداء الكوبونات</h2>
          <Table
            rowKey={(r) => r.couponId ?? r.code}
            columns={[
              { key: 'c', header: 'الرمز', render: (r) => <span dir="ltr">{r.code}</span> },
              { key: 'u', header: 'مرات', render: (r) => formatArNumber(r.usesInRange) },
              { key: 'd', header: 'الخصم', render: (r) => formatArCurrency(r.discountGiven) },
              { key: 'r', header: 'الإيراد', render: (r) => formatArCurrency(r.revenue) },
            ]}
            rows={coupons.items}
          />
          {coupons.items.length ? (
            <p className="etra-small" style={{ marginTop: 12, fontWeight: 700 }}>
              إجمالي الخصومات {formatArCurrency(coupons.totalDiscountGiven)} مقابل إيراد{' '}
              {formatArCurrency(coupons.totalRevenueWithCoupon)}
            </p>
          ) : (
            <AdminEmpty text="لم يُستخدم أي كوبون في هذه الفترة." />
          )}
        </Card>
      </div>

      <Card style={{ marginTop: 24 }}>
        <h2 className="etra-h4">
          الاشتراكات — {formatArNumber(subscriptions.activeCount)} نشط،{' '}
          {formatArNumber(overview.paymentStatusCounts.pending)} دفعة معلّقة
        </h2>
        <div
          style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16, marginTop: 12 }}
          className="dash-grid-4"
        >
          <StatCard icon={<Sparkles size={18} strokeWidth={1.8} aria-hidden />} label="اشتراكات جديدة" value={formatArNumber(subscriptions.newInRange)} />
          <StatCard icon={<DoorOpen size={18} strokeWidth={1.8} aria-hidden />} label="إلغاءات" value={formatArNumber(subscriptions.cancelledInRange)} />
          <StatCard icon={<TrendingDown size={18} strokeWidth={1.8} aria-hidden />} label="نسبة التسرّب" value={`${formatArNumber(subscriptions.churnRatePct)}٪`} />
          <StatCard
            icon={<RefreshCcw size={18} strokeWidth={1.8} aria-hidden />}
            label={`إيراد التجديدات (${formatArNumber(subscriptions.renewalCount)})`}
            value={formatArCurrency(subscriptions.renewalRevenue)}
          />
        </div>
      </Card>
    </Container>
  )
}

const USER_ROLE_TABS: Array<{ label: string; role: string | null }> = [
  { label: 'الكل', role: null },
  { label: 'الطلاب', role: 'STUDENT' },
  { label: 'المرشدون', role: 'MENTOR' },
  { label: 'السفراء', role: 'AMBASSADOR' },
  { label: 'الإدارة', role: 'ADMIN' },
]
const ROLE_OPTIONS = ['STUDENT', 'MENTOR', 'AMBASSADOR', 'ADMIN'] as const

export function AdminUsers() {
  const [reloadKey, setReloadKey] = useState(0)
  const [roleFilter, setRoleFilter] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const users = useBackendData('/users?pageSize=100', EMPTY_USERS, true, reloadKey)
  const reload = () => setReloadKey((k) => k + 1)

  const rows = useMemo(
    () => users.items.filter((user) => (roleFilter ? user.role === roleFilter : true)),
    [users.items, roleFilter],
  )

  async function run(id: string, action: () => Promise<unknown>) {
    setBusyId(id)
    setError(null)
    try {
      await action()
      reload()
    } catch {
      setError('تعذّر تنفيذ العملية. تأكد من صلاحيات الإدارة وأنك مسجّل الدخول.')
    } finally {
      setBusyId(null)
    }
  }

  function changeRole(user: AdminUser, role: string) {
    if (role === user.role) return
    void run(user.id, () => backendPatch(`/users/${user.id}/role`, { role }))
  }

  function toggleStatus(user: AdminUser) {
    const nextStatus = user.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'
    void run(user.id, () => backendPatch(`/users/${user.id}/status`, { status: nextStatus }))
  }

  function removeUser(user: AdminUser) {
    if (!window.confirm(`حذف المستخدم «${user.fullName}»؟ لا يمكن التراجع بسهولة.`)) return
    void run(user.id, () => backendDelete(`/users/${user.id}`))
  }

  return (
    <Container>
      <PageHeader title="جميع المستخدمين" actions={<Badge tone="brand">{formatArNumber(users.total)} مستخدم</Badge>} />
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        {USER_ROLE_TABS.map((tab) => (
          <button
            key={tab.label}
            type="button"
            onClick={() => setRoleFilter(tab.role)}
            style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer' }}
          >
            <Badge tone={roleFilter === tab.role ? 'brand' : 'gray'}>{tab.label}</Badge>
          </button>
        ))}
      </div>
      {error ? <AdminEmpty text={error} /> : null}
      <Table
        rowKey={(r) => r.id}
        columns={[
          { key: 'n', header: 'الاسم', render: (r) => r.fullName },
          { key: 'e', header: 'البريد', render: (r) => r.email },
          {
            key: 'r',
            header: 'الدور',
            render: (r) => (
              <select
                value={r.role}
                disabled={busyId === r.id}
                onChange={(e) => changeRole(r, e.target.value)}
                aria-label={`دور ${r.fullName}`}
              >
                {ROLE_OPTIONS.map((role) => (
                  <option key={role} value={role}>{roleLabel(role)}</option>
                ))}
              </select>
            ),
          },
          {
            key: 's',
            header: 'الحالة',
            render: (r) => <Badge tone={r.status === 'ACTIVE' ? 'success' : 'gray'}>{statusLabel(r.status)}</Badge>,
          },
          {
            key: 'a',
            header: '',
            render: (r) => (
              <div style={{ display: 'flex', gap: 6 }}>
                <Button size="sm" variant="ghost" disabled={busyId === r.id} onClick={() => toggleStatus(r)}>
                  {r.status === 'ACTIVE' ? 'تعليق' : 'تفعيل'}
                </Button>
                <Button size="sm" variant="danger" disabled={busyId === r.id} onClick={() => removeUser(r)}>
                  حذف
                </Button>
              </div>
            ),
          },
        ]}
        rows={rows}
      />
      {!rows.length ? <AdminEmpty text="لا يوجد مستخدمون بهذا التصنيف." /> : null}
    </Container>
  )
}

export function AdminStudentDetail() {
  const { id } = useParams()
  return (
    <Container>
      <PageHeader title={`طالب #${id ?? '—'}`} actions={<Button variant="danger">تعليق</Button>} />
      <div style={{ display: 'flex', gap: 8 }}>
        {['المعلومات', 'الاشتراك', 'التقدّم', 'المدفوعات', 'النشاط', 'ملاحظات'].map((t, i) => (
          <Badge key={t} tone={i === 0 ? 'brand' : 'gray'}>
            {t}
          </Badge>
        ))}
      </div>
      <Card style={{ marginTop: 16 }}>
        <p className="etra-body">تفاصيل الطالب وإدارة الاشتراك.</p>
      </Card>
    </Container>
  )
}

export function AdminMentorDetail() {
  const { id } = useParams()
  return (
    <Container>
      <PageHeader title={`مرشد #${id ?? '—'}`} actions={<Badge tone="gray">تفاصيل</Badge>} />
      <Card>
        <p className="etra-body">تبويبات: الطلاب المعيّنون، الأرباح، المحتوى، الأداء.</p>
      </Card>
    </Container>
  )
}

export function AdminAmbassadorDetail() {
  const { id } = useParams()
  return (
    <Container>
      <PageHeader title={`سفير #${id ?? '—'}`} />
      <Card>
        <p className="etra-body">إحالات، عمولات، وسجل السحوبات.</p>
      </Card>
    </Container>
  )
}

type AdminSetting = {
  key: string
  label: string
  group: string
  isPublic: boolean
  value: string | number
  defaultValue: string | number
}

const EMPTY_SETTINGS: AdminSetting[] = []

const SETTING_GROUP_LABELS: Record<string, string> = {
  store: 'المتجر',
  plans: 'خطط الاشتراك',
  finance: 'التوزيع المالي',
  invoice: 'الفوترة',
}

export function AdminPlatformSettings() {
  const [reloadKey, setReloadKey] = useState(0)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const settings = useBackendData('/settings/admin', EMPTY_SETTINGS, true, reloadKey)

  // المسودّة تحمل المعدَّل فقط، فالقيم القادمة من الخادم تبقى مرجعاً
  // وزر «حفظ» يرسل ما تغيّر لا الكتالوج كله.
  const groups = useMemo(() => {
    const byGroup = new Map<string, AdminSetting[]>()
    for (const setting of settings) {
      const list = byGroup.get(setting.group) ?? []
      list.push(setting)
      byGroup.set(setting.group, list)
    }
    return [...byGroup.entries()]
  }, [settings])

  const dirtyKeys = Object.keys(draft).filter((key) => {
    const setting = settings.find((s) => s.key === key)
    return setting !== undefined && draft[key] !== String(setting.value)
  })

  async function save() {
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      const patch: Record<string, string | number> = {}
      for (const key of dirtyKeys) {
        const setting = settings.find((s) => s.key === key)
        if (!setting) continue
        const raw = draft[key] ?? ''
        patch[key] = typeof setting.value === 'number' ? Number(raw) : raw
      }
      await backendPatch('/settings/admin', patch)
      setDraft({})
      setSaved(true)
      setReloadKey((k) => k + 1)
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر حفظ الإعدادات.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Container>
      <PageHeader
        title="إعدادات المنصة"
        actions={
          <Button variant="primary" onClick={save} disabled={busy || dirtyKeys.length === 0}>
            {busy ? 'جارٍ الحفظ...' : `حفظ${dirtyKeys.length ? ` (${formatArNumber(dirtyKeys.length)})` : ''}`}
          </Button>
        }
      />

      {error ? <AdminEmpty text={error} /> : null}
      {saved && !dirtyKeys.length ? <AdminEmpty text="حُفظت الإعدادات وسرت على المتجر فوراً." /> : null}

      {groups.map(([group, items]) => (
        <Card key={group} style={{ marginBottom: 16 }}>
          <h2 className="etra-h4">{SETTING_GROUP_LABELS[group] ?? group}</h2>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 12 }}>
            {items.map((setting) => (
              <InputField
                key={setting.key}
                id={`setting-${setting.key}`}
                label={setting.label}
                type={typeof setting.value === 'number' ? 'number' : 'text'}
                value={draft[setting.key] ?? String(setting.value)}
                onChange={(e) => setDraft({ ...draft, [setting.key]: e.target.value })}
                hint={setting.isPublic ? 'يظهر للزوار' : 'داخلي'}
              />
            ))}
          </div>
        </Card>
      ))}

      {!settings.length ? <AdminEmpty text="تعذّر تحميل الإعدادات — تأكد من صلاحيات الإدارة." /> : null}
    </Container>
  )
}

const COURSE_LEVELS = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const
function levelLabelAr(level: string) {
  if (level === 'INTERMEDIATE') return 'متوسط'
  if (level === 'ADVANCED') return 'متقدم'
  return 'مبتدئ'
}

const COURSE_STATUSES: Array<[string, string]> = [
  ['DRAFT', 'مسودة'],
  ['PUBLISHED', 'منشورة'],
  ['ARCHIVED', 'مؤرشفة'],
]

function courseStatusLabel(status: string): string {
  return COURSE_STATUSES.find(([value]) => value === status)?.[1] ?? 'مسودة'
}

function courseStatusTone(status: string): 'success' | 'warning' | 'gray' {
  if (status === 'PUBLISHED') return 'success'
  if (status === 'ARCHIVED') return 'gray'
  return 'warning'
}

const NO_CATEGORIES: CourseCategory[] = []

/**
 * إدارة الدورات. كانت تُنشئ وتنشر وتحذف فقط بستة حقول من أصل خمسة عشر —
 * فلا غلاف ولا وصف ولا مدة ولا تصنيف، وهي بالضبط الحقول التي تجعل الدورة
 * تبدو حقيقية في الكتالوج. الآن محرّر كامل بزرّ تعديل لكل صف.
 *
 * المعسكرات لا تظهر هنا: لها `/admin/bootcamps` بحقولها الخاصة.
 */
export function AdminTracks() {
  const [reloadKey, setReloadKey] = useState(0)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [form, setForm] = useState<CourseFormValues>(EMPTY_COURSE_FORM)

  const courses = useBackendData('/courses/admin?pageSize=100', EMPTY_COURSES, true, reloadKey)
  const categories = useBackendData<CourseCategory[]>('/categories', NO_CATEGORIES, false, reloadKey)
  const reload = () => setReloadKey((k) => k + 1)

  // المعسكر `Course` بـ`kind = BOOTCAMP`، ولوحته منفصلة بحقول المواعيد
  // والمقاعد. خلطهما هنا يعني تعديل معسكر بنموذج لا يعرض تواريخه.
  const rows = useMemo(
    () => courses.items.filter((course) => (course.kind ?? 'COURSE') === 'COURSE'),
    [courses.items],
  )

  function set(patch: Partial<CourseFormValues>) {
    setForm((current) => ({ ...current, ...patch }))
  }

  function openCreate() {
    setEditingId(null)
    setForm(EMPTY_COURSE_FORM)
    setShowForm(true)
    setError(null)
    setNotice(null)
  }

  function openEdit(course: AdminCourse) {
    setEditingId(course.id)
    setForm(courseToForm(course))
    setShowForm(true)
    setError(null)
    setNotice(null)
  }

  async function run(id: string, action: () => Promise<unknown>, fallback: string) {
    setBusyId(id)
    setError(null)
    try {
      await action()
      reload()
      return true
    } catch (err) {
      setError(backendErrorMessage(err, fallback))
      return false
    } finally {
      setBusyId(null)
    }
  }

  function togglePublish(course: AdminCourse) {
    const status = course.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED'
    void run(
      course.id,
      () => backendPatch(`/courses/${course.id}`, { status }),
      'تعذّر تغيير حالة النشر.',
    )
  }

  function removeCourse(course: AdminCourse) {
    if (!window.confirm(`حذف الدورة «${course.title}»؟`)) return
    void run(course.id, () => backendDelete(`/courses/${course.id}`), 'تعذّر حذف الدورة.')
  }

  async function save() {
    const problem = validateCourseForm(form)
    if (problem) {
      setError(problem)
      return
    }
    const body = coursePayload(form)
    const ok = await run(
      editingId ?? 'new',
      () =>
        editingId ? backendPatch(`/courses/${editingId}`, body) : backendPost('/courses', body),
      'تعذّر حفظ الدورة. قد يكون الـ slug مستخدماً مسبقاً.',
    )
    if (ok) {
      setShowForm(false)
      setEditingId(null)
      setForm(EMPTY_COURSE_FORM)
      setNotice(editingId ? 'حُفظت التعديلات.' : 'أُنشئت الدورة.')
    }
  }

  /** رفع الغلاف عبر نفس مسار التخزين الذي يستعمله محرّر المرشد. */
  async function uploadThumbnail(file: File) {
    setUploading(true)
    setError(null)
    try {
      set({ thumbnailUrl: await uploadFileToStorage(file) })
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر رفع الصورة.'))
    } finally {
      setUploading(false)
    }
  }

  return (
    <Container>
      <PageHeader
        title="إدارة الدورات"
        subtitle="كل ما يُملأ هنا هو ما يراه الزائر في الكتالوج — والدورة لا تظهر للعامة حتى تُنشر."
        actions={
          <Button variant="primary" onClick={showForm ? () => setShowForm(false) : openCreate}>
            {showForm ? 'إلغاء' : 'إضافة دورة +'}
          </Button>
        }
      />

      {error ? <AdminEmpty text={error} /> : null}
      {notice ? (
        <p className="etra-small" role="status" style={{ fontWeight: 700, marginBottom: 12 }}>
          {notice}
        </p>
      ) : null}

      {showForm ? (
        <Card style={{ marginBottom: 16, display: 'grid', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <InputField
              id="course-title"
              label="عنوان الدورة"
              value={form.title}
              onChange={(e) => set({ title: e.target.value })}
            />
            <InputField
              id="course-slug"
              label="slug (إنجليزي)"
              value={form.slug}
              placeholder="intro-python"
              onChange={(e) => set({ slug: e.target.value })}
            />
          </div>

          <InputField
            id="course-short"
            label="الوصف المختصر (يظهر على البطاقة)"
            value={form.shortDescription}
            onChange={(e) => set({ shortDescription: e.target.value })}
          />
          <TextAreaField
            id="course-desc"
            label="الوصف الكامل"
            value={form.description}
            onChange={(e) => set({ description: e.target.value })}
          />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <InputField
              id="course-thumb"
              label="رابط صورة الغلاف"
              value={form.thumbnailUrl}
              placeholder="https://…"
              onChange={(e) => set({ thumbnailUrl: e.target.value })}
            />
            <label style={{ display: 'grid', gap: 4 }}>
              <span className="etra-small" style={{ fontWeight: 700 }}>
                أو ارفع صورة
              </span>
              <input
                type="file"
                accept="image/*"
                disabled={uploading}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void uploadThumbnail(file)
                }}
              />
              {uploading ? <span className="etra-small">جارٍ الرفع...</span> : null}
            </label>
          </div>

          {form.thumbnailUrl ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <img
                src={form.thumbnailUrl}
                alt="معاينة الغلاف"
                style={{ width: 160, borderRadius: 8, objectFit: 'cover' }}
              />
              <Button size="sm" variant="ghost" onClick={() => set({ thumbnailUrl: '' })}>
                إزالة الغلاف
              </Button>
            </div>
          ) : null}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
            <InputField
              id="course-price"
              label="السعر (ريال)"
              type="number"
              value={form.price}
              onChange={(e) => set({ price: e.target.value })}
            />
            <InputField
              id="course-compare"
              label="سعر الشطب (اختياري)"
              type="number"
              value={form.compareAtPrice}
              onChange={(e) => set({ compareAtPrice: e.target.value })}
            />
            <InputField
              id="course-duration"
              label="المدة (ساعات)"
              type="number"
              value={form.durationHours}
              placeholder="غير محدّدة"
              onChange={(e) => set({ durationHours: e.target.value })}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
            <SelectField
              id="course-category"
              label="التصنيف"
              value={form.categoryId}
              onChange={(e) => set({ categoryId: e.target.value })}
            >
              <option value="">بلا تصنيف</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="course-level"
              label="المستوى"
              value={form.level}
              onChange={(e) => set({ level: e.target.value })}
            >
              {COURSE_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {levelLabelAr(level)}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="course-status"
              label="حالة النشر"
              value={form.status}
              onChange={(e) => set({ status: e.target.value })}
            >
              {COURSE_STATUSES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
          </div>

          {!categories.length ? (
            <p className="etra-small">
              لا توجد تصنيفات بعد — أنشئها من «التصنيفات» ليظهر مجال الدورة على بطاقتها.
            </p>
          ) : null}

          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              type="checkbox"
              checked={form.isFree}
              onChange={(e) => set({ isFree: e.target.checked })}
            />
            <span>دورة مجانية</span>
          </label>

          <div>
            <Button variant="primary" onClick={save} disabled={busyId !== null || uploading}>
              {busyId !== null ? 'جارٍ الحفظ...' : editingId ? 'حفظ التعديل' : 'إنشاء الدورة'}
            </Button>
          </div>
        </Card>
      ) : null}

      <Table
        rowKey={(r) => r.id}
        columns={[
          {
            key: 'n',
            header: 'الدورة',
            render: (r) => (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {r.thumbnailUrl ? (
                  <img
                    src={r.thumbnailUrl}
                    alt=""
                    style={{ width: 44, height: 30, borderRadius: 4, objectFit: 'cover' }}
                  />
                ) : null}
                <span>{r.title}</span>
              </div>
            ),
          },
          {
            key: 'cat',
            header: 'التصنيف',
            render: (r) => categories.find((c) => c.id === r.categoryId)?.name ?? '—',
          },
          {
            key: 'd',
            header: 'المدة',
            render: (r) =>
              r.durationMinutes && r.durationMinutes > 0
                ? `${formatArNumber(Math.round(r.durationMinutes / 60))} ساعة`
                : '—',
          },
          {
            key: 'p',
            header: 'السعر',
            render: (r) =>
              r.isFree || !Number(r.price) ? 'مجاناً' : formatArCurrency(Number(r.price)),
          },
          {
            key: 'st',
            header: 'الحالة',
            render: (r) => (
              <Badge tone={courseStatusTone(r.status)}>{courseStatusLabel(r.status)}</Badge>
            ),
          },
          {
            key: 'a',
            header: '',
            render: (r) => (
              <div style={{ display: 'flex', gap: 6 }}>
                <Button size="sm" variant="ghost" disabled={busyId === r.id} onClick={() => openEdit(r)}>
                  تعديل
                </Button>
                <Button size="sm" variant="ghost" disabled={busyId === r.id} onClick={() => togglePublish(r)}>
                  {r.status === 'PUBLISHED' ? 'إخفاء' : 'نشر'}
                </Button>
                <Button size="sm" variant="danger" disabled={busyId === r.id} onClick={() => removeCourse(r)}>
                  حذف
                </Button>
              </div>
            ),
          },
        ]}
        rows={rows}
      />
      {!rows.length ? <AdminEmpty text="لا توجد دورات محفوظة حالياً." /> : null}
    </Container>
  )
}


type AdminBlogPost = {
  id: string
  title: string
  slug: string
  status: string
  excerpt?: string | null
  author?: { fullName?: string | null } | null
  category?: { name?: string | null } | null
}

const EMPTY_BLOG_POSTS: AdminBlogPost[] = []
const EMPTY_POST_FORM = { title: '', slug: '', excerpt: '', content: '', status: 'DRAFT' as string }

export function AdminBlog() {
  const [reloadKey, setReloadKey] = useState(0)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(EMPTY_POST_FORM)
  const posts = useBackendData('/blog/admin/posts', EMPTY_BLOG_POSTS, true, reloadKey)
  const reload = () => setReloadKey((k) => k + 1)

  async function run(id: string, action: () => Promise<unknown>) {
    setBusyId(id)
    setError(null)
    try {
      await action()
      reload()
    } catch {
      setError('تعذّر تنفيذ العملية. تأكد من صلاحيات الإدارة.')
    } finally {
      setBusyId(null)
    }
  }

  function togglePublish(post: AdminBlogPost) {
    const status = post.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED'
    void run(post.id, () => backendPatch(`/blog/posts/${post.id}`, { status }))
  }

  function removePost(post: AdminBlogPost) {
    if (!window.confirm(`حذف المقال «${post.title}»؟`)) return
    void run(post.id, () => backendDelete(`/blog/posts/${post.id}`))
  }

  async function createPost() {
    setError(null)
    if (form.title.trim().length < 3 || !/^[a-z0-9-]+$/.test(form.slug.trim()) || form.content.trim().length < 1) {
      setError('العنوان (٣ أحرف+)، الـ slug (أحرف صغيرة/أرقام/شرطات)، والمحتوى مطلوبة.')
      return
    }
    setBusyId('new')
    try {
      await backendPost('/blog/posts', {
        title: form.title.trim(),
        slug: form.slug.trim(),
        excerpt: form.excerpt.trim() || undefined,
        content: form.content.trim(),
        status: form.status,
      })
      setForm(EMPTY_POST_FORM)
      setShowForm(false)
      reload()
    } catch {
      setError('تعذّر إنشاء المقال. قد يكون الـ slug مستخدماً مسبقاً.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Container>
      <PageHeader
        title="إدارة المدونة"
        actions={
          <Button variant="primary" onClick={() => setShowForm((s) => !s)}>
            {showForm ? 'إلغاء' : 'مقال جديد +'}
          </Button>
        }
      />
      {error ? <AdminEmpty text={error} /> : null}
      {showForm ? (
        <Card style={{ marginBottom: 16, display: 'grid', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <InputField label="عنوان المقال" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <InputField label="slug (إنجليزي)" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder="my-post" />
          </div>
          <InputField label="مقتطف قصير (اختياري)" value={form.excerpt} onChange={(e) => setForm({ ...form, excerpt: e.target.value })} />
          <TextAreaField label="المحتوى" value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} rows={6} />
          <label style={{ display: 'grid', gap: 4, maxWidth: 200 }}>
            <span className="etra-small" style={{ fontWeight: 700 }}>الحالة</span>
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="DRAFT">مسودة</option>
              <option value="PUBLISHED">منشور</option>
            </select>
          </label>
          <div>
            <Button variant="primary" onClick={createPost} disabled={busyId === 'new'}>
              {busyId === 'new' ? 'جارٍ الإنشاء...' : 'نشر المقال'}
            </Button>
          </div>
        </Card>
      ) : null}
      <Table
        rowKey={(r) => r.id}
        columns={[
          { key: 't', header: 'العنوان', render: (r) => r.title },
          { key: 'au', header: 'الكاتب', render: (r) => r.author?.fullName ?? '—' },
          {
            key: 'st',
            header: 'الحالة',
            render: (r) => <Badge tone={r.status === 'PUBLISHED' ? 'success' : 'gray'}>{statusLabel(r.status)}</Badge>,
          },
          {
            key: 'a',
            header: '',
            render: (r) => (
              <div style={{ display: 'flex', gap: 6 }}>
                <Button size="sm" variant="ghost" disabled={busyId === r.id} onClick={() => togglePublish(r)}>
                  {r.status === 'PUBLISHED' ? 'إلغاء النشر' : 'نشر'}
                </Button>
                <Button size="sm" variant="danger" disabled={busyId === r.id} onClick={() => removePost(r)}>
                  حذف
                </Button>
              </div>
            ),
          },
        ]}
        rows={posts}
      />
      {!posts.length ? <AdminEmpty text="لا توجد مقالات محفوظة بعد." /> : null}
    </Container>
  )
}
