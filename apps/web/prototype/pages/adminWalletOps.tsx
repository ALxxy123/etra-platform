import { useRef, useState, type FormEvent } from 'react'
import { Card } from '../components/Card/Card'
import { Button } from '../components/Button/Button'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { backendErrorMessage, backendPost, useBackendUser } from '../lib/backendClient'
import { useBackendResource } from '../lib/useBackendResource'
import type { StudentWalletCapabilities } from '../lib/studentWalletAvailability'
import { WalletMoney, walletDate } from './studentWallet'

type Review = { id: string; kind: string; status: string; requestedById: string; decidedById: string | null; reason: string; decisionNote: string | null; createdAt: string; expiresAt: string }
type Hold = {
  holdId: string; amountMinor: string; createdAt: string
  student: { id: string; fullName: string; email: string } | null
  order: { id: string; status: string; totalMinor: string; walletMinor: string; externalMinor: string; title: string | null } | null
  payment: { id: string; status: string; provider: string; flags: string[] } | null
  heldBecause: string; certainty: string
  finality: { state?: string; reason?: string; checkedAt?: string } | null
  reviews: Review[]
}
type LatePayment = { paymentId: string; status: string; amount: string; student: { fullName: string; email: string }; flaggedAt: string; lateRefund: { state?: string } | null; reviews: Review[] }
type Liabilities = {
  asOf: string; totals: { totalMinor: string; availableMinor: string; reservedMinor: string; pendingMinor: string }
  byCategory: { category: string; availableMinor: string; reservedMinor: string; pendingMinor: string }[]
  walletCount: number; walletsWithBalance: number; rewardRecoveryMinor: string; unresolvedHolds: { count: number; amountMinor: string }
}
type Reconciliation = { asOf: string; ledgerIntact: boolean; checks: { key: string; title: string; count: number; severity: string; sample: string[] }[] }

type Activity = {
  from: string; to: string; cashbackGrantedMinor: string; cashbackWithdrawnMinor: string
  spentMinor: string; refundedToWalletMinor: string; adminCreditsMinor: string; adminDebitsMinor: string; netMinor: string
  adminAdjustments: { source?: 'ADJUSTMENT' | 'GRANT'; kind: string; label: string; direction: string; count: number; amountMinor: string }[]
}

const FINALITY: Record<string, string> = {
  COLLECTED: 'محصَّل لدى البوابة', IN_FLIGHT: 'محاولة دفع جارية', OPEN: 'الرابط ما زال يقبل الدفع',
  QUIET: 'مغلق، داخل نافذة الانتظار', RELEASE_CANDIDATE: 'مرشّح للتحرير بموافقتين', REFUNDED: 'استرداد لدى البوابة', UNKNOWN: 'غير معروف، يبقى قيد المراجعة',
}
const CERTAINTY: Record<string, string> = { HIGH: 'عالٍ', MEDIUM: 'متوسط', LOW: 'منخفض', NONE: 'لا يقين' }
const REVIEW_STATUS: Record<string, string> = {
  PENDING: 'بانتظار موافقة ثانية', APPROVED: 'نُفّذ', REJECTED: 'مرفوض', EXPIRED: 'انتهت صلاحيته', EXECUTING: 'قيد التنفيذ', REVIEW: 'نتيجة غير معروفة، راجع البوابة',
}
const CATEGORY: Record<string, string> = { PROMOTIONAL: 'المكافآت', COMPENSATION: 'التعويضات', REFUND: 'الاسترجاعات' }

