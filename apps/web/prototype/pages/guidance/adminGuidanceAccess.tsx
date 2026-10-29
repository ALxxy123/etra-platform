import { useState, type FormEvent } from 'react'
import { Container } from '../../components/Container/Container'
import { PageHeader } from '../../components/PageHeader/PageHeader'
import { Card } from '../../components/Card/Card'
import { Button } from '../../components/Button/Button'
import { InputField, SelectField, TextAreaField } from '../../components/InputField/InputField'
import { DashboardResourceState } from '../../components/ResourceState/ResourceState'
import { backendErrorMessage, backendPatch, backendPost, backendPut } from '../../lib/backendClient'
import { useBackendResource } from '../../lib/useBackendResource'
import { AccountPicker } from './AccountPicker'
import { useGuidanceConfirmation } from './GuidanceConfirmation'
import { grantWindowLabel } from '../../lib/guidanceAccessView'
import './admin-guidance.css'
import './guidance-access.css'

type Candidate = { id: string; fullName: string; email: string; avatarUrl?: string | null; activeGrants?: number }
type LaunchState = 'PREPARATION' | 'PRIVATE' | 'OPEN' | 'ENROLLMENT_PAUSED'
type Track = { id: string; title: string; launchState: LaunchState; emergencyDisabled: boolean; emergencyReason: string | null }
type PackageVersion = { id: string; packageName: string; version: number; billingModel: string; tier: string }
type Options = { tracks: Track[]; packageVersions: PackageVersion[] }
type Grant = { id: string; userId: string; trackId: string; enrollmentId: string; startsAt: string; endsAt: string; status: string; reason: string; student: Candidate; track: { title: string }; packageVersion: { version: number; package: { name: string } } }
const LAUNCH_LABEL: Record<LaunchState, string> = { PREPARATION: 'تجهيز المحتوى', PRIVATE: 'تجربة خاصة', OPEN: 'متاح للاشتراك', ENROLLMENT_PAUSED: 'إيقاف الاشتراكات الجديدة' }
const NO_OPTIONS: Options = { tracks: [], packageVersions: [] }
const dateLabel = (value: string) => new Date(value).toLocaleString('ar-SA', { timeZone: 'Asia/Riyadh', dateStyle: 'medium', timeStyle: 'short' })
/** `datetime-local` value in the admin's own time zone. */
const localInput = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
const DURATIONS = [{ days: 7, label: 'أسبوع' }, { days: 14, label: 'أسبوعان' }, { days: 30, label: 'شهر' }, { days: 60, label: 'شهران' }]
const accessWindow = (days: number) => { const start = new Date(); start.setSeconds(0, 0); return { startsAt: localInput(start), endsAt: localInput(new Date(start.getTime() + days * 86_400_000)) } }

