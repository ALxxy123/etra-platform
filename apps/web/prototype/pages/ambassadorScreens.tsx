import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { CheckCircle2, Link2, TrendingUp, Wallet } from 'lucide-react'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Card } from '../components/Card/Card'
import { Container } from '../components/Container/Container'
import { InputField, SelectField } from '../components/InputField/InputField'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { StatCard } from '../components/StatCard/StatCard'
import { Table } from '../components/Table/Table'
import { firstName, useBackendData, useBackendUser } from '../lib/backendClient'
import { formatArCurrency, formatArNumber } from '../lib/formatAr'
import './ambassador-dashboard.css'

type AmbassadorDashboardData = {
  code: string
  commissionPerSubscription: number
  totalReferrals: number
  activeReferrals: number
  cancelledReferrals: number
  pendingEarnings: number
  paidEarnings: number
}

type AmbassadorReferral = {
  id: string
  status: string
  commissionAmount: number
  createdAt: string
  subscription?: {
    plan?: string
    status?: string
    createdAt?: string
    user?: { fullName?: string | null; email?: string | null } | null
  } | null
}

type AmbassadorPayout = {
  id: string
  amount: number
  status: string
  createdAt: string
  reference?: string | null
}

type AmbassadorLinkRow = {
  id: string
  name: string
  url: string
  clicks: string
  conversions: string
}

type AmbassadorEventRow = {
  id: string
  date: string
  link: string
  action: string
  result: string
}

type AmbassadorPayoutRow = {
  id: string
  product: string
  date: string
  amount: string
  commission: string
  status: string
}

const EMPTY_DASHBOARD: AmbassadorDashboardData = {
  code: '',
  commissionPerSubscription: 0,
  totalReferrals: 0,
  activeReferrals: 0,
  cancelledReferrals: 0,
  pendingEarnings: 0,
  paidEarnings: 0,
}
const EMPTY_REFERRALS: AmbassadorReferral[] = []
const EMPTY_PAYOUTS: AmbassadorPayout[] = []
const EMPTY_TREND: Array<{ day: string; clicks: number; conversions: number }> = []

function useAmbassadorData() {
  return {
    user: useBackendUser(),
    dashboard: useBackendData('/ambassadors/dashboard', EMPTY_DASHBOARD),
    referrals: useBackendData('/ambassadors/referrals', EMPTY_REFERRALS),
    payouts: useBackendData('/ambassadors/earnings', EMPTY_PAYOUTS),
  }
}

function referralUrl(code: string): string {
  if (!code) return ''
  const origin = typeof window === 'undefined' ? 'https://etra.sa' : window.location.origin
  return `${origin}/r/${code}`
}

function linkRows(dashboard: AmbassadorDashboardData): AmbassadorLinkRow[] {
  const url = referralUrl(dashboard.code)
  if (!url) return []
  return [{
    id: 'general',
    name: 'رابط الإحالة العام',
    url,
    clicks: formatArNumber(0),
    conversions: formatArNumber(dashboard.totalReferrals),
  }]
}

function eventRows(referrals: AmbassadorReferral[]): AmbassadorEventRow[] {
  return referrals.map((referral) => ({
    id: referral.id,
    date: new Intl.DateTimeFormat('ar-SA', { dateStyle: 'medium' }).format(new Date(referral.createdAt)),
    link: 'رابط الإحالة العام',
    action: 'اشتراك',
    result: statusLabel(referral.status),
  }))
}

function payoutRows(referrals: AmbassadorReferral[]): AmbassadorPayoutRow[] {
  return referrals.map((referral) => ({
    id: referral.id,
    product: referral.subscription?.plan === 'YEARLY' ? 'اشتراك سنوي' : 'اشتراك شهري',
    date: new Intl.DateTimeFormat('ar-SA', { dateStyle: 'medium' }).format(new Date(referral.createdAt)),
    amount: formatArCurrency(0),
    commission: formatArCurrency(Number(referral.commissionAmount ?? 0)),
    status: statusLabel(referral.status),
  }))
}

function statusLabel(status: string) {
  if (status === 'PAID') return 'مدفوع'
  if (status === 'APPROVED') return 'معتمد'
  if (status === 'CANCELLED') return 'ملغي'
  return 'معلق'
}

function AmbassadorEmpty({ text }: { text: string }) {
  return <p className="ambassador-empty-line">{text}</p>
}

