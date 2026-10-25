import { useState, type FormEvent } from 'react'
import { ArrowDown, ArrowLeftRight, ArrowUp, Eye, EyeOff } from 'lucide-react'
import { Container } from '../components/Container/Container'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { Card } from '../components/Card/Card'
import { Button } from '../components/Button/Button'
import { Logo } from '../components/Logo/Logo'
import { SaudiRiyalAmount } from '../components/SaudiRiyalAmount/SaudiRiyalAmount'
import { Modal } from '../components/Modal/Modal'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { useBackendResource } from '../lib/useBackendResource'
import { useBackendUser } from '../lib/backendClient'
import type { StudentWalletCapabilities } from '../lib/studentWalletAvailability'
export { formatWalletMinor } from '../lib/checkoutQuote'
import './studentWallet.css'

export type StudentWalletSummary = {
  availableMinor: string; reservedMinor: string; pendingMinor: string
  rewardRecoveryMinor: string; totalEarnedMinor: string; totalSpentMinor: string
  currency: 'SAR'; status: string; asOf: string; version: number
  featureCapabilities: StudentWalletCapabilities
}
export type WalletTransaction = {
  id: string; publicId: string; type: string; amountMinor: string; signedAmountMinor: string
  reason: string; sourceId: string | null; status: string; createdAt: string
  balanceAfterMinor: string | null
  postingStatus?: 'POSTED'; rewardStatus?: string | null; rewardAvailability?: string | null; holdStatus?: string | null; availableAt?: string | null
}
export type WalletPage<T> = { items: T[]; nextCursor: string | null }

export function walletDate(value: string, withTime = false): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('ar-SA', {
    dateStyle: 'medium', ...(withTime ? { timeStyle: 'short' as const } : {}), timeZone: 'Asia/Riyadh', calendar: 'gregory',
  }).format(date)
}
export const walletTypeLabel: Record<string, string> = {
  CREDIT: 'إضافة رصيد', DEBIT: 'استخدام رصيد', ADJUSTMENT: 'تسوية',
  ADJUSTMENT_CREDIT: 'رصيد من الإدارة', ADJUSTMENT_DEBIT: 'تسوية إدارية',
  CASHBACK: 'كاش باك', CASHBACK_AVAILABLE: 'إتاحة مكافأة', CASHBACK_REVERSAL: 'تسوية مكافأة',
  RECOVERY_SETTLEMENT: 'تسوية مكافأة', REFUND: 'استرجاع', HOLD: 'حجز رصيد',
  RELEASE: 'تحرير حجز', CAPTURE: 'استخدام جزئي', PURCHASE: 'شراء', REVERSAL: 'عكس عملية',
}
/** Holds, releases and maturing rewards move money between buckets: neither added nor spent. */
export type WalletDirection = 'credit' | 'debit' | 'neutral'
export function walletDirection(signedAmountMinor: string): WalletDirection {
  if (signedAmountMinor.startsWith('-')) return 'debit'
  return /^0+$/.test(signedAmountMinor) ? 'neutral' : 'credit'
}
const DIRECTION_TEXT: Record<WalletDirection, string> = { credit: 'إضافة', debit: 'خصم', neutral: 'حركة داخلية' }
function transactionState(row: WalletTransaction): string {
  if (row.rewardStatus === 'PARTIALLY_REVERSED' && row.rewardAvailability === 'PENDING') return 'مكافأة معلقة عُكس جزء منها'
  if (row.rewardStatus) return ({ PENDING: 'مكافأة معلقة', AVAILABLE: 'مكافأة متاحة',
    PARTIALLY_REVERSED: 'مكافأة عُكس جزء منها', REVERSED: 'مكافأة معكوسة' } as Record<string, string>)[row.rewardStatus] ?? row.rewardStatus
  if (row.holdStatus) return ({ RESERVED: 'رصيد محجوز', CAPTURED: 'تم استخدام الحجز', RELEASED: 'تم تحرير الحجز', REVIEW: 'قيد المراجعة' } as Record<string, string>)[row.holdStatus] ?? row.holdStatus
  return row.status === 'POSTED' ? 'مرحّلة' : row.status
}
export function WalletMoney({ value, hidden = false }: { value: string; hidden?: boolean }) {
  return <span className="etra-wallet-money">{hidden ? <span aria-label="المبلغ مخفي">••••</span> : <SaudiRiyalAmount amountMinor={value} />}</span>
}

