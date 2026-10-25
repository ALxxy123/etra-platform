import { useRef, useState, type FormEvent } from 'react'
import { Container } from '../components/Container/Container'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { Card } from '../components/Card/Card'
import { Button } from '../components/Button/Button'
import { Modal } from '../components/Modal/Modal'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { backendErrorMessage, backendPost, useBackendUser } from '../lib/backendClient'
import { useBackendResource } from '../lib/useBackendResource'
import { useStudentWalletCapabilities } from '../lib/studentWalletAvailability'
import { WalletMoney, WalletTransactions, walletDate, formatWalletMinor, type StudentWalletSummary, type WalletPage } from './studentWallet'
import { LatePaymentsPanel, WalletHoldsPanel, WalletReportsPanel } from './adminWalletOps'
import './adminWallet.css'

type AdminWalletRow = StudentWalletSummary & { user: { id: string; name: string; email: string } }
type Adjustment = {
  id: string; userId: string; amountMinor: string; direction: string; category: string; kind?: AdjustmentKind
  reason: string; reference: string; status: string; requestedById: string; createdAt: string; expiresAt: string
}

const POLICY_FIELDS: Record<string, { label: string; kind: 'boolean' | 'percent' | 'money' | 'days' }> = {
  'studentWallet.visible': { label: 'إظهار المحفظة للطلاب', kind: 'boolean' },
  'studentWallet.creditsEnabled': { label: 'السماح بمنح الأرصدة', kind: 'boolean' },
  'studentWallet.spendEnabled': { label: 'السماح بالشراء من المحفظة', kind: 'boolean' },
  'studentWallet.cashbackEnabled': { label: 'تفعيل الكاش باك', kind: 'boolean' },
  'studentWallet.cashbackRateBps': { label: 'نسبة الكاش باك (%)', kind: 'percent' },
  'studentWallet.cashbackCapMinor': { label: 'سقف المكافأة للعملية (ر.س)', kind: 'money' },
  'studentWallet.cashbackDelayDays': { label: 'فترة تعليق المكافأة (أيام)', kind: 'days' },
}
/** Mirrors ADJUSTMENT_LABELS on the server; the server re-validates kind and category. */
const ADJUSTMENT_KINDS = {
  GIFT: { label: 'هدية من إدارة إترا', category: 'PROMOTIONAL' },
  COMPETITION: { label: 'جائزة مسابقة إترا', category: 'PROMOTIONAL' },
  COMPENSATION: { label: 'تعويض من إدارة إترا', category: 'COMPENSATION' },
  SPECIAL: { label: 'مكافأة خاصة من إترا', category: 'PROMOTIONAL' },
  SETTLEMENT: { label: 'تسوية رصيد معتمدة', category: null },
} as const
type AdjustmentKind = keyof typeof ADJUSTMENT_KINDS
type PolicyInput = { values: Record<string, unknown>; reason: string; evidenceReference?: string }
type PolicyChange = PolicyInput & { id: string; requestedById: string; status: string; createdAt: string; expiresAt: string }
function policyValueLabel(key: string, value: unknown) {
  const kind = POLICY_FIELDS[key]?.kind
  if (kind === 'boolean') return value === true ? 'مفعّل' : 'معطّل'
  if (kind === 'percent' && typeof value === 'number') return `${value / 100}٪`
  if (kind === 'money' && typeof value === 'string') return `${formatWalletMinor(value)} ر.س`
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

function WalletPolicies() {
  const user = useBackendUser()
  const [field, setField] = useState('studentWallet.cashbackRateBps')
  const [preview, setPreview] = useState<PolicyInput | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const requests = useBackendResource<WalletPage<PolicyChange>>({ path: '/student-wallet/admin/policies', initial: { items: [], nextCursor: null }, isEmpty: value => value.items.length === 0, errorMessage: 'تعذّر تحميل إصدارات السياسات.' })
  async function run(action: () => Promise<void>) {
    if (lock.current) return
    lock.current = true; setBusy(true); setError(null); setMessage(null)
    try { await action() } catch (failure) { setError(backendErrorMessage(failure, 'تعذّر إتمام إجراء السياسة. حدّث الطلبات للتحقق من الحالة قبل إعادة الإرسال.')); requests.retry() }
    finally { lock.current = false; setBusy(false) }
  }
  function previewPolicy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const raw = String(form.get('value') ?? '').trim()
    const kind = POLICY_FIELDS[field]!.kind
    let value: unknown = raw
    if (kind === 'boolean') value = raw === 'true'
    if (kind === 'percent' || kind === 'money') {
      const minor = raw === '0' || raw === '0.00' ? '0' : parseWalletSar(raw)
      if (!minor || (kind === 'percent' && BigInt(minor) > 10000n)) { setError('أدخل قيمة صالحة بمنزلتين عشريتين كحد أقصى، والنسبة بين 0 و100.'); return }
      value = kind === 'percent' ? Number(minor) : minor
    }
    if (kind === 'days') {
      if (!/^\d+$/.test(raw) || Number(raw) < 7 || Number(raw) > 365) { setError('فترة التعليق بين 7 و365 يومًا.'); return }
      value = Number(raw)
    }
    const input: PolicyInput = { values: { [field]: value }, reason: String(form.get('reason') ?? '').trim() }
    void run(async () => { const result = await backendPost<PolicyInput>('/student-wallet/admin/policies/preview', input); setPreview(result) })
  }
  return <Card className="etra-wallet-history"><h2>سياسات المحفظة</h2><p className="etra-wallet-caption">كل تعديل إصدار مستقل يحتاج معاينة وموافقة موظف آخر. إعدادات الدفع المختلط والاسترجاع الخارجي تتطلب تحققًا منفصلًا قبل التفعيل.</p>
    {error && <p role="alert" className="etra-admin-wallet-error">{error}</p>}{message && <p role="status">{message}</p>}
    <form className="etra-admin-wallet-form" onSubmit={previewPolicy} onChange={() => setPreview(null)}>
      <label>الإعداد<select value={field} onChange={event => setField(event.target.value)} disabled={busy}>{Object.entries(POLICY_FIELDS).map(([key, definition]) => <option key={key} value={key}>{definition.label}</option>)}</select></label>
      <label>القيمة الجديدة{POLICY_FIELDS[field]!.kind === 'boolean' ? <select name="value" disabled={busy}><option value="false">معطّل</option><option value="true">مفعّل</option></select> : <input key={field} name="value" inputMode="decimal" maxLength={16} required disabled={busy} />}</label>
      <label className="etra-admin-wallet-form__wide">سبب التغيير<textarea name="reason" minLength={5} maxLength={500} rows={2} required disabled={busy} /></label>
      <Button type="submit" variant="secondary" disabled={busy}>معاينة التعديل</Button>
    </form>
    {preview && <div className="etra-wallet-notice"><h3>التعديل المقترح</h3>{Object.entries(preview.values).map(([key, value]) => <p key={key}>{POLICY_FIELDS[key]?.label || key}: {policyValueLabel(key, value)}</p>)}<p>{preview.reason}</p><p>يطبق مستقبلًا بعد الموافقة، ولا يعدّل العمليات السابقة.</p><Button disabled={busy} onClick={() => void run(async () => { await backendPost('/student-wallet/admin/policies', preview); setPreview(null); setMessage('تم إرسال إصدار السياسة للموافقة المستقلة.'); requests.retry() })}>إرسال الإصدار للموافقة</Button></div>}
    <h3>إصدارات السياسات</h3><DashboardResourceState state={requests} onRetry={requests.retry} emptyTitle="لا إصدارات سياسات بعد">{data => <ul className="etra-admin-wallet-requests">{data.items.map(request => <li key={request.id}><div><strong>{request.reason}</strong>{Object.entries(request.values).map(([key, value]) => <p key={key}>{POLICY_FIELDS[key]?.label || key}: {policyValueLabel(key, value)}</p>)}<small>{walletDate(request.createdAt)} · {request.status === 'APPROVED' ? 'معتمد' : 'بانتظار الموافقة'}</small></div>{request.status === 'PENDING' && request.requestedById !== user?.id && <Button disabled={busy || new Date(request.expiresAt).getTime() <= Date.now()} onClick={() => void run(async () => { await backendPost(`/student-wallet/admin/policies/${encodeURIComponent(request.id)}/approve`, {}); setMessage('تم اعتماد إصدار السياسة.'); requests.retry() })}>اعتماد السياسة</Button>}</li>)}</ul>}</DashboardResourceState>
  </Card>
}