function QRMock() {
  return (
    <div className="ambassador-qr" aria-label="رمز QR لرابط الإحالة">
      {Array.from({ length: 25 }).map((_, i) => (
        <span key={i} className={i % 2 === 0 || i === 7 || i === 18 ? 'is-filled' : ''} />
      ))}
    </div>
  )
}

function ReferralWidget({ compact = false, url }: { compact?: boolean; url: string }) {
  return (
    <Card className={`ambassador-card ambassador-referral${compact ? ' ambassador-referral--compact' : ''}`.trim()}>
      <div>
        <p className="ambassador-kicker">رابط الإحالة</p>
        <h3>شارك رابطك وابدأ بجمع العمولات</h3>
        <p>{url || 'يظهر الرابط بعد تفعيل ملف السفير'}</p>
      </div>
      <div className="ambassador-referral__actions">
        <QRMock />
        <Button variant="primary" size="sm">نسخ الرابط</Button>
        <Button variant="secondary" size="sm">تحميل QR</Button>
      </div>
    </Card>
  )
}

export function AmbassadorHome() {
  const { dashboard, referrals } = useAmbassadorData()
  const url = referralUrl(dashboard.code)
  const activity = eventRows(referrals)

  return (
    <Container>
      <PageHeader title="لوحة السفير" meta="تابع روابطك، التحويلات، والأرباح من مكان واحد." />
      <section className="ambassador-hero">
        <div>
          <Badge tone="brand">أنت على المسار الصحيح</Badge>
          <h2>شارك إترا مع مجتمعك التقني</h2>
          <p>استخدم روابط الإحالة، تابع الأداء، واطلب سحب أرباحك بسهولة.</p>
          <div className="ambassador-hero__share">
            <Button variant="secondary" size="sm">واتساب</Button>
            <Button variant="secondary" size="sm">X</Button>
            <Button variant="secondary" size="sm">لينكدإن</Button>
          </div>
        </div>
        <ReferralWidget compact url={url} />
      </section>

      <div className="ambassador-stats">
        <StatCard icon={<Link2 size={18} strokeWidth={1.8} aria-hidden />} label="إجمالي الإحالات" value={formatArNumber(dashboard.totalReferrals)} />
        <StatCard icon={<CheckCircle2 size={18} strokeWidth={1.8} aria-hidden />} label="التحويلات" value={formatArNumber(dashboard.activeReferrals)} />
        <StatCard icon={<Wallet size={18} strokeWidth={1.8} aria-hidden />} label="أرباح معلقة" value={formatArCurrency(dashboard.pendingEarnings)} />
        <StatCard icon={<TrendingUp size={18} strokeWidth={1.8} aria-hidden />} label="إجمالي الأرباح المدفوعة" value={formatArCurrency(dashboard.paidEarnings)} />
      </div>

      <div className="ambassador-grid ambassador-grid--home">
        <Card className="ambassador-card">
          <h3 className="etra-h4">أحدث النشاط</h3>
          <div className="ambassador-timeline">
            {activity.length ? activity.slice(0, 5).map((item) => (
              <p key={item.id}>{item.action} · {item.result}</p>
            )) : <AmbassadorEmpty text="لا توجد إحالات مسجلة بعد." />}
          </div>
        </Card>
        <Card className="ambassador-card">
          <h3 className="etra-h4">نظرة سريعة</h3>
          <div className="ambassador-mini-chart">
            <ResponsiveContainer>
              <LineChart data={EMPTY_TREND}>
                <XAxis dataKey="day" hide />
                <YAxis hide />
                <Tooltip />
                <Line type="monotone" dataKey="clicks" stroke="#5234B7" strokeWidth={3} dot={false} />
                <Line type="monotone" dataKey="conversions" stroke="#9E59CD" strokeWidth={3} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
    </Container>
  )
}

