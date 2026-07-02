import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { ReactNode } from 'react'
import { useBackendData } from '../lib/backendClient'
import { formatArCurrency, formatArNumber } from '../lib/formatAr'
import './admin-portal.css'

type PortalPaymentSummary = {
  todayRevenue: number
  monthRevenue: number
  yearRevenue: number
  totalRevenue: number
  paidCount: number
  pendingCount: number
}

type PortalUserSummary = {
  totalUsers: number
  activeUsers: number
  pendingUsers: number
  suspendedUsers: number
  byRole: { students: number; mentors: number; ambassadors: number; admins: number }
}

type PortalUser = {
  id: string
  fullName: string
  email: string
  role: string
  status: string
  createdAt?: string
}

type PortalPaginated<T> = {
  items: T[]
  total: number
}

const adminRevenue: Array<{ month: string; value: number }> = []

const splitData: Array<{ label: string; value: number }> = []

const colors = ['#5234B7', '#9E59CD', '#22C55E', '#3B82F6']

const adminNav = [
  'الرئيسية',
  'الإدارة المالية',
  'إدارة المستخدمين',
  'إدارة المحتوى',
  'التواصل والإعلانات',
  'الملفات الداخلية',
  'تذاكر الدعم',
  'إعدادات المنصة',
]

const adminModules = [
  { title: 'المعاملات', text: 'سجل الدفع، المنتجات، وسائل الدفع، وحالة العملية.' },
  { title: 'المدفوعات', text: 'اعتماد مدفوعات المرشدين والسفراء ومتابعة حالتها.' },
  { title: 'التقارير', text: 'تقارير الأرباح والخسائر، الإيرادات حسب المسار، والمصاريف.' },
  { title: 'جميع المستخدمين', text: 'طلاب، مرشدون، سفراء، وإدارة مع بحث وفلاتر.' },
  { title: 'إشراف المحتوى', text: 'مراجعة البلاغات، حذف المحتوى، وتحذير المستخدمين.' },
  { title: 'البث البريدي', text: 'إنشاء حملات بريدية وتحديد الجمهور والجدولة.' },
  { title: 'الإعلانات', text: 'إعلانات المنصة، الجمهور المستهدف، وتاريخ الانتهاء.' },
  { title: 'الملفات الداخلية', text: 'مجلدات، صلاحيات، معاينة ملفات، وسجل الإصدارات.' },
  { title: 'الدعم الفني', text: 'تذاكر الطلاب، الأولوية، المسؤول، ومؤشر SLA.' },
  { title: 'إدارة المسارات', text: 'تفعيل المسارات، تعيين المرشدين، وأعداد الطلاب.' },
]

const EMPTY_PAYMENT_SUMMARY: PortalPaymentSummary = {
  todayRevenue: 0,
  monthRevenue: 0,
  yearRevenue: 0,
  totalRevenue: 0,
  paidCount: 0,
  pendingCount: 0,
}
const EMPTY_USER_SUMMARY: PortalUserSummary = {
  totalUsers: 0,
  activeUsers: 0,
  pendingUsers: 0,
  suspendedUsers: 0,
  byRole: { students: 0, mentors: 0, ambassadors: 0, admins: 0 },
}
const EMPTY_USERS: PortalPaginated<PortalUser> = { items: [], total: 0 }

function useAdminPortalData() {
  return {
    paymentSummary: useBackendData('/payments/admin/summary', EMPTY_PAYMENT_SUMMARY),
    userSummary: useBackendData('/users/admin/summary', EMPTY_USER_SUMMARY),
    users: useBackendData('/users?pageSize=20', EMPTY_USERS),
  }
}

function roleLabel(role: string) {
  if (role === 'ADMIN') return 'إدارة'
  if (role === 'MENTOR') return 'مرشد'
  if (role === 'AMBASSADOR') return 'سفير'
  return 'طالب'
}

function statusLabel(status: string) {
  if (status === 'ACTIVE') return 'نشط'
  if (status === 'PENDING') return 'معلق'
  if (status === 'SUSPENDED') return 'موقوف'
  return status
}

function AdminPortalCard({ label, value, trend }: { label: string; value: string; trend?: string }) {
  return (
    <article className="admin-portal-stat">
      <span>{label}</span>
      <strong>{value}</strong>
      {trend ? <small>{trend}</small> : null}
    </article>
  )
}

function AdminPortalPanel({
  title,
  eyebrow,
  id,
  children,
}: {
  title: string
  eyebrow?: string
  id?: string
  children: ReactNode
}) {
  return (
    <section className="admin-portal-panel" id={id}>
      <div className="admin-portal-panel__head">
        {eyebrow ? <span>{eyebrow}</span> : null}
        <h2>{title}</h2>
      </div>
      {children}
    </section>
  )
}