export function parseWalletSar(value: string): string | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim())
  if (!match) return null
  const minor = BigInt(match[1]!) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'))
  return minor > 0n ? minor.toString() : null
}

function WalletAdminDetail({ user, onChanged }: { user: AdminWalletRow['user']; onChanged: () => void }) {
  const userId = user.id
  const capabilities = useStudentWalletCapabilities()
  const currentUser = useBackendUser()
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [direction, setDirection] = useState<'CREDIT' | 'DEBIT'>('CREDIT')
  const [draftKind, setDraftKind] = useState<AdjustmentKind>('GIFT')
  const [draftMinor, setDraftMinor] = useState<string | null>(null)
  const lock = useRef(false)
  const attempt = useRef<{ fingerprint: string; key: string } | null>(null)
  const approvals = useRef(new Map<string, string>())
  const wallet = useBackendResource<StudentWalletSummary | null>({
    path: `/student-wallet/admin/wallets/${encodeURIComponent(userId)}`, initial: null,
    isEmpty: value => value === null, errorMessage: 'تعذّر تحميل تفاصيل المحفظة.',
  })
  const requests = useBackendResource<WalletPage<Adjustment>>({
    path: `/student-wallet/admin/adjustments?userId=${encodeURIComponent(userId)}&limit=50`,
    initial: { items: [], nextCursor: null }, isEmpty: value => value.items.length === 0,
    errorMessage: 'تعذّر تحميل طلبات التسوية.',
  })
  function refresh() { wallet.retry(); requests.retry(); onChanged() }
  async function createAdjustment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (lock.current) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const amountMinor = parseWalletSar(String(fields.get('amount') ?? ''))
    if (!amountMinor) { setError('أدخل مبلغًا موجبًا بالريال، حتى منزلتين عشريتين.'); return }
    const kind = direction === 'DEBIT' ? 'SETTLEMENT' : draftKind
    const category = kind === 'SETTLEMENT' ? String(fields.get('category')) : ADJUSTMENT_KINDS[kind].category
    const body = { userId, amountMinor, direction, category, kind, reason: String(fields.get('reason') ?? '').trim(), reference: String(fields.get('reference') ?? '').trim() }
    const fingerprint = JSON.stringify(body)
    if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, key: crypto.randomUUID() }
    lock.current = true; setBusy(true); setError(null); setMessage(null)
    try {
      await backendPost('/student-wallet/admin/adjustments', body, true, { idempotencyKey: attempt.current.key })
      setMessage('أُرسل طلب التسوية للمراجعة. لا يتغير الرصيد قبل موافقة موظف آخر.')
      attempt.current = null; form.reset(); setDraftMinor(null); refresh()
    } catch (failure) { setError(backendErrorMessage(failure, 'تعذّر إرسال الطلب. أعد المحاولة بالبيانات نفسها للتحقق دون تكرار.')) }
    finally { lock.current = false; setBusy(false) }
  }
  async function approve(id: string) {
    if (lock.current) return
    lock.current = true; setBusy(true); setError(null); setMessage(null)
    const key = approvals.current.get(id) ?? crypto.randomUUID()
    approvals.current.set(id, key)
    try {
      await backendPost(`/student-wallet/admin/adjustments/${encodeURIComponent(id)}/approve`, {}, true, { idempotencyKey: key })
      setMessage('تمت الموافقة على طلب التسوية.'); refresh()
    } catch (failure) { setError(backendErrorMessage(failure, 'تعذّر اعتماد الطلب. تحقق من حالته ثم أعد المحاولة.')) }
    finally { lock.current = false; setBusy(false) }
  }
  return <div className="etra-admin-wallet-detail">
    <DashboardResourceState state={wallet} onRetry={wallet.retry} emptyTitle="المحفظة غير موجودة">{data => data && <>
      <p><strong>{user.name}</strong> · <bdi>{user.email}</bdi></p>
      <dl className="etra-wallet-breakdown"><div><dt>متاح حاليًا</dt><dd><WalletMoney value={data.availableMinor} /></dd></div><div><dt>معلّق حاليًا</dt><dd><WalletMoney value={data.pendingMinor} /></dd></div><div><dt>محجوز حاليًا</dt><dd><WalletMoney value={data.reservedMinor} /></dd></div><div><dt>حالة المحفظة</dt><dd>{data.status === 'ACTIVE' ? 'نشطة' : data.status === 'FROZEN' ? 'مجمّدة' : 'مغلقة'}</dd></div></dl>
    </>}</DashboardResourceState>
    {message && <p role="status">{message}</p>}{error && <p role="alert" className="etra-admin-wallet-error">{error}</p>}
    {capabilities.data.canCreateAdjustment && capabilities.data.creditsEnabled && <section>
      <h3>طلب تسوية</h3><p className="etra-wallet-caption">كل طلب يحتاج سببًا ومرجعًا، ثم موافقة مستقلة. المبلغ بالريال السعودي.</p>
      <form className="etra-admin-wallet-form" onSubmit={createAdjustment}>
        <label>المبلغ (ر.س)<input name="amount" inputMode="decimal" maxLength={20} required placeholder="0.00" disabled={busy} onChange={event => setDraftMinor(parseWalletSar(event.target.value))} /></label>
        <label>الاتجاه<select name="direction" value={direction} onChange={event => setDirection(event.target.value as 'CREDIT' | 'DEBIT')} disabled={busy}><option value="CREDIT">إضافة</option><option value="DEBIT">خصم</option></select></label>
        {direction === 'CREDIT' && <label>نوع الإضافة<select value={draftKind} onChange={event => setDraftKind(event.target.value as AdjustmentKind)} disabled={busy}>{(Object.keys(ADJUSTMENT_KINDS) as AdjustmentKind[]).map(kind => <option key={kind} value={kind}>{ADJUSTMENT_KINDS[kind].label}</option>)}</select></label>}
        {(direction === 'DEBIT' || draftKind === 'SETTLEMENT') && <label>الفئة<select name="category" disabled={busy}><option value="PROMOTIONAL">مكافأة ترويجية</option><option value="COMPENSATION">تعويض</option></select></label>}
        <p className="etra-admin-wallet-form__wide etra-wallet-caption">يظهر للطالب: «{ADJUSTMENT_KINDS[direction === 'DEBIT' ? 'SETTLEMENT' : draftKind].label}». سبب التسوية أدناه داخلي ولا يظهر له.
          {wallet.status === 'success' && wallet.data && draftMinor && <> الرصيد المتاح الآن <WalletMoney value={wallet.data.availableMinor} />، وبعد الاعتماد <WalletMoney value={(BigInt(wallet.data.availableMinor) + (direction === 'CREDIT' ? 1n : -1n) * BigInt(draftMinor)).toString()} />.</>}</p>
        <label>المرجع<input name="reference" minLength={3} maxLength={160} required disabled={busy} /></label>
        <label className="etra-admin-wallet-form__wide">سبب التسوية<textarea name="reason" minLength={10} maxLength={500} required rows={3} disabled={busy} /></label>
        <Button type="submit" disabled={busy}>{busy ? 'جارٍ الإرسال…' : 'إرسال للموافقة'}</Button>
      </form>
    </section>}
    <section><h3>طلبات التسوية</h3><DashboardResourceState state={requests} onRetry={requests.retry} emptyTitle="لا طلبات تسوية">{data => <ul className="etra-admin-wallet-requests">{data.items.filter(request => request.userId === userId).map(request => <li key={request.id}>
      <div><strong>{request.direction === 'CREDIT' ? 'إضافة' : 'خصم'} <WalletMoney value={request.amountMinor} /></strong><p>{request.kind && ADJUSTMENT_KINDS[request.kind] ? `${ADJUSTMENT_KINDS[request.kind].label} — ` : ""}{request.reason}</p><small>{walletDate(request.createdAt)} · {request.status === 'PENDING' ? 'بانتظار الموافقة' : request.status === 'APPROVED' ? 'معتمد' : request.status}</small></div>
      {request.status === 'PENDING' && capabilities.data.canApproveAdjustment && (request.requestedById !== currentUser?.id ? <Button disabled={busy || new Date(request.expiresAt).getTime() <= Date.now()} onClick={() => void approve(request.id)}>اعتماد</Button> : <small>لا يمكنك اعتماد طلب أنشأته بنفسك.</small>)}
    </li>)}</ul>}</DashboardResourceState></section>
    <WalletTransactions path={`/student-wallet/admin/wallets/${encodeURIComponent(userId)}/transactions`} inlineDetails />
  </div>
}