export function WalletTransactions({ path, hidden = false, inlineDetails = false }: { path: string; hidden?: boolean; inlineDetails?: boolean }) {
  const [filter, setFilter] = useState('')
  const [cursor, setCursor] = useState<string | null>(null)
  const [history, setHistory] = useState<Array<string | null>>([])
  const [selected, setSelected] = useState<WalletTransaction | null>(null)
  const rows = useBackendResource<WalletPage<WalletTransaction>>({
    path: `${path}?limit=20${filter}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    initial: { items: [], nextCursor: null }, isEmpty: value => value.items.length === 0,
    errorMessage: 'تعذّر تحميل سجل المحفظة. تحقق من الاتصال ثم أعد المحاولة.',
  })
  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const params = new URLSearchParams()
    for (const key of ['q', 'type']) {
      const value = String(fields.get(key) ?? '').trim()
      if (value) params.set(key, value)
    }
    const from = String(fields.get('from') ?? '')
    const to = String(fields.get('to') ?? '')
    if (from) params.set('from', new Date(`${from}T00:00:00+03:00`).toISOString())
    if (to) params.set('to', new Date(`${to}T23:59:59.999+03:00`).toISOString())
    setFilter(params.size ? `&${params.toString()}` : '')
    setCursor(null)
    setHistory([])
  }
  const details = selected && <dl className="etra-wallet-details">
    <dt>العملية</dt><dd>{selected.reason || walletTypeLabel[selected.type] || selected.type}</dd>
    <dt>النوع</dt><dd>{walletTypeLabel[selected.type] || selected.type} · {DIRECTION_TEXT[walletDirection(selected.signedAmountMinor)]}</dd>
    <dt>المبلغ</dt><dd><WalletMoney value={walletDirection(selected.signedAmountMinor) === 'neutral' ? selected.amountMinor : selected.signedAmountMinor} hidden={hidden} /></dd>
    <dt>التاريخ والوقت (الرياض)</dt><dd>{walletDate(selected.createdAt, true)}</dd>
    <dt>المرجع</dt><dd><bdi>{selected.publicId}</bdi></dd>
    <dt>الحالة</dt><dd>{transactionState(selected)}</dd>
    {selected.availableAt && (selected.rewardStatus === 'PENDING' || selected.rewardAvailability === 'PENDING') && <><dt>موعد الاستحقاق المقرر (الرياض)</dt><dd>{walletDate(selected.availableAt, true)}</dd></>}
    {selected.balanceAfterMinor !== null && <><dt>الرصيد المتاح بعد العملية</dt><dd><WalletMoney value={selected.balanceAfterMinor} hidden={hidden} /></dd></>}
  </dl>
  return <section className="etra-wallet-activity" aria-labelledby="wallet-activity-title">
    <h2 id="wallet-activity-title">سجل العمليات</h2>
    <form className="etra-wallet-filters" onSubmit={applyFilters}>
      <label>البحث<input name="q" type="search" maxLength={100} placeholder="ابحث في العمليات" /></label>
      <label>النوع<select name="type"><option value="">جميع العمليات</option><option value="CREDIT">الإضافات</option><option value="DEBIT">الخصومات</option><option value="CASHBACK">الكاش باك</option><option value="ADJUSTMENT_CREDIT">المكافآت والهدايا</option><option value="REFUND">الاسترجاعات</option></select></label>
      <label>من تاريخ<input name="from" type="date" /></label>
      <label>إلى تاريخ<input name="to" type="date" /></label>
      <Button type="submit" variant="secondary">تطبيق</Button>
    </form>
    <DashboardResourceState state={rows} onRetry={rows.retry}
      emptyTitle={filter ? 'لا عمليات تطابق البحث' : 'تبدأ رحلتك من هنا'}
      emptyDescription={filter ? 'غيّر نوع العملية أو الفترة ثم أعد البحث.' : 'ستجد هنا كل إضافة أو استخدام لرصيد محفظتك.'}>
      {data => <ul className="etra-wallet-transactions">{data.items.map(row => {
        // Colour is never the only signal: arrow, sign and hidden text say the same thing.
        const direction = walletDirection(row.signedAmountMinor)
        const Icon = direction === 'credit' ? ArrowUp : direction === 'debit' ? ArrowDown : ArrowLeftRight
        const sign = direction === 'credit' ? '+' : direction === 'debit' ? '−' : ''
        return <li key={row.id}><button type="button" onClick={() => setSelected(row)} className="etra-wallet-transaction">
          <span className={`etra-wallet-transaction__icon is-${direction}`}><Icon size={20} aria-hidden /></span>
          <span className="etra-wallet-transaction__text"><strong>{row.reason || walletTypeLabel[row.type] || 'عملية محفظة'}</strong><small>{walletDate(row.createdAt, true)} · {walletTypeLabel[row.type] || row.type}</small></span>
          <span className={`etra-wallet-transaction__amount is-${direction}`}><span className="visually-hidden">{DIRECTION_TEXT[direction]}</span>{!hidden && sign && <span aria-hidden>{sign} </span>}<WalletMoney value={row.amountMinor} hidden={hidden} /><small>{transactionState(row)}</small></span>
        </button></li>
      })}</ul>}
    </DashboardResourceState>
    <div className="etra-wallet-pagination">
      {history.length > 0 && <Button variant="ghost" onClick={() => { setCursor(history[history.length - 1] ?? null); setHistory(history.slice(0, -1)) }}>السابق</Button>}
      {rows.status === 'success' && rows.data.nextCursor && <Button variant="secondary" onClick={() => { setHistory([...history, cursor]); setCursor(rows.data.nextCursor) }}>التالي</Button>}
    </div>
    {inlineDetails ? selected && <section aria-label="تفاصيل العملية"><Button variant="ghost" onClick={() => setSelected(null)}>إغلاق تفاصيل العملية</Button>{details}</section> : <Modal open={selected !== null} title="تفاصيل العملية" onClose={() => setSelected(null)}>{details}</Modal>}
  </section>
}

/**
 * The approved ETRA Premium Card (docs/wallet/concepts) dressed as a bank card: chip,
 * cardholder and the ETRA mark where a card network would sit. Deliberately no card
 * number or contactless symbol: this balance is not a payment card (architecture.md).
 */
function WalletPremiumCard({ wallet, hidden, holder }: { wallet: StudentWalletSummary; hidden: boolean; holder?: string }) {
  const inactive = wallet.status !== 'ACTIVE'
  return <div className={`etra-wallet-premium${inactive ? ' is-inactive' : ''}`} role="group" aria-label="بطاقة محفظة إترا Premium">
    <svg className="etra-wallet-contours" viewBox="0 0 400 250" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth=".7">{[0, 10, 20, 30, 40, 50, 60].map(x => <path key={x} transform={`translate(${x} 0)`} d="M210-25c-130 100 140 85 35 180S350 300 440 190" />)}</g></svg>
    <div className="etra-wallet-premium__top"><Logo variant="gradient" height={27} />{inactive ? <span className="etra-wallet-premium__state">{wallet.status === 'FROZEN' ? 'مجمّدة' : 'مغلقة'}</span> : <span lang="en" dir="ltr">PREMIUM</span>}</div>
    <div className="etra-wallet-premium__middle">
      <div className="etra-wallet-premium__balance"><span>الرصيد المتاح</span><strong><WalletMoney value={wallet.availableMinor} hidden={hidden} /></strong></div>
      <svg className="etra-wallet-chip" viewBox="0 0 46 34" aria-hidden="true"><defs><linearGradient id="etra-wallet-chip-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f3e2b0" /><stop offset=".5" stopColor="#d4b16a" /><stop offset="1" stopColor="#a8823c" /></linearGradient></defs><rect x=".5" y=".5" width="45" height="33" rx="6" fill="url(#etra-wallet-chip-gold)" stroke="#8a6a2e" strokeOpacity=".5" /><g fill="none" stroke="#7a5c26" strokeOpacity=".55" strokeWidth=".9"><path d="M0 12h14M0 22h14M32 12h14M32 22h14M14 0v34M32 0v34" /><rect x="14" y="9" width="18" height="16" rx="3" /></g></svg>
    </div>
    <div className="etra-wallet-premium__bottom"><div><small>محفظة إترا</small><b>{holder?.trim() || 'مكافآت تصنع فرصًا جديدة'}</b></div><span className="etra-wallet-mark" aria-hidden="true"><i /><i /><i /></span></div>
  </div>
}

export function StudentWallet() {
  const user = useBackendUser()
  const [hidden, setHidden] = useState(false)
  const summary = useBackendResource<StudentWalletSummary | null>({ path: '/student-wallet/me', initial: null,
    isEmpty: value => value === null, errorMessage: 'تعذّر تحميل المحفظة. تحقق من الاتصال ثم أعد المحاولة.' })
  return <Container><div className="etra-student-wallet" dir="rtl">
    <PageHeader title="محفظتي" meta="مكافآت تصنع فرصًا جديدة" actions={<Button variant="secondary" aria-pressed={hidden} onClick={() => setHidden(!hidden)}>{hidden ? <Eye size={17} aria-hidden /> : <EyeOff size={17} aria-hidden />}{hidden ? 'إظهار الأرصدة' : 'إخفاء الأرصدة'}</Button>} />
    <DashboardResourceState state={summary} onRetry={summary.retry} emptyTitle="المحفظة غير متاحة">
      {wallet => wallet && <div className="etra-wallet-layout">
        <aside className="etra-wallet-overview">
          <WalletPremiumCard wallet={wallet} hidden={hidden} holder={user?.fullName} />
          {wallet.status !== 'ACTIVE' && <p className="etra-wallet-notice" role="status">{wallet.status === 'FROZEN' ? 'محفظتك مجمّدة مؤقتًا. تواصل مع الدعم للاستفسار.' : 'المحفظة مغلقة للاستخدام. يظل سجل العمليات متاحًا.'}</p>}
          <p className="etra-wallet-caption">الرصيد المعلّق والمحجوز غير متاح للشراء.</p>
          <dl className="etra-wallet-breakdown">
            <div><dt>قيد الانتظار</dt><dd><WalletMoney value={wallet.pendingMinor} hidden={hidden} /></dd></div>
            <div><dt>محجوز لطلب</dt><dd><WalletMoney value={wallet.reservedMinor} hidden={hidden} /></dd></div>
            <div><dt>إجمالي المكتسب</dt><dd><WalletMoney value={wallet.totalEarnedMinor} hidden={hidden} /></dd></div>
            <div><dt>إجمالي المستخدم</dt><dd><WalletMoney value={wallet.totalSpentMinor} hidden={hidden} /></dd></div>
          </dl>
          {wallet.featureCapabilities.spendEnabled && wallet.status === 'ACTIVE' ? <Button to="/bootcamps" block>استخدم رصيدك في المعسكرات</Button> : <p className="etra-wallet-caption">استخدام الرصيد للشراء غير متاح حاليًا.</p>}
          <p className="etra-wallet-rule">رصيد مخصص للاستخدام داخل إترا وفق أهلية الطلب. لا يتاح تحويله أو سحبه نقدًا. تظهر شروط أي مكافأة عند منحها.</p>
          <p className="etra-wallet-caption">آخر تحديث: {walletDate(wallet.asOf)}</p>
          <Button to="/student/support" variant="ghost">تحتاج مساعدة؟</Button>
        </aside>
        <Card className="etra-wallet-history"><WalletTransactions path="/student-wallet/me/transactions" hidden={hidden} /></Card>
      </div>}
    </DashboardResourceState>
  </div></Container>
}
