import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowUpRight, Clock3, Eye, EyeOff, Gift, ListChecks, LockKeyhole, RefreshCw, ShieldCheck } from 'lucide-react'
import { Container } from '../components/Container/Container'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { Card } from '../components/Card/Card'
import { Button } from '../components/Button/Button'
import { Modal } from '../components/Modal/Modal'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { backendPost, useBackendUser } from '../lib/backendClient'
import { useBackendResource } from '../lib/useBackendResource'
import { useStudentWalletCapabilities } from '../lib/studentWalletAvailability'
import { WalletMoney, WalletTransactions, walletDate, formatWalletMinor, type StudentWalletSummary, type WalletPage } from './studentWallet'
import { LatePaymentsPanel, WalletHoldsPanel, WalletReportsPanel } from './adminWalletOps'
import { WalletCashbackCourses } from './adminWalletCashback'
import { WalletGrantComposer, WalletGrantRequests, walletAdminError } from './adminWalletGrants'
import './adminWallet.css'

type AdminWalletRow = StudentWalletSummary & { user: { id: string; name: string; email: string } }
type Adjustment = {
  id: string; userId: string; amountMinor: string; direction: string; category: string; kind?: AdjustmentKind
  reason: string; reference: string; status: string; requestedById: string; createdAt: string; expiresAt: string
}

/**
 * `enableWith`: مفاتيح تُفعَّل مع الإعداد في الطلب نفسه (الخادم يشترط الاثنين
 * للدفع المختلط). `evidence`: التفعيل يتطلب مرجع قرار يُحفظ في سجل التدقيق.
 */