function WalletPeriodActivity() {
  const today = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10)
  const [period, setPeriod] = useState<{ from: string; to: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const activity = useBackendResource<Activity | null>({ path: period ? `/student-wallet/admin/reports/activity?from=${encodeURIComponent(period.from)}&to=${encodeURIComponent(period.to)}` : null, initial: null, isEmpty: value => value === null, errorMessage: 'تعذّر تحميل حركة الفترة.' })
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const from = new Date(`${String(form.get('from'))}T00:00:00+03:00`)
    const lastDay = new Date(`${String(form.get('to'))}T00:00:00+03:00`)
    const to = new Date(+lastDay + 86_400_000)
    if (!Number.isFinite(+from) || !Number.isFinite(+to) || from >= to || +to - +from > 366 * 86_400_000) { setError('اختر فترة صالحة لا تتجاوز 366 يومًا.'); return }
    setError(null); setPeriod({ from: from.toISOString(), to: to.toISOString() })
  }
  const fields: { key: keyof Pick<Activity, 'cashbackGrantedMinor' | 'cashbackWithdrawnMinor' | 'spentMinor' | 'refundedToWalletMinor' | 'adminCreditsMinor' | 'adminDebitsMinor' | 'netMinor'>; label: string }[] = [
    { key: 'adminCreditsMinor', label: 'إضافات الإدارة' }, { key: 'adminDebitsMinor', label: 'خصومات الإدارة' },
    { key: 'cashbackGrantedMinor', label: 'كاش باك ممنوح' }, { key: 'cashbackWithdrawnMinor', label: 'كاش باك معكوس وتسويات استرداده' },
    { key: 'spentMinor', label: 'مصروف على مشتريات' }, { key: 'refundedToWalletMinor', label: 'معاد إلى المحفظة' }, { key: 'netMinor', label: 'صافي حركة الرصيد' },
  ]
  return <section className="etra-wallet-period-report" aria-labelledby="wallet-period-title"><h3 id="wallet-period-title">حركة المحفظة خلال فترة</h3><p className="etra-wallet-caption">حدد التواريخ بتوقيت الرياض. يشمل التقرير يوم النهاية كاملًا، وهو مستقل عن الأرصدة الحالية.</p><form className="etra-wallet-filters" onSubmit={apply}><label>من تاريخ<input name="from" type="date" defaultValue={`${today.slice(0, 7)}-01`} required /></label><label>إلى تاريخ<input name="to" type="date" defaultValue={today} required /></label><Button type="submit" variant="secondary">عرض حركة الفترة</Button></form>
    {error && <p className="etra-admin-wallet-error" role="alert">{error}</p>}
    {period && <DashboardResourceState state={activity} onRetry={activity.retry} emptyTitle="لا بيانات حركة للفترة">{data => data && <><dl className="etra-wallet-breakdown">{fields.map(field => <div key={field.key}><dt>{field.label}</dt><dd><WalletMoney value={data[field.key]} /></dd></div>)}</dl>{data.adminAdjustments.length > 0 && <div className="etra-wallet-table-wrap"><table className="etra-admin-wallet-table"><caption>الإضافات والتسويات الإدارية المنفذة</caption><thead><tr><th scope="col">النوع</th><th scope="col">المسار</th><th scope="col">الاتجاه</th><th scope="col">العمليات</th><th scope="col">المبلغ</th></tr></thead><tbody>{data.adminAdjustments.map(row => <tr key={`${row.source ?? 'ADJUSTMENT'}-${row.kind}-${row.direction}`}><td>{row.label}</td><td>{row.source === 'GRANT' ? 'منح جماعي' : 'تسوية فردية'}</td><td>{row.direction === 'CREDIT' ? 'إضافة' : 'خصم'}</td><td>{row.count}</td><td><WalletMoney value={row.amountMinor} /></td></tr>)}</tbody></table></div>}</>}</DashboardResourceState>}
  </section>
}

/** One in-flight action per panel; a double click never sends twice. */
function useAction(onDone: () => void) {
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  async function run(action: () => Promise<unknown>, success: string) {
    if (lock.current) return
    lock.current = true; setBusy(true); setError(null); setMessage(null)
    try { await action(); setMessage(success); onDone() }
    catch (failure) { setError(backendErrorMessage(failure, 'تعذّر إتمام الإجراء. حدّث القائمة للتحقق من الحالة قبل إعادة المحاولة.')); onDone() }
    finally { lock.current = false; setBusy(false) }
  }
  return { busy, error, message, run }
}