export function AdminGuidanceAccessPage() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID())
  const [student, setStudent] = useState<Candidate | null>(null)
  const [form, setForm] = useState(() => ({ userId: '', trackId: '', packageVersionId: '', ...accessWindow(30), reason: 'تجربة داخلية لفريق إترا (INTERNAL_TEST)' }))
  const options = useBackendResource<Options>({ path: '/guidance/admin/access-grants/options', initial: NO_OPTIONS, isEmpty: () => false, errorMessage: 'تعذر تحميل إعدادات الوصول' })
  const grants = useBackendResource<Grant[]>({ path: '/guidance/admin/access-grants', initial: [], isEmpty: rows => rows.length === 0, errorMessage: 'تعذر تحميل المنح' })
  const [pickerKey, setPickerKey] = useState(0)
  async function perform(action: () => Promise<unknown>, success: string) {
    setBusy(true); setError(null); setNotice(null)
    try { await action(); setNotice(success); options.retry(); grants.retry() }
    catch (err) { setError(backendErrorMessage(err, 'تعذر تنفيذ الإجراء')) }
    finally { setBusy(false) }
  }
  function create(event: FormEvent) {
    event.preventDefault()
    void perform(async () => {
      await backendPost('/guidance/admin/access-grants', { ...form, startsAt: new Date(form.startsAt).toISOString(), endsAt: new Date(form.endsAt).toISOString(), requestKey })
      setRequestKey(crypto.randomUUID())
      // Ready for the next account: same track, package and duration; the list reloads with fresh grant counts.
      setForm(current => ({ ...current, userId: '' }))
      setStudent(null)
      setPickerKey(key => key + 1)
    }, `تم منح ${student?.fullName ?? 'الحساب'} وصولاً تجريبياً دون إنشاء دفعة أو فاتورة`)
  }
  return <Container><div className="guidance-admin">
    <PageHeader title="الوصول الخاص وإطلاق المسارات" subtitle="حساب الطالب يحتفظ بدوره العادي. المنح تجربة مستقلة عن الإيرادات، ونشر المحتوى لا يفتح الاشتراكات تلقائيًا." />
    {error && <p className="guidance-admin__alert" role="alert">{error}</p>}
    {notice && <p className="guidance-admin__notice" role="status">{notice}</p>}
    <DashboardResourceState state={options} onRetry={options.retry} emptyTitle="لا توجد إعدادات">{data => <>
      <Card><h2>منح وصول تجريبي لطالب</h2>
        <p>اختر الطالب من القائمة، ثم المسار والباقة والمدة. لا دفعة ولا فاتورة، ويبقى دور الحساب كما هو.</p>
        <form onSubmit={create} className="guidance-access__form">
          <h3 className="guidance-access__step"><b>١</b>الطالب</h3>
          <AccountPicker<Candidate>
            key={pickerKey}
            label="حسابات الطلاب النشطة"
            hint="تظهر كل الحسابات مباشرة؛ اكتب جزءاً من الاسم أو البريد لتضييق القائمة."
            path="/guidance/admin/access-grants/candidates"
            value={form.userId}
            onChange={account => { setStudent(account); setForm(current => ({ ...current, userId: account?.id ?? '' })) }}
            emptyTitle="لا حسابات طلاب نشطة بعد"
            tag={account => (account.activeGrants ?? 0) > 0 ? { text: 'لديه وصول نشط', tone: 'info' } : null}
            disabled={busy}
          />
          <h3 className="guidance-access__step"><b>٢</b>المسار والباقة</h3>
          {(() => {
            const grantable = data.tracks.filter(track => ['PRIVATE', 'OPEN'].includes(track.launchState) && !track.emergencyDisabled)
            return grantable.length === 0
              ? <p className="guidance-admin__alert" role="note">لا مسار متاح للمنح بعد. غيّر حالة مسار إلى «تجربة خاصة» من «حالة إطلاق كل مسار» أدناه.</p>
              : <SelectField label="المسار الممنوح" required value={form.trackId} onChange={event => setForm({ ...form, trackId: event.target.value })}><option value="">اختر المسار</option>{grantable.map(track => <option key={track.id} value={track.id}>{track.title}</option>)}</SelectField>
          })()}
          <SelectField label="الباقة (تحدد الجلسات والاستحقاقات)" required value={form.packageVersionId} onChange={event => setForm({ ...form, packageVersionId: event.target.value })}><option value="">اختر الباقة</option>{data.packageVersions.map(version => <option key={version.id} value={version.id}>{version.packageName} — الإصدار {version.version} — {version.billingModel === 'MONTHLY' ? 'شهري' : 'عقد سابق محدد المدة'}</option>)}</SelectField>
          <h3 className="guidance-access__step"><b>٣</b>المدة والسبب</h3>
          <div className="guidance-access__durations" role="group" aria-label="مدة جاهزة تبدأ الآن">
            <span>تبدأ الآن لمدة:</span>
            {DURATIONS.map(option => <Button key={option.days} type="button" size="sm" variant="secondary" disabled={busy} onClick={() => setForm(current => ({ ...current, ...accessWindow(option.days) }))}>{option.label}</Button>)}
          </div>
          <InputField label="بداية الوصول (بتوقيت جهازك)" type="datetime-local" required value={form.startsAt} onChange={event => setForm({ ...form, startsAt: event.target.value })} />
          <InputField label="نهاية الوصول (بتوقيت جهازك)" type="datetime-local" required min={form.startsAt} value={form.endsAt} onChange={event => setForm({ ...form, endsAt: event.target.value })} />
          <TextAreaField label="سبب المنح (يظهر في السجل)" required minLength={3} maxLength={1000} value={form.reason} onChange={event => setForm({ ...form, reason: event.target.value })} />
          <Button type="submit" disabled={busy || !form.userId || !form.trackId || !form.packageVersionId}>{student ? `منح ${student.fullName} الوصول` : 'اختر طالباً أولاً'}</Button>
        </form>
      </Card>
      <Card><h2>حالة إطلاق كل مسار</h2><p>إيقاف الاشتراكات الجديدة يحفظ خدمة المشتركين الحاليين. الإيقاف الطارئ يسحب الوصول فورًا ويحتاج سببًا مسجلًا.</p>
        <div className="guidance-access__list">{data.tracks.map(track => <TrackLaunch key={`${track.id}:${track.launchState}:${track.emergencyDisabled}`} track={track} disabled={busy} save={(payload) => perform(() => backendPut(`/guidance/admin/tracks/${track.id}/launch`, payload), 'تم تحديث حالة الإطلاق وتسجيل السبب')} />)}</div>
      </Card>
    </>}</DashboardResourceState>
    <Card><h2>سجل المنح التجريبية</h2><DashboardResourceState state={grants} onRetry={grants.retry} emptyTitle="لا توجد منح تجريبية بعد">{rows => <div className="guidance-access__list">{rows.map(grant => <GrantRow key={`${grant.id}:${grant.endsAt}:${grant.status}`} grant={grant} disabled={busy} act={(action, payload) => perform(() => action === 'extend' ? backendPatch(`/guidance/admin/access-grants/${grant.id}/extend`, payload) : backendPost(`/guidance/admin/access-grants/${grant.id}/revoke`, payload), action === 'extend' ? 'تم تمديد نفس المنح دون إعادة الأرصدة' : 'تم سحب الوصول مع حفظ تاريخ الأعمال')} />)}</div>}</DashboardResourceState></Card>
  </div></Container>
}