const POLICY_FIELDS: Record<string, { label: string; kind: 'boolean' | 'percent' | 'money' | 'days'; enableWith?: string[]; evidence?: boolean; note?: string }> = {
  'studentWallet.mixedSpendEnabled': {
    label: 'الدفع المختلط (محفظة + بطاقة)', kind: 'boolean', evidence: true,
    enableWith: ['studentWallet.providerFinalityVerified'],
    note: 'يبقى الرصيد متاحًا للطالب حتى تؤكد البوابة دفع البطاقة. إذا تعذّر خصم حصة المحفظة عند التأكيد، يُسترد مبلغ البطاقة إلى وسيلة الدفع الأصلية.',
  },
  'studentWallet.holdReleaseEnabled': { label: 'أداة تحرير حجوزات الدفع المختلط القديمة (بموافقة ثانية)', kind: 'boolean' },
  'studentWallet.latePaymentRefundEnabled': { label: 'استرداد الدفع الخارجي المتأخر (بموافقة ثانية)', kind: 'boolean' },
  'studentWallet.creditsEnabled': { label: 'السماح بمنح الأرصدة', kind: 'boolean' },
  'studentWallet.spendEnabled': { label: 'السماح بالشراء من المحفظة', kind: 'boolean' },
  'studentWallet.cashbackEnabled': { label: 'تفعيل الكاش باك', kind: 'boolean' },
  'studentWallet.cashbackRateBps': { label: 'نسبة الكاش باك (%)', kind: 'percent' },
  'studentWallet.cashbackCapMinor': { label: 'سقف المكافأة للعملية (ر.س، الصفر يوقف الكاش باك العام)', kind: 'money' },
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
const POLICY_EXTRA_LABELS: Record<string, string> = {
  'studentWallet.providerFinalityVerified': 'إقرار نهائية الدفع الخارجي (شرط الدفع المختلط)',
}
const policyLabel = (key: string) => POLICY_FIELDS[key]?.label || POLICY_EXTRA_LABELS[key] || key
function policyValueLabel(key: string, value: unknown) {
  const kind = POLICY_FIELDS[key]?.kind
  if (kind === 'boolean' || typeof value === 'boolean') return value === true ? 'مفعّل' : 'معطّل'
  if (kind === 'percent' && typeof value === 'number') return `${value / 100}٪`
  if (kind === 'money' && typeof value === 'string') return `${formatWalletMinor(value)} ر.س`
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

function WalletPolicies({ onChanged }: { onChanged: () => void }) {
  const [field, setField] = useState('studentWallet.cashbackRateBps')
  const [preview, setPreview] = useState<PolicyInput | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const requests = useBackendResource<WalletPage<PolicyChange> & { currentValues?: Record<string, unknown> }>({ path: '/student-wallet/admin/policies', initial: { items: [], nextCursor: null }, isEmpty: value => value.items.length === 0, errorMessage: 'تعذّر تحميل إصدارات السياسات.' })
  async function run(action: () => Promise<void>) {
    if (lock.current) return
    lock.current = true; setBusy(true); setError(null); setMessage(null)
    try { await action() } catch (failure) { setError(walletAdminError(failure, 'تعذّر إتمام إجراء السياسة. حدّث الطلبات للتحقق من الحالة قبل إعادة الإرسال.')); requests.retry() }
    finally { lock.current = false; setBusy(false) }
  }
  const currentKnown = (requests.status === 'success' || requests.status === 'empty') && Object.hasOwn(requests.data.currentValues ?? {}, field)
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
    const reason = String(form.get('reason') ?? '').trim()
    if (reason.length < 5 || reason.length > 500) { setError('اكتب سببًا واضحًا للتغيير من 5 إلى 500 حرف.'); return }
    const definition = POLICY_FIELDS[field]!
    const evidence = String(form.get('evidence') ?? '').trim()
    const needsEvidence = Boolean(definition.evidence) && value === true
    if (needsEvidence && evidence.length < 5) { setError('اكتب مرجع القرار (من اعتمده ومتى) قبل تفعيل هذا الإعداد.'); return }
    const input: PolicyInput = {
      values: { [field]: value, ...(value === true ? Object.fromEntries((definition.enableWith ?? []).map(key => [key, true])) : {}) },
      reason, ...(needsEvidence ? { evidenceReference: evidence } : {}),
    }
    void run(async () => {
      const result = await backendPost<PolicyInput>('/student-wallet/admin/policies/preview', input)
      // Preview includes read-only metadata; the strict request endpoint accepts only input fields.
      setPreview({ values: result.values, reason: result.reason, ...(result.evidenceReference ? { evidenceReference: result.evidenceReference } : {}) })
    })
  }
  return <Card className="etra-wallet-history etra-wallet-admin-panel"><h2>سياسات المحفظة</h2><p className="etra-wallet-caption">اختر الإعداد وراجع القيمة، ثم احفظ التغيير لتطبيقه مباشرة. يُسجّل التعديل باسمك في سجل التدقيق.</p>
    {error && <p role="alert" className="etra-admin-wallet-error">{error}</p>}{message && <p role="status">{message}</p>}
    <div className="etra-wallet-policy-state"><div><strong>الإعداد الفعّال الآن</strong><p>{POLICY_FIELDS[field]!.label}: {currentKnown ? policyValueLabel(field, requests.data.currentValues![field]) : requests.status === 'loading' ? 'جارٍ التحقق…' : 'تعذّر التحقق؛ حدّث الحالة'}</p></div><Button variant="ghost" disabled={busy || requests.status === 'loading'} onClick={() => { requests.retry(); onChanged() }}>تحديث الحالة</Button></div>
    <form className="etra-admin-wallet-form" onSubmit={previewPolicy} onChange={() => setPreview(null)}>
      <label>الإعداد<select value={field} onChange={event => setField(event.target.value)} disabled={busy}>{Object.entries(POLICY_FIELDS).map(([key, definition]) => <option key={key} value={key}>{definition.label}</option>)}</select></label>
      <label>القيمة المقترحة{POLICY_FIELDS[field]!.kind === 'boolean' ? <select key={field} name="value" disabled={busy}><option value="false">معطّل</option><option value="true">مفعّل</option></select> : <input key={field} name="value" inputMode="decimal" maxLength={16} required disabled={busy} />}</label>
      <label className="etra-admin-wallet-form__wide">سبب التغيير<textarea name="reason" aria-label="سبب التغيير" minLength={5} maxLength={500} rows={2} required disabled={busy} aria-describedby="wallet-policy-reason-help" /><small id="wallet-policy-reason-help">سبب موثق من 5 إلى 500 حرف.</small></label>
      {POLICY_FIELDS[field]!.evidence && <label className="etra-admin-wallet-form__wide">مرجع القرار (مطلوب عند التفعيل)<input key={field} name="evidence" maxLength={500} disabled={busy} placeholder="مثال: قرار المالك بتاريخ 2026-11-11" /></label>}
      {POLICY_FIELDS[field]!.note && <p className="etra-wallet-caption etra-admin-wallet-form__wide">{POLICY_FIELDS[field]!.note}</p>}
      <Button type="submit" variant="secondary" disabled={busy}>معاينة التعديل</Button>
    </form>
    {preview && <div className="etra-wallet-notice"><h3>التعديل المقترح</h3>{Object.entries(preview.values).map(([key, value]) => <p key={key}>{policyLabel(key)}: {policyValueLabel(key, value)}</p>)}<p>{preview.reason}</p>{preview.evidenceReference && <p>مرجع القرار: {preview.evidenceReference}</p>}<p>يُطبّق عند الحفظ على العمليات الجديدة، ولا يعدّل العمليات السابقة.</p><Button disabled={busy} onClick={() => void run(async () => { await backendPost('/student-wallet/admin/policies', preview); setPreview(null); setMessage('تم حفظ السياسة وتطبيق التغيير بنجاح.'); requests.retry(); onChanged() })}>حفظ وتطبيق التغيير</Button></div>}
    <h3>إصدارات السياسات</h3><DashboardResourceState state={requests} onRetry={requests.retry} emptyTitle="لا إصدارات سياسات بعد">{data => <ul className="etra-admin-wallet-requests">{data.items.map(request => <li key={request.id}><div><strong>{request.reason}</strong>{Object.entries(request.values).map(([key, value]) => <p key={key}>{policyLabel(key)}: {policyValueLabel(key, value)}</p>)}<small>{walletDate(request.createdAt)} · {request.status === 'APPROVED' ? 'تم اعتماد هذا الإصدار' : request.status !== 'PENDING' ? 'مغلق' : new Date(request.expiresAt).getTime() <= Date.now() ? 'انتهت صلاحية الطلب' : 'طلب سابق لم يُطبّق'}</small></div>{request.status === 'PENDING' && <Button disabled={busy || new Date(request.expiresAt).getTime() <= Date.now()} onClick={() => void run(async () => { await backendPost(`/student-wallet/admin/policies/${encodeURIComponent(request.id)}/approve`, {}); setMessage('تم تطبيق السياسة وتحديث الإعداد الفعّال.'); requests.retry(); onChanged() })}>تطبيق الطلب السابق</Button>}</li>)}</ul>}</DashboardResourceState>
  </Card>
}

export function parseWalletSar(value: string): string | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim())
  if (!match) return null
  const minor = BigInt(match[1]!) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'))
  return minor > 0n ? minor.toString() : null
}

