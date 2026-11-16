import { type FormEvent, useEffect, useState } from 'react'
import { mailtoUrl } from '@etra/constants'
import { normalizeSaudiIban } from '@etra/validators'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  BadgeCheck,
  Bell,
  CalendarClock,
  Check,
  CircleCheck,
  Circle,
  Lock,
  MessageSquareText,
  Copy,
  Landmark,
  Link2,
  Megaphone,
  Share2,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Badge } from '../components/Badge/Badge'
import { ClosedNotice } from '../components/ClosedNotice/ClosedNotice'
import { Button } from '../components/Button/Button'
import { InputField } from '../components/InputField/InputField'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { SaudiRiyalAmount } from '../components/SaudiRiyalAmount/SaudiRiyalAmount'
import { Table } from '../components/Table/Table'
import {
  backendErrorMessage,
  backendPost,
  backendPut,
  firstName,
  useBackendUser,
} from '../lib/backendClient'
import type { Bootcamp } from '../lib/bootcamps'
import { copyText } from '../lib/clipboard'
import { formatArNumber } from '../lib/formatAr'
import { pageItems } from '../lib/pagedResource'
import { REGISTRATION_GATES, useRegistrationGate } from '../lib/publicSettings'
import { referralLink } from '../lib/referral'
import { useBackendResource } from '../lib/useBackendResource'
import {
  PAYOUT_STATUS,
  SALE_STATUS,
  daysLeftInPeriod,
  monthlySeries,
  onboardingSteps,
  payoutBlocker,
  shareMessages,
  periodLabel,
  riyadhDate,
  salesCount,
  shareTargets,
  tierProgress,
  type AmbassadorDashboard,
  type AmbassadorTier,
} from './ambassadorModel'
import { AmbassadorApplicationForm } from './AmbassadorApplicationForm'
import {
  AmbassadorCommunity,
  AmbassadorContact,
  ChatShortcuts,
  GiftCard,
  PersonalDiscountSection,
  useChatOverview,
  usePersonalDiscount,
} from './ambassadorPerks'
import { badgeCount } from '../lib/ambassadorChat'
import './ambassador-center.css'

/**
 * مركز السفير — الشاشة الواحدة لبرنامج السفراء.
 *
 * تُعرض لحساب بدور «سفير» تحت `/ambassador/*` (قسم في كل مسار)، ولطالب أو
 * مرشد قُبل سفيراً تحت `/student/ambassador` و`/mentor/ambassador` بتبويبات.
 * ومن لم يُقبل بعد يرى طلب الانضمام أو حالته — فالمدخل نفسه يقود الطالب من
 * الفضول إلى الانضمام إلى أول عمولة.
 *
 * كل رقم هنا من الخادم: الشرائح والحدّ الأدنى من الإعدادات، والعدّ والرصيد
 * من `/ambassadors/dashboard`.
 */

export type AmbassadorSection =
  | 'overview'
  | 'links'
  | 'earnings'
  | 'discount'
  | 'community'
  | 'contact'
  | 'settings'

/** أقسام لا تحتاج لوحة الأرقام: تُحمَّل مستقلة عنها. */
const PERK_SECTIONS: readonly AmbassadorSection[] = ['discount', 'community', 'contact']

const isSection = (value: string | null): value is AmbassadorSection =>
  Boolean(value) && SECTIONS.some((section) => section.key === value)

type Me = {
  isAmbassador: boolean
  suspended: boolean
  code: string | null
  programOpen: boolean
  application: {
    id: string
    status: 'PENDING' | 'APPROVED' | 'REJECTED'
    reviewNote: string | null
    createdAt: string
  } | null
}

type Sale = {
  id: string
  period: string
  paidAt: string
  status: string
  courseTitle: string | null
  buyer: string
}

type Earning = { id: string; period: string; qualifiedSales: number; amount: string | number }

type Payout = {
  id: string
  amount: string | number
  status: string
  reference: string | null
  note: string | null
  iban: string | null
  createdAt: string
  paidAt: string | null
}

const NO_ME: Me = {
  isAmbassador: false,
  suspended: false,
  code: null,
  programOpen: true,
  application: null,
}

/** عنوان كل قسم ووصفه — ما يجده السفير هنا بجملة واحدة. */
const SECTION_COPY: Record<AmbassadorSection, string> = {
  overview: 'تقدّمك هذا الشهر، ورابطك، ورصيدك — في نظرة واحدة.',
  links: 'روابط جاهزة ورسائل للنسخ لكل معسكر — شارك ما يناسب جمهورك.',
  earnings: 'كل عملية وعمولة وتحويل، شهراً بشهر.',
  discount: 'هديتك من إترا: كود خصم شخصي لمشترياتك المؤهلة.',
  community: 'مجموعة السفراء الرسمية — تحدّث مع زملائك وتابع إعلانات إترا.',
  contact: 'محادثة خاصة بينك وبين فريق إترا.',
  settings: 'الحساب البنكي الذي تُحوَّل إليه عمولاتك.',
}

const SECTIONS: Array<{ key: AmbassadorSection; label: string }> = [
  { key: 'overview', label: 'نظرة عامة' },
  { key: 'links', label: 'روابطي' },
  { key: 'earnings', label: 'العمولات والصرف' },
  { key: 'discount', label: 'خصمي الحصري' },
  { key: 'community', label: 'مجتمع السفراء' },
  { key: 'contact', label: 'تواصل مع الإدارة' },
  { key: 'settings', label: 'بيانات الصرف' },
]