export function AmbassadorLinks() {
  const { dashboard } = useAmbassadorData()
  const rows = linkRows(dashboard)

  return (
    <Container>
      <PageHeader title="روابط الإحالة" actions={<Button variant="primary">إنشاء رابط مخصص</Button>} />
      <ReferralWidget url={referralUrl(dashboard.code)} />
      <Card className="ambassador-card ambassador-section">
        <div className="ambassador-section__head">
          <div>
            <h3 className="etra-h4">روابط المنتجات</h3>
            <p className="etra-small">روابط جاهزة لكل مسار أو اشتراك مع إحصاءات مختصرة.</p>
          </div>
          <SelectField aria-label="اختيار الرابط" defaultValue="all">
            <option value="all">كل الروابط</option>
            <option value="courses">المسارات</option>
            <option value="subscriptions">الاشتراكات</option>
          </SelectField>
        </div>
        <Table
          rowKey={(r) => r.id}
          columns={[
            { key: 'name', header: 'المنتج', render: (r) => r.name },
            { key: 'url', header: 'الرابط', render: (r) => <span dir="ltr">{r.url}</span> },
            { key: 'clicks', header: 'النقرات', render: (r) => r.clicks },
            { key: 'conversions', header: 'التحويلات', render: (r) => r.conversions },
            { key: 'action', header: '', render: () => <Button size="sm" variant="ghost">نسخ</Button> },
          ]}
          rows={rows}
        />
        {!rows.length ? <AmbassadorEmpty text="لا يوجد رابط إحالة مفعل لهذا الحساب." /> : null}
      </Card>
      <Card className="ambassador-card ambassador-custom-link">
        <h3 className="etra-h4">مولّد QR</h3>
        <QRMock />
        <InputField label="اسم الحملة" placeholder="" />
        <Button variant="secondary">توليد رابط وQR</Button>
      </Card>
    </Container>
  )
}

export function AmbassadorAnalytics() {
  const { dashboard, referrals } = useAmbassadorData()
  const links = linkRows(dashboard)
  const events = eventRows(referrals)

  return (
    <Container>
      <PageHeader title="التحليلات" actions={<Button variant="secondary">تغيير المدة</Button>} />
      <div className="ambassador-filters">
        <InputField label="من" type="date" defaultValue="" />
        <InputField label="إلى" type="date" defaultValue="" />
        <SelectField label="الرابط" defaultValue="all">
          <option value="all">كل الروابط</option>
          <option value="general">الرابط العام</option>
          <option value="pro">اشتراك متقدم</option>
        </SelectField>
      </div>
      <div className="ambassador-grid ambassador-grid--charts">
        <Card className="ambassador-card">
          <h3 className="etra-h4">النقرات والتحويلات</h3>
          <div className="ambassador-chart">
            <ResponsiveContainer>
              <LineChart data={EMPTY_TREND}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(82,52,183,0.12)" />
                <XAxis dataKey="day" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Line type="monotone" dataKey="clicks" stroke="#5234B7" strokeWidth={3} name="النقرات" />
                <Line type="monotone" dataKey="conversions" stroke="#9E59CD" strokeWidth={3} name="التحويلات" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card className="ambassador-card">
          <h3 className="etra-h4">أفضل المنتجات أداءً</h3>
          <div className="ambassador-chart">
            <ResponsiveContainer>
              <BarChart data={links}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(82,52,183,0.12)" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="clicks" fill="#9E59CD" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
      <Card className="ambassador-card ambassador-funnel">
        <h3 className="etra-h4">قمع التحويل</h3>
        <div className="ambassador-funnel__row">
          <span>زيارات</span>
          <strong>{formatArNumber(0)}</strong>
        </div>
        <div className="ambassador-funnel__row ambassador-funnel__row--mid">
          <span>تسجيل</span>
          <strong>{formatArNumber(dashboard.totalReferrals)}</strong>
        </div>
        <div className="ambassador-funnel__row ambassador-funnel__row--low">
          <span>شراء</span>
          <strong>{formatArNumber(dashboard.activeReferrals)}</strong>
        </div>
      </Card>
      <Card className="ambassador-card ambassador-section">
        <h3 className="etra-h4">سجل الأحداث</h3>
        <Table
          rowKey={(r) => r.id}
          columns={[
            { key: 'date', header: 'التاريخ', render: (r) => r.date },
            { key: 'link', header: 'الرابط', render: (r) => r.link },
            { key: 'action', header: 'الإجراء', render: (r) => r.action },
            { key: 'result', header: 'النتيجة', render: (r) => <Badge tone={r.action === 'شراء' ? 'success' : 'brand'}>{r.result}</Badge> },
          ]}
          rows={events}
        />
        {!events.length ? <AmbassadorEmpty text="لا توجد أحداث إحالة مسجلة بعد." /> : null}
      </Card>
    </Container>
  )
}