function ReviewDecisions({ reviews, capabilities, onAction, busy, refund = false }: {
  reviews: Review[]; capabilities: StudentWalletCapabilities; busy: boolean; refund?: boolean
  onAction: (id: string, decision: 'approve' | 'reject', note: string) => void
}) {
  const user = useBackendUser()
  const [notes, setNotes] = useState<Record<string, string>>({})
  if (!reviews.length) return null
  return <ul className="etra-admin-wallet-requests">{reviews.map(review => {
    const mine = review.requestedById === user?.id
    const resuming = review.status === 'EXECUTING' || review.status === 'REVIEW'
    const canDecide = (review.status === 'PENDING' || resuming) && capabilities.canApproveReview && !mine && (!refund || capabilities.canRefund)
    const note = notes[review.id] ?? ''
    return <li key={review.id}><div>
      <strong>{REVIEW_STATUS[review.status] ?? review.status}</strong><p>{review.reason}</p>
      {review.decisionNote && <p>قرار: {review.decisionNote}</p>}
      <small>{walletDate(review.createdAt, true)}{review.status === 'PENDING' && ` · ينتهي ${walletDate(review.expiresAt, true)}`}</small>
      {review.status === 'PENDING' && mine && <small> · لا يمكنك اعتماد طلب أنشأته بنفسك.</small>}
    </div>
    {canDecide && <div className="etra-admin-wallet-form">
      <label className="etra-admin-wallet-form__wide">ملاحظة القرار<input value={note} minLength={5} maxLength={500} disabled={busy} onChange={event => setNotes({ ...notes, [review.id]: event.target.value })} /></label>
      <Button disabled={busy || note.trim().length < 5} onClick={() => onAction(review.id, 'approve', note.trim())}>{resuming ? 'التحقق واستكمال التوثيق' : refund ? 'اعتماد الاسترداد' : 'اعتماد التحرير'}</Button>
      {!resuming && <Button variant="ghost" disabled={busy || note.trim().length < 5} onClick={() => onAction(review.id, 'reject', note.trim())}>رفض</Button>}
    </div>}
    </li>
  })}</ul>
}

function RequestForm({ label, busy, onSubmit }: { label: string; busy: boolean; onSubmit: (reason: string) => void }) {
  return <form className="etra-admin-wallet-form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim()
    if (reason.length >= 10) onSubmit(reason)
  }}>
    <label className="etra-admin-wallet-form__wide">السبب والدليل<textarea name="reason" minLength={10} maxLength={500} rows={2} required disabled={busy} /></label>
    <Button type="submit" variant="secondary" disabled={busy}>{label}</Button>
  </form>
}