function WalletStatusControls({ userId, status, onChanged }: { userId: string; status: string; onChanged: () => void }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const lock = useRef(false)
  if (status === 'CLOSED') return null
  async function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (lock.current || reason.trim().length < 5) return
    lock.current = true; setBusy(true); setError(null)
    try { await backendPost(`/student-wallet/admin/wallets/${encodeURIComponent(userId)}/status`, { status: status === 'FROZEN' ? 'ACTIVE' : 'FROZEN', reason: reason.trim() }); setReason(''); onChanged() }
    catch (failure) { setError(walletAdminError(failure, 'تعذّر تغيير حالة المحفظة. حدّث التفاصيل ثم أعد المحاولة.')) }
    finally { lock.current = false; setBusy(false) }
  }
  return <section className="etra-wallet-status-controls"><h3>حماية المحفظة</h3><p className="etra-wallet-caption">التجميد يمنع المنح والإنفاق الجديد، مع حفظ السجل والالتزامات السابقة.</p>{error && <p className="etra-admin-wallet-error" role="alert">{error}</p>}<form className="etra-admin-wallet-form" onSubmit={update}><label>سبب تغيير حالة المحفظة<input value={reason} onChange={event => setReason(event.target.value)} minLength={5} maxLength={500} required disabled={busy} placeholder="سبب موثق في سجل التدقيق" /></label><Button type="submit" variant={status === 'FROZEN' ? 'secondary' : 'danger'} disabled={busy || reason.trim().length < 5}>{busy ? 'جارٍ الحفظ…' : status === 'FROZEN' ? 'إلغاء تجميد المحفظة' : 'تجميد المحفظة'}</Button></form></section>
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
    } catch (failure) { setError(walletAdminError(failure, 'تعذّر إرسال الطلب. أعد المحاولة بالبيانات نفسها للتحقق دون تكرار.')) }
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
    } catch (failure) { setError(walletAdminError(failure, 'تعذّر اعتماد الطلب. تحقق من حالته ثم أعد المحاولة.')) }
    finally { lock.current = false; setBusy(false) }
  }
  return <div className="etra-admin-wallet-detail">
    <DashboardResourceState state={wallet} onRetry={wallet.retry} emptyTitle="المحفظة غير موجودة">{data => data && <>
      <p><strong>{user.name}</strong> · <bdi>{user.email}</bdi></p>
      <dl className="etra-wallet-breakdown"><div><dt>متاح حاليًا</dt><dd><WalletMoney value={data.availableMinor} /></dd></div><div><dt>معلّق حاليًا</dt><dd><WalletMoney value={data.pendingMinor} /></dd></div><div><dt>محجوز حاليًا</dt><dd><WalletMoney value={data.reservedMinor} /></dd></div><div><dt>حالة المحفظة</dt><dd>{data.status === 'ACTIVE' ? 'نشطة' : data.status === 'FROZEN' ? 'مجمّدة' : 'مغلقة'}</dd></div></dl>
    </>}</DashboardResourceState>
    {message && <p role="status">{message}</p>}{error && <p role="alert" className="etra-admin-wallet-error">{error}</p>}
    {capabilities.data.canCreateAdjustment && <section>
      {!(capabilities.data.adminCreditsEnabled ?? capabilities.data.creditsEnabled) && <p className="etra-wallet-admin-notice" role="status">منح الأرصدة معطّل حاليًا. يلزم تفعيله بسياسة معتمدة قبل إرسال الطلب.</p>}
      <h3>طلب تسوية</h3><p className="etra-wallet-caption">كل طلب يحتاج سببًا ومرجعًا، ثم موافقة مستقلة. المبلغ بالريال السعودي.</p>
      <form className="etra-admin-wallet-form" onSubmit={createAdjustment}><fieldset className="etra-wallet-detail-fields" disabled={busy || !(capabilities.data.adminCreditsEnabled ?? capabilities.data.creditsEnabled)}>
        <label>المبلغ (ر.س)<input name="amount" inputMode="decimal" maxLength={20} required placeholder="0.00" disabled={busy} onChange={event => setDraftMinor(parseWalletSar(event.target.value))} /></label>
        <label>الاتجاه<select name="direction" value={direction} onChange={event => setDirection(event.target.value as 'CREDIT' | 'DEBIT')} disabled={busy}><option value="CREDIT">إضافة</option><option value="DEBIT">خصم</option></select></label>
        {direction === 'CREDIT' && <label>نوع الإضافة<select value={draftKind} onChange={event => setDraftKind(event.target.value as AdjustmentKind)} disabled={busy}>{(Object.keys(ADJUSTMENT_KINDS) as AdjustmentKind[]).map(kind => <option key={kind} value={kind}>{ADJUSTMENT_KINDS[kind].label}</option>)}</select></label>}
        {(direction === 'DEBIT' || draftKind === 'SETTLEMENT') && <label>الفئة<select name="category" disabled={busy}><option value="PROMOTIONAL">مكافأة ترويجية</option><option value="COMPENSATION">تعويض</option></select></label>}
        <p className="etra-admin-wallet-form__wide etra-wallet-caption">يظهر للطالب: «{ADJUSTMENT_KINDS[direction === 'DEBIT' ? 'SETTLEMENT' : draftKind].label}». سبب التسوية أدناه داخلي ولا يظهر له.
          {wallet.status === 'success' && wallet.data && draftMinor && <> الرصيد المتاح الآن <WalletMoney value={wallet.data.availableMinor} />، وبعد الاعتماد <WalletMoney value={(BigInt(wallet.data.availableMinor) + (direction === 'CREDIT' ? 1n : -1n) * BigInt(draftMinor)).toString()} />.</>}</p>
        <label>المرجع<input name="reference" minLength={3} maxLength={160} required disabled={busy} /></label>
        <label className="etra-admin-wallet-form__wide">سبب التسوية<textarea name="reason" minLength={10} maxLength={500} required rows={3} disabled={busy} /></label>
        <Button type="submit" disabled={busy || !(capabilities.data.adminCreditsEnabled ?? capabilities.data.creditsEnabled)}>{busy ? 'جارٍ الإرسال…' : 'إرسال للموافقة'}</Button></fieldset>
      </form>
    </section>}
    <section><h3>طلبات التسوية</h3><DashboardResourceState state={requests} onRetry={requests.retry} emptyTitle="لا طلبات تسوية">{data => <ul className="etra-admin-wallet-requests">{data.items.filter(request => request.userId === userId).map(request => <li key={request.id}>
      <div><strong>{request.direction === 'CREDIT' ? 'إضافة' : 'خصم'} <WalletMoney value={request.amountMinor} /></strong><p>{request.kind && ADJUSTMENT_KINDS[request.kind] ? `${ADJUSTMENT_KINDS[request.kind].label} — ` : ""}{request.reason}</p><small>{walletDate(request.createdAt)} · {request.status === 'PENDING' ? 'بانتظار الموافقة' : request.status === 'APPROVED' ? 'معتمد' : request.status}</small></div>
      {request.status === 'PENDING' && capabilities.data.canApproveAdjustment && (request.requestedById !== currentUser?.id || capabilities.data.selfApprovalAllowed ? <Button disabled={busy || new Date(request.expiresAt).getTime() <= Date.now()} onClick={() => void approve(request.id)}>اعتماد</Button> : <small>لا يمكنك اعتماد طلب أنشأته بنفسك.</small>)}
    </li>)}</ul>}</DashboardResourceState></section>
    {capabilities.data.canManagePolicies && wallet.status === 'success' && wallet.data && <WalletStatusControls userId={userId} status={wallet.data.status} onChanged={refresh} />}
    <WalletTransactions path={`/student-wallet/admin/wallets/${encodeURIComponent(userId)}/transactions`} inlineDetails />
  </div>
}

