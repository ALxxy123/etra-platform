import { useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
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
import { InputField, TextAreaField } from '../components/InputField/InputField'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { StatCard } from '../components/StatCard/StatCard'
import { Table } from '../components/Table/Table'
import { backendDelete, backendPatch, backendPost, useBackendData } from '../lib/backendClient'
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

type AdminCourse = {
  id: string
  title: string
  status: string
  price?: number | string | null
}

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
        <StatCard icon="💰" label="إيرادات اليوم" value={formatArCurrency(paymentSummary.todayRevenue)} />
        <StatCard icon="📅" label="إيرادات الشهر" value={formatArCurrency(paymentSummary.monthRevenue)} />
        <StatCard icon="📆" label="إيرادات السنة" value={formatArCurrency(paymentSummary.yearRevenue)} />
        <StatCard icon="📈" label="عمليات مدفوعة" value={formatArNumber(paymentSummary.paidCount)} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16, marginTop: 16 }} className="dash-grid-4">
        <StatCard icon="👥" label="إجمالي المستخدمين" value={formatArNumber(userSummary.totalUsers)} />
        <StatCard icon="✨" label="بانتظار التفعيل" value={formatArNumber(userSummary.pendingUsers)} />
        <StatCard icon="🔥" label="النشطون" value={formatArNumber(userSummary.activeUsers)} />
        <StatCard icon="⛔" label="الموقوفون" value={formatArNumber(userSummary.suspendedUsers)} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 24, marginTop: 24 }} className="dash-two-col">
        <Card style={{ height: 300 }}>
          <h3 className="etra-h4">اتجاه الإيرادات</h3>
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
          <h3 className="etra-h4">توزيع المستخدمين</h3>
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
          <h3 className="etra-h4">أفضل ٥ دورات</h3>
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
          <h3 className="etra-h4">إجراءات معلقة</h3>
          <p className="etra-small">{formatArNumber(userSummary.pendingUsers)} مستخدمين بانتظار التفعيل + {formatArNumber(paymentSummary.pendingCount)} مدفوعات معلقة</p>
          <Button variant="ghost" style={{ marginTop: 12 }}>
            عرض
          </Button>
        </Card>
      </div>
    </Container>
  )
}

export function AdminFinance() {
  const { users, paymentSummary } = useAdminData()
  const mentorRows = users.items
    .filter((user) => user.role === 'MENTOR')
    .map((user) => ({ n: user.fullName, s: '—', t: formatArCurrency(0) }))

  return (
    <Container>
      <PageHeader title="نظرة مالية" />
      <Card>
        <p className="etra-h2" style={{ textAlign: 'center' }}>
          ٦٠٪ ETRA — ٤٠٪ المرشدون
        </p>
      </Card>
      <div style={{ marginTop: 24 }}>
        <Table
          rowKey={(r) => r.n}
          columns={[
          { key: 'n', header: 'المرشد', render: (r) => r.n },
          { key: 's', header: 'الطلاب', render: (r) => r.s },
          { key: 't', header: 'إجمالي الإيراد', render: (r) => r.t },
        ]}
          rows={mentorRows}
        />
        {!mentorRows.length ? <AdminEmpty text={`لا توجد إيرادات مرشدين مفصلة حالياً. إجمالي إيرادات المنصة: ${formatArCurrency(paymentSummary.totalRevenue)}`} /> : null}
      </div>
    </Container>
  )
}

