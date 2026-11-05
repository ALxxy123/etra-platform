import { useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  GUIDANCE_TRACK_FAMILIES,
  createGuidanceDomainSchema,
  createGuidanceSkillSchema,
  createGuidanceTrackSchema,
  type GuidanceTrackFamily,
} from '@etra/validators'
import { Badge } from '../../components/Badge/Badge'
import { Button } from '../../components/Button/Button'
import { Card } from '../../components/Card/Card'
import { Container } from '../../components/Container/Container'
import { InputField, SelectField, TextAreaField } from '../../components/InputField/InputField'
import { PageHeader } from '../../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../../components/ResourceState/ResourceState'
import { Table } from '../../components/Table/Table'
import { backendErrorMessage, backendPatch, backendPost } from '../../lib/backendClient'
import {
  FAMILY_LABEL,
  trackDomainName,
  type GuidanceDomainRow,
  STATUS_LABEL,
  STATUS_TONE,
  canCreateNextVersion,
  openVersion,
  publishedVersion,
  slugify,
  type GuidanceSkillRow,
  type GuidanceTrackRow,
  type GuidanceVersionDetail,
} from '../../lib/guidanceCatalogAdmin'
import { useBackendResource } from '../../lib/useBackendResource'
import './admin-guidance.css'
import { promptDialog } from '../../components/ConfirmDialog/ConfirmDialog'

/**
 * كتالوج «إرشاد إترا» — المسارات والمهارات.
 *
 * منفصل عن «إدارة المسارات» (/admin/tracks) وعن المعسكرات: الإرشاد منتج مستقل
 * بمحتوى مُصدَّر يمرّ بالمراجعة قبل النشر. المنطق في `lib/guidanceCatalogAdmin.ts`.
 */

const NO_TRACKS: GuidanceTrackRow[] = []
const NO_SKILLS: GuidanceSkillRow[] = []

function firstIssue(result: { success: boolean; error?: { issues: { message: string }[] } }) {
  return result.success ? null : (result.error?.issues[0]?.message ?? 'بيانات غير صالحة')
}

function Feedback({ error, notice }: { error: string | null; notice: string | null }) {
  if (error) return <p className="guidance-admin__alert" role="alert">{error}</p>
  if (notice) return <p className="guidance-admin__notice" role="status">{notice}</p>
  return null
}

export function AdminGuidanceCatalog() {
  const [search, setSearch] = useSearchParams()
  const requestedTab = search.get('tab')
  const tab = requestedTab === 'skills' || requestedTab === 'domains' ? requestedTab : 'tracks'
  const setTab = (next: 'tracks' | 'skills' | 'domains') => setSearch({ tab: next })
  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="كتالوج الإرشاد"
          subtitle="مسارات «إرشاد إترا» ومهاراتها. المحتوى يُحرَّر في إصدار ويُراجَع قبل النشر، والمنشور لا يُعدَّل."
        />
        <div className="guidance-admin__tabs" role="tablist" aria-label="أقسام الكتالوج">
          <Button
            role="tab"
            aria-selected={tab === 'tracks'}
            variant={tab === 'tracks' ? 'primary' : 'ghost'}
            onClick={() => setTab('tracks')}
          >
            المسارات
          </Button>
          <Button
            role="tab"
            aria-selected={tab === 'skills'}
            variant={tab === 'skills' ? 'primary' : 'ghost'}
            onClick={() => setTab('skills')}
          >
            المهارات
          </Button>
          <Button role="tab" aria-selected={tab === 'domains'} variant={tab === 'domains' ? 'primary' : 'ghost'} onClick={() => setTab('domains')}>المجالات</Button>
        </div>
        {tab === 'tracks' ? <TracksPanel /> : tab === 'domains' ? <DomainsPanel /> : <SkillsPanel />}
      </div>
    </Container>
  )
}