function TrackLaunch({ track, disabled, save }: { track: Track; disabled: boolean; save: (payload: { launchState: LaunchState; emergencyDisabled: boolean; reason: string }) => Promise<void> }) {
  const [launchState, setLaunchState] = useState(track.launchState)
  const [emergencyDisabled, setEmergency] = useState(track.emergencyDisabled)
  const [reason, setReason] = useState('')
  return <form className="guidance-access__item" onSubmit={event => { event.preventDefault(); void save({ launchState, emergencyDisabled, reason }) }}><h3>{track.title}</h3>
    <SelectField label={`حالة ${track.title}`} value={launchState} onChange={event => setLaunchState(event.target.value as LaunchState)}>{Object.entries(LAUNCH_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</SelectField>
    <label><input type="checkbox" checked={emergencyDisabled} onChange={event => setEmergency(event.target.checked)} /> إيقاف طارئ للوصول</label>
    {track.emergencyReason && <p>سبب الإيقاف المسجل: {track.emergencyReason}</p>}
    <TextAreaField label="سبب تغيير الحالة" required minLength={3} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} />
    <Button type="submit" variant="secondary" disabled={disabled}>حفظ حالة الإطلاق</Button>
  </form>
}

function GrantRow({ grant, disabled, act }: { grant: Grant; disabled: boolean; act: (action: 'extend' | 'revoke', payload: { reason: string; endsAt?: string }) => Promise<void> }) {
  const { confirm, dialog } = useGuidanceConfirmation()
  const [reason, setReason] = useState('')
  const [endsAt, setEndsAt] = useState('')
  const active = grant.status === 'ACTIVE'
  return <section className="guidance-access__item">{dialog}<h3>{grant.student.fullName} — {grant.track.title}</h3><p dir="auto">{grant.student.email}</p>
    <p>{grant.packageVersion.package.name} — الإصدار {grant.packageVersion.version} · {grantWindowLabel(grant)}</p>
    <p>من {dateLabel(grant.startsAt)} إلى {dateLabel(grant.endsAt)}</p><p>السبب: {grant.reason}</p>
    {active && <form className="guidance-access__form" onSubmit={event => { event.preventDefault(); void act('extend', { reason, endsAt: new Date(endsAt).toISOString() }) }}>
      <InputField label="نهاية الوصول الجديدة (بتوقيت جهازك)" type="datetime-local" value={endsAt} required onChange={event => setEndsAt(event.target.value)} />
      <TextAreaField label="سبب التمديد أو السحب" value={reason} required minLength={3} maxLength={1000} onChange={event => setReason(event.target.value)} />
      <div className="guidance-access__search"><Button type="submit" variant="secondary" disabled={disabled}>تمديد المنح</Button><Button variant="danger" disabled={disabled || reason.trim().length < 3} onClick={async () => {
        if (await confirm({ title: 'سحب الوصول الخاص', message: `سيتوقف وصول ${grant.student.fullName} إلى «${grant.track.title}» فورًا. تبقى الأعمال والتقييمات محفوظة. السبب المسجل: ${reason}`, confirmLabel: 'نعم، اسحب الوصول', danger: true })) await act('revoke', { reason })
      }}>سحب الوصول</Button></div>
    </form>}
  </section>
}
