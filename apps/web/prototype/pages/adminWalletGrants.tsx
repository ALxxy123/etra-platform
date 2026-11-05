import { useRef, useState, type FormEvent } from 'react'
import { Check, CheckCheck, ChevronLeft, Gift, Search, ShieldCheck, Users, X } from 'lucide-react'
import { Button } from '../components/Button/Button'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { backendErrorMessage, backendPost, useBackendUser } from '../lib/backendClient'
import { useBackendResource } from '../lib/useBackendResource'
import type { StudentWalletCapabilities } from '../lib/studentWalletAvailability'
import { WalletMoney, walletDate } from './studentWallet'

type Recipient = { id: string; fullName: string; email: string }
type GrantKind = 'GIFT' | 'COMPETITION' | 'COMPENSATION' | 'SPECIAL'
export type GrantCampaign = {
  id: string; status: 'DRAFT' | 'PENDING' | 'APPROVED' | 'PROCESSING' | 'COMPLETED' | 'REVIEW' | 'EXPIRED' | 'CANCELLED' | 'CLOSED'
  audience: 'SELECTED' | 'ALL'; amountMinor: string; totalMinor: string; recipientCount: number
  completedCount: number; failedCount: number; cancelledCount?: number; cancelReason?: string | null; requestedById: string; approvedById: string | null
  kind: GrantKind; reason: string; reference: string; createdAt: string; expiresAt: string; lastError?: string | null
  sampleRecipients: Recipient[]; canSubmit?: boolean; excludedCount?: number; exclusionReason?: string | null; limits: { dailyLimitMinor: string; remainingMinor: string }
}
const KINDS: Record<GrantKind, string> = { GIFT: 'هدية من إدارة إترا', COMPETITION: 'جائزة مسابقة إترا', COMPENSATION: 'تعويض من إدارة إترا', SPECIAL: 'مكافأة خاصة من إترا' }
const STATUSES: Record<GrantCampaign['status'], string> = { DRAFT: 'معاينة', PENDING: 'بانتظار الموافقة', APPROVED: 'معتمد', PROCESSING: 'قيد التنفيذ', COMPLETED: 'مكتمل', REVIEW: 'يحتاج متابعة', EXPIRED: 'منتهي الصلاحية', CANCELLED: 'ملغى قبل الاعتماد', CLOSED: 'أُغلق المتبقي' }
/** Server wallet errors are stable codes; staff read the Arabic meaning, never the code. */
const WALLET_ERRORS: Record<string, string> = {
  INVALID_WALLET_INPUT: 'تحقق من القيم المدخلة، واكتب سببًا واضحًا من 5 أحرف على الأقل.',
  DAILY_ADJUSTMENT_LIMIT: 'يتجاوز الحد اليومي لمقدم الطلب (يشمل التسويات الفردية والمنح الجماعية).',
  SENIOR_STEP_UP_REQUIRED: 'المبلغ لكل طالب يتجاوز 1000 ر.س ويحتاج اعتمادًا أعلى غير متاح حاليًا.',
  INDEPENDENT_APPROVAL_REQUIRED: 'يلزم موظف مستقل: لا يعتمد مقدم الطلب أو أحد المستفيدين.',
  GRANT_ORIGINAL_APPROVER_REQUIRED: 'يستكمل التنفيذ الموظف الذي اعتمد الطلب فقط.',
  GRANT_INELIGIBLE_RECIPIENT: 'أحد الطلاب غير مؤهل حاليًا (حساب غير نشط أو ليس طالبًا أو خارج نطاق التفعيل).',
  GRANT_NO_ELIGIBLE_RECIPIENTS: 'لا يوجد طلاب مؤهلون لهذا المنح حاليًا.',
  GRANT_RECIPIENT_LIMIT: 'عدد المستفيدين يتجاوز 10,000 طالب في الطلب الواحد.',
  GRANT_EXPIRED: 'انتهت صلاحية الطلب أو المعاينة؛ أنشئ معاينة جديدة.',
  GRANT_ALREADY_SUBMITTED: 'أُرسلت هذه المعاينة سابقًا. حدّث قائمة الطلبات.',
  GRANT_ALREADY_FINAL: 'الطلب منتهٍ (مكتمل أو ملغى أو مغلق) ولا يقبل إجراءً جديدًا.',
  GRANT_NOT_FOUND: 'لم يُعثر على الطلب. حدّث القائمة.',
  IDEMPOTENCY_CONFLICT: 'مفتاح الإرسال استُخدم لطلب آخر. أعد المعاينة ثم أرسل.',
  SELF_AWARD_FORBIDDEN: 'لا يمكنك منح رصيد لنفسك.',
  WALLET_CREDITSENABLED_DISABLED: 'منح الأرصدة معطّل بسياسة المحفظة.',
  WALLET_FROZEN: 'محفظة الطالب مجمّدة.',
  WALLET_OWNER_INACTIVE: 'حساب الطالب غير نشط.',
  WALLET_BUSY: 'المحفظة مشغولة بعملية أخرى. أعد المحاولة بعد لحظات.',
  GRANT_EXECUTION_FAILED: 'تعذّرت إضافة الرصيد لهذا الطالب؛ لم يُسجل أي مبلغ له.',
  ADJUSTMENT_INELIGIBLE_RECIPIENT: 'التسوية لحسابات الطلاب فقط، والإضافة تتطلب حسابًا نشطًا.',
  REQUESTER_NO_LONGER_AUTHORIZED: 'مقدم الطلب لم يعد يملك صلاحية المحفظة أو حسابه غير نشط؛ لا يمكن اعتماد طلبه.',
  POLICY_STALE: 'تغيّر هذا الإعداد بعد إنشاء الطلب (مثل إيقاف طارئ). أنشئ طلبًا جديدًا بالقيمة الحالية.',
  POLICY_EXPIRED: 'انتهت صلاحية طلب السياسة؛ أنشئ طلبًا جديدًا.',
  PROVIDER_AND_COMPLIANCE_RELEASE_REVIEW_REQUIRED: 'هذا الإعداد مغلق حتى اكتمال تحقق مزود الدفع والمراجعة النظامية.',
  PROVIDER_FINALITY_EVIDENCE_REQUIRED: 'يلزم مرجع دليل التحقق من مزود الدفع قبل هذا الإعداد.',
  POLICY_REASON_REQUIRED: 'اكتب سببًا واضحًا للتغيير من 5 إلى 500 حرف.',
  INVALID_WALLET_POLICY: 'قيمة الإعداد غير صالحة. راجع الحدود المسموحة.',
  ADJUSTMENT_EXPIRED: 'انتهت صلاحية طلب التسوية (24 ساعة) أو لم يعد بانتظار الموافقة؛ أنشئ طلبًا جديدًا.',
  ADJUSTMENT_NOT_FOUND: 'لم يُعثر على طلب التسوية. حدّث القائمة.',
  INVALID_ADJUSTMENT_KIND: 'نوع التسوية لا يناسب الفئة أو الاتجاه المختار.',
  EXTERNAL_REFUND_TO_WALLET_DISABLED: 'لا يمكن إضافة رصيد من فئة الاسترجاع يدويًا.',
  INSUFFICIENT_AVAILABLE_BALANCE: 'رصيد الطالب المتاح لا يكفي لهذا الخصم.',
  WALLET_PERMISSION_REQUIRED: 'لا تملك صلاحية هذا الاتجاه (إضافة أو خصم).',
  IDEMPOTENCY_KEY_REQUIRED: 'تعذّر إرسال الطلب. حدّث الصفحة ثم أعد المحاولة.',
  WALLET_RECONCILIATION_FAILED: 'لا يمكن إلغاء التجميد: مطابقة دفتر المحفظة كشفت اختلافًا يحتاج مراجعة.',
  WALLET_NOT_FOUND: 'لا توجد محفظة لهذا الحساب.',
}
export function walletAdminError(failure: unknown, fallback: string) {
  const message = backendErrorMessage(failure, fallback)
  return WALLET_ERRORS[message] ?? message
}
const walletErrorLabel = (code: string) => WALLET_ERRORS[code] ?? code
function parseAmount(raw: string) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(raw.trim())
  if (!match) return null
  const value = BigInt(match[1]!) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'))
  return value > 0n && value <= 100_000_000_000n ? value.toString() : null
}