function TracksPanel() {
  const navigate = useNavigate()
  const [search] = useSearchParams()
  const fromStudio = search.get('from')
  const requestedFamily = search.get('family')
  const initialFamily = GUIDANCE_TRACK_FAMILIES.find(family => family === requestedFamily) ?? ''
  const [showForm, setShowForm] = useState(search.get('new') === '1')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState({ title: '', slug: '', family: initialFamily as GuidanceTrackFamily | '', domainId: '', summary: '' })
  const tracks = useBackendResource<GuidanceTrackRow[]>({
    path: '/guidance/admin/tracks',
    initial: NO_TRACKS,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل مسارات الإرشاد.',
  })

  const domains = useBackendResource<GuidanceDomainRow[]>({ path: '/guidance/admin/domains', initial: [], isEmpty: () => false, errorMessage: 'تعذّر تحميل المجالات.' })

  async function create() {
    if (!form.family) { setError('اختر نوع التدريب واللابات المناسب للمسار.'); return }
    const body = { ...form, domainId: form.domainId || undefined, summary: form.summary.trim() || undefined }
    const problem = firstIssue(createGuidanceTrackSchema.safeParse(body))
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const created = await backendPost<{ track: GuidanceTrackRow; versionId: string }>(
        '/guidance/admin/tracks',
        body,
      )
      if (fromStudio === 'labs' || fromStudio === 'network-labs') navigate(`/admin/guidance/${form.family === 'NETWORKS' ? 'network-labs' : 'labs'}?trackId=${encodeURIComponent(created.track.id)}`)
      else navigate(`/admin/guidance/versions/${created.versionId}`)
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر إنشاء المسار.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="guidance-admin__actions">
        <Button variant="primary" disabled={busy} onClick={() => setShowForm((v) => !v)}>
          {showForm ? 'إلغاء' : 'مسار جديد +'}
        </Button>
      </div>
      <Feedback error={error} notice={null} />
      {showForm ? (
        <Card className="guidance-admin__form">
          {fromStudio === 'labs' || fromStudio === 'network-labs' ? <p className="guidance-admin__notice">أنشئ المسار أولًا، ثم ستعود مباشرة إلى استوديو اللابات لإعداد التدريب. يبقى المسار في التجهيز دون فتحه للطلاب أو البيع.</p> : null}
          <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: 'grid', gap: 16 }}>
          <div className="guidance-admin__grid">
            <InputField
              id="track-title"
              label="عنوان المسار"
              value={form.title}
              placeholder="تطوير Backend للويب"
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            />
            <InputField
              id="track-slug"
              label="المعرّف (إنجليزي)"
              value={form.slug}
              placeholder="backend-web"
              hint="يظهر في الرابط ولا يتغيّر بعد الإنشاء."
              onChange={(e) => setForm((f) => ({ ...f, slug: slugify(e.target.value) || e.target.value }))}
            />
            <SelectField id="track-domain" label="المجال" value={form.domainId} onChange={(e) => setForm((f) => ({ ...f, domainId: e.target.value }))}>
              <option value="">اختر مجالاً من الإدارة</option>
              {domains.data.filter((d) => !d.archivedAt).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </SelectField>
            {domains.status === 'error' ? <p role="alert">{domains.error} <Button size="sm" variant="ghost" onClick={domains.retry}>أعد تحميل المجالات</Button></p> : null}
            <SelectField
              id="track-family"
              label="نوع التدريب واللابات"
              hint="المجال ينظم المسارات. اختر هنا نوع التدريب العملي؛ مسارات الشبكات تستخدم استوديو مختبرات الشبكات."
              value={form.family}
              onChange={(e) => setForm((f) => ({ ...f, family: e.target.value as GuidanceTrackFamily | '' }))}
            >
              <option value="">اختر نوع التدريب</option>
              {GUIDANCE_TRACK_FAMILIES.map((family) => (
                <option key={family} value={family}>{FAMILY_LABEL[family]}</option>
              ))}
            </SelectField>
          </div>
          <TextAreaField
            id="track-summary"
            label="ملخّص (يظهر للزائر)"
            value={form.summary}
            onChange={(e) => setForm((f) => ({ ...f, summary: e.target.value }))}
          />
          <div>
            <Button variant="primary" disabled={busy} onClick={create}>
              {busy ? 'جارٍ الإنشاء…' : fromStudio === 'labs' || fromStudio === 'network-labs' ? 'إنشاء المسار وإعداد اللابات' : 'إنشاء المسار وفتح مسودته'}
            </Button>
          </div>
          </fieldset>
        </Card>
      ) : null}

      <DashboardResourceState
        state={tracks}
        emptyTitle="لا مسارات إرشاد بعد"
        emptyDescription="أنشئ مساراً ثم حرّر مسودته الأولى وأرسلها للمراجعة."
        onRetry={tracks.retry}
      >
        {(rows) => (
          <div className="guidance-admin__table-scroll">
            <Table
              rowKey={(r) => r.id}
              rows={rows}
              columns={[
                {
                  key: 'title',
                  header: 'المسار',
                  render: (r) => (
                    <div>
                      <strong>{r.title}</strong>
                      <p className="guidance-admin__muted" dir="ltr" style={{ textAlign: 'right' }}>{r.slug}</p>
                    </div>
                  ),
                },
                { key: 'family', header: 'المجال', render: (r) => trackDomainName(r) },
                {
                  key: 'published',
                  header: 'المنشور',
                  render: (r) => {
                    const v = publishedVersion(r)
                    return v ? <Badge tone="success">الإصدار {v.version}</Badge> : <Badge tone="gray">لا يوجد</Badge>
                  },
                },
                {
                  key: 'open',
                  header: 'قيد العمل',
                  render: (r) => {
                    const v = openVersion(r)
                    return v ? (
                      <Badge tone={STATUS_TONE[v.status]}>
                        الإصدار {v.version} — {STATUS_LABEL[v.status]}
                      </Badge>
                    ) : (
                      '—'
                    )
                  },
                },
                {
                  key: 'actions',
                  header: '',
                  render: (r) => (
                    <Button size="sm" variant="ghost" to={`/admin/guidance/tracks/${r.id}`}>
                      التفاصيل
                    </Button>
                  ),
                },
              ]}
            />
          </div>
        )}
      </DashboardResourceState>
    </>
  )
}

