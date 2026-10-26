import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  GUIDANCE_TRACK_FAMILIES,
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
  const [tab, setTab] = useState<'tracks' | 'skills'>('tracks')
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
        </div>
        {tab === 'tracks' ? <TracksPanel /> : <SkillsPanel />}
      </div>
    </Container>
  )
}

function TracksPanel() {
  const navigate = useNavigate()
  const [showForm, setShowForm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState({ title: '', slug: '', family: 'PROGRAMMING' as GuidanceTrackFamily, summary: '' })
  const tracks = useBackendResource<GuidanceTrackRow[]>({
    path: '/guidance/admin/tracks',
    initial: NO_TRACKS,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل مسارات الإرشاد.',
  })

  async function create() {
    const body = { ...form, summary: form.summary.trim() || undefined }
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
      navigate(`/admin/guidance/versions/${created.versionId}`)
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر إنشاء المسار.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="guidance-admin__actions">
        <Button variant="primary" onClick={() => setShowForm((v) => !v)}>
          {showForm ? 'إلغاء' : 'مسار جديد +'}
        </Button>
      </div>
      <Feedback error={error} notice={null} />
      {showForm ? (
        <Card className="guidance-admin__form">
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
            <SelectField
              id="track-family"
              label="العائلة"
              value={form.family}
              onChange={(e) => setForm((f) => ({ ...f, family: e.target.value as GuidanceTrackFamily }))}
            >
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
              {busy ? 'جارٍ الإنشاء…' : 'إنشاء المسار وفتح مسودته'}
            </Button>
          </div>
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
                { key: 'family', header: 'العائلة', render: (r) => FAMILY_LABEL[r.family] },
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
    const reason = window.prompt(`سبب أرشفة «${row.name}»؟ (المستعملة في إصدار لا تُؤرشف)`)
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
  const { trackId = '' } = useParams()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [edit, setEdit] = useState<{ title: string; summary: string } | null>(null)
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
                  subtitle={`${FAMILY_LABEL[row.family]} — ${row.slug}`}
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
                        <Button variant="ghost" onClick={() => setEdit({ title: row.title, summary: row.summary ?? '' })}>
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
                          onClick={() => {
                            const reason = window.prompt('سبب أرشفة المسار؟ (ذو الإصدار المنشور يُوقف أولاً)')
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