export function WalletGrantComposer({ capabilities, onStudent, onChanged, onPolicies }: {
  capabilities: StudentWalletCapabilities; onStudent: (student: { id: string; name: string; email: string }) => void
  onChanged: () => void; onPolicies: () => void
}) {
  const [scope, setScope] = useState<'SINGLE' | 'SELECTED' | 'ALL'>('SINGLE')
  const [selected, setSelected] = useState<Recipient[]>([])
  const [query, setQuery] = useState<string | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const [amount, setAmount] = useState('')
  const [kind, setKind] = useState<GrantKind>('GIFT')
  const [reason, setReason] = useState('')
  const [reference, setReference] = useState('')
  const [preview, setPreview] = useState<GrantCampaign | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const lock = useRef(false)
  const attempt = useRef<{ previewId: string; key: string } | null>(null)
  const students = useBackendResource<{ items: Recipient[]; nextCursor: string | null }>({
    path: query !== null && scope !== 'ALL' ? `/student-wallet/admin/recipients?limit=20&q=${encodeURIComponent(query)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}` : null,
    initial: { items: [], nextCursor: null }, isEmpty: value => value.items.length === 0, errorMessage: 'تعذّر تحميل الطلاب. أعد البحث.'
  })
  function invalidate() { setPreview(null); attempt.current = null; setMessage(null) }
  function changeScope(value: typeof scope) { setScope(value); setSelected([]); setCursor(null); invalidate() }
  async function makePreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (lock.current || !(capabilities.adminCreditsEnabled ?? capabilities.creditsEnabled)) return
    const amountMinor = parseAmount(amount)
    if (!amountMinor) { setError('أدخل مبلغًا موجبًا بالريال حتى منزلتين عشريتين.'); return }
    if (scope !== 'ALL' && !selected.length) { setError('اختر طالبًا واحدًا على الأقل.'); return }
    lock.current = true; setBusy(true); setError(null); setMessage(null); setPreview(null)
    try {
      const result = await backendPost<GrantCampaign>('/student-wallet/admin/grants/preview', {
        audience: scope === 'ALL' ? 'ALL' : 'SELECTED', ...(scope !== 'ALL' ? { userIds: selected.map(student => student.id) } : {}), amountMinor, kind, reason: reason.trim(), reference: reference.trim(),
      })
      setPreview(result); attempt.current = { previewId: result.id, key: crypto.randomUUID() }
    } catch (failure) { setError(walletAdminError(failure, 'تعذّرت معاينة المنح. تحقق من المستفيدين والمبلغ والحد اليومي ثم أعد المحاولة.')) }
    finally { lock.current = false; setBusy(false) }
  }
  async function submit() {
    if (lock.current || !preview || !(capabilities.adminCreditsEnabled ?? capabilities.creditsEnabled) || new Date(preview.expiresAt).getTime() <= Date.now() || preview.canSubmit === false || BigInt(preview.totalMinor) > BigInt(preview.limits.remainingMinor)) return
    if (attempt.current?.previewId !== preview.id) attempt.current = { previewId: preview.id, key: crypto.randomUUID() }
    lock.current = true; setBusy(true); setError(null); setMessage(null)
    try {
      await backendPost('/student-wallet/admin/grants', { previewId: preview.id }, true, { idempotencyKey: attempt.current.key })
      setMessage('أُرسل طلب المنح للموافقة المستقلة. لم يُضف أي مبلغ قبل الاعتماد.')
      setPreview(null); attempt.current = null; setSelected([]); setAmount(''); setReason(''); setReference(''); onChanged()
    } catch (failure) { setError(walletAdminError(failure, 'تعذّر تأكيد الطلب. أعد المحاولة دون تغيير المعاينة للتحقق دون تكرار.')) }
    finally { lock.current = false; setBusy(false) }
  }
  const disabled = !(capabilities.adminCreditsEnabled ?? capabilities.creditsEnabled)
  return <section className="etra-wallet-grant-composer" aria-labelledby="wallet-grant-title">
    <div className="etra-admin-wallet-section-head"><div><h2 id="wallet-grant-title">إضافة رصيد للطلاب</h2><p>اختر المستفيدين، راجع المبلغ، ثم أرسل الطلب إلى موظف آخر لاعتماده.</p></div><Gift size={24} aria-hidden /></div>
    {disabled && <div className="etra-wallet-admin-notice" role="status"><ShieldCheck size={20} aria-hidden /><div><strong>منح الأرصدة معطّل حاليًا</strong><p>يمكنك استعراض الخيارات. يلزم اعتماد تفعيل «السماح بمنح الأرصدة» من سياسات المحفظة قبل إرسال طلب مالي.</p>{capabilities.canManagePolicies && <Button variant="ghost" size="sm" onClick={onPolicies}>فتح سياسات المحفظة <ChevronLeft size={15} aria-hidden /></Button>}</div></div>}
    <fieldset className="etra-wallet-scope" disabled={busy}><legend>المستفيدون من الإضافة</legend>
      {([{ value: 'SINGLE', title: 'طالب واحد', description: 'إضافة أو تسوية فردية', icon: Gift }, { value: 'SELECTED', title: 'طلاب محددون', description: 'اختر قائمة المستفيدين', icon: CheckCheck }, { value: 'ALL', title: 'جميع الطلاب', description: 'الطلاب المؤهلون وقت المعاينة', icon: Users }] as const).map(option => <label key={option.value} className={scope === option.value ? 'is-selected' : ''}><input type="radio" name="grant-scope" checked={scope === option.value} onChange={() => changeScope(option.value)} /><option.icon size={21} aria-hidden /><span><strong>{option.title}</strong><small>{option.description}</small></span>{scope === option.value && <Check className="etra-wallet-scope__check" size={17} aria-hidden />}</label>)}
    </fieldset>
    {error && <p className="etra-admin-wallet-error" role="alert">{error}</p>}{message && <p className="etra-wallet-admin-success" role="status"><Check size={18} aria-hidden />{message}</p>}
    {scope !== 'ALL' ? <div className="etra-wallet-recipient-picker">
      <form className="etra-wallet-filters" onSubmit={event => { event.preventDefault(); setQuery(String(new FormData(event.currentTarget).get('student') ?? '').trim()); setCursor(null) }}>
        <label>اسم الطالب أو بريده<input name="student" type="search" maxLength={100} minLength={2} required placeholder="ابحث بالاسم أو البريد الإلكتروني" disabled={busy} /></label><Button type="submit" variant="secondary" disabled={busy}><Search size={16} aria-hidden />بحث عن طالب</Button>
      </form>
      <p className="etra-wallet-caption">يشمل البحث الطلاب الذين لم تُنشأ لهم محفظة بعد.</p>
      {selected.length > 0 && <div className="etra-wallet-selected-students" aria-label="الطلاب المحددون">{selected.map(student => <button type="button" key={student.id} disabled={busy} onClick={() => { setSelected(selected.filter(item => item.id !== student.id)); invalidate() }} aria-label={`إزالة ${student.fullName}`}><span>{student.fullName}</span><X size={14} aria-hidden /></button>)}<small>{selected.length} محدد</small></div>}
      {query !== null && <DashboardResourceState state={students} onRetry={students.retry} emptyTitle="لم نجد طالبًا يطابق البحث">{data => <>
        <ul className="etra-wallet-recipient-results">{data.items.map(student => <li key={student.id}><button type="button" disabled={busy || selected.some(item => item.id === student.id)} onClick={() => {
          if (scope === 'SINGLE') { onStudent({ id: student.id, name: student.fullName, email: student.email }); return }
          setSelected([...selected, student]); invalidate()
        }}><span className="etra-wallet-avatar" aria-hidden>{student.fullName.slice(0, 1)}</span><span><strong>{student.fullName}</strong><small><bdi>{student.email}</bdi></small></span><span className="etra-wallet-recipient-action">{selected.some(item => item.id === student.id) ? 'محدد' : scope === 'SINGLE' ? 'اختيار الطالب' : 'إضافة للقائمة'}<ChevronLeft size={16} aria-hidden /></span></button></li>)}</ul>
        <div className="etra-wallet-pagination">{cursor && <Button variant="ghost" size="sm" onClick={() => setCursor(null)}>بداية النتائج</Button>}{data.nextCursor && <Button variant="ghost" size="sm" onClick={() => setCursor(data.nextCursor)}>نتائج أخرى</Button>}</div>
      </>}</DashboardResourceState>}
    </div> : <div className="etra-wallet-all-audience"><Users size={28} aria-hidden /><div><strong>قائمة ثابتة عند المعاينة</strong><p>يحدد الخادم الطلاب النشطين المؤهلين ويستبعد الحسابات غير المؤهلة. راجع العدد والإجمالي قبل الإرسال؛ لا تتغير القائمة بانضمام طلاب جدد بعد المعاينة.</p></div></div>}
    {scope !== 'SINGLE' && <form className="etra-admin-wallet-form etra-wallet-grant-fields" onSubmit={makePreview} onChange={invalidate}>
      <label>المبلغ لكل طالب (ر.س)<input inputMode="decimal" maxLength={16} required placeholder="0.00" value={amount} onChange={event => setAmount(event.target.value)} disabled={busy || disabled} /></label>
      <label>نوع الإضافة الجماعية<select value={kind} onChange={event => setKind(event.target.value as GrantKind)} disabled={busy || disabled}>{Object.entries(KINDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label>مرجع المنح<input value={reference} onChange={event => setReference(event.target.value)} minLength={1} maxLength={180} required placeholder="مثال: مكافآت إكمال البرنامج" disabled={busy || disabled} /></label>
      <label>سبب إضافة الرصيد<textarea value={reason} onChange={event => setReason(event.target.value)} minLength={5} maxLength={500} required rows={2} placeholder="سبب موثق يساعد الموظف الآخر على مراجعة الطلب" disabled={busy || disabled} /></label>
      <div className="etra-admin-wallet-form__wide etra-wallet-form-footer"><p><ShieldCheck size={17} aria-hidden /> لا يتغير الرصيد في مرحلة المعاينة.</p><Button type="submit" disabled={busy || disabled || (scope === 'SELECTED' && selected.length === 0)}>{busy ? 'جارٍ المعالجة…' : 'معاينة المنح'}<ChevronLeft size={17} aria-hidden /></Button></div>
    </form>}
    {preview && <section className="etra-wallet-grant-preview" aria-labelledby="grant-preview-title"><div className="etra-admin-wallet-section-head"><div><h3 id="grant-preview-title">راجع طلب المنح</h3><p>القائمة والمبالغ أدناه محسوبة من الخادم.</p></div><ShieldCheck size={22} aria-hidden /></div>
      <dl><div><dt>عدد المستفيدين</dt><dd>{preview.recipientCount} طالب</dd></div><div><dt>لكل طالب</dt><dd><WalletMoney value={preview.amountMinor} /></dd></div><div><dt>إجمالي المنح</dt><dd><WalletMoney value={preview.totalMinor} /></dd></div><div><dt>المتبقي من حدك اليومي</dt><dd><WalletMoney value={preview.limits.remainingMinor} /></dd></div></dl>
      <p className="etra-wallet-caption">الحد اليومي <WalletMoney value={preview.limits.dailyLimitMinor} /> يشمل طلباتك الفردية والجماعية. تُراجع الأهلية والحدود مجددًا عند الاعتماد.</p>
      {Boolean(preview.excludedCount) && <p className="etra-wallet-caption">استُبعد {preview.excludedCount} من الطلاب لعدم الأهلية وفق حالة المحفظة أو نطاق التفعيل. الإرسال يشمل العدد المؤهل المعروض فقط.</p>}
      {preview.sampleRecipients.length > 0 && <div className="etra-wallet-preview-recipients"><strong>عينة من المستفيدين</strong><p>{preview.sampleRecipients.map(student => student.fullName).join('، ')}{preview.recipientCount > preview.sampleRecipients.length ? `، و${preview.recipientCount - preview.sampleRecipients.length} آخرين` : ''}</p></div>}
      {BigInt(preview.totalMinor) > BigInt(preview.limits.remainingMinor) && <p className="etra-admin-wallet-error" role="alert">إجمالي المنح يتجاوز المتبقي من الحد اليومي. خفّض المبلغ أو عدد المستفيدين ثم أعد المعاينة.</p>}
      <div className="etra-wallet-form-footer"><p>تنتهي المعاينة {walletDate(preview.expiresAt, true)}. يلزم اعتماد موظف مستقل.</p><Button disabled={busy || disabled || new Date(preview.expiresAt).getTime() <= Date.now() || BigInt(preview.totalMinor) > BigInt(preview.limits.remainingMinor)} onClick={() => void submit()}>{busy ? 'جارٍ الإرسال…' : 'إرسال المنح للموافقة'}</Button></div>
    </section>}
  </section>
}

type GrantRecipientRow = Recipient & {
  userId: string; status: 'PENDING' | 'COMPLETED' | 'REVIEW' | 'CANCELLED'
  lastError: string | null; journalId: string | null; completedAt: string | null
}
const RECIPIENT_STATUS: Record<GrantRecipientRow['status'], string> = {
  PENDING: 'بانتظار التنفيذ', COMPLETED: 'أُضيف الرصيد', REVIEW: 'تحتاج مراجعة', CANCELLED: 'أُوقفت الإضافة',
}

function GrantRecipients({ grantId, failed }: { grantId: string; failed: boolean }) {
  const [status, setStatus] = useState(failed ? 'REVIEW' : '')
  const [cursor, setCursor] = useState<string | null>(null)
  const [history, setHistory] = useState<Array<string | null>>([])
  const recipients = useBackendResource<{ items: GrantRecipientRow[]; nextCursor: string | null }>({
    path: `/student-wallet/admin/grants/${encodeURIComponent(grantId)}/recipients?limit=20${status ? `&status=${status}` : ''}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    initial: { items: [], nextCursor: null }, isEmpty: value => value.items.length === 0,
    errorMessage: 'تعذّر تحميل مستفيدي الطلب. أعد المحاولة.',
  })
  return <section className="etra-wallet-campaign-recipients" aria-label="تفاصيل المستفيدين">
    <div className="etra-wallet-recipient-filter"><label htmlFor={`grant-recipient-status-${grantId}`}>حالة المستفيد</label><select id={`grant-recipient-status-${grantId}`} value={status} onChange={event => { setStatus(event.target.value); setCursor(null); setHistory([]) }}>
      <option value="">جميع المستفيدين</option>{Object.entries(RECIPIENT_STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></div>
    <DashboardResourceState state={recipients} onRetry={recipients.retry} emptyTitle="لا مستفيدين بهذه الحالة">{data => <div className="etra-wallet-table-wrap"><table className="etra-admin-wallet-table"><thead><tr><th scope="col">الطالب</th><th scope="col">حالة الإضافة</th><th scope="col">التفاصيل</th></tr></thead><tbody>{data.items.map(recipient => <tr key={recipient.id}>
      <td><strong>{recipient.fullName}</strong><small><bdi>{recipient.email}</bdi></small></td>
      <td>{RECIPIENT_STATUS[recipient.status]}</td>
      <td>{recipient.lastError ? walletErrorLabel(recipient.lastError) : recipient.completedAt ? walletDate(recipient.completedAt, true) : '—'}</td>
    </tr>)}</tbody></table></div>}</DashboardResourceState>
    <div className="etra-wallet-pagination">{history.length > 0 && <Button variant="ghost" size="sm" onClick={() => { setCursor(history[history.length - 1] ?? null); setHistory(history.slice(0, -1)) }}>المستفيدون السابقون</Button>}{recipients.status === 'success' && recipients.data.nextCursor && <Button variant="secondary" size="sm" onClick={() => { setHistory([...history, cursor]); setCursor(recipients.data.nextCursor) }}>المستفيدون التاليون</Button>}</div>
  </section>
}

export function WalletGrantRequests({ capabilities, onChanged }: { capabilities: StudentWalletCapabilities; onChanged: () => void }) {
  const user = useBackendUser()
  const [busy, setBusy] = useState<string | null>(null)
  const lock = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const [history, setHistory] = useState<Array<string | null>>([])
  const [expanded, setExpanded] = useState<string | null>(null)
  const requests = useBackendResource<{ items: GrantCampaign[]; nextCursor: string | null }>({ path: `/student-wallet/admin/grants${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, initial: { items: [], nextCursor: null }, isEmpty: value => value.items.length === 0, errorMessage: 'تعذّر تحميل طلبات المنح.' })
  const [stopping, setStopping] = useState<string | null>(null)
  const [stopReason, setStopReason] = useState('')
  async function action(campaign: GrantCampaign, operation: 'approve' | 'resume' | 'cancel') {
    if (lock.current) return
    lock.current = true; setBusy(campaign.id); setError(null); setMessage(null)
    try {
      const result = await backendPost<GrantCampaign>(`/student-wallet/admin/grants/${encodeURIComponent(campaign.id)}/${operation}`, operation === 'cancel' ? { reason: stopReason.trim() } : {})
      setMessage(result.status === 'CANCELLED' ? 'أُلغي الطلب قبل اعتماده. لم يُضف أي رصيد.'
        : result.status === 'CLOSED' ? `أُغلق المتبقي من الطلب. بقيت ${result.completedCount} إضافة منفذة كما هي، وأُوقفت ${result.cancelledCount ?? 0}.`
        : result.status === 'COMPLETED' ? 'اكتمل منح الأرصدة لجميع المستفيدين في الطلب.' : 'حُدّث تقدم التنفيذ. راجع الحالة ويمكنك استكمال الدفعة التالية.')
      if (operation === 'cancel') { setStopping(null); setStopReason('') }
      requests.retry(); onChanged()
    } catch (failure) { setError(walletAdminError(failure, 'تعذّر تنفيذ الإجراء. حدّث الطلبات وتحقق من التقدم قبل إعادة المحاولة.')); requests.retry() }
    finally { lock.current = false; setBusy(null) }
  }
  return <section className="etra-wallet-grant-requests" aria-labelledby="grant-requests-title"><div className="etra-admin-wallet-section-head"><div><h2 id="grant-requests-title">طلبات المنح الجماعي</h2><p>موافقة مستقلة وتنفيذ قابل للاستكمال، دون تكرار إضافة الرصيد.</p></div><Button variant="ghost" size="sm" onClick={requests.retry}>تحديث الطلبات</Button></div>
    {error && <p className="etra-admin-wallet-error" role="alert">{error}</p>}{message && <p className="etra-wallet-admin-success" role="status">{message}</p>}
    <DashboardResourceState state={requests} onRetry={requests.retry} emptyTitle="لا طلبات منح جماعي" emptyDescription="ستظهر هنا الطلبات المرسلة للمراجعة وتقدم تنفيذها.">{data => <ul className="etra-wallet-campaign-list">{data.items.filter(item => item.status !== 'DRAFT').map(campaign => {
      const own = campaign.requestedById === user?.id
      const ownBlocked = own && !capabilities.selfApprovalAllowed
      const expired = new Date(campaign.expiresAt).getTime() <= Date.now()
      const open = ['APPROVED', 'PROCESSING', 'REVIEW'].includes(campaign.status)
      const canResume = open && campaign.approvedById === user?.id
      const unapproved = campaign.status === 'PENDING' || campaign.status === 'EXPIRED'
      const stopLabel = unapproved && own && capabilities.canCreateCredit !== false ? 'سحب الطلب'
        : unapproved && !own && capabilities.canApproveAdjustment ? 'رفض الطلب'
        : open && !ownBlocked && capabilities.canApproveAdjustment ? 'إغلاق المتبقي' : null
      return <li key={campaign.id}><div className="etra-wallet-campaign-top"><div><span className={`etra-wallet-status etra-wallet-status--${campaign.status.toLowerCase()}`}>{STATUSES[campaign.status]}</span><h3>{KINDS[campaign.kind]}</h3><p>{campaign.reference}</p></div><strong className="etra-wallet-campaign-total"><WalletMoney value={campaign.totalMinor} /><small>إجمالي الطلب</small></strong></div>
        <div className="etra-wallet-campaign-facts"><span><Users size={15} aria-hidden />{campaign.recipientCount} طالب · {campaign.audience === 'ALL' ? 'جميع الطلاب المؤهلين' : 'طلاب محددون'}</span><span>لكل طالب <WalletMoney value={campaign.amountMinor} /></span><span>{walletDate(campaign.createdAt, true)}</span></div>
        <p className="etra-wallet-campaign-reason">{campaign.reason}</p><div className="etra-wallet-campaign-progress"><span>نُفّذ {campaign.completedCount} من {campaign.recipientCount}</span>{campaign.failedCount > 0 && <span>تعذّر {campaign.failedCount}</span>}<progress value={campaign.completedCount} max={Math.max(1, campaign.recipientCount)} aria-label="تقدم منح الرصيد" /></div>
        {campaign.lastError && !['CANCELLED', 'CLOSED'].includes(campaign.status) && <p className="etra-admin-wallet-error">{walletErrorLabel(campaign.lastError)}</p>}
        <Button variant="ghost" size="sm" aria-expanded={expanded === campaign.id} onClick={() => setExpanded(expanded === campaign.id ? null : campaign.id)}>{expanded === campaign.id ? 'إخفاء المستفيدين' : 'عرض المستفيدين'}</Button>
        {expanded === campaign.id && <GrantRecipients key={`${campaign.id}:${campaign.status}:${campaign.completedCount}:${campaign.failedCount}:${campaign.cancelledCount ?? 0}`} grantId={campaign.id} failed={campaign.failedCount > 0} />}
        {campaign.cancelReason && <p className="etra-wallet-caption">سبب الإيقاف: {campaign.cancelReason}{campaign.status === 'CLOSED' ? ` · أُوقفت ${campaign.cancelledCount ?? 0} إضافة لم تُنفذ، وأُعيد حجزها إلى الحد اليومي.` : ''}</p>}
        <div className="etra-wallet-form-footer"><small>{ownBlocked && campaign.status === 'PENDING' ? 'لا يمكنك اعتماد طلب أنشأته بنفسك.' : own && campaign.status === 'PENDING' ? 'الاعتماد الذاتي مفعّل: راجع المستفيدين والإجمالي قبل اعتماد طلبك.' : unapproved && expired ? 'انتهت صلاحية هذا الطلب؛ أنشئ معاينة جديدة.' : campaign.status === 'PENDING' ? 'راجع المستفيدين والإجمالي قبل اعتماد الحركة المالية.' : campaign.status === 'CANCELLED' ? 'لم يُنفذ أي رصيد من هذا الطلب.' : campaign.status === 'CLOSED' ? 'الإضافات المنفذة باقية في دفتر المحفظة.' : 'يُحفظ تقدم التنفيذ مع كل إضافة ناجحة.'}</small>
          {campaign.status === 'PENDING' && !ownBlocked && capabilities.canApproveAdjustment && <Button disabled={busy !== null || expired || !(capabilities.adminCreditsEnabled ?? capabilities.creditsEnabled)} onClick={() => void action(campaign, 'approve')}>اعتماد المنح</Button>}
          {canResume && capabilities.canApproveAdjustment && <Button variant="secondary" disabled={busy !== null || !(capabilities.adminCreditsEnabled ?? capabilities.creditsEnabled)} onClick={() => void action(campaign, 'resume')}>{busy === campaign.id ? 'جارٍ التنفيذ…' : 'استكمال المنح'}</Button>}
          {stopLabel && stopping !== campaign.id && <Button variant="ghost" disabled={busy !== null} onClick={() => { setStopping(campaign.id); setStopReason('') }}>{stopLabel}</Button>}
        </div>
        {stopLabel && stopping === campaign.id && <form className="etra-admin-wallet-form etra-wallet-stop-form" onSubmit={event => { event.preventDefault(); if (stopReason.trim().length >= 5) void action(campaign, 'cancel') }}>
          <label className="etra-admin-wallet-form__wide">سبب {stopLabel}<textarea value={stopReason} onChange={event => setStopReason(event.target.value)} minLength={5} maxLength={500} rows={2} required disabled={busy !== null} placeholder="سبب موثق يظهر في سجل التدقيق" /></label>
          <p className="etra-admin-wallet-form__wide etra-wallet-caption">{open ? 'تبقى الإضافات المنفذة كما هي، ويتوقف تنفيذ الطلاب المتبقين نهائيًا.' : 'يُلغى الطلب نهائيًا دون أي حركة مالية.'}</p>
          <div className="etra-admin-wallet-form__wide etra-wallet-form-footer"><Button type="button" variant="ghost" disabled={busy !== null} onClick={() => setStopping(null)}>تراجع</Button><Button type="submit" variant="danger" disabled={busy !== null || stopReason.trim().length < 5}>{busy === campaign.id ? 'جارٍ الإيقاف…' : `تأكيد ${stopLabel}`}</Button></div>
        </form>}
      </li>
    })}</ul>}</DashboardResourceState>
    <div className="etra-wallet-pagination">{history.length > 0 && <Button variant="ghost" onClick={() => { setCursor(history[history.length - 1] ?? null); setHistory(history.slice(0, -1)); setExpanded(null) }}>الطلبات السابقة</Button>}{requests.status === 'success' && requests.data.nextCursor && <Button variant="secondary" onClick={() => { setHistory([...history, cursor]); setCursor(requests.data.nextCursor); setExpanded(null) }}>طلبات أقدم</Button>}</div>
  </section>
}