function SkillsPanel() {
  const [form, setForm] = useState({ name: '', slug: '', description: '' })
  const [editingId, setEditingId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const skills = useBackendResource<GuidanceSkillRow[]>({
    path: '/guidance/admin/skills',
    initial: NO_SKILLS,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل المهارات.',
  })

  async function save() {
    const body = { ...form, description: form.description.trim() || undefined }
    const problem = editingId ? null : firstIssue(createGuidanceSkillSchema.safeParse(body))
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    setError(null)
    try {
      if (editingId) {
        await backendPatch(`/guidance/admin/skills/${editingId}`, { name: body.name, description: body.description })
      } else {
        await backendPost('/guidance/admin/skills', body)
      }
      setForm({ name: '', slug: '', description: '' })
      setEditingId(null)
      skills.retry()
      setNotice('حُفظت المهارة.')
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر حفظ المهارة.'))
    } finally {
      setBusy(false)
    }
  }

  async function archive(row: GuidanceSkillRow) {
    const reason = (await promptDialog(`سبب أرشفة «${row.name}»؟ (المستعملة في إصدار لا تُؤرشف)`))
    if (!reason?.trim()) return
    setBusy(true)
    setError(null)
    try {
      await backendPost(`/guidance/admin/skills/${row.id}/archive`, { reason })
      skills.retry()
      setNotice('أُرشفت المهارة.')
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّرت الأرشفة.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Card className="guidance-admin__form">
        <div className="guidance-admin__grid">
          <InputField
            id="skill-name"
            label="اسم المهارة"
            value={form.name}
            placeholder="تصميم API"
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          />
          <InputField
            id="skill-slug"
            label="المعرّف (إنجليزي)"
            value={form.slug}
            disabled={Boolean(editingId)}
            placeholder="api-design"
            onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))}
          />
        </div>
        <TextAreaField
          id="skill-description"
          label="وصف مختصر"
          value={form.description}
          onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
        />
        <div className="guidance-admin__actions">
          <Button variant="primary" disabled={busy} onClick={save}>
            {editingId ? 'حفظ التعديل' : 'إضافة مهارة'}
          </Button>
          {editingId ? (
            <Button variant="ghost" onClick={() => { setEditingId(null); setForm({ name: '', slug: '', description: '' }) }}>
              إلغاء
            </Button>
          ) : null}
        </div>
      </Card>
      <Feedback error={error} notice={notice} />
      <DashboardResourceState
        state={skills}
        emptyTitle="لا مهارات بعد"
        emptyDescription="المهارات كتالوج مشترك تُربط بالمسارات عبر إصداراتها."
        onRetry={skills.retry}
      >
        {(rows) => (
          <div className="guidance-admin__table-scroll">
            <Table
              rowKey={(r) => r.id}
              rows={rows}
              columns={[
                { key: 'name', header: 'المهارة', render: (r) => <strong>{r.name}</strong> },
                { key: 'slug', header: 'المعرّف', render: (r) => <span dir="ltr">{r.slug}</span> },
                { key: 'description', header: 'الوصف', render: (r) => r.description ?? '—' },
                {
                  key: 'actions',
                  header: '',
                  render: (r) => (
                    <div className="guidance-admin__actions">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setEditingId(r.id)
                          setForm({ name: r.name, slug: r.slug, description: r.description ?? '' })
                        }}
                      >
                        تعديل
                      </Button>
                      <Button size="sm" variant="danger" disabled={busy} onClick={() => archive(r)}>
                        أرشفة
                      </Button>
                    </div>
                  ),
                },
              ]}
            />
          </div>
        )}
      </DashboardResourceState>
    </>
  )
}