export function WalletReportsPanel() {
  const liabilities = useBackendResource<Liabilities | null>({ path: '/student-wallet/admin/reports/liabilities', initial: null, isEmpty: value => value === null, errorMessage: 'تعذّر تحميل الالتزامات.' })
  const reconciliation = useBackendResource<Reconciliation | null>({ path: '/student-wallet/admin/reports/reconciliation', initial: null, isEmpty: value => value === null, errorMessage: 'تعذّر تحميل تقرير المطابقة.' })
  return <Card className="etra-wallet-history etra-wallet-admin-panel"><h2>تقارير المحفظة</h2>
    <p className="etra-wallet-caption">كل رقم مشتق من دفتر القيود مباشرة. الأرصدة لقطة لحظية؛ لا تمثل حركة فترة.</p>
    <DashboardResourceState state={liabilities} onRetry={liabilities.retry} emptyTitle="لا بيانات">{data => data && <>
      <dl className="etra-wallet-breakdown">
        <div><dt>إجمالي التزامات الطلاب</dt><dd><WalletMoney value={data.totals.totalMinor} /></dd></div>
        <div><dt>متاح</dt><dd><WalletMoney value={data.totals.availableMinor} /></dd></div>
        <div><dt>محجوز لطلبات</dt><dd><WalletMoney value={data.totals.reservedMinor} /></dd></div>
        <div><dt>مكافآت معلّقة</dt><dd><WalletMoney value={data.totals.pendingMinor} /></dd></div>
        <div><dt>مكافآت مصروفة ثم استُرد أصلها</dt><dd><WalletMoney value={data.rewardRecoveryMinor} /></dd></div>
        <div><dt>حجوزات غير محسومة</dt><dd>{data.unresolvedHolds.count} · <WalletMoney value={data.unresolvedHolds.amountMinor} /></dd></div>
      </dl>
      <div className="etra-wallet-table-wrap"><table className="etra-admin-wallet-table"><thead><tr><th>الفئة</th><th>متاح</th><th>محجوز</th><th>معلّق</th></tr></thead>
        <tbody>{data.byCategory.map(row => <tr key={row.category}><td>{CATEGORY[row.category] ?? row.category}</td><td><WalletMoney value={row.availableMinor} /></td><td><WalletMoney value={row.reservedMinor} /></td><td><WalletMoney value={row.pendingMinor} /></td></tr>)}</tbody></table></div>
      <p className="etra-wallet-caption">{data.walletsWithBalance} من {data.walletCount} محفظة برصيد · كما في {walletDate(data.asOf, true)}</p>
    </>}</DashboardResourceState>
    <WalletPeriodActivity />
    <h3>مطابقة الدفتر</h3>
    <DashboardResourceState state={reconciliation} onRetry={reconciliation.retry} emptyTitle="لا بيانات">{data => data && <>
      <p role="status" className={data.ledgerIntact ? 'etra-wallet-caption' : 'etra-admin-wallet-error'}>{data.ledgerIntact ? 'الدفتر متطابق: لا فروق في الأرصدة أو القيود.' : 'يوجد خلل في سلامة الدفتر. راجع البنود أدناه قبل أي حركة.'}</p>
      <ul className="etra-admin-wallet-requests">{data.checks.filter(check => check.count > 0 || check.severity === 'INTEGRITY').map(check => <li key={check.key}><div>
        <strong>{check.title}: {check.count}</strong>
        <small>{check.severity === 'INTEGRITY' ? 'سلامة الدفتر' : 'حالة تنتظر قراراً'}{check.sample.length ? ` · ${check.sample.slice(0, 3).join('، ')}` : ''}</small>
      </div></li>)}</ul>
    </>}</DashboardResourceState>
  </Card>
}

export function WalletHoldsPanel({ capabilities }: { capabilities: StudentWalletCapabilities }) {
  const holds = useBackendResource<{ items: Hold[] }>({ path: '/student-wallet/admin/holds', initial: { items: [] }, isEmpty: value => value.items.length === 0, errorMessage: 'تعذّر تحميل الحجوزات.' })
  const action = useAction(holds.retry)
  const decide = (id: string, decision: 'approve' | 'reject', note: string) =>
    void action.run(() => backendPost(`/student-wallet/admin/reviews/${encodeURIComponent(id)}/${decision}`, { note }), decision === 'approve' ? 'نُفّذ القرار.' : 'رُفض الطلب.')
  return <Card className="etra-wallet-history"><h2>حجوزات الدفع المختلط</h2>
    <p className="etra-wallet-caption">لا يُحرَّر حجز بمرور الوقت ولا بغياب إشعار البوابة. التحرير يتطلب دليلاً حديثاً من البوابة وموافقة موظف ثانٍ.</p>
    {action.error && <p role="alert" className="etra-admin-wallet-error">{action.error}</p>}{action.message && <p role="status">{action.message}</p>}
    <DashboardResourceState state={holds} onRetry={holds.retry} emptyTitle="لا حجوزات عالقة">{data => <ul className="etra-admin-wallet-list etra-admin-wallet-holds">{data.items.map(hold => {
      const open = hold.reviews.some(review => review.status === 'PENDING' || review.status === 'EXECUTING')
      return <li key={hold.holdId}><div className="etra-admin-wallet-hold">
        <p><strong>{hold.student?.fullName ?? 'طالب'}</strong> · <bdi>{hold.student?.email}</bdi></p>
        <p>{hold.order?.title ?? 'طلب'} · المحجوز <WalletMoney value={hold.amountMinor} /> من <WalletMoney value={hold.order?.totalMinor ?? '0'} /> · منذ {walletDate(hold.createdAt, true)}</p>
        <p>سبب الحجز: {hold.heldBecause === 'REFUND_BEFORE_SETTLEMENT' ? 'استرداد وصل قبل تأكيد الدفع' : 'بانتظار حسم الدفع الخارجي'} · الدفعة: {hold.payment?.status ?? '—'}{hold.payment?.flags.length ? ` · ${hold.payment.flags.join('، ')}` : ''}</p>
        <p>حالة البوابة: <strong>{FINALITY[hold.finality?.state ?? ''] ?? 'لم تُفحص بعد'}</strong> · اليقين: {CERTAINTY[hold.certainty] ?? '—'}{hold.finality?.checkedAt ? ` · آخر فحص ${walletDate(hold.finality.checkedAt, true)}` : ''}</p>
        {hold.finality?.reason && <small>{hold.finality.reason}</small>}
        {capabilities.canReadDetails && <Button variant="ghost" disabled={action.busy} onClick={() => void action.run(() => backendPost(`/student-wallet/admin/holds/${encodeURIComponent(hold.holdId)}/refresh`, {}), 'حُدّث دليل البوابة.')}>فحص البوابة الآن</Button>}
        {capabilities.canRequestReview && !open && hold.finality?.state === 'RELEASE_CANDIDATE' &&
          <RequestForm label="طلب تحرير الحجز" busy={action.busy} onSubmit={reason => void action.run(() => backendPost(`/student-wallet/admin/holds/${encodeURIComponent(hold.holdId)}/release-requests`, { reason }), 'أُرسل الطلب لموافقة موظف ثانٍ.')} />}
        <ReviewDecisions reviews={hold.reviews} capabilities={capabilities} busy={action.busy} onAction={decide} />
      </div></li>
    })}</ul>}</DashboardResourceState>
  </Card>
}