function WalletAdjustmentRequests({ onChanged }: { onChanged: () => void }) {
  const capabilities = useStudentWalletCapabilities()
  const user = useBackendUser()
  const requests = useBackendResource<WalletPage<Adjustment>>({ path: '/student-wallet/admin/adjustments', initial: { items: [], nextCursor: null }, isEmpty: value => value.items.length === 0, errorMessage: 'تعذّر تحميل طلبات التسوية.' })
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [error, setError] = useState<string | null>(null)
  async function approve(id: string) {
    if (lock.current) return
    lock.current = true; setBusy(true); setError(null)
    try { await backendPost(`/student-wallet/admin/adjustments/${encodeURIComponent(id)}/approve`, {}); requests.retry(); onChanged() }
    catch (failure) { setError(walletAdminError(failure, 'تعذّر اعتماد التسوية. حدّث القائمة للتحقق من حالتها.')); requests.retry() }
    finally { lock.current = false; setBusy(false) }
  }
  return <section aria-labelledby="adjustment-queue-title"><div className="etra-admin-wallet-section-head"><div><h2 id="adjustment-queue-title">طلبات التسوية الفردية</h2><p>آخر الطلبات لجميع الطلاب، مع فصل الإنشاء عن الاعتماد.</p></div><Button variant="ghost" size="sm" onClick={requests.retry}>تحديث التسويات</Button></div>
    {error && <p className="etra-admin-wallet-error" role="alert">{error}</p>}
    <DashboardResourceState state={requests} onRetry={requests.retry} emptyTitle="لا طلبات تسوية" emptyDescription="ستظهر طلبات الإضافة والخصم الفردية هنا للمراجعة.">{data => <ul className="etra-admin-wallet-requests">{data.items.map(request => <li key={request.id}><div><span className={`etra-wallet-status etra-wallet-status--${request.status.toLowerCase()}`}>{request.status === 'PENDING' ? 'بانتظار الموافقة' : request.status === 'APPROVED' ? 'معتمد' : request.status === 'EXPIRED' ? 'منتهي الصلاحية' : request.status}</span><strong>{request.direction === 'CREDIT' ? 'إضافة' : 'خصم'} <WalletMoney value={request.amountMinor} /></strong><p>{request.reason}</p><small>المرجع: {request.reference} · {walletDate(request.createdAt, true)}</small></div><div>{request.status === 'PENDING' && ((request.requestedById === user?.id && !capabilities.data.selfApprovalAllowed) || request.userId === user?.id ? <small>لا يمكنك اعتماد طلب أنشأته بنفسك أو تستفيد منه.</small> : capabilities.data.canApproveAdjustment && <Button disabled={busy || new Date(request.expiresAt).getTime() <= Date.now()} onClick={() => void approve(request.id)}>اعتماد التسوية</Button>)}</div></li>)}</ul>}</DashboardResourceState>
  </section>
}