export function AmbassadorCenter({
  section,
  tabs = false,
}: {
  section?: AmbassadorSection
  /** لوحة الطالب والمرشد: كل الأقسام في صفحة واحدة بتبويبات. */
  tabs?: boolean
}) {
  const me = useBackendResource<Me>({
    path: '/ambassadors/me',
    initial: NO_ME,
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل حالتك في برنامج السفراء',
  })
  const user = useBackendUser()
  // `?section=` يفتح قسماً بعينه (رابط بريد رد الإدارة مثلاً).
  const [params, setParams] = useSearchParams()
  const requested = params.get('section')
  const setActive = (next: AmbassadorSection) => {
    setParams((previous) => {
      const params = new URLSearchParams(previous)
      if (next === 'overview') params.delete('section')
      else params.set('section', next)
      return params
    })
  }
  const current = tabs && isSection(requested) ? requested : section ?? 'overview'
  const name = firstName(user?.fullName)
  const title = tabs
    ? 'سفير إترا'
    : current === 'overview'
      ? name
        ? `مرحباً، ${name}`
        : 'مرحباً بك'
      : SECTIONS.find((s) => s.key === current)?.label

  return (
    <section className="amb-center">
      <header className="amb-center__head">
        <div>
          <p className="amb-center__eyebrow">
            <Megaphone size={14} aria-hidden /> برنامج سفراء إترا
          </p>
          <h1>{title}</h1>
          <p>
            {tabs
              ? 'شارك رابطك، وكل عملية شراء مؤهَّلة تقرّبك من شريحة عمولة أعلى.'
              : SECTION_COPY[current]}
          </p>
        </div>
      </header>
      <DashboardResourceState state={me} emptyTitle="" onRetry={me.retry}>
        {(status) =>
          status.isAmbassador ? (
            <>
              {tabs ? <SectionTabs current={current} onSelect={setActive} /> : null}
              {PERK_SECTIONS.includes(current) ? (
                <div className="amb-body" key={current}>
                  {current === 'discount' ? <PersonalDiscountSection /> : null}
                  {current === 'community' ? <AmbassadorCommunity /> : null}
                  {current === 'contact' ? <AmbassadorContact /> : null}
                </div>
              ) : (
                <AmbassadorBody section={current} onNavigate={tabs ? setActive : undefined} />
              )}
            </>
          ) : (
            <JoinPanel me={status} section={current} onApplied={me.retry} />
          )
        }
      </DashboardResourceState>
    </section>
  )
}

/** تبويبات الأقسام (لوحة الطالب والمرشد) بعدّادات الرسائل غير المقروءة. */
function SectionTabs({
  current,
  onSelect,
}: {
  current: AmbassadorSection
  onSelect: (section: AmbassadorSection) => void
}) {
  const overview = useChatOverview()
  const unread: Partial<Record<AmbassadorSection, number>> = {
    community: overview.data.group?.unread ?? 0,
    contact: overview.data.direct?.unread ?? 0,
  }
  return (
    <nav className="amb-tabs amb-tabs--scroll" aria-label="أقسام السفير">
      {SECTIONS.map((s) => (
        <button
          key={s.key}
          type="button"
          aria-pressed={current === s.key}
          className={current === s.key ? 'is-active' : undefined}
          onClick={() => onSelect(s.key)}
        >
          {s.label}
          {unread[s.key] && current !== s.key ? (
            <span className="amb-unread" aria-label={`${unread[s.key]} غير مقروءة`}>
              {badgeCount(unread[s.key]!)}
            </span>
          ) : null}
        </button>
      ))}
    </nav>
  )
}

const BLANK_DASHBOARD: AmbassadorDashboard = {
  code: '',
  isActive: true,
  tiers: [],
  minPayout: 0,
  refundWindowDays: 0,
  currentPeriod: { period: '', qualifiedSales: 0, tierAmount: 0, nextTier: null, settlesAt: '' },
  pendingPeriod: null,
  totals: { activeSales: 0, voidedSales: 0, legacyReferrals: 0 },
  balance: { earned: 0, paid: 0, inFlight: 0, available: 0 },
  bank: { accountName: null, bankName: null, iban: null, complete: false },
}

function AmbassadorBody({
  section,
  onNavigate,
  readOnly,
}: {
  section: AmbassadorSection
  onNavigate?: (section: AmbassadorSection) => void
  readOnly?: boolean
}) {
  const dashboard = useBackendResource<AmbassadorDashboard>({
    path: '/ambassadors/dashboard',
    initial: BLANK_DASHBOARD,
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل لوحة السفير',
  })
  /*
   * التحديث بعد حفظ أو طلب صرف لا يُخفي الشاشة: آخر بيانات وصلت تبقى معروضة
   * أثناء التحميل، فلا يختفي تأكيد «حُفظت» قبل أن يُقرأ.
   */
  const [lastLoaded, setLastLoaded] = useState<AmbassadorDashboard | null>(null)
  useEffect(() => {
    if (dashboard.status === 'success') setLastLoaded(dashboard.data)
  }, [dashboard.status, dashboard.data])
  const shown =
    dashboard.status === 'loading' && lastLoaded
      ? { ...dashboard, status: 'success' as const, data: lastLoaded, error: null, errorStatus: null }
      : dashboard
  return (
    <DashboardResourceState state={shown} emptyTitle="" onRetry={dashboard.retry}>
      {(data) => (
        <div className="amb-body" key={section}>
          {section === 'overview' ? (
            <Overview data={data} onChanged={dashboard.retry} onNavigate={onNavigate} />
          ) : null}
          {section === 'links' ? <Links code={data.code} /> : null}
          {section === 'earnings' ? <Earnings data={data} onChanged={dashboard.retry} readOnly={readOnly} /> : null}
          {section === 'settings' ? <Settings data={data} onSaved={dashboard.retry} /> : null}
        </div>
      )}
    </DashboardResourceState>
  )
}

type AmbassadorNotification = { id: string; title: string; createdAt: string; isRead: boolean }