export function AmbassadorEarnings() {
  const { dashboard, referrals, payouts } = useAmbassadorData()
  const commissions = payoutRows(referrals)

  return (
    <Container>
      <PageHeader title="الأرباح" actions={<Button variant="primary">طلب سحب</Button>} />
      <section className="ambassador-balance">
        <Card className="ambassador-card ambassador-balance__main">
          <p className="ambassador-kicker">الرصيد المتاح</p>
          <strong>{formatArCurrency(dashboard.pendingEarnings)}</strong>
          <span>الحد الأدنى للسحب: ١٠٠ ريال</span>
        </Card>
        <Card className="ambassador-card">
          <h3 className="etra-h4">الصرف القادم</h3>
          <p className="etra-body">تظهر معلومات الصرف عند إنشاء طلب دفع.</p>
          <Badge tone="warning">بانتظار طلب</Badge>
        </Card>
      </section>
      <Card className="ambassador-card ambassador-section">
        <h3 className="etra-h4">تفصيل العمولات</h3>
        <Table
          rowKey={(r) => r.id}
          columns={[
            { key: 'product', header: 'المنتج', render: (r) => r.product },
            { key: 'date', header: 'تاريخ البيع', render: (r) => r.date },
            { key: 'amount', header: 'المبلغ', render: (r) => r.amount },
            { key: 'commission', header: 'عمولة ٥٪', render: (r) => r.commission },
            { key: 'status', header: 'الحالة', render: (r) => <Badge tone={r.status === 'مدفوع' ? 'success' : r.status === 'معالجة' ? 'info' : 'warning'}>{r.status}</Badge> },
          ]}
          rows={commissions}
        />
        {!commissions.length ? <AmbassadorEmpty text="لا توجد عمولات مسجلة بعد." /> : null}
      </Card>
      <Card className="ambassador-card ambassador-section">
        <h3 className="etra-h4">سجل السحوبات</h3>
        <div className="ambassador-payout-history">
          {payouts.length ? payouts.map((payout) => (
            <p key={payout.id}>
              <strong>{new Intl.DateTimeFormat('ar-SA', { dateStyle: 'medium' }).format(new Date(payout.createdAt))}</strong>
              <span>{formatArCurrency(Number(payout.amount ?? 0))} — {statusLabel(payout.status)}</span>
            </p>
          )) : <AmbassadorEmpty text="لا توجد سحوبات محفوظة لهذا الحساب." />}
        </div>
      </Card>
    </Container>
  )
}

export function AmbassadorProfile() {
  const { user, dashboard } = useAmbassadorData()

  return (
    <Container>
      <PageHeader title="الملف الشخصي" />
      <div className="ambassador-grid ambassador-grid--profile">
        <Card className="ambassador-card ambassador-profile-card">
          <div className="ambassador-profile-card__avatar">{firstName(user?.fullName).slice(0, 1)}</div>
          <h3>{user?.fullName ?? 'السفير'}</h3>
          <p>سفير إترا في مجتمع التقنية</p>
          <Badge tone="brand">عمولة {formatArCurrency(dashboard.commissionPerSubscription)}</Badge>
          <div className="ambassador-tier">
            <span>{formatArNumber(dashboard.totalReferrals)}</span>
            <div><i style={{ width: `${Math.min(100, dashboard.totalReferrals * 10)}%` }} /></div>
            <span>{formatArNumber(10)}</span>
          </div>
          <p className="etra-small">تظهر مستويات السفير حسب الإحالات المسجلة في الباكند.</p>
        </Card>
        <Card className="ambassador-card">
          <h3 className="etra-h4">البيانات الشخصية</h3>
          <div className="ambassador-form-grid">
            <InputField label="الاسم" defaultValue={user?.fullName ?? ''} />
            <InputField label="البريد الإلكتروني" defaultValue={user?.email ?? ''} />
            <InputField label="رقم الجوال" defaultValue="" />
            <InputField label="المدينة" defaultValue="" />
          </div>
          <h3 className="etra-h4 ambassador-form-title">طريقة الدفع</h3>
          <div className="ambassador-form-grid">
            <InputField label="اسم البنك" defaultValue="" />
            <InputField label="IBAN" defaultValue="" dir="ltr" />
          </div>
          <Button variant="primary" style={{ marginTop: 16 }}>حفظ التغييرات</Button>
        </Card>
      </div>
    </Container>
  )
}