export function LatePaymentsPanel({ capabilities }: { capabilities: StudentWalletCapabilities }) {
  const cases = useBackendResource<{ items: LatePayment[] }>({ path: '/student-wallet/admin/late-payments', initial: { items: [] }, isEmpty: value => value.items.length === 0, errorMessage: 'تعذّر تحميل حالات الدفع المتأخر.' })
  const action = useAction(cases.retry)
  const decide = (id: string, decision: 'approve' | 'reject', note: string) =>
    void action.run(() => backendPost(`/student-wallet/admin/reviews/${encodeURIComponent(id)}/${decision}`, { note }), decision === 'approve' ? 'نُفّذ القرار.' : 'رُفض الطلب.')
  return <Card className="etra-wallet-history"><h2>دفعات خارجية متأخرة</h2>
    <p className="etra-wallet-caption">دفعات نجحت بعد تحرير حصة المحفظة. لا يُخصم من الطالب ولا يُمنح وصول تلقائياً؛ الاسترداد لمصدر الدفع الأصلي بعد تحقق البوابة وموافقة مالية مستقلة.</p>
    {action.error && <p role="alert" className="etra-admin-wallet-error">{action.error}</p>}{action.message && <p role="status">{action.message}</p>}
    <DashboardResourceState state={cases} onRetry={cases.retry} emptyTitle="لا حالات">{data => <ul className="etra-admin-wallet-list">{data.items.map(item => {
      const open = item.reviews.some(review => review.status === 'PENDING' || review.status === 'EXECUTING')
      return <li key={item.paymentId}><div className="etra-admin-wallet-hold">
        <p><strong>{item.student.fullName}</strong> · <bdi>{item.student.email}</bdi> · {item.amount} ر.س · {item.status}</p>
        <p>رُصدت {walletDate(item.flaggedAt, true)}{item.lateRefund?.state ? ` · الاسترداد: ${item.lateRefund.state}` : ''}</p>
        {capabilities.canRequestReview && !open && item.status !== 'REFUNDED' &&
          <RequestForm label="طلب استرداد للمصدر" busy={action.busy} onSubmit={reason => void action.run(() => backendPost(`/student-wallet/admin/late-payments/${encodeURIComponent(item.paymentId)}/refund-requests`, { reason }), 'أُرسل الطلب لموافقة مالية مستقلة.')} />}
        <ReviewDecisions reviews={item.reviews} capabilities={capabilities} busy={action.busy} onAction={decide} refund />
      </div></li>
    })}</ul>}</DashboardResourceState>
  </Card>
}