/** تفاصيل المسار: بياناته وإصداراته، وإنشاء إصدار جديد وأرشفته. */
export function AdminGuidanceTrack() {
  const domains = useBackendResource<GuidanceDomainRow[]>({ path: '/guidance/admin/domains', initial: [], isEmpty: () => false, errorMessage: 'تعذّر تحميل المجالات.' })
  const { trackId = '' } = useParams()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [edit, setEdit] = useState<{ title: string; summary: string; domainId: string } | null>(null)
  const track = useBackendResource<GuidanceTrackRow | null>({
    path: trackId ? `/guidance/admin/tracks/${trackId}` : null,
    initial: null,
    isEmpty: (row) => row === null,
    errorMessage: 'تعذّر تحميل المسار.',
  })

  async function run(label: string, action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await action()
    } catch (err) {
      setError(backendErrorMessage(err, label))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Container>
      <div className="guidance-admin">
        <DashboardResourceState
          state={track}
          emptyTitle="المسار غير موجود"
          emptyDescription="ربما أُرشف أو أن الرابط غير صحيح."
          onRetry={track.retry}
        >
          {(row) =>
            row ? (
              <>
                <PageHeader
                  title={row.title}
                  subtitle={`${trackDomainName(row)} — ${row.slug}`}
                  actions={
                    <Button variant="ghost" to="/admin/guidance">
                      كل المسارات
                    </Button>
                  }
                />
                {row.family === 'NETWORKS' && <Button variant="secondary" to={`/admin/guidance/network-labs?trackId=${row.id}`}>إسناد مرشد الشبكات وإدارة اللابات</Button>}
                {row.family !== 'NETWORKS' && <Button variant="secondary" to="/admin/guidance/labs">إسناد مرشد وإدارة لابات المسار</Button>}
                <Feedback error={error} notice={notice} />
                <Card className="guidance-admin__form">
                  {edit ? (
                    <>
                      <SelectField id="edit-track-domain" label="المجال" value={edit.domainId} onChange={(e) => setEdit({ ...edit, domainId: e.target.value })}>
                        <option value="">بلا مجال مخصص</option>
                        {domains.data.filter((d) => !d.archivedAt).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                      </SelectField>
                      <InputField
                        id="edit-track-title"
                        label="العنوان"
                        value={edit.title}
                        onChange={(e) => setEdit({ ...edit, title: e.target.value })}
                      />
                      <TextAreaField
                        id="edit-track-summary"
                        label="الملخّص"
                        value={edit.summary}
                        onChange={(e) => setEdit({ ...edit, summary: e.target.value })}
                      />
                      <div className="guidance-admin__actions">
                        <Button
                          variant="primary"
                          disabled={busy}
                          onClick={() =>
                            run('تعذّر حفظ المسار.', async () => {
                              await backendPatch(`/guidance/admin/tracks/${row.id}`, {
                                title: edit.title,
                                domainId: edit.domainId || null,
                                summary: edit.summary.trim() || undefined,
                              })
                              setEdit(null)
                              track.retry()
                              setNotice('حُفظ المسار.')
                            })
                          }
                        >
                          حفظ
                        </Button>
                        <Button variant="ghost" onClick={() => setEdit(null)}>إلغاء</Button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="guidance-admin__muted">{row.summary || 'بلا ملخّص.'}</p>
                      <div className="guidance-admin__actions">
                        <Button variant="ghost" onClick={() => setEdit({ title: row.title, summary: row.summary ?? '', domainId: row.domainId ?? '' })}>
                          تعديل البيانات
                        </Button>
                        <Button
                          variant="primary"
                          disabled={busy || !canCreateNextVersion(row)}
                          title={canCreateNextVersion(row) ? undefined : 'يوجد إصدار مفتوح — أكمله أولاً'}
                          onClick={() =>
                            run('تعذّر إنشاء الإصدار.', async () => {
                              const created = await backendPost<GuidanceVersionDetail>(
                                `/guidance/admin/tracks/${row.id}/versions`,
                                {},
                              )
                              navigate(`/admin/guidance/versions/${created.id}`)
                            })
                          }
                        >
                          إصدار جديد
                        </Button>
                        <Button
                          variant="danger"
                          disabled={busy}
                          onClick={async () => {
                            const reason = (await promptDialog('سبب أرشفة المسار؟ (ذو الإصدار المنشور يُوقف أولاً)'))
                            if (!reason?.trim()) return
                            void run('تعذّرت الأرشفة.', async () => {
                              await backendPost(`/guidance/admin/tracks/${row.id}/archive`, { reason })
                              navigate('/admin/guidance')
                            })
                          }}
                        >
                          أرشفة المسار
                        </Button>
                      </div>
                    </>
                  )}
                </Card>
                <div className="guidance-admin__table-scroll">
                  <Table
                    rowKey={(v) => v.id}
                    rows={row.versions}
                    columns={[
                      { key: 'version', header: 'الإصدار', render: (v) => <strong>{v.version}</strong> },
                      {
                        key: 'status',
                        header: 'الحالة',
                        render: (v) => <Badge tone={STATUS_TONE[v.status]}>{STATUS_LABEL[v.status]}</Badge>,
                      },
                      {
                        key: 'updated',
                        header: 'آخر تحديث',
                        render: (v) => new Date(v.updatedAt).toLocaleDateString('ar-SA'),
                      },
                      {
                        key: 'open',
                        header: '',
                        render: (v) => (
                          <Button size="sm" variant="ghost" to={`/admin/guidance/versions/${v.id}`}>
                            فتح
                          </Button>
                        ),
                      },
                    ]}
                  />
                </div>
              </>
            ) : null
          }
        </DashboardResourceState>
      </div>
    </Container>
  )
}

function DomainsPanel() {
  const domains = useBackendResource<GuidanceDomainRow[]>({ path: '/guidance/admin/domains', initial: [], isEmpty: (rows) => rows.length === 0, errorMessage: 'تعذّر تحميل المجالات.' })
  const [form, setForm] = useState({ slug: '', name: '', description: '' })
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  async function save() {
    const parsed = createGuidanceDomainSchema.safeParse({ ...form, description: form.description.trim() || undefined })
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? 'تحقق من البيانات'); return }
    setBusy(true); setError(null); setNotice(null)
    try {
      if (editing) await backendPatch(`/guidance/admin/domains/${editing}`, { name: parsed.data.name, description: parsed.data.description })
      else await backendPost('/guidance/admin/domains', parsed.data)
      setNotice(editing ? 'حُفظت تعديلات المجال.' : 'أُضيف المجال. يمكنك الآن ربط المسارات به.')
      setEditing(null); setForm({ slug: '', name: '', description: '' }); domains.retry()
    } catch (err) { setError(backendErrorMessage(err, 'تعذّر حفظ المجال.')) }
    finally { setBusy(false) }
  }
  return <>
    <Card className="guidance-admin__form">
      <h2>{editing ? 'تعديل المجال' : 'مجال جديد'}</h2>
      <p className="guidance-admin__muted">المجال يجمع المسارات المتقاربة، مثل هندسة البرمجيات. إنشاء المجال لا يفتح اشتراكًا أو يغيّر وصول الطلاب.</p>
      <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: 'grid', gap: 16 }}>
      <InputField id="domain-name" label="اسم المجال" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      <InputField id="domain-slug" label="المعرّف الإنجليزي" value={form.slug} disabled={Boolean(editing)} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
      <TextAreaField id="domain-description" label="الوصف" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      <Button variant="primary" disabled={busy} onClick={save}>{busy ? 'جارٍ حفظ المجال…' : 'حفظ المجال'}</Button>
      {editing && <Button variant="ghost" onClick={() => { setEditing(null); setForm({ slug: '', name: '', description: '' }) }}>إلغاء</Button>}
      </fieldset>
    </Card>
    <Feedback error={error} notice={notice} />
    <DashboardResourceState state={domains} emptyTitle="لا مجالات بعد" emptyDescription="أضف مجالاتك ثم اربط المسارات بها. لا يفتح إنشاء المجال أي اشتراك." onRetry={domains.retry}>
      {(rows) => <div className="guidance-admin__table-scroll"><Table rows={rows} rowKey={(row) => row.id} columns={[
        { key: 'name', header: 'المجال', render: (row) => <strong>{row.name}</strong> },
        { key: 'slug', header: 'المعرّف', render: (row) => <span dir="ltr">{row.slug}</span> },
        { key: 'status', header: 'الحالة', render: (row) => row.archivedAt ? 'مؤرشف' : 'متاح للإعداد' },
        { key: 'actions', header: '', render: (row) => <div className="guidance-admin__actions">
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setEditing(row.id); setNotice(null); setForm({ name: row.name, slug: row.slug, description: row.description ?? '' }) }}>تعديل</Button>
          {!row.archivedAt && <Button size="sm" variant="danger" disabled={busy} onClick={async () => {
            const reason = (await promptDialog('سبب أرشفة المجال؟ تُمنع الأرشفة إذا بقيت مسارات مرتبطة به.'))
            if (!reason?.trim()) return
            setBusy(true); setError(null)
            try { await backendPost(`/guidance/admin/domains/${row.id}/archive`, { reason }); domains.retry() }
            catch (err) { setError(backendErrorMessage(err, 'تعذّرت الأرشفة.')) }
            finally { setBusy(false) }
          }}>أرشفة</Button>}
        </div> },
      ]} /></div>}
    </DashboardResourceState>
  </>
}