type WalletVisibility = { visible: boolean; rolloutCount: number; lastChange: { at: string; by: string | null; reason: string; visible: boolean } | null }

/** Launch switch: one policy manager shows or hides the wallet to students immediately. */
function WalletLaunchSwitch({ canManage, onChanged }: { canManage: boolean; onChanged: () => void }) {
  const state = useBackendResource<WalletVisibility | null>({ path: '/student-wallet/admin/visibility', initial: null, isEmpty: value => value === null, errorMessage: 'تعذّر قراءة حالة ظهور المحفظة.' })
  const [confirming, setConfirming] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const lock = useRef(false)
  async function toggle(event: FormEvent<HTMLFormElement>, next: boolean) {
    event.preventDefault()
    if (lock.current || reason.trim().length < 5) return
    lock.current = true; setBusy(true); setError(null)
    try { await backendPost('/student-wallet/admin/visibility', { visible: next, reason: reason.trim() }); setConfirming(false); setReason(''); state.retry(); onChanged() }
    catch (failure) { setError(walletAdminError(failure, 'تعذّر تغيير ظهور المحفظة. حدّث الحالة ثم أعد المحاولة.')); state.retry() }
    finally { lock.current = false; setBusy(false) }
  }
  return <section className="etra-wallet-launch" aria-labelledby="wallet-launch-title">
    <DashboardResourceState state={state} onRetry={state.retry} emptyTitle="حالة الظهور غير متاحة">{data => data && <>
      <div className="etra-wallet-launch__head">
        <span className={`etra-wallet-launch__icon${data.visible ? ' is-live' : ''}`} aria-hidden>{data.visible ? <Eye size={20} /> : <EyeOff size={20} />}</span>
        <div><h2 id="wallet-launch-title">ظهور المحفظة للطلاب</h2>
          <p><span className={`etra-wallet-status ${data.visible ? 'etra-wallet-status--active' : 'etra-wallet-status--closed'}`} role="status">{data.visible ? (data.rolloutCount ? `ظاهرة لقائمة تجريبية (${data.rolloutCount} طالب)` : 'ظاهرة لجميع الطلاب') : 'مخفية عن الطلاب'}</span></p>
          <p className="etra-wallet-caption">{data.visible ? 'يرى الطلاب صفحة محفظتي، وتصلهم إشعارات الرصيد، ويمكنهم الشراء بالرصيد إن كانت سياسة الشراء مفعلة.' : 'لا تظهر صفحة المحفظة ولا رابطها للطلاب، ولا يمكن الدفع بها، وتُؤجل إشعارات الرصيد حتى الإظهار. يمكن تجهيز الأرصدة والمنح من هذه اللوحة قبل الإعلان.'}</p>
          {data.lastChange && <p className="etra-wallet-caption">آخر تغيير: {data.lastChange.visible ? 'إظهار' : 'إخفاء'} بواسطة {data.lastChange.by ?? 'موظف'} · {walletDate(data.lastChange.at, true)} · {data.lastChange.reason}</p>}
        </div>
        {canManage && !confirming && <Button variant={data.visible ? 'danger' : 'primary'} disabled={busy} onClick={() => { setConfirming(true); setReason(''); setError(null) }}>{data.visible ? 'إخفاء المحفظة عن الطلاب' : 'إظهار المحفظة للطلاب'}</Button>}
      </div>
      {error && <p className="etra-admin-wallet-error" role="alert">{error}</p>}
      {canManage && confirming && <form className="etra-admin-wallet-form etra-wallet-stop-form" onSubmit={event => void toggle(event, !data.visible)}>
        <label className="etra-admin-wallet-form__wide">سبب {data.visible ? 'الإخفاء' : 'الإظهار'}<textarea value={reason} onChange={event => setReason(event.target.value)} minLength={5} maxLength={500} rows={2} required disabled={busy} placeholder={data.visible ? 'مثال: إيقاف مؤقت للمراجعة' : 'مثال: إطلاق المحفظة رسميًا'} /></label>
        <p className="etra-admin-wallet-form__wide etra-wallet-caption">{data.visible ? 'تختفي المحفظة فورًا عن جميع الطلاب. الأرصدة والسجل محفوظان ولا يتغيران.' : `تظهر المحفظة فورًا ${data.rolloutCount ? `للقائمة التجريبية (${data.rolloutCount} طالب)` : 'لجميع الطلاب'}، وتُرسل إشعارات الرصيد المؤجلة.`}</p>
        <div className="etra-admin-wallet-form__wide etra-wallet-form-footer"><Button type="button" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>تراجع</Button><Button type="submit" variant={data.visible ? 'danger' : 'primary'} disabled={busy || reason.trim().length < 5}>{busy ? 'جارٍ التطبيق…' : data.visible ? 'تأكيد الإخفاء' : 'تأكيد الإظهار'}</Button></div>
      </form>}
    </>}</DashboardResourceState>
  </section>
}