export function AdminPortalPage() {
  const { paymentSummary, userSummary, users } = useAdminPortalData()
  const moneyCards = [
    { label: 'إيرادات اليوم', value: formatArCurrency(paymentSummary.todayRevenue) },
    { label: 'إيرادات الشهر', value: formatArCurrency(paymentSummary.monthRevenue) },
    { label: 'إيرادات السنة', value: formatArCurrency(paymentSummary.yearRevenue) },
    { label: 'عمليات مدفوعة', value: formatArNumber(paymentSummary.paidCount) },
  ]
  const userCards = [
    { label: 'إجمالي المستخدمين', value: formatArNumber(userSummary.totalUsers) },
    { label: 'بانتظار التفعيل', value: formatArNumber(userSummary.pendingUsers) },
    { label: 'المستخدمون النشطون', value: formatArNumber(userSummary.activeUsers) },
    { label: 'الموقوفون', value: formatArNumber(userSummary.suspendedUsers) },
  ]
  const roleRows = [
    { name: 'طلاب', value: userSummary.byRole.students },
    { name: 'مرشدون', value: userSummary.byRole.mentors },
    { name: 'سفراء', value: userSummary.byRole.ambassadors },
    { name: 'إدارة', value: userSummary.byRole.admins },
  ]

  return (
    <div className="admin-portal" dir="rtl">
      <aside className="admin-portal-sidebar" aria-label="قائمة إدارة إترا">
        <div className="admin-portal-sidebar__brand">
          <img src="/etralogo.png" alt="ETRA" />
          <span>مركز الإدارة</span>
        </div>
        <nav>
          {adminNav.map((item, index) => (
            <a key={item} href={`#admin-section-${index}`} className={index === 0 ? 'is-active' : ''}>
              <span>{String(index + 1).padStart(2, '0')}</span>
              {item}
            </a>
          ))}
        </nav>
        <div className="admin-portal-sidebar__foot">
          <strong>صلاحية الدخول</strong>
          <span>مدير المنصة</span>
        </div>
      </aside>

      <main className="admin-portal-main">
        <header className="admin-portal-top" id="admin-section-0">
          <div>
            <p>ETRA ERP</p>
            <h1>لوحة إدارة إترا المستقلة</h1>
            <span>إدارة مالية، مستخدمين، محتوى، تواصل، دعم، وإعدادات المنصة في واجهة واحدة.</span>
          </div>
          <div className="admin-portal-top__actions">
            <button type="button">تصدير تقرير</button>
            <button type="button">إعدادات المنصة</button>
          </div>
        </header>

        <section className="admin-portal-hero">
          <div className="admin-portal-hero__copy">
            <span>نظرة تنفيذية</span>
            <h2>مؤشرات المنصة اليوم</h2>
            <p>
              لوحة مستقلة مصممة لإدارة إترا كمنصة LMS + Mentorship + ERP مع تتبع الإيرادات،
              المستخدمين، المحتوى، الدعم، والمدفوعات.
            </p>
          </div>
          <div className="admin-portal-hero__metrics">
            <div>
              <strong>٦٠٪</strong>
              <span>حصة إترا</span>
            </div>
            <div>
              <strong>٤٠٪</strong>
              <span>حصة المرشد</span>
            </div>
            <div>
              <strong>٥٪</strong>
              <span>عمولة السفير</span>
            </div>
          </div>
        </section>

        <div className="admin-portal-stats">
          {moneyCards.map((card) => (
            <AdminPortalCard key={card.label} {...card} />
          ))}
        </div>

        <div className="admin-portal-stats admin-portal-stats--users">
          {userCards.map((card) => (
            <AdminPortalCard key={card.label} {...card} />
          ))}
        </div>

        <div className="admin-portal-grid admin-portal-grid--charts" id="admin-section-1">
          <AdminPortalPanel title="اتجاه الإيرادات" eyebrow="الإدارة المالية">
            <div className="admin-portal-chart">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={adminRevenue}>
                  <defs>
                    <linearGradient id="adminRevenueFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#9E59CD" stopOpacity={0.42} />
                      <stop offset="100%" stopColor="#9E59CD" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" />
                  <XAxis dataKey="month" stroke="#B8B0D4" tick={{ fontSize: 11 }} />
                  <YAxis stroke="#B8B0D4" tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area type="monotone" dataKey="value" stroke="#9E59CD" strokeWidth={3} fill="url(#adminRevenueFill)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </AdminPortalPanel>

          <AdminPortalPanel title="توزيع الإيرادات" eyebrow="٦٠ / ٤٠">
            <div className="admin-portal-chart admin-portal-chart--pie">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={splitData} dataKey="value" nameKey="label" outerRadius={92} innerRadius={56}>
                    {splitData.map((entry, index) => (
                      <Cell key={entry.label} fill={colors[index]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="admin-portal-split">
              <span>إترا ٦٠٪</span>
              <span>المرشدون ٤٠٪</span>
            </div>
          </AdminPortalPanel>
        </div>

        <div className="admin-portal-grid admin-portal-grid--charts">
          <AdminPortalPanel title="توزيع المستخدمين حسب الدور">
            <div className="admin-portal-chart">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={roleRows}>
                  <CartesianGrid stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" />
                  <XAxis dataKey="name" stroke="#B8B0D4" tick={{ fontSize: 11 }} />
                  <YAxis stroke="#B8B0D4" tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="value" radius={[8, 8, 0, 0]}>
                    {roleRows.map((entry, index) => (
                      <Cell key={entry.name} fill={colors[index % colors.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </AdminPortalPanel>

          <AdminPortalPanel title="إجراءات معلقة">
            <div className="admin-portal-actions-list">
              <div>
                <strong>{formatArNumber(0)}</strong>
                <span>مراجعات محتوى</span>
              </div>
              <div>
                <strong>{formatArNumber(userSummary.pendingUsers)}</strong>
                <span>طلبات مرشدين</span>
              </div>
              <div>
                <strong>{formatArNumber(0)}</strong>
                <span>تذاكر دعم عالية</span>
              </div>
            </div>
          </AdminPortalPanel>
        </div>

        <AdminPortalPanel title="وحدات الإدارة المطلوبة" eyebrow="كل شاشات AD في الملف">
          <div className="admin-portal-modules">
            {adminModules.map((module, index) => (
              <article key={module.title}>
                <span>{String(index + 1).padStart(2, '0')}</span>
                <h3>{module.title}</h3>
                <p>{module.text}</p>
              </article>
            ))}
          </div>
        </AdminPortalPanel>

        <div className="admin-portal-grid admin-portal-grid--tables">
          <AdminPortalPanel title="إدارة المستخدمين" id="admin-section-2">
            <table className="admin-portal-table">
              <thead>
                <tr>
                  <th>الاسم</th>
                  <th>الدور</th>
                  <th>الحالة</th>
                  <th>تاريخ الانضمام</th>
                </tr>
              </thead>
              <tbody>
                {users.items.map((user) => (
                  <tr key={user.id}>
                    <td>{user.fullName}</td>
                    <td>{roleLabel(user.role)}</td>
                    <td><span>{statusLabel(user.status)}</span></td>
                    <td>{user.createdAt ? new Intl.DateTimeFormat('ar-SA', { dateStyle: 'medium' }).format(new Date(user.createdAt)) : '—'}</td>
                  </tr>
                ))}
                {!users.items.length ? (
                  <tr>
                    <td colSpan={4}>لا يوجد مستخدمون في قاعدة البيانات.</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </AdminPortalPanel>

          <AdminPortalPanel title="تذاكر الدعم" eyebrow="SLA" id="admin-section-6">
            <table className="admin-portal-table">
              <thead>
                <tr>
                  <th>الرقم</th>
                  <th>المستخدم</th>
                  <th>الموضوع</th>
                  <th>الأولوية</th>
                  <th>الحالة</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td colSpan={5}>لا توجد تذاكر دعم مفتوحة حالياً.</td>
                </tr>
              </tbody>
            </table>
          </AdminPortalPanel>
        </div>

        <div className="admin-portal-grid admin-portal-grid--ops">
          <AdminPortalPanel title="إدارة المحتوى" id="admin-section-3">
            <div className="admin-portal-kanban">
              <article>
                <span>بلاغات</span>
                <strong>{formatArNumber(0)}</strong>
                <p>مراجعة مشاركات وتعليقات المجتمع.</p>
              </article>
              <article>
                <span>فلاتر كلمات</span>
                <strong>{formatArNumber(0)}</strong>
                <p>قائمة عربية وإنجليزية مع دعم Regex.</p>
              </article>
              <article>
                <span>مسارات</span>
                <strong>{formatArNumber(0)}</strong>
                <p>تفعيل وتعطيل المسارات وربط المرشدين.</p>
              </article>
            </div>
          </AdminPortalPanel>

          <AdminPortalPanel title="التواصل والإعلانات" eyebrow="Email + Announcements" id="admin-section-4">
            <div className="admin-portal-compose">
              <label>عنوان الرسالة</label>
              <div>لا توجد رسالة معدة حالياً</div>
              <label>الجمهور</label>
              <div>يتم تحديد الجمهور عند إنشاء حملة فعلية</div>
              <button type="button">جدولة الإرسال</button>
            </div>
          </AdminPortalPanel>
        </div>

        <div className="admin-portal-grid admin-portal-grid--ops">
          <AdminPortalPanel title="الملفات الداخلية" id="admin-section-5">
            <div className="admin-portal-files">
              <span>لا توجد ملفات داخلية محفوظة</span>
            </div>
          </AdminPortalPanel>

          <AdminPortalPanel title="إعدادات المنصة" id="admin-section-7">
            <div className="admin-portal-settings">
              <div>عام: اسم المنصة، الشعار، المنطقة الزمنية</div>
              <div>المدفوعات: Moyasar API + Webhooks</div>
              <div>البريد: SMTP + قوالب الرسائل</div>
              <div>الأمان: سياسة كلمة المرور + 2FA</div>
            </div>
          </AdminPortalPanel>
        </div>
      </main>
    </div>
  )
}