export function MentorGuidanceContent() {
  const navigate = useNavigate()
  const tracks = useBackendResource<GuidanceTrackRow[]>({ path: '/guidance/mentor/content/tracks', initial: [], isEmpty: (rows) => !rows.length, errorMessage: 'تعذّر تحميل مساراتك المسندة.' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return <Container><div className="guidance-admin">
    <PageHeader title="إعداد محتوى مساراتي" subtitle="حرّر مسودات المسارات التي أسندتها الإدارة لك، ثم أرسلها للمراجعة. الاعتماد والنشر بقرار الإدارة." />
    <Feedback error={error} notice={null} />
    <DashboardResourceState state={tracks} emptyTitle="لا مسارات مسندة لإعداد المحتوى" emptyDescription="تحدد الإدارة المسارات التي يمكنك إعداد محتواها. إسناد الطلاب لا يمنح صلاحية تحرير مسارات أخرى." onRetry={tracks.retry}>
      {(rows) => <div className="guidance-admin__grid">{rows.map((track) => <Card key={track.id} className="guidance-admin__form">
        <h2>{track.title}</h2><p>{trackDomainName(track)}</p>
        {track.versions.map((version) => <Button key={version.id} variant="ghost" to={`/mentor/guidance/content/versions/${version.id}`}>الإصدار {version.version} — {STATUS_LABEL[version.status]}</Button>)}
        {canCreateNextVersion(track) && <Button disabled={busy} onClick={async () => {
          setBusy(true); setError(null)
          try { const version = await backendPost<GuidanceVersionDetail>(`/guidance/mentor/content/tracks/${track.id}/versions`, {}); navigate(`/mentor/guidance/content/versions/${version.id}`) }
          catch (err) { setError(backendErrorMessage(err, 'تعذّر إنشاء مسودة جديدة.')) }
          finally { setBusy(false) }
        }}>إنشاء إصدار جديد</Button>}
      </Card>)}</div>}
    </DashboardResourceState>
  </div></Container>
}