/** One-person emergency stop of every money switch; reactivation requires an explicit policy save. */
function WalletEmergencyStop({ onChanged }: { onChanged: () => void }) {
  const [confirming, setConfirming] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const lock = useRef(false)
  async function stop(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (lock.current || reason.trim().length < 5) return
    lock.current = true; setBusy(true); setError(null); setMessage(null)
    try {
      const result = await backendPost<{ stopped: string[] }>('/student-wallet/admin/emergency-stop', { reason: reason.trim() })
      setMessage(result.stopped.length ? `أُوقفت ${result.stopped.length} من الحركات المالية فورًا. يمكن إعادة التشغيل بحفظ سياسة جديدة من الأدمن.` : 'لم يكن هناك أي حركة مالية مفعّلة.')
      setConfirming(false); setReason(''); onChanged()
    } catch (failure) { setError(walletAdminError(failure, 'تعذّر تنفيذ الإيقاف الطارئ. أعد المحاولة فورًا.')) }
    finally { lock.current = false; setBusy(false) }
  }
  return <section className="etra-wallet-emergency" aria-labelledby="wallet-emergency-title">
    <div className="etra-admin-wallet-section-head"><div><h2 id="wallet-emergency-title">إيقاف طارئ</h2><p>يوقف فورًا منح الأرصدة والشراء بالمحفظة والكاش باك وكل الحركات المالية، بقرار موظف واحد. الأرصدة والسجل لا تتغير، وظهور المحفظة لا يتأثر.</p></div>{!confirming && <Button variant="danger" disabled={busy} onClick={() => { setConfirming(true); setReason(''); setMessage(null) }}>إيقاف كل الحركات المالية</Button>}</div>
    {error && <p className="etra-admin-wallet-error" role="alert">{error}</p>}{message && <p className="etra-wallet-admin-success" role="status">{message}</p>}
    {confirming && <form className="etra-admin-wallet-form etra-wallet-stop-form" onSubmit={event => void stop(event)}>
      <label className="etra-admin-wallet-form__wide">سبب الإيقاف الطارئ<textarea value={reason} onChange={event => setReason(event.target.value)} minLength={5} maxLength={500} rows={2} required disabled={busy} placeholder="مثال: نشاط مشبوه قيد التحقق" /></label>
      <div className="etra-admin-wallet-form__wide etra-wallet-form-footer"><Button type="button" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>تراجع</Button><Button type="submit" variant="danger" disabled={busy || reason.trim().length < 5}>{busy ? 'جارٍ الإيقاف…' : 'تأكيد الإيقاف الطارئ'}</Button></div>
    </form>}
  </section>
}

type WalletTab = 'overview' | 'grants' | 'approvals' | 'reports' | 'reviews' | 'policies'

/** A refresh resets the resource to its fail-closed default while loading. Keep the last
 * confirmed permissions meanwhile so the open section (and its messages) is not unmounted;
 * a failed refresh still falls back to the disabled default. */
function useStableWalletCapabilities() {
  const live = useStudentWalletCapabilities()
  const [confirmed, setConfirmed] = useState(live.data)
  useEffect(() => { if (live.status === 'success') setConfirmed(live.data) }, [live.status, live.data])
  return live.status === 'loading' ? { ...live, data: confirmed } : live
}