export function AdminWallet() {
  const capabilities = useStudentWalletCapabilities()
  const [studentQuery, setStudentQuery] = useState<string | null>(null)
  const [studentPage, setStudentPage] = useState(1)
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState<string | null>(null)
  const [history, setHistory] = useState<Array<string | null>>([])
  const [selected, setSelected] = useState<AdminWalletRow['user'] | null>(null)
  const students = useBackendResource<{ items: Array<{ id: string; fullName: string; email: string }>; total: number }>({
    path: studentQuery !== null ? `/users?role=STUDENT&pageSize=20&page=${studentPage}&q=${encodeURIComponent(studentQuery)}` : null,
    initial: { items: [], total: 0 }, isEmpty: value => value.items.length === 0,
    errorMessage: 'تعذّر البحث عن الطالب.',
  })
  const reports = useBackendResource<{ asOf: string; currency: 'SAR'; balances: Array<{ category: string; bucket: string; amountMinor: string }>; walletCount: number } | null>({
    path: '/student-wallet/admin/reports', initial: null, isEmpty: value => value === null,
    errorMessage: 'تعذّر تحميل ملخص الالتزامات الحالية.',
  })
  const wallets = useBackendResource<WalletPage<AdminWalletRow>>({
    path: `/student-wallet/admin/wallets?limit=20&q=${encodeURIComponent(query)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    initial: { items: [], nextCursor: null }, isEmpty: value => value.items.length === 0,
    errorMessage: 'تعذّر تحميل محافظ الطلاب.',
  })
  return <Container><div className="etra-admin-wallet" dir="rtl">
    <PageHeader title="محافظ الطلاب" meta="أرصدة الطلاب وسجل التسويات والموافقات المستقلة" />
    {capabilities.data.canCreateAdjustment && capabilities.data.creditsEnabled && <Card className="etra-wallet-history"><h2>إضافة رصيد لطالب</h2>
      <p className="etra-wallet-caption">ابحث عن حساب الطالب لطلب إضافة رصيد، حتى لو لم تُنشأ محفظته بعد.</p>
      <form className="etra-wallet-filters" onSubmit={event => { event.preventDefault(); setStudentQuery(String(new FormData(event.currentTarget).get('student') ?? '').trim()); setStudentPage(1) }}>
        <label>اسم الطالب أو بريده<input name="student" type="search" maxLength={100} minLength={2} required /></label><Button type="submit" variant="secondary">بحث عن طالب</Button>
      </form>
      {studentQuery !== null && <DashboardResourceState state={students} onRetry={students.retry} emptyTitle="لم نجد طالبًا يطابق البحث">{data => <>
        <ul className="etra-admin-wallet-list">{data.items.map(student => <li key={student.id}><button type="button" onClick={() => setSelected({ id: student.id, name: student.fullName, email: student.email })}><span><strong>{student.fullName}</strong><small><bdi>{student.email}</bdi></small></span><span>اختيار الطالب</span></button></li>)}</ul>
        <div className="etra-wallet-pagination">{studentPage > 1 && <Button variant="ghost" onClick={() => setStudentPage(studentPage - 1)}>الطلاب السابقون</Button>}{studentPage * 20 < data.total && <Button variant="secondary" onClick={() => setStudentPage(studentPage + 1)}>طلاب آخرون</Button>}</div>
      </>}</DashboardResourceState>}
    </Card>}
    <Card className="etra-wallet-history"><h2>الالتزامات الحالية</h2>
      <DashboardResourceState state={reports} onRetry={reports.retry} emptyTitle="لا يوجد ملخص متاح">{report => report && <>
        <p className="etra-wallet-caption">{report.walletCount} محفظة · كما في {walletDate(report.asOf)}. إجماليات الأرصدة الحالية منفصلة عن حركة الفترة التاريخية.</p>
        <dl className="etra-wallet-breakdown">{report.balances.map(balance => <div key={`${balance.category}-${balance.bucket}`}><dt>{{ PROMOTIONAL: 'المكافآت', COMPENSATION: 'التعويضات', REFUND: 'الاسترجاعات' }[balance.category] || balance.category} · {{ AVAILABLE: 'متاح', RESERVED: 'محجوز', PENDING: 'معلّق' }[balance.bucket] || balance.bucket}</dt><dd><WalletMoney value={balance.amountMinor} /></dd></div>)}</dl>
      </>}</DashboardResourceState>
    </Card>
    <Card className="etra-wallet-history">
      <p className="etra-wallet-caption">الأرصدة أدناه حالية. لا تمثل حركة الإيرادات خلال فترة تاريخية.</p>
      <form className="etra-wallet-filters" onSubmit={event => { event.preventDefault(); setQuery(String(new FormData(event.currentTarget).get('q') ?? '').trim()); setCursor(null); setHistory([]) }}>
        <label>البحث عن طالب<input name="q" type="search" maxLength={100} placeholder="الاسم أو البريد الإلكتروني" /></label><Button type="submit" variant="secondary">بحث</Button>
      </form>
      <DashboardResourceState state={wallets} onRetry={wallets.retry} emptyTitle={query ? 'لا محافظ تطابق البحث' : 'لا محافظ بعد'} emptyDescription="تظهر هنا المحافظ التي أنشئت فعليًا في النظام.">
        {data => <ul className="etra-admin-wallet-list">{data.items.map(wallet => <li key={wallet.user.id}><button type="button" onClick={() => setSelected(wallet.user)}>
          <span><strong>{wallet.user.name}</strong><small><bdi>{wallet.user.email}</bdi></small></span><span><small>متاح حاليًا</small><WalletMoney value={wallet.availableMinor} /></span><span>{wallet.status === 'ACTIVE' ? 'نشطة' : wallet.status === 'FROZEN' ? 'مجمّدة' : 'مغلقة'}</span>
        </button></li>)}</ul>}
      </DashboardResourceState>
      <div className="etra-wallet-pagination">{history.length > 0 && <Button variant="ghost" onClick={() => { setCursor(history[history.length - 1] ?? null); setHistory(history.slice(0, -1)) }}>السابق</Button>}{wallets.status === 'success' && wallets.data.nextCursor && <Button variant="secondary" onClick={() => { setHistory([...history, cursor]); setCursor(wallets.data.nextCursor) }}>التالي</Button>}</div>
    </Card>
    {capabilities.data.canReadReports && <WalletReportsPanel />}
    {capabilities.data.canReadDetails && <WalletHoldsPanel capabilities={capabilities.data} />}
    {capabilities.data.canReadDetails && <LatePaymentsPanel capabilities={capabilities.data} />}
    {capabilities.data.canManagePolicies && <WalletPolicies />}
    <Modal open={selected !== null} title="تفاصيل محفظة الطالب" size="lg" onClose={() => setSelected(null)}>{selected && <WalletAdminDetail key={selected.id} user={selected} onChanged={() => { wallets.retry(); reports.retry() }} />}</Modal>
  </div></Container>
}
