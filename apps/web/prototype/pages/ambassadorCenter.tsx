import { type FormEvent, useEffect, useState } from 'react'
import { mailtoUrl } from '@etra/constants'
import { Link } from 'react-router-dom'
import {
  BadgeCheck,
  CalendarClock,
  Check,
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
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { InputField, TextAreaField } from '../components/InputField/InputField'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { SaudiRiyalAmount } from '../components/SaudiRiyalAmount/SaudiRiyalAmount'
import { Table } from '../components/Table/Table'
import {
  backendErrorMessage,
  backendPost,
  backendPut,
  useBackendUser,
} from '../lib/backendClient'
import type { Bootcamp } from '../lib/bootcamps'
import { copyText } from '../lib/clipboard'
import { formatArNumber } from '../lib/formatAr'
import { referralLink } from '../lib/referral'
import { useBackendResource } from '../lib/useBackendResource'
import {
  PAYOUT_STATUS,
  SALE_STATUS,
  payoutBlocker,
  periodLabel,
  riyadhDate,
  salesCount,
  shareTargets,
  tierProgress,
  type AmbassadorDashboard,
  type AmbassadorTier,
} from './ambassadorModel'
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

export type AmbassadorSection = 'overview' | 'links' | 'earnings' | 'settings'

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

const SECTIONS: Array<{ key: AmbassadorSection; label: string }> = [
  { key: 'overview', label: 'نظرة عامة' },
  { key: 'links', label: 'روابطي' },
  { key: 'earnings', label: 'العمولات والصرف' },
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
  const [active, setActive] = useState<AmbassadorSection>(section ?? 'overview')
  const current = tabs ? active : section ?? 'overview'

  return (
    <section className="amb-center">
      <header className="amb-center__head">
        <div>
          <p className="amb-center__eyebrow">
            <Megaphone size={14} aria-hidden /> برنامج سفراء إترا
          </p>
          <h1>{tabs ? 'سفير إترا' : SECTIONS.find((s) => s.key === current)?.label}</h1>
          <p>شارك رابطك، وكل عملية شراء مؤهَّلة تقرّبك من شريحة عمولة أعلى.</p>
        </div>
      </header>
      <DashboardResourceState state={me} emptyTitle="" onRetry={me.retry}>
        {(status) =>
          status.isAmbassador ? (
            <>
              {tabs ? (
                <nav className="amb-tabs" aria-label="أقسام السفير">
                  {SECTIONS.map((s) => (
                    <button
                      key={s.key}
                      type="button"
                      aria-pressed={current === s.key}
                      className={current === s.key ? 'is-active' : undefined}
                      onClick={() => setActive(s.key)}
                    >
                      {s.label}
                    </button>
                  ))}
                </nav>
              ) : null}
              <AmbassadorBody section={current} onNavigate={tabs ? setActive : undefined} />
            </>
          ) : (
            <JoinPanel me={status} onApplied={me.retry} />
          )
        }
      </DashboardResourceState>
    </section>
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
}: {
  section: AmbassadorSection
  onNavigate?: (section: AmbassadorSection) => void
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
          {section === 'earnings' ? <Earnings data={data} onChanged={dashboard.retry} /> : null}
          {section === 'settings' ? <Settings data={data} onSaved={dashboard.retry} /> : null}
        </div>
      )}
    </DashboardResourceState>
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
  return (
    <>
      {!data.isActive ? (
        <p className="amb-alert" role="alert">
          حساب السفير موقوف مؤقتاً: المشتريات الجديدة عبر رابطك لا تُحتسب حتى يُعاد تفعيله.
        </p>
      ) : null}
      <div className="amb-hero">
        <div className="amb-hero__share">
          <span className="amb-hero__label">
            <Link2 size={16} aria-hidden /> رابطك الخاص
          </span>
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
        </div>
      </div>

      <TierLadder tiers={data.tiers} sales={month.qualifiedSales} />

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
                {rows.map(({ course }) => (
                  <li key={course.id}>
                    <strong>{course.title}</strong>
                    <CopyField
                      value={referralLink(origin, code, `/bootcamps/${encodeURIComponent(course.slug)}`)}
                      label={`نسخ رابط ${course.title}`}
                      compact
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="amb-muted">لا معسكرات منشورة الآن.</p>
            )
          }
        </DashboardResourceState>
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

function Earnings({ data, onChanged }: { data: AmbassadorDashboard; onChanged: () => void }) {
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
  return (
    <>
      <PayoutCard data={data} onChanged={() => { onChanged(); payouts.retry() }} />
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
        <h2>العمليات عبر رابطك</h2>
        <DashboardResourceState state={sales} emptyTitle="" onRetry={sales.retry}>
          {(rows) =>
            rows.length ? (
              <Table
                rowKey={(r) => r.id}
                rows={rows}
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
            ) : (
              <p className="amb-muted">لا عمليات بعد — شارك رابطك لتبدأ.</p>
            )
          }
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
  const ibanValid = /^SA\d{22}$/.test(iban.replace(/\s+/g, '').toUpperCase())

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
      <form className="amb-panel amb-form" onSubmit={save}>
        <h2>الحساب البنكي لاستلام العمولات</h2>
        <p>
          {data.bank.complete ? (
            <>الحساب الحالي: {data.bank.bankName} — <span dir="ltr">{data.bank.iban}</span>. أدخل البيانات من جديد لتغييره.</>
          ) : (
            'يجب أن يكون الحساب باسمك وفي بنك سعودي.'
          )}
        </p>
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
      <ProgramRules tiers={data.tiers} minPayout={data.minPayout} refundDays={data.refundWindowDays} />
    </>
  )
}

// ───────────────────────────── الانضمام ─────────────────────────────

function JoinPanel({ me, onApplied }: { me: Me; onApplied: () => void }) {
  const user = useBackendUser()
  const [form, setForm] = useState({
    fullName: user?.fullName ?? '',
    phone: '',
    city: '',
    channels: '',
    audienceSize: '',
    motivation: '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((current) => ({ ...current, [key]: e.target.value }))

  if (me.suspended) {
    return (
      <div className="amb-panel amb-status">
        <h2>حساب السفير موقوف</h2>
        <p>أُوقف حسابك في البرنامج مؤقتاً. تواصل مع الدعم لمعرفة التفاصيل.</p>
        <a className="etra-btn etra-btn--secondary etra-btn--md" href={mailtoUrl('استفسار عن حساب السفير')}>
          تواصل مع الدعم
        </a>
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
          وسيصلك إشعار بالنتيجة هنا.
        </p>
      </div>
    )
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await backendPost('/ambassadors/applications', form)
      onApplied()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر إرسال الطلب'))
    } finally {
      setBusy(false)
    }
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
        <div className="amb-panel amb-status">
          <h2>استقبال الطلبات متوقف مؤقتاً</h2>
          <p>نفتح باب الانضمام على دفعات. تابع إعلانات إترا لمعرفة موعد الدفعة القادمة.</p>
        </div>
      ) : (
        <form className="amb-panel amb-form" onSubmit={submit}>
          <h2>طلب الانضمام</h2>
          <div className="amb-form__grid">
            <InputField label="الاسم الكامل" value={form.fullName} onChange={set('fullName')} required minLength={3} />
            <InputField label="رقم الجوال (اختياري)" dir="ltr" placeholder="05XXXXXXXX" value={form.phone} onChange={set('phone')} />
            <InputField label="المدينة (اختياري)" value={form.city} onChange={set('city')} />
            <InputField
              label="حجم جمهورك تقريباً (اختياري)"
              placeholder="مثلاً: ٢٠٠٠ متابع"
              value={form.audienceSize}
              onChange={set('audienceSize')}
            />
          </div>
          <TextAreaField
            label="أين ستشارك رابطك؟"
            hint="حساباتك أو مجتمعاتك أو قناتك — مع الروابط إن وُجدت."
            value={form.channels}
            onChange={set('channels')}
            required
            minLength={5}
            rows={3}
          />
          <TextAreaField
            label="لماذا تريد أن تكون سفيراً لإترا؟"
            hint="سطران أو ثلاثة تكفي (٢٠ حرفاً على الأقل)."
            value={form.motivation}
            onChange={set('motivation')}
            required
            minLength={20}
            rows={4}
          />
          {error ? <p className="amb-alert" role="alert">{error}</p> : null}
          <div className="amb-form__actions">
            <Button type="submit" disabled={busy}>
              {busy ? 'جارٍ الإرسال…' : 'أرسل طلب الانضمام'}
            </Button>
            <small>بإرسال الطلب توافق على شروط البرنامج المعروضة في صفحته.</small>
          </div>
        </form>
      )}
    </>
  )
}