export function AdminWallet() {
  const capabilities = useStableWalletCapabilities()
  const [tab, setTab] = useState<WalletTab>('overview')
  const [policyEpoch, setPolicyEpoch] = useState(0)
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState<string | null>(null)
  const [history, setHistory] = useState<Array<string | null>>([])
  const [selected, setSelected] = useState<AdminWalletRow['user'] | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const reports = useBackendResource<{ asOf: string; currency: 'SAR'; balances: Array<{ category: string; bucket: string; amountMinor: string }>; walletCount: number } | null>({
    path: capabilities.data.canReadReports === false ? null : '/student-wallet/admin/reports', initial: null, isEmpty: value => value === null, errorMessage: 'تعذّر تحميل ملخص الالتزامات الحالية.',
  })
  const wallets = useBackendResource<WalletPage<AdminWalletRow>>({
    path: `/student-wallet/admin/wallets?limit=20&q=${encodeURIComponent(query)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    initial: { items: [], nextCursor: null }, isEmpty: value => value.items.length === 0, errorMessage: 'تعذّر تحميل محافظ الطلاب.',
  })
  function refresh() { wallets.retry(); reports.retry(); capabilities.retry(); setRefreshKey(value => value + 1) }
  const tabs: { id: WalletTab; title: string; allowed: boolean }[] = [
    { id: 'overview', title: 'نظرة عامة', allowed: true },
    { id: 'grants', title: 'إضافة رصيد', allowed: Boolean(capabilities.data.canCreateCredit ?? capabilities.data.canCreateAdjustment) },
    { id: 'approvals', title: 'الموافقات', allowed: Boolean(capabilities.data.canReadDetails || capabilities.data.canApproveAdjustment || capabilities.data.canCreateAdjustment) },
    { id: 'reports', title: 'التقارير', allowed: Boolean(capabilities.data.canReadReports) },
    { id: 'reviews', title: 'مراجعات الدفع', allowed: Boolean(capabilities.data.canReadDetails) },
    { id: 'policies', title: 'السياسات', allowed: Boolean(capabilities.data.canManagePolicies) },
  ]
  const canSeeGrantRequests = Boolean(capabilities.data.canReadDetails || capabilities.data.canApproveAdjustment || capabilities.data.canCreateAdjustment)
  return <Container><div className="etra-admin-wallet" dir="rtl">
    <PageHeader title="محافظ الطلاب" subtitle="إدارة الأرصدة والمنح والموافقات من مكان واحد." actions={<><Button variant="ghost" onClick={refresh} aria-label="تحديث لوحة المحفظة"><RefreshCw size={17} aria-hidden /></Button>{(capabilities.data.canCreateCredit ?? capabilities.data.canCreateAdjustment) && <Button onClick={() => setTab('grants')}><Gift size={18} aria-hidden />إضافة رصيد</Button>}</>} />
    <nav className="etra-wallet-admin-tabs" role="tablist" aria-label="أقسام إدارة المحفظة" onKeyDown={event => {
      const visible = tabs.filter(item => item.allowed)
      const index = visible.findIndex(item => item.id === tab)
      let next = index
      if (event.key === 'ArrowLeft') next = (index + 1) % visible.length
      else if (event.key === 'ArrowRight') next = (index - 1 + visible.length) % visible.length
      else if (event.key === 'Home') next = 0
      else if (event.key === 'End') next = visible.length - 1
      else return
      event.preventDefault(); setTab(visible[next]!.id); document.getElementById(`wallet-tab-${visible[next]!.id}`)?.focus()
    }}>{tabs.filter(item => item.allowed).map(item => <button id={`wallet-tab-${item.id}`} key={item.id} type="button" role="tab" tabIndex={tab === item.id ? 0 : -1} aria-selected={tab === item.id} aria-controls={`wallet-panel-${item.id}`} onClick={() => setTab(item.id)}>{item.title}</button>)}</nav>
    <div role="tabpanel" id={`wallet-panel-${tab}`} aria-labelledby={`wallet-tab-${tab}`} className="etra-wallet-admin-tab-content">
      {tab === 'overview' && <>
        <Card className="etra-wallet-admin-panel etra-wallet-launch-card"><WalletLaunchSwitch canManage={Boolean(capabilities.data.canManagePolicies)} onChanged={refresh} /></Card>
        <section className="etra-wallet-admin-overview" aria-labelledby="wallet-overview-title">
          <div className="etra-wallet-admin-overview__balances"><div className="etra-admin-wallet-section-head"><h2 id="wallet-overview-title">الالتزامات الحالية</h2><span className="etra-wallet-status">لقطة حالية</span></div>
            <DashboardResourceState state={reports} onRetry={reports.retry} emptyTitle="لا يوجد ملخص متاح" emptyDescription="لا نعرض أرصدة تقديرية عند غياب البيانات.">{report => report && <><dl className="etra-wallet-admin-balance-strip">{([{ bucket: 'AVAILABLE', title: 'متاح للاستخدام', icon: ArrowUpRight }, { bucket: 'RESERVED', title: 'محجوز لطلبات', icon: LockKeyhole }, { bucket: 'PENDING', title: 'مكافآت معلّقة', icon: Clock3 }] as const).map(item => <div key={item.bucket}><item.icon size={18} aria-hidden /><dt>{item.title}</dt><dd><WalletMoney value={report.balances.filter(balance => balance.bucket === item.bucket).reduce((sum, balance) => sum + BigInt(balance.amountMinor), 0n).toString()} /></dd></div>)}</dl><div className="etra-wallet-admin-asof"><span>{report.walletCount} محفظة في النظام</span><span>آخر قراءة {walletDate(report.asOf, true)}</span></div><p className="etra-wallet-caption">أرصدة حالية؛ لا تمثل إيرادات فترة تاريخية.</p></>}</DashboardResourceState>
          </div>
        </section>
        {!(capabilities.data.adminCreditsEnabled ?? capabilities.data.creditsEnabled) && (capabilities.data.canCreateCredit ?? capabilities.data.canCreateAdjustment) && <div className="etra-wallet-admin-notice"><ShieldCheck size={21} aria-hidden /><div><strong>منح الأرصدة معطّل حاليًا</strong><p>خيار إضافة الرصيد متاح في اللوحة، لكن الإرسال يحتاج سياسة منح معتمدة.</p></div><Button variant="ghost" size="sm" onClick={() => setTab(capabilities.data.canManagePolicies ? 'policies' : 'grants')}>{capabilities.data.canManagePolicies ? 'مراجعة السياسات' : 'عرض خيارات الإضافة'}<ArrowLeft size={15} aria-hidden /></Button></div>}
        <Card className="etra-wallet-admin-panel etra-wallet-admin-wallets"><div className="etra-admin-wallet-section-head"><div><h2>محافظ الطلاب</h2><p>عرض الرصيد والحركة المالية لكل محفظة منشأة.</p></div>{(capabilities.data.canCreateCredit ?? capabilities.data.canCreateAdjustment) && <Button variant="secondary" size="sm" onClick={() => setTab('grants')}>إضافة لطالب جديد<ArrowLeft size={15} aria-hidden /></Button>}</div>
          <form className="etra-wallet-filters" onSubmit={event => { event.preventDefault(); setQuery(String(new FormData(event.currentTarget).get('q') ?? '').trim()); setCursor(null); setHistory([]) }}><label>البحث عن طالب<input name="q" type="search" maxLength={100} placeholder="اسم الطالب أو بريده الإلكتروني" /></label><Button type="submit" variant="secondary">بحث</Button></form>
          <DashboardResourceState state={wallets} onRetry={wallets.retry} emptyTitle={query ? 'لا محافظ تطابق البحث' : 'لا محافظ بعد'} emptyDescription="يمكن إضافة رصيد لطالب حتى إن لم تُنشأ له محفظة من قسم إضافة رصيد.">
            {data => <div className="etra-wallet-table-wrap"><table className="etra-admin-wallet-table etra-wallet-wallets-table"><thead><tr><th scope="col">الطالب</th><th scope="col">المتاح</th><th scope="col">المحجوز</th><th scope="col">المعلّق</th><th scope="col">الحالة</th><th scope="col"><span className="etra-wallet-visually-hidden">التفاصيل</span></th></tr></thead><tbody>{data.items.map(wallet => <tr key={wallet.user.id}><td><button type="button" className="etra-wallet-student-link" onClick={() => setSelected(wallet.user)}><span className="etra-wallet-avatar" aria-hidden>{wallet.user.name.slice(0, 1)}</span><span><strong>{wallet.user.name}</strong><small><bdi>{wallet.user.email}</bdi></small></span></button></td><td><WalletMoney value={wallet.availableMinor} /></td><td><WalletMoney value={wallet.reservedMinor} /></td><td><WalletMoney value={wallet.pendingMinor} /></td><td><span className={`etra-wallet-status etra-wallet-status--${wallet.status.toLowerCase()}`}>{wallet.status === 'ACTIVE' ? 'نشطة' : wallet.status === 'FROZEN' ? 'مجمّدة' : 'مغلقة'}</span></td><td><button className="etra-wallet-row-open" type="button" aria-label="فتح تفاصيل المحفظة" onClick={() => setSelected(wallet.user)}><ArrowLeft size={17} aria-hidden /></button></td></tr>)}</tbody></table></div>}
          </DashboardResourceState>
          <div className="etra-wallet-pagination">{history.length > 0 && <Button variant="ghost" onClick={() => { setCursor(history[history.length - 1] ?? null); setHistory(history.slice(0, -1)) }}>السابق</Button>}{wallets.status === 'success' && wallets.data.nextCursor && <Button variant="secondary" onClick={() => { setHistory([...history, cursor]); setCursor(wallets.data.nextCursor) }}>التالي</Button>}</div>
        </Card>
      </>}
      {tab === 'grants' && (capabilities.data.canCreateCredit ?? capabilities.data.canCreateAdjustment) && <Card className="etra-wallet-admin-panel"><WalletGrantComposer capabilities={capabilities.data} onStudent={setSelected} onChanged={refresh} onPolicies={() => setTab('policies')} /></Card>}
      {tab === 'approvals' && canSeeGrantRequests && <div className="etra-wallet-admin-panel-stack">{capabilities.data.canReadDetails && <Card className="etra-wallet-admin-panel"><WalletGrantRequests key={refreshKey} capabilities={capabilities.data} onChanged={() => { wallets.retry(); reports.retry() }} /></Card>}<Card className="etra-wallet-admin-panel"><WalletAdjustmentRequests onChanged={refresh} /></Card><div className="etra-wallet-admin-note"><ListChecks size={20} aria-hidden /><p>إنشاء الطلب لا ينقل أي رصيد. الاعتماد ينفذه موظف آخر، وتبقى كل حركة محفوظة في دفتر المحفظة.</p></div></div>}
      {tab === 'reports' && capabilities.data.canReadReports && <WalletReportsPanel />}
      {tab === 'reviews' && capabilities.data.canReadDetails && <div className="etra-wallet-admin-panel-stack"><WalletHoldsPanel capabilities={capabilities.data} /><LatePaymentsPanel capabilities={capabilities.data} /></div>}
      {tab === 'policies' && capabilities.data.canManagePolicies && <div className="etra-wallet-admin-panel-stack"><WalletCashbackCourses key={refreshKey} onSubmitted={() => setPolicyEpoch(value => value + 1)} /><WalletPolicies key={policyEpoch} onChanged={refresh} /><Card className="etra-wallet-admin-panel"><WalletEmergencyStop onChanged={refresh} /></Card></div>}
    </div>
    <Modal open={selected !== null} title="تفاصيل محفظة الطالب" size="lg" onClose={() => setSelected(null)}>{selected && <WalletAdminDetail key={selected.id} user={selected} onChanged={refresh} />}</Modal>
  </div></Container>
}

