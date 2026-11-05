import { useCallback, useEffect, useRef, useState } from 'react'
import {
  GUIDANCE_PACKAGE_TIERS,
  GUIDANCE_PACKAGE_TIER_LABELS,
  type GuidancePackageTier,
} from '@etra/validators'
import { Badge } from '../../components/Badge/Badge'
import { Button } from '../../components/Button/Button'
import { Card } from '../../components/Card/Card'
import { Container } from '../../components/Container/Container'
import { InputField, SelectField, TextAreaField } from '../../components/InputField/InputField'
import { PageHeader } from '../../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../../components/ResourceState/ResourceState'
import { BackendError, backendErrorMessage, backendPost, backendPut } from '../../lib/backendClient'
import {
  domainPricePayload,
  domainPriceRows,
  enrollmentStatusLabel,
  entitlementEditorRows,
  entitlementPayload,
  priceLabel,
  seatLabel,
  billingLabel,
  type AdminEnrollmentRow,
  type AdminPackage,
  type AdminPackageVersion,
  type CapacityRow,
  type DomainPriceRow,
  type EntitlementEditorRow,
  type GuidanceBillingModel,
} from '../../lib/guidancePlans'
import { useBackendResource } from '../../lib/useBackendResource'
import './admin-guidance.css'
import { useGuidanceConfirmation, useGuidanceNavigationGuard } from './GuidanceConfirmation'
import { promptDialog } from '../../components/ConfirmDialog/ConfirmDialog'

/**
 * باقات الإرشاد للأدمن: الباقة هويّة، وسعرها واستحقاقاتها في إصدار. المنشور
 * للقراءة فقط — التعديل مسودة جديدة، ونشرها يُقاعد السابق ولا يمسّ من اشترى.
 * النشر يرفض أي ميزة غير مفعّلة (AC-16) ويعرض السبب كما يعيده الخادم.
 */

type Tab = 'packages' | 'capacity' | 'enrollments'
const NO_PACKAGES: AdminPackage[] = []
const VERSION_TONE = { DRAFT: 'warning', PUBLISHED: 'success', RETIRED: 'gray' } as const
const VERSION_LABEL = { DRAFT: 'مسودة', PUBLISHED: 'منشور', RETIRED: 'متقاعد' } as const

export function AdminGuidancePackagesPage() {
  const [tab, setTab] = useState<Tab>('packages')
  const [draftState, setDraftState] = useState({ dirty: false, busy: false })
  const draftRef = useRef(draftState)
  const { confirm, dialog } = useGuidanceConfirmation()
  const changeDraftState = useCallback((state: { dirty: boolean; busy: boolean }) => {
    draftRef.current = state
    setDraftState(state)
  }, [])
  useGuidanceNavigationGuard(draftState.dirty || draftState.busy, confirm)
  async function discardDraft() {
    if (draftRef.current.busy) return false
    return !draftRef.current.dirty || confirm({ title: 'تعديلات الباقة غير محفوظة', message: 'احفظ تعديلات هذه المسودة قبل المغادرة، أو تجاهلها للمتابعة.', confirmLabel: 'تجاهل التعديلات وتابع', danger: true })
  }
  return (
    <Container>
      <div className="guidance-admin">
        {dialog}
        <PageHeader
          title="باقات الإرشاد والاشتراكات"
          subtitle="الأسعار والاستحقاقات بإصدارات، وسعة المسارات وقائمة الانتظار، واشتراكات الطلاب."
        />
        <div className="guidance-admin__tabs" role="tablist">
          {(
            [
              ['packages', 'الباقات'],
              ['capacity', 'السعة والانتظار'],
              ['enrollments', 'الاشتراكات'],
            ] as const
          ).map(([key, label]) => (
            <Button
              key={key}
              role="tab"
              aria-selected={tab === key}
              variant={tab === key ? 'primary' : 'secondary'}
              size="sm"
              disabled={draftState.busy}
              onClick={async () => { if (key !== tab && await discardDraft()) { changeDraftState({ dirty: false, busy: false }); setTab(key) } }}
            >
              {label}
            </Button>
          ))}
        </div>
        {tab === 'packages' ? <PackagesTab discardDraft={discardDraft} onDraftState={changeDraftState} /> : tab === 'capacity' ? <CapacityTab /> : <EnrollmentsTab />}
      </div>
    </Container>
  )
}