function LatestNotifications() {
  const role = useBackendUser()?.role
  const destination = `/${role === 'AMBASSADOR' ? 'ambassador' : role === 'MENTOR' ? 'mentor' : 'student'}/notifications`
  const notifications = useBackendResource<AmbassadorNotification[]>({
    path: '/notifications?pageSize=3',
    initial: [],
    isEmpty: (items) => items.length === 0,
    select: pageItems<AmbassadorNotification>,
    errorMessage: 'تعذّر تحميل آخر التنبيهات',
  })
  return (
    <section className="amb-panel" aria-label="آخر التنبيهات">
      <div className="amb-panel__head">
        <h2><Bell size={17} aria-hidden /> آخر التنبيهات</h2>
        <Link to={destination} className="amb-link-btn">كل الإشعارات</Link>
      </div>
      <DashboardResourceState state={notifications} emptyTitle="لا توجد تنبيهات حديثة" onRetry={notifications.retry}>
        {(items) => (
          <ul className="amb-notification-preview">
            {items.map((item) => (
              <li key={item.id}>
                <strong>{item.title}</strong>
                <time dateTime={item.createdAt}>{riyadhDate(item.createdAt)}</time>
                {!item.isRead ? <Badge tone="warning">جديد</Badge> : null}
              </li>
            ))}
          </ul>
        )}
      </DashboardResourceState>
    </section>
  )
}

// ───────────────────────────── نظرة عامة ─────────────────────────────