export function AdminTransactions() {
  const { payments } = useAdminData()
  const rows = payments.map((payment) => ({
    id: payment.id.slice(0, 8),
    st: payment.user?.fullName ?? payment.user?.email ?? 'مستخدم',
    p: payment.course?.title ?? (payment.subscription?.plan === 'YEARLY' ? 'اشتراك سنوي' : payment.type === 'SUBSCRIPTION' ? 'اشتراك شهري' : 'منتج'),
    a: formatArCurrency(Number(payment.amount ?? 0)),
    s: statusLabel(payment.status),
  }))

  return (
    <Container>
      <PageHeader title="المعاملات" actions={<Button variant="secondary">تصدير Excel</Button>} />
      <Table
        rowKey={(r) => r.id}
        columns={[
          { key: 'id', header: '#', render: (r) => r.id },
          { key: 'st', header: 'الطالب', render: (r) => r.st },
          { key: 'p', header: 'المنتج', render: (r) => r.p },
          { key: 'a', header: 'المبلغ', render: (r) => r.a },
          { key: 's', header: 'الحالة', render: (r) => <Badge tone={r.s === 'مدفوع' || r.s === 'نشط' ? 'success' : r.s === 'فشل' ? 'error' : 'warning'}>{r.s}</Badge> },
        ]}
        rows={rows}
      />
      {!rows.length ? <AdminEmpty text="لا توجد معاملات مسجلة بعد." /> : null}
    </Container>
  )
}

export function AdminPayouts() {
  const { ambassadors } = useAdminData()
  const rows = ambassadors.map((ambassador) => ({
    id: ambassador.id,
    n: ambassador.user?.fullName ?? ambassador.user?.email ?? 'سفير',
    a: formatArCurrency(Number(ambassador.commissionPerSubscription ?? 0)),
    s: statusLabel(ambassador.user?.status ?? ''),
  }))

  return (
    <Container>
      <PageHeader title="المدفوعات" />
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <Badge tone="brand">مرشدون</Badge>
        <Badge tone="gray">سفراء</Badge>
      </div>
      <Table
        rowKey={(r) => r.id}
        columns={[
          { key: 'n', header: 'الاسم', render: (r) => r.n },
          { key: 'a', header: 'المبلغ', render: (r) => r.a },
          { key: 's', header: 'الحالة', render: (r) => <Badge tone="warning">{r.s}</Badge> },
          {
            key: 'x',
            header: '',
            render: () => (
              <>
                <Button size="sm" variant="primary">
                  موافقة
                </Button>{' '}
                <Button size="sm" variant="ghost">
                  رفض
                </Button>
              </>
            ),
          },
        ]}
        rows={rows}
      />
      {!rows.length ? <AdminEmpty text="لا توجد ملفات سفراء أو مدفوعات معلقة حالياً." /> : null}
    </Container>
  )
}