// ─────────────────────────────── الباقات ───────────────────────────────

function PackagesTab({ discardDraft, onDraftState }: { discardDraft: () => Promise<boolean>; onDraftState: (state: { dirty: boolean; busy: boolean }) => void }) {
  const packages = useBackendResource<AdminPackage[]>({
    path: '/guidance/admin/packages',
    initial: NO_PACKAGES,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل الباقات.',
  })
  const [form, setForm] = useState({ slug: '', name: '', tier: 'BASIC' as GuidancePackageTier, description: '' })
  const [editing, setEditing] = useState<AdminPackageVersion | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function run(action: () => Promise<void>, fallback: string) {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await action()
      packages.retry()
    } catch (err) {
      setError(backendErrorMessage(err, fallback))
    } finally {
      setBusy(false)
    }
  }

  const create = () =>
    run(async () => {
      await backendPost('/guidance/admin/packages', {
        slug: form.slug,
        name: form.name,
        tier: form.tier,
        ...(form.description.trim() ? { description: form.description } : {}),
      })
      setForm({ slug: '', name: '', tier: 'BASIC', description: '' })
      setNotice('أُنشئت الباقة. أنشئ مسودتها الأولى لتحدّد السعر والاستحقاقات.')
    }, 'تعذّر إنشاء الباقة.')

  const newDraft = async (pkg: AdminPackage) => {
    if (!(await discardDraft())) return
    await run(async () => {
      const draft = await backendPost<AdminPackageVersion>(`/guidance/admin/packages/${pkg.id}/versions`, {})
      setEditing({ ...draft, issues: [] })
    }, 'تعذّر إنشاء المسودة.')
  }

  const archive = async (pkg: AdminPackage) => {
    const reason = (await promptDialog(`سبب أرشفة ${pkg.name}؟ تختفي من البيع، ويبقى ما بيع منها كما هو.`))
    if (!reason?.trim()) return
    void run(async () => {
      await backendPost(`/guidance/admin/packages/${pkg.id}/archive`, { reason })
      setNotice('أُرشفت الباقة.')
    }, 'تعذّرت الأرشفة.')
  }

  return (
    <>
      {error ? <p className="guidance-admin__alert" role="alert">{error}</p> : null}
      {notice && !error ? <p className="guidance-admin__notice" role="status">{notice}</p> : null}

      {editing ? (
        <VersionEditor
          key={editing.id}
          version={editing}
          onDraftState={onDraftState}
          onClose={() => { onDraftState({ dirty: false, busy: false }); setEditing(null) }}
          onRequestClose={async () => { if (await discardDraft()) { onDraftState({ dirty: false, busy: false }); setEditing(null) } }}
          onChanged={(message) => {
            setNotice(message)
            packages.retry()
          }}
        />
      ) : null}

      <Card className="guidance-admin__form">
        <h2 style={{ margin: 0, fontSize: 17 }}>باقة جديدة</h2>
        <div className="guidance-admin__grid">
          <InputField id="pkg-slug" label="المعرّف" dir="ltr" hint="حروف إنجليزية صغيرة وشرطات" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
          <InputField id="pkg-name" label="الاسم" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <SelectField
            id="pkg-tier"
            label="الفئة"
            value={form.tier}
            onChange={(e) => setForm({ ...form, tier: e.target.value as GuidancePackageTier })}
          >
            {GUIDANCE_PACKAGE_TIERS.map((t) => (
              <option key={t} value={t}>{GUIDANCE_PACKAGE_TIER_LABELS[t]}</option>
            ))}
          </SelectField>
          <InputField id="pkg-desc" label="وصف قصير" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>
        <div>
          <Button variant="primary" disabled={busy || !form.slug || !form.name} onClick={create}>أنشئ الباقة</Button>
        </div>
      </Card>

      <DashboardResourceState
        state={packages}
        emptyTitle="لا باقات بعد"
        emptyDescription="أنشئ Basic وPro وUltimate، ثم انشر إصدار كل منها."
        onRetry={packages.retry}
      >
        {(rows) => (
          <>
            {rows.map((pkg) => {
              const draft = pkg.versions.find((v) => v.status === 'DRAFT')
              return (
                <Card className="guidance-editor__section" key={pkg.id}>
                  <div className="guidance-editor__section-head">
                    <h2>
                      {pkg.name} <span className="guidance-admin__muted" dir="ltr">({pkg.slug})</span>
                    </h2>
                    <div className="guidance-admin__actions">
                      <Badge tone="brand">{GUIDANCE_PACKAGE_TIER_LABELS[pkg.tier]}</Badge>
                      {pkg.archivedAt ? <Badge tone="gray">مؤرشفة</Badge> : null}
                    </div>
                  </div>
                  {pkg.versions.length === 0 ? <p className="guidance-admin__muted">بلا إصدار — لا تظهر في البيع.</p> : null}
                  {pkg.versions.map((v) => (
                    <div className="guidance-editor__row" key={v.id}>
                      <strong>الإصدار {v.version.toLocaleString('ar-SA')}</strong>
                      <span><Badge tone={VERSION_TONE[v.status]}>{VERSION_LABEL[v.status]}</Badge></span>
                      <span>
                        {priceLabel(v.price)} ريال · {billingLabel(v)}
                        {v.domainPrices.length > 0 ? (
                          <small className="guidance-admin__muted"> · سعر خاص في {v.domainPrices.length.toLocaleString('ar-SA')} مجال</small>
                        ) : null}
                      </span>
                      <div className="guidance-editor__row-actions">
                        {v.status === 'DRAFT' && !pkg.archivedAt ? (
                          <Button size="sm" variant="secondary" disabled={busy} onClick={async () => { if (editing?.id !== v.id && await discardDraft()) setEditing(v) }}>تحرير المسودة</Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                  {!pkg.archivedAt ? (
                    <div className="guidance-admin__actions">
                      {!draft ? (
                        <Button size="sm" variant="secondary" disabled={busy} onClick={() => newDraft(pkg)}>
                          {pkg.versions.length === 0 ? 'أنشئ الإصدار الأول' : 'إصدار جديد (يبدأ بنسخة من الأخير)'}
                        </Button>
                      ) : null}
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => archive(pkg)}>أرشفة</Button>
                    </div>
                  ) : null}
                </Card>
              )
            })}
          </>
        )}
      </DashboardResourceState>
    </>
  )
}

function VersionEditor({
  version,
  onClose,
  onRequestClose,
  onDraftState,
  onChanged,
}: {
  version: AdminPackageVersion
  onClose: () => void
  onRequestClose: () => void
  onDraftState: (state: { dirty: boolean; busy: boolean }) => void
  onChanged: (message: string) => void
}) {
  const [price, setPrice] = useState(String(version.price))
  const [weeks, setWeeks] = useState(String(version.durationWeeks))
  const [billingModel, setBillingModel] = useState<GuidanceBillingModel>(version.billingModel ?? 'LEGACY_FIXED_TERM')
  const [rollover, setRollover] = useState(version.creditRolloverPolicy ?? '')
  const tracks = useBackendResource<CapacityRow[]>({ path: '/guidance/admin/capacity', initial: [], isEmpty: (v) => v.length === 0, errorMessage: 'تعذّر تحميل المسارات لتخصيص السعر.' })
  const [trackPrices, setTrackPrices] = useState<Record<string, string>>(() => Object.fromEntries([...(version.perTrackPrices ?? []), ...(version.perTrackOffers ?? []).filter((o) => o.price !== undefined)].map((p) => [p.trackId, String(p.price)])))
  const [trackEntitlements, setTrackEntitlements] = useState<Record<string, EntitlementEditorRow[]>>(() => Object.fromEntries((version.perTrackOffers ?? []).filter(o => o.entitlements).map(o => [o.trackId, entitlementEditorRows(o.entitlements ?? [])])))
  const [summary, setSummary] = useState(version.summary)
  const [outcome, setOutcome] = useState(version.outcome)
  const [rows, setRows] = useState<EntitlementEditorRow[]>(() => entitlementEditorRows(version.entitlements))
  const [domains, setDomains] = useState<DomainPriceRow[]>(() => domainPriceRows(version.domainPrices))
  const [issues, setIssues] = useState<string[]>(version.issues)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { confirm, dialog } = useGuidanceConfirmation()
  const saving = useRef(false)

  const setValue = (key: string, value: number) =>
    setRows((current) => current.map((r) => (r.key === key ? { ...r, value: Math.max(0, Math.min(r.max, value || 0)) } : r)))

  const content = () => ({
    price: Number(price),
    domainPrices: domainPricePayload(domains),
    durationWeeks: Number(weeks),
    billingModel,
    creditRolloverPolicy: rollover || null,
    perTrackOffers: Object.entries(trackEntitlements).map(([trackId, entitlements]) => ({ trackId, entitlements: entitlementPayload(entitlements) })),
    perTrackPrices: Object.entries(trackPrices).filter(([, value]) => value.trim() !== '').map(([trackId, value]) => ({ trackId, price: Number(value) })),
    summary,
    outcome,
    entitlements: entitlementPayload(rows),
  })
  const fingerprint = JSON.stringify(content())
  const [savedFingerprint, setSavedFingerprint] = useState(fingerprint)
  useEffect(() => { onDraftState({ dirty: fingerprint !== savedFingerprint, busy }) }, [fingerprint, savedFingerprint, busy, onDraftState])

  async function save(): Promise<boolean> {
    if (saving.current) return false
    saving.current = true
    setBusy(true)
    setError(null)
    try {
      await backendPut(`/guidance/admin/package-versions/${version.id}`, content())
      setSavedFingerprint(fingerprint)
      return true
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر الحفظ.'))
      return false
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  async function publish() {
    if (saving.current || !(await confirm({ title: 'نشر إصدار الباقة', message: 'نشر الإصدار يُقاعد المنشور السابق. إتاحة الاشتراك تتبع حالة إطلاق كل مسار وصلاحيات الوصول إليه. سيُحفظ هذا الإصدار ثم يُنشر.', confirmLabel: 'احفظ وانشر الإصدار' }))) return
    if (!(await save())) return
    saving.current = true
    setBusy(true)
    try {
      await backendPost(`/guidance/admin/package-versions/${version.id}/publish`, {})
      onChanged(`نُشر الإصدار ${version.version.toLocaleString('ar-SA')}.`)
      onClose()
    } catch (err) {
      if (err instanceof BackendError && err.issues.length > 0) setIssues(err.issues)
      setError(backendErrorMessage(err, 'تعذّر النشر.'))
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  return (
    <Card className="guidance-editor__section">
      {dialog}
      <div className="guidance-editor__section-head">
        <h2>تحرير مسودة الإصدار {version.version.toLocaleString('ar-SA')}</h2>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onRequestClose}>إغلاق</Button>
      </div>
      {error ? <p className="guidance-admin__alert" role="alert">{error}</p> : null}
      {issues.length > 0 ? (
        <div className="guidance-editor__issues">
          <h3>لا يصلح للنشر بعد</h3>
          <ul>{issues.map((i) => <li key={i}>{i}</li>)}</ul>
        </div>
      ) : null}
      <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: 'grid', gap: 16 }}>
      <div className="guidance-admin__grid">
        <InputField id="ver-price" label="السعر الأساسي (ريال)" type="number" min={1} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
        <SelectField id="ver-billing" label="دورة الاشتراك" value={billingModel} onChange={(e) => setBillingModel(e.target.value as GuidanceBillingModel)}>
          <option value="MONTHLY">شهري</option>
          <option value="LEGACY_FIXED_TERM">مدة ثابتة — عقد سابق</option>
        </SelectField>
        {billingModel === 'LEGACY_FIXED_TERM' ? <InputField id="ver-weeks" label="المدة السابقة (أسابيع)" type="number" min={1} max={52} value={weeks} onChange={(e) => setWeeks(e.target.value)} /> : null}
      </div>
      {billingModel === 'MONTHLY' ? <p className="guidance-admin__muted">السعر والاستحقاقات لكل دورة شهرية. مدة الخطة التعليمية مستقلة عن الفوترة؛ لا يلزم إنهاء المسار خلال شهر. التجديد التلقائي غير مفعّل.</p> : null}
      {billingModel === 'MONTHLY' ? <SelectField id="ver-rollover" label="الأرصدة غير المستخدمة عند التجديد" value={rollover} onChange={(e) => setRollover(e.target.value as typeof rollover)} hint="قرار تجاري صريح. بقاء القرار معلقاً يمنع تجديد دورة لها رصيد غير مستخدم.">
        <option value="">لم يعتمد القرار بعد</option>
        <option value="EXPIRE_UNUSED">تنتهي بنهاية الدورة</option>
        <option value="CARRY_OVER">تُرحّل إلى الدورة التالية</option>
      </SelectField> : null}
      <fieldset className="guidance-editor__nested">
        <legend style={{ fontWeight: 800 }}>سعر خاص لكل مسار</legend>
        <p className="guidance-admin__muted">سعر المسار يتقدم على سعر المجال. اتركه فارغاً لاستخدام سعر المجال أو السعر الأساسي. التغيير لا يعدّل ما وافق عليه مشترك قائم.</p>
        {tracks.status === 'error' ? <p role="alert">{tracks.error} <Button size="sm" variant="ghost" onClick={tracks.retry}>إعادة المحاولة</Button></p> : null}
        <div className="guidance-admin__grid">
          {tracks.data.map((track) => <InputField key={track.id} id={`track-price-${track.id}`} label={track.title} type="number" min={1} step="0.01" placeholder="السعر الافتراضي" value={trackPrices[track.id] ?? ''} onChange={(e) => setTrackPrices((current) => ({ ...current, [track.id]: e.target.value }))} />)}
        </div>
      </fieldset>
      <fieldset className="guidance-editor__nested">
        <legend style={{ fontWeight: 800 }}>استحقاقات الباقة لكل مسار</legend>
        <p className="guidance-admin__muted">القيم الافتراضية أدناه تطبق على المسارات بلا تخصيص. التخصيص يحفظ جلسات ومدة وصلاحيات هذا المسار في عرض مستقل داخل الإصدار، ثم في لقطة المشترك.</p>
        {tracks.data.map(track => <details key={track.id} className="guidance-editor__nested">
          <summary>{track.title}{trackEntitlements[track.id] ? ' — استحقاقات مخصصة' : ' — الاستحقاقات الافتراضية'}</summary>
          <label className="guidance-editor__checks"><input type="checkbox" checked={!!trackEntitlements[track.id]} onChange={event => setTrackEntitlements(current => {
            if (event.target.checked) return { ...current, [track.id]: rows.map(row => ({ ...row })) }
            const next = { ...current }; delete next[track.id]; return next
          })} />تخصيص استحقاقات هذا المسار</label>
          {(trackEntitlements[track.id] ?? []).map(row => <div key={row.key} className="guidance-editor__row">
            <span>{row.label}{row.unit ? ' (' + row.unit + ')' : ''}{!row.available ? ' — غير مفعلة' : ''}</span>
            <InputField id={`track-ent-${track.id}-${row.key}`} label="القيمة" type="number" min={0} max={row.max} disabled={!row.available && row.value === 0} value={String(row.value)} onChange={event => {
              const value = Math.max(0, Math.min(row.max, Number(event.target.value) || 0))
              setTrackEntitlements(current => ({ ...current, [track.id]: (current[track.id] ?? []).map(item => item.key === row.key ? { ...item, value } : item) }))
            }} />
          </div>)}
        </details>)}
      </fieldset>
      <fieldset className="guidance-editor__nested">
        <legend style={{ fontWeight: 800 }}>السعر حسب المجال</legend>
        <p className="guidance-admin__muted">
          المجال الفارغ يأخذ السعر الأساسي ({priceLabel(Number(price) || 0)} ريال). يرى المشتري سعر مجال المسار الذي
          يختاره، ومن اشترك قبل نشر هذا الإصدار يبقى على ما دفع.
        </p>
        <div className="guidance-admin__grid">
          {domains.map((d) => (
            <InputField
              key={d.family}
              id={`dom-${d.family}`}
              label={d.label}
              type="number"
              min={1}
              placeholder="السعر الأساسي"
              value={d.value}
              onChange={(e) =>
                setDomains((current) => current.map((r) => (r.family === d.family ? { ...r, value: e.target.value } : r)))
              }
            />
          ))}
        </div>
      </fieldset>
      <TextAreaField id="ver-summary" label="ما تقدّمه الباقة" value={summary} onChange={(e) => setSummary(e.target.value)} />
      <InputField id="ver-outcome" label="المخرج المتوقع" value={outcome} onChange={(e) => setOutcome(e.target.value)} />

      <fieldset className="guidance-editor__nested">
        <legend style={{ fontWeight: 800 }}>الاستحقاقات</legend>
        <p className="guidance-admin__muted">
          العدّاد رصيد يُستهلك (جلسات، دورات إعادة تسليم)، والحدّ قيمة ثابتة. الميزة غير المفعّلة في هذا الإصدار لا تُنشر.
        </p>
        {rows.map((r) => (
          <div className={`guidance-editor__row${r.available ? '' : ' guidance-entitlement--off'}`} key={r.key}>
            <span>
              {r.label}
              {r.unit ? <small className="guidance-admin__muted"> ({r.unit})</small> : null}
              {!r.available ? <small className="guidance-admin__muted"> — غير مفعّلة في هذا الإصدار</small> : null}
            </span>
            {r.kind === 'flag' ? (
              <label className="guidance-editor__checks">
                <input
                  type="checkbox"
                  checked={r.value > 0}
                  disabled={!r.available && r.value === 0}
                  onChange={(e) => setValue(r.key, e.target.checked ? 1 : 0)}
                />
                مشمولة
              </label>
            ) : (
              <InputField
                id={`ent-${r.key}`}
                label="القيمة"
                type="number"
                min={0}
                max={r.max}
                disabled={!r.available && r.value === 0}
                value={String(r.value)}
                onChange={(e) => setValue(r.key, Number(e.target.value))}
              />
            )}
          </div>
        ))}
      </fieldset>

      <div className="guidance-editor__save">
        <Button
          variant="secondary"
          disabled={busy}
          onClick={async () => {
            if (await save()) onChanged('حُفظت المسودة.')
          }}
        >
          حفظ المسودة
        </Button>
        <Button variant="primary" disabled={busy} onClick={publish}>حفظ ونشر</Button>
      </div>
      </fieldset>
    </Card>
  )
}

// ─────────────────────────────── السعة والانتظار ───────────────────────────────

function CapacityTab() {
  const capacity = useBackendResource<CapacityRow[]>({
    path: '/guidance/admin/capacity',
    initial: [],
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل السعة.',
  })
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function save(row: CapacityRow) {
    const raw = (drafts[row.id] ?? (row.capacity === null ? '' : String(row.capacity))).trim()
    setError(null)
    try {
      await backendPut(`/guidance/admin/tracks/${row.id}/capacity`, { capacity: raw === '' ? null : Number(raw) })
      setNotice(`حُدّثت سعة ${row.title}.`)
      capacity.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر حفظ السعة.'))
    }
  }

  async function notify(row: CapacityRow) {
    setError(null)
    try {
      const result = await backendPost<{ notified: number }>(`/guidance/admin/tracks/${row.id}/waitlist/notify`, {})
      setNotice(`أُبلغ ${result.notified.toLocaleString('ar-SA')} من قائمة انتظار ${row.title}.`)
      capacity.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر إبلاغ المنتظرين.'))
    }
  }

  return (
    <>
      <p className="guidance-admin__muted">
        السعة = اشتراكات قائمة في المسار يستطيع المرشدون خدمتها. المحجوز للدفع يُحتسب حتى تنقضي مهلته. اتركها فارغة بلا حدّ.
      </p>
      {error ? <p className="guidance-admin__alert" role="alert">{error}</p> : null}
      {notice && !error ? <p className="guidance-admin__notice" role="status">{notice}</p> : null}
      <DashboardResourceState state={capacity} emptyTitle="لا مسارات منشورة" emptyDescription="انشر مساراً من كتالوج الإرشاد أولاً." onRetry={capacity.retry}>
        {(rows) => (
          <>
            {rows.map((row) => (
              <Card className="guidance-editor__section" key={row.id}>
                <div className="guidance-editor__section-head">
                  <h2>{row.title}</h2>
                  <Badge tone={row.seats === 'FULL' ? 'warning' : 'success'}>{seatLabel(row.seats)}</Badge>
                </div>
                <div className="guidance-editor__row">
                  <span>المشغول: <strong>{row.used.toLocaleString('ar-SA')}</strong></span>
                  <span>بالانتظار: <strong>{row.waiting.toLocaleString('ar-SA')}</strong></span>
                  <InputField
                    id={`cap-${row.id}`}
                    label="السعة"
                    type="number"
                    min={0}
                    placeholder="بلا حدّ"
                    value={drafts[row.id] ?? (row.capacity === null ? '' : String(row.capacity))}
                    onChange={(e) => setDrafts({ ...drafts, [row.id]: e.target.value })}
                  />
                  <div className="guidance-editor__row-actions">
                    <Button size="sm" variant="secondary" onClick={() => save(row)}>حفظ السعة</Button>
                    {row.waiting > 0 ? (
                      <Button size="sm" variant="primary" disabled={row.seats === 'FULL'} onClick={() => notify(row)}>أبلغ المنتظرين</Button>
                    ) : null}
                  </div>
                </div>
              </Card>
            ))}
          </>
        )}
      </DashboardResourceState>
    </>
  )
}

// ─────────────────────────────── الاشتراكات ───────────────────────────────

function EnrollmentsTab() {
  const enrollments = useBackendResource<AdminEnrollmentRow[]>({
    path: '/guidance/admin/enrollments',
    initial: [],
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل الاشتراكات.',
  })
  return (
    <DashboardResourceState state={enrollments} emptyTitle="لا اشتراكات بعد" emptyDescription="تظهر هنا اشتراكات الطلاب فور بدء الدفع." onRetry={enrollments.retry}>
      {(rows) => (
        <Card className="guidance-admin__table-scroll">
          <table className="guidance-admin__table">
            <thead>
              <tr>
                <th>الطالب</th>
                <th>المسار</th>
                <th>الباقة</th>
                <th>السعر</th>
                <th>الحالة</th>
                <th>التاريخ</th>
                <th>المرشد</th>
                <th>المشروع والتقرير</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    {r.student.fullName}
                    <div className="guidance-admin__muted" dir="ltr">{r.student.email}</div>
                  </td>
                  <td>{r.track.title}</td>
                  <td>{GUIDANCE_PACKAGE_TIER_LABELS[r.package.tier]}</td>
                  <td>{priceLabel(r.price)} ريال</td>
                  <td>{enrollmentStatusLabel(r.status)}</td>
                  <td>{new Date(r.paidAt ?? r.createdAt).toLocaleDateString('ar-SA', { timeZone: 'Asia/Riyadh' })}</td>
                  <td>{['PENDING_MATCH', 'DIAGNOSIS', 'ACTIVE', 'PAUSED'].includes(r.status) ? <Button size="sm" variant="secondary" to={`/admin/guidance/matching?enrollmentId=${encodeURIComponent(r.id)}`}>مراجعة تعيين المرشد</Button> : '—'}</td>
                  <td>{['ACTIVE', 'PAUSED', 'COMPLETED', 'EXPIRED'].includes(r.status) ? (
                    <div className="guidance-admin__actions">
                      <Button size="sm" variant="ghost" to={`/admin/guidance/enrollments/${encodeURIComponent(r.id)}/project`}>المشروع</Button>
                      <Button size="sm" variant="ghost" to={`/admin/guidance/enrollments/${encodeURIComponent(r.id)}/report`}>التقرير</Button>
                    </div>
                  ) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </DashboardResourceState>
  )
}