function Overview({
  data,
  onChanged,
  onNavigate,
}: {
  data: AmbassadorDashboard
  onChanged: () => void
  onNavigate?: (section: AmbassadorSection) => void
}) {
  const link = referralLink(window.location.origin, data.code)
  const month = data.currentPeriod
  const progress = tierProgress(month.qualifiedSales, data.tiers)
  const daysLeft = daysLeftInPeriod(month.period)
  const steps = onboardingSteps(data)
  const sales = useBackendResource<Sale[]>({
    path: '/ambassadors/sales',
    initial: [],
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل العمليات',
  })
  const navigate = useNavigate()
  const go = (target: AmbassadorSection) =>
    onNavigate ? onNavigate(target) : navigate(`/ambassador/${target}`)
  const discount = usePersonalDiscount()
  const chats = useChatOverview()
  return (
    <>
      {!data.isActive ? (
        <p className="amb-alert" role="alert">
          حساب السفير موقوف مؤقتاً: المشتريات الجديدة عبر رابطك لا تُحتسب حتى يُعاد تفعيله.
        </p>
      ) : null}
      {chats.status === 'success' ? <ChatShortcuts overview={chats.data} onOpen={go} /> : null}
      <div className="amb-hero">
        <div className="amb-hero__share">
          <span className="amb-hero__label">
            <Link2 size={16} aria-hidden /> رابطك الخاص
          </span>
          {data.isActive ? <Badge tone="success">عضوية نشطة</Badge> : null}
          <CopyField value={link} label="نسخ الرابط" />
          <div className="amb-hero__targets">
            {shareTargets(link).map((target) => (
              <a key={target.key} href={target.href} target="_blank" rel="noopener noreferrer">
                <Share2 size={14} aria-hidden /> {target.label}
              </a>
            ))}
          </div>
          <p className="amb-hero__code">
            رمزك: <strong dir="ltr">{data.code}</strong> — يعمل الرابط ٣٠ يوماً من آخر زيارة.
          </p>
        </div>
        <div className="amb-hero__month">
          <span className="amb-hero__label">
            <TrendingUp size={16} aria-hidden /> {periodLabel(month.period)}
          </span>
          <strong className="amb-hero__count">{formatArNumber(month.qualifiedSales)}</strong>
          <span>عملية مؤهَّلة هذا الشهر</span>
          <div
            className="amb-meter"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
            aria-label="التقدّم نحو الشريحة التالية"
          >
            <span style={{ width: `${progress}%` }} />
          </div>
          <p>
            {month.nextTier ? (
              <>
                باقي <b>{salesCount(month.nextTier.remaining)}</b> لتصل إلى عمولة{' '}
                <b>
                  <SaudiRiyalAmount amount={month.nextTier.amount} />
                </b>
              </>
            ) : (
              'بلغت أعلى شريحة هذا الشهر 🎉'
            )}
          </p>
          <span className="amb-hero__days">
            <CalendarClock size={14} aria-hidden />
            {daysLeft > 1
              ? `باقي ${formatArNumber(daysLeft)} يوماً على نهاية الشهر`
              : 'اليوم الأخير في الشهر'}
          </span>
        </div>
      </div>

      {steps.some((step) => !step.done) ? (
        <section className="amb-panel amb-onboarding" aria-label="خطوات البداية">
          <div className="amb-panel__head">
            <h2>ابدأ رحلتك كسفير</h2>
            <span className="amb-chip">
              {formatArNumber(steps.filter((s) => s.done).length)} من {formatArNumber(steps.length)}
            </span>
          </div>
          <ol>
            {steps.map((step) => (
              <li key={step.key} className={step.done ? 'is-done' : undefined}>
                {step.done ? (
                  <CircleCheck size={20} aria-hidden />
                ) : (
                  <Circle size={20} aria-hidden />
                )}
                <span>{step.label}</span>
                {step.key === 'bank' && !step.done ? (
                  onNavigate ? (
                    <button type="button" className="amb-link-btn" onClick={() => onNavigate('settings')}>
                      أضفه الآن
                    </button>
                  ) : (
                    <Link to="/ambassador/profile" className="amb-link-btn">
                      أضفه الآن
                    </Link>
                  )
                ) : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <TierLadder tiers={data.tiers} sales={month.qualifiedSales} />

      {discount.status === 'success' && discount.data.code ? (
        <GiftCard discount={discount.data} compact onOpen={() => go('discount')} />
      ) : null}

      <LatestNotifications />

      <div className="amb-split">
        <section className="amb-panel" aria-label="أداؤك آخر ستة أشهر">
          <div className="amb-panel__head">
            <h2>أداؤك آخر ٦ أشهر</h2>
            <span className="amb-muted">العمليات المحتسبة شهرياً</span>
          </div>
          <PerformanceChart
            data={monthlySeries(sales.data, month.period, month.qualifiedSales)}
            tiers={data.tiers}
          />
        </section>
        <section className="amb-panel" aria-label="أحدث العمليات">
          <div className="amb-panel__head">
            <h2>أحدث العمليات</h2>
            {onNavigate ? (
              <button type="button" className="amb-link-btn" onClick={() => onNavigate('earnings')}>
                عرض الكل
              </button>
            ) : (
              <Link to="/ambassador/earnings" className="amb-link-btn">
                عرض الكل
              </Link>
            )}
          </div>
          {sales.data.length ? (
            <ul className="amb-feed">
              {sales.data.slice(0, 5).map((sale) => (
                <li key={sale.id}>
                  <span className={`amb-feed__dot ${sale.status === 'ACTIVE' ? 'is-ok' : ''}`.trim()} aria-hidden />
                  <div>
                    <strong>{sale.courseTitle ?? 'عملية شراء'}</strong>
                    <small>
                      {sale.buyer} · {riyadhDate(sale.paidAt)}
                    </small>
                  </div>
                  <Badge tone={SALE_STATUS[sale.status]?.tone ?? 'gray'}>
                    {SALE_STATUS[sale.status]?.text ?? sale.status}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="amb-muted">
              لا عمليات بعد. انسخ رابطك أعلاه وشاركه — أول عملية تظهر هنا فوراً.
            </p>
          )}
        </section>
      </div>

      <div className="amb-stats">
        <Stat
          icon={<Sparkles size={18} aria-hidden />}
          label="عمولة هذا الشهر حتى الآن"
          value={<SaudiRiyalAmount amount={month.tierAmount} />}
          hint={`تُعتمد بعد ${formatArNumber(data.refundWindowDays)} أيام من نهاية الشهر`}
        />
        <Stat
          icon={<Wallet size={18} aria-hidden />}
          label="الرصيد القابل للصرف"
          value={<SaudiRiyalAmount amount={data.balance.available} />}
          hint={`الحدّ الأدنى للصرف ${formatArNumber(data.minPayout)} ر.س`}
        />
        <Stat
          icon={<BadgeCheck size={18} aria-hidden />}
          label="إجمالي ما حُوّل لك"
          value={<SaudiRiyalAmount amount={data.balance.paid} />}
        />
        <Stat
          icon={<TrendingUp size={18} aria-hidden />}
          label="كل العمليات المحتسبة"
          value={formatArNumber(data.totals.activeSales)}
        />
      </div>

      {data.pendingPeriod ? (
        <div className="amb-note">
          <CalendarClock size={18} aria-hidden />
          <p>
            شهر <b>{periodLabel(data.pendingPeriod.period)}</b> قيد الاحتساب (
            {salesCount(data.pendingPeriod.qualifiedSales)}) — يُضاف إلى رصيدك في{' '}
            {riyadhDate(data.pendingPeriod.settlesAt)} بعد انقضاء مهلة الاسترداد.
          </p>
        </div>
      ) : null}

      <PayoutCard data={data} onChanged={onChanged} onNavigate={onNavigate} />
      <ProgramRules tiers={data.tiers} minPayout={data.minPayout} refundDays={data.refundWindowDays} />
    </>
  )
}

function PerformanceChart({
  data,
  tiers,
}: {
  data: Array<{ label: string; sales: number }>
  tiers: AmbassadorTier[]
}) {
  const top = Math.max(...data.map((d) => d.sales), 0)
  // خطوط الشرائح التي يقترب منها الأداء فقط — لا تُسطّح الأعمدة بخط ٣٠ بعيد.
  const lines = tiers.filter((tier) => tier.minSales <= Math.max(top + 5, tiers[0]?.minSales ?? 0))
  return (
    <div className="amb-chart" role="img" aria-label={`العمليات شهرياً: ${data.map((d) => `${d.label} ${d.sales}`).join('، ')}`}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(82,52,183,0.1)" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} reversed />
          <YAxis allowDecimals={false} tickFormatter={(v: number) => formatArNumber(v)} tick={{ fontSize: 12 }} axisLine={false} tickLine={false} orientation="right" width={28} />
          <Tooltip
            cursor={{ fill: 'rgba(82,52,183,0.06)' }}
            formatter={(value) => [`${formatArNumber(Number(value))} عملية`, 'المحتسبة']}
          />
          {lines.map((tier) => (
            <ReferenceLine
              key={tier.minSales}
              y={tier.minSales}
              stroke="#9e59cd"
              strokeDasharray="4 4"
              label={{ value: `${formatArNumber(tier.amount)} ر.س`, position: 'insideTopLeft', fontSize: 11, fill: '#6b3fc4' }}
            />
          ))}
          <Bar dataKey="sales" fill="#5234b7" radius={[8, 8, 0, 0]} maxBarSize={42} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

function Stat({
  icon,
  label,
  value,
  hint,
}: {
  icon: React.ReactNode
  label: string
  value: React.ReactNode
  hint?: string
}) {
  return (
    <article className="amb-stat">
      <span className="amb-stat__icon">{icon}</span>
      <p>{label}</p>
      <strong>{value}</strong>
      {hint ? <small>{hint}</small> : null}
    </article>
  )
}

export function TierLadder({ tiers, sales }: { tiers: AmbassadorTier[]; sales?: number }) {
  const sorted = [...tiers].sort((a, b) => a.minSales - b.minSales)
  return (
    <ol className="amb-ladder" aria-label="شرائح العمولة الشهرية">
      {sorted.map((tier, index) => {
        const next = sorted[index + 1]
        const reached = sales !== undefined && sales >= tier.minSales
        const isCurrent = reached && (!next || sales! < next.minSales)
        return (
          <li
            key={tier.minSales}
            className={`${reached ? 'is-reached' : ''} ${isCurrent ? 'is-current' : ''}`.trim() || undefined}
          >
            <span className="amb-ladder__range">
              {next
                ? `${formatArNumber(tier.minSales)}–${formatArNumber(next.minSales - 1)} عملية`
                : `${formatArNumber(tier.minSales)} عملية فأكثر`}
            </span>
            <strong>
              <SaudiRiyalAmount amount={tier.amount} />
            </strong>
            <small>{isCurrent ? 'شريحتك الآن' : reached ? 'تجاوزتها' : 'للشهر كاملاً'}</small>
          </li>
        )
      })}
    </ol>
  )
}

export function ProgramRules({
  tiers,
  minPayout,
  refundDays,
}: {
  tiers: AmbassadorTier[]
  minPayout: number
  refundDays: number
}) {
  const first = [...tiers].sort((a, b) => a.minSales - b.minSales)[0]
  return (
    <details className="amb-rules">
      <summary>
        <ShieldCheck size={18} aria-hidden /> كيف تُحسب العمولة؟
      </summary>
      <ul>
        <li>
          العمولة <b>شهرية بالشرائح</b>: عدد عمليات الشراء المؤهَّلة خلال الشهر يحدّد مبلغاً واحداً
          للشهر كله{first ? ` — تبدأ من ${formatArNumber(first.minSales)} عمليات` : ''}.
        </li>
        <li>تُحتسب العمليات المدفوعة والمحصّلة فعلاً بعد الخصومات، وعلى المعسكرات المؤهَّلة للبرنامج.</li>
        <li>لا تدخل العمليات الملغاة أو المستردّة، ولا شراؤك لنفسك عبر رابطك.</li>
        <li>
          تُعتمد عمولة الشهر بعد انقضاء مهلة الاسترداد ({formatArNumber(refundDays)} أيام من نهايته)
          وتُضاف إلى رصيدك تلقائياً.
        </li>
        <li>
          يُنسب الشراء لآخر رابط سفير فتحه المشتري خلال ٣٠ يوماً، ولا يدفع المشتري أي مبلغ إضافي.
        </li>
        <li>تطلب صرف رصيدك متى بلغ {formatArNumber(minPayout)} ر.س، ويُحوَّل إلى حسابك البنكي.</li>
        <li>تُحفظ شرائح الشهر عند اعتماده؛ تعديلها لاحقاً لا يعيد تسعيره، والاسترداد يصحح عدد عملياته.</li>
      </ul>
    </details>
  )
}

// ─────────────────────────────── الصرف ───────────────────────────────

function PayoutCard({
  data,
  onChanged,
  onNavigate,
}: {
  data: AmbassadorDashboard
  onChanged: () => void
  onNavigate?: (section: AmbassadorSection) => void
}) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const blocker = payoutBlocker(data)

  async function request() {
    setBusy(true)
    setMessage(null)
    try {
      await backendPost('/ambassadors/payouts', {})
      setMessage({ ok: true, text: 'استلمنا طلبك — سيصلك إشعار عند التحويل.' })
      onChanged()
    } catch (error) {
      setMessage({ ok: false, text: backendErrorMessage(error, 'تعذّر إرسال طلب الصرف') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="amb-payout">
      <div>
        <span className="amb-hero__label">
          <Landmark size={16} aria-hidden /> صرف الرصيد
        </span>
        <strong>
          <SaudiRiyalAmount amount={data.balance.available} />
        </strong>
        <p>
          {data.balance.inFlight > 0 ? (
            <>
              قيد التحويل الآن: <SaudiRiyalAmount amount={data.balance.inFlight} />
            </>
          ) : data.bank.complete ? (
            <>إلى {data.bank.bankName} — <span dir="ltr">{data.bank.iban}</span></>
          ) : (
            'لم تُضف بيانات الحساب البنكي بعد.'
          )}
        </p>
      </div>
      <div className="amb-payout__actions">
        <Button variant="primary" disabled={busy || Boolean(blocker)} onClick={() => void request()}>
          {busy ? 'جارٍ الإرسال…' : 'اطلب صرف رصيدي'}
        </Button>
        {!data.bank.complete ? (
          onNavigate ? (
            <Button variant="secondary" onClick={() => onNavigate('settings')}>
              أضف حسابك البنكي
            </Button>
          ) : (
            <Button variant="secondary" to="/ambassador/profile">
              أضف حسابك البنكي
            </Button>
          )
        ) : null}
        {blocker && !message ? <small>{blocker}</small> : null}
        {message ? (
          <small role="status" className={message.ok ? 'is-ok' : 'is-error'}>
            {message.text}
          </small>
        ) : null}
      </div>
    </div>
  )
}

// ─────────────────────────────── الروابط ───────────────────────────────

function Links({ code }: { code: string }) {
  const bootcamps = useBackendResource<Bootcamp[]>({
    path: '/courses/bootcamps',
    initial: [],
    auth: false,
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل المعسكرات',
  })
  const origin = window.location.origin
  return (
    <>
      <div className="amb-panel">
        <h2>الرابط العام</h2>
        <p>يفتح الصفحة الرئيسية لإترا — مناسب لملفك الشخصي ورسائلك العامة.</p>
        <CopyField value={referralLink(origin, code)} label="نسخ الرابط العام" />
      </div>
      <div className="amb-panel">
        <h2>روابط المعسكرات</h2>
        <p>رابط مباشر لصفحة المعسكر يرفع فرصة الشراء — شارك ما يناسب جمهورك.</p>
        <DashboardResourceState state={bootcamps} emptyTitle="لا معسكرات منشورة الآن" onRetry={bootcamps.retry}>
          {(rows) =>
            rows.length ? (
              <ul className="amb-links">
                {rows.map(({ course }) => {
                  const url = referralLink(origin, code, `/bootcamps/${encodeURIComponent(course.slug)}`)
                  const whatsapp = shareTargets(url).find((t) => t.key === 'whatsapp')!
                  return (
                    <li key={course.id} className="amb-course">
                      <div className="amb-course__media" aria-hidden>
                        {course.thumbnailUrl ? <img src={course.thumbnailUrl} alt="" loading="lazy" /> : <Link2 size={22} />}
                      </div>
                      <div className="amb-course__body">
                        <strong>{course.title}</strong>
                        <CopyField value={url} label={`نسخ رابط ${course.title}`} compact />
                      </div>
                      <a
                        className="amb-course__share"
                        href={whatsapp.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`مشاركة ${course.title} عبر واتساب`}
                      >
                        <Share2 size={16} aria-hidden /> واتساب
                      </a>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="amb-muted">لا معسكرات منشورة الآن.</p>
            )
          }
        </DashboardResourceState>
      </div>
      <div className="amb-panel">
        <h2>رسائل جاهزة للنسخ</h2>
        <p>اختر ما يناسب أسلوبك، وعدّل عليه بكلماتك — الرابط العام مضاف فيها.</p>
        <div className="amb-messages">
          {shareMessages(referralLink(origin, code)).map((message) => (
            <article key={message.key}>
              <span className="amb-messages__title">
                <MessageSquareText size={16} aria-hidden /> {message.title}
              </span>
              <p>{message.text}</p>
              <CopyButton text={message.text} label={`نسخ رسالة: ${message.title}`} />
            </article>
          ))}
        </div>
      </div>
      <div className="amb-panel amb-tips">
        <h2>أفكار للمشاركة</h2>
        <ul>
          <li>اكتب تجربتك أو ما تعلّمته — القصة الصادقة تقنع أكثر من الإعلان.</li>
          <li>ضع الرابط العام في نبذة حساباتك، ورابط المعسكر في منشورات موضوعه.</li>
          <li>شارك قبل إقفال التسجيل في المعسكرات المباشرة — المقاعد محدودة.</li>
          <li>لا تعِد بخصم أو مزايا غير معلنة في صفحة المعسكر.</li>
        </ul>
      </div>
    </>
  )
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="amb-copy-btn"
      aria-label={label}
      onClick={async () => {
        if (await copyText(text)) {
          setCopied(true)
          window.setTimeout(() => setCopied(false), 2000)
        }
      }}
    >
      {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
      {copied ? 'نُسخت' : 'نسخ الرسالة'}
    </button>
  )
}

function CopyField({ value, label, compact }: { value: string; label: string; compact?: boolean }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className={`amb-copy ${compact ? 'amb-copy--compact' : ''}`.trim()}>
      <input readOnly value={value} dir="ltr" aria-label={label} onFocus={(e) => e.currentTarget.select()} />
      <button
        type="button"
        aria-label={label}
        onClick={async () => {
          if (await copyText(value)) {
            setCopied(true)
            window.setTimeout(() => setCopied(false), 2000)
          }
        }}
      >
        {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
        <span>{copied ? 'نُسخ' : 'نسخ'}</span>
      </button>
    </div>
  )
}

// ───────────────────────────── العمولات ─────────────────────────────

function Earnings({ data, onChanged, readOnly = false }: { data: AmbassadorDashboard; onChanged: () => void; readOnly?: boolean }) {
  const sales = useBackendResource<Sale[]>({
    path: '/ambassadors/sales',
    initial: [],
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل العمليات',
  })
  const earnings = useBackendResource<Earning[]>({
    path: '/ambassadors/monthly-earnings',
    initial: [],
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل العمولات الشهرية',
  })
  const payouts = useBackendResource<Payout[]>({
    path: '/ambassadors/earnings',
    initial: [],
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل سجل الصرف',
  })
  const [period, setPeriod] = useState('all')
  const [shown, setShown] = useState(10)
  return (
    <>
      <div className="amb-summary" aria-label="ملخص الرصيد">
        <div>
          <span>المستحق منذ انضمامك</span>
          <strong><SaudiRiyalAmount amount={data.balance.earned} /></strong>
        </div>
        <div>
          <span>حُوّل لك</span>
          <strong><SaudiRiyalAmount amount={data.balance.paid} /></strong>
        </div>
        <div>
          <span>قيد التحويل</span>
          <strong><SaudiRiyalAmount amount={data.balance.inFlight} /></strong>
        </div>
        <div className="is-primary">
          <span>{readOnly ? 'الرصيد المتبقي' : 'متاح للصرف'}</span>
          <strong><SaudiRiyalAmount amount={data.balance.available} /></strong>
        </div>
      </div>
      {!readOnly ? <PayoutCard data={data} onChanged={() => { onChanged(); payouts.retry() }} /> : null}
      <div className="amb-panel">
        <h2>العمولات الشهرية</h2>
        <DashboardResourceState state={earnings} emptyTitle="" onRetry={earnings.retry}>
          {(rows) =>
            rows.length ? (
              <Table
                rowKey={(r) => r.id}
                rows={rows}
                columns={[
                  { key: 'period', header: 'الشهر', render: (r) => periodLabel(r.period) },
                  { key: 'sales', header: 'العمليات', render: (r) => formatArNumber(r.qualifiedSales) },
                  { key: 'amount', header: 'العمولة', render: (r) => <SaudiRiyalAmount amount={Number(r.amount)} /> },
                ]}
              />
            ) : (
              <p className="amb-muted">
                تظهر هنا عمولة كل شهر بعد اعتمادها. الشهر الجاري يظهر تقدّمه في «نظرة عامة».
              </p>
            )
          }
        </DashboardResourceState>
      </div>
      <div className="amb-panel">
        <div className="amb-panel__head">
          <h2>العمليات عبر رابطك</h2>
          {sales.data.length ? (
            <select
              className="etra-input amb-select"
              aria-label="تصفية العمليات بالشهر"
              value={period}
              onChange={(e) => {
                setPeriod(e.target.value)
                setShown(10)
              }}
            >
              <option value="all">كل الأشهر</option>
              {[...new Set(sales.data.map((sale) => sale.period))].map((p) => (
                <option key={p} value={p}>
                  {periodLabel(p)}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        <DashboardResourceState state={sales} emptyTitle="" onRetry={sales.retry}>
          {(rows) => {
            const filtered = period === 'all' ? rows : rows.filter((r) => r.period === period)
            const counted = filtered.filter((r) => r.status === 'ACTIVE').length
            return rows.length ? (
              <>
                <p className="amb-muted" role="status">
                  {period === 'all' ? 'كل العمليات' : periodLabel(period)}: {salesCount(counted)} محتسبة
                  {filtered.length > counted ? ` و${formatArNumber(filtered.length - counted)} مستردّة` : ''}
                </p>
                <Table
                  rowKey={(r) => r.id}
                  rows={filtered.slice(0, shown)}
                  columns={[
                    { key: 'date', header: 'التاريخ', render: (r) => riyadhDate(r.paidAt) },
                    { key: 'course', header: 'المعسكر', render: (r) => r.courseTitle ?? '—' },
                    { key: 'buyer', header: 'المشتري', render: (r) => r.buyer },
                    {
                      key: 'status',
                      header: 'الحالة',
                      render: (r) => (
                        <Badge tone={SALE_STATUS[r.status]?.tone ?? 'gray'}>
                          {SALE_STATUS[r.status]?.text ?? r.status}
                        </Badge>
                      ),
                    },
                  ]}
                />
                {filtered.length > shown ? (
                  <Button variant="secondary" onClick={() => setShown((n) => n + 10)}>
                    عرض المزيد ({formatArNumber(filtered.length - shown)})
                  </Button>
                ) : null}
              </>
            ) : (
              <p className="amb-muted">{readOnly ? 'لا توجد عمليات مسجّلة.' : 'لا عمليات بعد — شارك رابطك لتبدأ.'}</p>
            )
          }}
        </DashboardResourceState>
      </div>
      <div className="amb-panel">
        <h2>سجل الصرف</h2>
        <DashboardResourceState state={payouts} emptyTitle="" onRetry={payouts.retry}>
          {(rows) =>
            rows.length ? (
              <Table
                rowKey={(r) => r.id}
                rows={rows}
                columns={[
                  { key: 'date', header: 'تاريخ الطلب', render: (r) => riyadhDate(r.createdAt) },
                  { key: 'amount', header: 'المبلغ', render: (r) => <SaudiRiyalAmount amount={Number(r.amount)} /> },
                  {
                    key: 'status',
                    header: 'الحالة',
                    render: (r) => (
                      <Badge tone={PAYOUT_STATUS[r.status]?.tone ?? 'warning'}>
                        {PAYOUT_STATUS[r.status]?.text ?? r.status}
                      </Badge>
                    ),
                  },
                  {
                    key: 'ref',
                    header: 'المرجع / الملاحظة',
                    render: (r) => (r.reference ? <span dir="ltr">{r.reference}</span> : r.note ?? '—'),
                  },
                ]}
              />
            ) : (
              <p className="amb-muted">لم تطلب صرفاً بعد.</p>
            )
          }
        </DashboardResourceState>
      </div>
    </>
  )
}

// ───────────────────────────── بيانات الصرف ─────────────────────────────

function Settings({ data, onSaved }: { data: AmbassadorDashboard; onSaved: () => void }) {
  const [accountName, setAccountName] = useState(data.bank.accountName ?? '')
  const [bankName, setBankName] = useState(data.bank.bankName ?? '')
  const [iban, setIban] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const ibanValid = normalizeSaudiIban(iban) !== null

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setMessage(null)
    try {
      await backendPut('/ambassadors/bank-details', { accountName, bankName, iban })
      setMessage({ ok: true, text: 'حُفظت بيانات الحساب البنكي.' })
      setIban('')
      onSaved()
    } catch (error) {
      setMessage({ ok: false, text: backendErrorMessage(error, 'تعذّر حفظ البيانات') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="amb-settings">
      <aside className={`amb-bank ${data.bank.complete ? 'is-set' : ''}`.trim()} aria-label="الحساب الحالي">
        <span className="amb-bank__icon"><Landmark size={22} aria-hidden /></span>
        {data.bank.complete ? (
          <>
            <small>الحساب الحالي لاستلام العمولات</small>
            <strong>{data.bank.bankName}</strong>
            <span>{data.bank.accountName}</span>
            <span dir="ltr" className="amb-bank__iban">{data.bank.iban}</span>
            <Badge tone="success">جاهز للصرف</Badge>
          </>
        ) : (
          <>
            <small>لا حساب بنكي بعد</small>
            <strong>أضف حسابك لتطلب صرف عمولاتك</strong>
            <Badge tone="warning">مطلوب قبل أول صرف</Badge>
          </>
        )}
        <p className="amb-bank__note">
          <Lock size={14} aria-hidden /> يظهر الآيبان مقنّعاً، ولا يراه كاملاً إلا فريق المالية عند التحويل.
        </p>
      </aside>
      <form className="amb-panel amb-form" onSubmit={save}>
        <h2>{data.bank.complete ? 'تغيير الحساب البنكي' : 'إضافة الحساب البنكي'}</h2>
        <p>يجب أن يكون الحساب باسمك وفي بنك سعودي. الطلبات القائمة تُحوَّل إلى الحساب الذي طُلبت عليه.</p>
        <div className="amb-form__grid">
          <InputField
            label="اسم صاحب الحساب كما في البنك"
            value={accountName}
            onChange={(e) => setAccountName(e.target.value)}
            required
            minLength={3}
          />
          <InputField
            label="اسم البنك"
            value={bankName}
            onChange={(e) => setBankName(e.target.value)}
            required
            minLength={2}
          />
        </div>
        <InputField
          label="رقم الآيبان (IBAN)"
          dir="ltr"
          placeholder="SA00 0000 0000 0000 0000 0000"
          value={iban}
          onChange={(e) => setIban(e.target.value)}
          hint="يبدأ بـ SA ويليه ٢٢ رقماً."
          error={iban && !ibanValid ? 'رقم الآيبان غير مكتمل أو غير صحيح' : undefined}
          required
        />
        <div className="amb-form__actions">
          <Button type="submit" disabled={busy || !ibanValid || accountName.trim().length < 3 || bankName.trim().length < 2}>
            {busy ? 'جارٍ الحفظ…' : 'حفظ بيانات الصرف'}
          </Button>
          {message ? (
            <small role="status" className={message.ok ? 'is-ok' : 'is-error'}>
              {message.text}
            </small>
          ) : null}
        </div>
      </form>
      </div>
      <ProgramRules tiers={data.tiers} minPayout={data.minPayout} refundDays={data.refundWindowDays} />
    </>
  )
}

// ───────────────────────────── الانضمام ─────────────────────────────

function JoinPanel({ me, section, onApplied }: { me: Me; section: AmbassadorSection; onApplied: () => void }) {
  const user = useBackendUser()
  const gate = useRegistrationGate(REGISTRATION_GATES.ambassador)
  const [historyOpen, setHistoryOpen] = useState(false)

  if (me.suspended) {
    return (
      <div className="amb-body">
        <div className="amb-panel amb-status">
          <h2>حساب السفير موقوف</h2>
          <p>
            أُوقفت عضويتك في البرنامج مؤقتاً: توقّف احتساب المشتريات الجديدة عبر رابطك، ومجتمع السفراء،
            وخصمك الشخصي. سجلّك المالي محفوظ، ويمكنك مراسلة الإدارة أدناه لمعرفة التفاصيل.
          </p>
          <a className="amb-link-btn" href={mailtoUrl('استفسار عن حساب السفير')}>
            أو راسل الدعم بالبريد
          </a>
        </div>
        <AmbassadorContact suspended />
        {section !== 'earnings' ? (
          <section className="amb-panel" aria-label="السجل المالي للسفير">
            <button className="amb-link-btn" type="button" aria-expanded={historyOpen} onClick={() => setHistoryOpen((open) => !open)}>
              {historyOpen ? 'أخفِ سجل العمولات والصرف' : 'اعرض سجل العمولات والصرف'}
            </button>
          </section>
        ) : null}
        {section === 'earnings' || historyOpen ? <AmbassadorBody section="earnings" readOnly /> : null}
      </div>
    )
  }
  if (me.application?.status === 'PENDING') {
    return (
      <div className="amb-panel amb-status">
        <span className="amb-status__icon"><CalendarClock size={28} aria-hidden /></span>
        <h2>طلبك قيد المراجعة</h2>
        <p>
          استلمنا طلبك في {riyadhDate(me.application.createdAt)}. نراجع الطلبات خلال أيام عمل قليلة،
          وسيصلك إشعار بالنتيجة هنا وعلى بريدك.
        </p>
      </div>
    )
  }

  return (
    <>
      <div className="amb-invite">
        <div>
          <h2>اجعل شغفك التقني مصدر دخل</h2>
          <p>
            انضم لسفراء إترا: رابط خاص بك، ولوحة تتابع فيها كل عملية، وعمولة شهرية تكبر بشرائح كلما
            زادت العمليات عبر رابطك.
          </p>
          <Link to="/ambassador-join" className="amb-invite__more">
            تعرّف على البرنامج وشرائحه
          </Link>
        </div>
      </div>
      {me.application?.status === 'REJECTED' ? (
        <p className="amb-alert" role="status">
          لم يُقبل طلبك السابق{me.application.reviewNote ? `: ${me.application.reviewNote}` : '.'} يمكنك
          التقديم من جديد.
        </p>
      ) : null}
      {!me.programOpen ? (
        <ClosedNotice
          title="أُغلق استقبال طلبات السفراء مؤقتاً"
          note={gate.note || 'نفتح باب الانضمام على دفعات. تابع إعلانات إترا لمعرفة موعد الدفعة القادمة.'}
        />
      ) : (
        <section className="amb-panel" aria-label="طلب الانضمام">
          <h2>طلب الانضمام لبرنامج السفراء</h2>
          <p className="amb-panel__lead">
            أسئلة قصيرة عن جمهورك وخطتك تساعدنا على قبول من يناسب البرنامج — تستغرق قرابة خمس دقائق.
          </p>
          <AmbassadorApplicationForm
            mode="account"
            defaults={{ fullName: user?.fullName, email: user?.email }}
            onSubmitted={onApplied}
          />
        </section>
      )}
    </>
  )
}