export function AdminReports() {
  return (
    <Container>
      <PageHeader title="التقارير" />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }} className="dash-two-col">
        {['تقرير الأرباح والخسائر', 'إيرادات حسب المسار', 'تقرير المصاريف', 'الأداء السنوي'].map((t) => (
          <Card key={t}>
            <h3 className="etra-h4">{t}</h3>
            <div style={{ marginTop: 16, display: 'flex', gap: 8 }}>
              <Button size="sm" variant="secondary">
                PDF
              </Button>
              <Button size="sm" variant="ghost">
                Excel
              </Button>
            </div>
          </Card>
        ))}
      </div>
      <label className="etra-small" style={{ display: 'flex', gap: 8, marginTop: 24, alignItems: 'center' }}>
        <input type="checkbox" /> إرسال تلقائي شهرياً للبريد
      </label>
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
        {['المعلومات', 'الاشتراك', 'التقدم', 'المدفوعات', 'النشاط', 'ملاحظات'].map((t, i) => (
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

export function AdminContentModeration() {
  return (
    <Container>
      <PageHeader title="قائمة الإشراف على المحتوى" />
      <Table
        rowKey={(r) => r.id}
        columns={[
          { key: 'c', header: 'المحتوى', render: (r) => r.c },
          { key: 'rs', header: 'السبب', render: (r) => r.rs },
          {
            key: 'a',
            header: '',
            render: () => (
              <>
                <Button size="sm" variant="ghost">
                  احتفاظ
                </Button>
                <Button size="sm" variant="danger">
                  حذف
                </Button>
              </>
            ),
          },
        ]}
        rows={[] as Array<{ id: string; c: string; rs: string }>}
      />
      <AdminEmpty text="لا توجد عناصر محتوى بانتظار الإشراف حالياً." />
    </Container>
  )
}

export function AdminWordFilters() {
  return (
    <Container>
      <PageHeader title="فلاتر الكلمات" />
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <Badge tone="brand">العربية</Badge>
        <Badge tone="gray">الإنجليزية</Badge>
      </div>
      <Card>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <AdminEmpty text="لا توجد كلمات محظورة محفوظة بعد." />
        </div>
        <div style={{ marginTop: 16, display: 'flex', gap: 8 }}>
          <InputField label="إضافة كلمة" id="wf" />
          <Button variant="primary">إضافة</Button>
        </div>
      </Card>
    </Container>
  )
}

export function AdminInternalChat() {
  return (
    <Container>
      <PageHeader title="المحادثات الداخلية" />
      <Card>
        <p className="etra-body">لا توجد قنوات داخلية محفوظة حالياً.</p>
      </Card>
    </Container>
  )
}

export function AdminEmailBroadcast() {
  return (
    <Container>
      <PageHeader title="البث البريدي" />
      <Card>
        <p className="etra-small">الجمهور: طلاب، مرشدون، سفراء...</p>
        <div style={{ marginTop: 12 }}>
          <InputField label="العنوان" />
        </div>
        <div style={{ marginTop: 12 }}>
          <TextAreaField label="المحتوى" rows={6} defaultValue="" />
        </div>
        <div style={{ marginTop: 16, display: 'flex', gap: 8 }}>
          <Button variant="primary">إرسال الآن</Button>
          <Button variant="secondary">جدولة</Button>
        </div>
      </Card>
    </Container>
  )
}

export function AdminAnnouncements() {
  return (
    <Container>
      <PageHeader title="الإعلانات" actions={<Button variant="primary">إنشاء إعلان +</Button>} />
      <Card>
        <InputField label="العنوان" />
        <div style={{ marginTop: 12 }}>
          <TextAreaField label="المحتوى" rows={4} />
        </div>
      </Card>
    </Container>
  )
}

export function AdminInternalFiles() {
  return (
    <Container>
      <PageHeader title="الملفات الداخلية" />
      <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: 24 }}>
        <Card>
          <AdminEmpty text="لا توجد مجلدات داخلية محفوظة." />
        </Card>
        <Card>
          <Table
            rowKey={(r) => r.n}
            columns={[
              { key: 'n', header: 'الاسم', render: (r) => r.n },
              { key: 't', header: 'النوع', render: (r) => r.t },
              { key: 's', header: 'الحجم', render: (r) => r.s },
            ]}
            rows={[] as Array<{ n: string; t: string; s: string }>}
          />
          <AdminEmpty text="لا توجد ملفات داخلية محفوظة." />
        </Card>
      </div>
    </Container>
  )
}

export function AdminSupportTickets() {
  return (
    <Container>
      <PageHeader title="تذاكر الدعم" />
      <Table
        rowKey={(r) => r.id}
        columns={[
          { key: 'id', header: '#', render: (r) => r.id },
          { key: 'st', header: 'الطالب', render: (r) => r.st },
          { key: 't', header: 'الموضوع', render: (r) => r.t },
          { key: 'p', header: 'الأولوية', render: (r) => <Badge tone="error">{r.p}</Badge> },
          { key: 's', header: 'الحالة', render: (r) => <Badge tone="info">{r.s}</Badge> },
        ]}
        rows={[] as Array<{ id: string; st: string; t: string; p: string; s: string }>}
      />
      <AdminEmpty text="لا توجد تذاكر دعم مفتوحة حالياً." />
    </Container>
  )
}

export function AdminPlatformSettings() {
  return (
    <Container>
      <PageHeader title="إعدادات المنصة" />
      <Card>
        <InputField label="اسم المنصة" defaultValue="إترا" />
        <div style={{ marginTop: 12 }}>
          <InputField label="Moyasar — المفتاح العام" />
        </div>
        <p className="etra-xs" style={{ marginTop: 16 }}>
          SMTP، النقاط، الأمان، ٢FA...
        </p>
        <Button variant="primary" style={{ marginTop: 16 }}>
          حفظ
        </Button>
      </Card>
    </Container>
  )
}

const COURSE_LEVELS = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const
function levelLabelAr(level: string) {
  if (level === 'INTERMEDIATE') return 'متوسط'
  if (level === 'ADVANCED') return 'متقدم'
  return 'مبتدئ'
}

const EMPTY_COURSE_FORM = { title: '', slug: '', price: '0', level: 'BEGINNER' as string, isFree: true, status: 'DRAFT' as string }

export function AdminTracks() {
  const [reloadKey, setReloadKey] = useState(0)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(EMPTY_COURSE_FORM)
  const courses = useBackendData('/courses/admin?pageSize=100', EMPTY_COURSES, true, reloadKey)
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

  function togglePublish(course: AdminCourse) {
    const status = course.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED'
    void run(course.id, () => backendPatch(`/courses/${course.id}`, { status }))
  }

  function removeCourse(course: AdminCourse) {
    if (!window.confirm(`حذف الدورة «${course.title}»؟`)) return
    void run(course.id, () => backendDelete(`/courses/${course.id}`))
  }

  async function createCourse() {
    setError(null)
    if (form.title.trim().length < 3 || !/^[a-z0-9-]+$/.test(form.slug.trim())) {
      setError('العنوان (٣ أحرف+) والـ slug (أحرف صغيرة/أرقام/شرطات) مطلوبان.')
      return
    }
    setBusyId('new')
    try {
      await backendPost('/courses', {
        title: form.title.trim(),
        slug: form.slug.trim(),
        price: Number(form.price) || 0,
        isFree: form.isFree,
        level: form.level,
        status: form.status,
      })
      setForm(EMPTY_COURSE_FORM)
      setShowForm(false)
      reload()
    } catch {
      setError('تعذّر إنشاء الدورة. قد يكون الـ slug مستخدماً مسبقاً.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Container>
      <PageHeader
        title="إدارة المسارات"
        actions={
          <Button variant="primary" onClick={() => setShowForm((s) => !s)}>
            {showForm ? 'إلغاء' : 'إضافة مسار +'}
          </Button>
        }
      />
      {error ? <AdminEmpty text={error} /> : null}
      {showForm ? (
        <Card style={{ marginBottom: 16, display: 'grid', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <InputField label="عنوان الدورة" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <InputField label="slug (إنجليزي)" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder="intro-python" />
            <InputField label="السعر (ريال)" type="number" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
            <label style={{ display: 'grid', gap: 4 }}>
              <span className="etra-small" style={{ fontWeight: 700 }}>المستوى</span>
              <select value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value })}>
                {COURSE_LEVELS.map((l) => <option key={l} value={l}>{levelLabelAr(l)}</option>)}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 4 }}>
              <span className="etra-small" style={{ fontWeight: 700 }}>الحالة</span>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="DRAFT">مسودة</option>
                <option value="PUBLISHED">منشورة</option>
              </select>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, alignSelf: 'end' }}>
              <input type="checkbox" checked={form.isFree} onChange={(e) => setForm({ ...form, isFree: e.target.checked })} />
              <span>دورة مجانية</span>
            </label>
          </div>
          <div>
            <Button variant="primary" onClick={createCourse} disabled={busyId === 'new'}>
              {busyId === 'new' ? 'جارٍ الإنشاء...' : 'إنشاء الدورة'}
            </Button>
          </div>
        </Card>
      ) : null}
      <Table
        rowKey={(r) => r.id}
        columns={[
          { key: 'n', header: 'المسار', render: (r) => r.title },
          { key: 'p', header: 'السعر', render: (r) => (r.price ? formatArCurrency(Number(r.price)) : 'مجاناً') },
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
                <Button size="sm" variant="danger" disabled={busyId === r.id} onClick={() => removeCourse(r)}>
                  حذف
                </Button>
              </div>
            ),
          },
        ]}
        rows={courses.items}
      />
      {!courses.items.length ? <AdminEmpty text="لا توجد مسارات أو دورات محفوظة حالياً." /> : null}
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
