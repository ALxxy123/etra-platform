import { useState } from 'react'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Card } from '../components/Card/Card'
import { Container } from '../components/Container/Container'
import { ImageUploader } from '../components/ImageUploader/ImageUploader'
import { InputField, SelectField, TextAreaField } from '../components/InputField/InputField'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { PartnerLogo } from '../components/PartnerLockup/PartnerLockup'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { Table } from '../components/Table/Table'
import { backendErrorMessage, backendPatch, backendPost } from '../lib/backendClient'
import { formatArNumber } from '../lib/formatAr'
import {
  EMPTY_PARTNER_FORM,
  PARTNER_BIO_MAX,
  partnerPayload,
  partnerToForm,
  suggestPartnerSlug,
  validatePartnerForm,
  type PartnerFormValues,
} from '../lib/partnerForm'
import type { AdminPartner } from '../lib/partners'
import { useBackendResource } from '../lib/useBackendResource'

const NO_PARTNERS: AdminPartner[] = []

/**
 * سجلّ الجهات الشريكة.
 *
 * الجهة تُضاف هنا مرة، ثم تُختار في نموذج أي معسكر مع نوع العلاقة. الفصل
 * مقصود: شريكٌ يُكتب اسمه في كل معسكر ينتهي بـ«جامعة الملك سعود» و«جامعة
 * الملك سعود.» جهتين، وبشعار قديم في نصف المعسكرات.
 *
 * لا حذف: **الأرشفة** تُخفي الجهة من الاختيار ومن صفحتها العامة، وتُبقيها
 * على المعسكرات التي قُدِّمت بها — تاريخ الشراكة لا يُمحى بانتهائها.
 */
export function AdminPartners() {
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState<PartnerFormValues>(EMPTY_PARTNER_FORM)
  /* شعارٌ اختير ولم يُعتمد رفعه يقفل الحفظ — وإلا حُفظ الرابط القديم بصمت. */
  const [logoBusy, setLogoBusy] = useState(false)

  const partners = useBackendResource<AdminPartner[]>({
    path: '/partners/admin',
    initial: NO_PARTNERS,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل الشركاء.',
  })

  function set(patch: Partial<PartnerFormValues>) {
    setForm((current) => ({ ...current, ...patch }))
  }

  function openCreate() {
    setEditingId(null)
    setForm(EMPTY_PARTNER_FORM)
    setShowForm(true)
    setError(null)
    setNotice(null)
  }

  function openEdit(row: AdminPartner) {
    setEditingId(row.id)
    setForm(partnerToForm(row))
    setShowForm(true)
    setError(null)
    setNotice(null)
  }

  async function save() {
    const problem = validatePartnerForm(form)
    if (problem) {
      setError(problem)
      return
    }
    setBusyId(editingId ?? 'new')
    setError(null)
    try {
      const body = partnerPayload(form)
      if (editingId) await backendPatch(`/partners/${editingId}`, body)
      else await backendPost('/partners', body)
      setShowForm(false)
      setEditingId(null)
      setForm(EMPTY_PARTNER_FORM)
      partners.retry()
      setNotice('حُفظ الشريك. اختره الآن من نموذج المعسكر.')
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر حفظ الشريك.'))
    } finally {
      setBusyId(null)
    }
  }

  async function toggleArchive(row: AdminPartner) {
    const archiving = row.archivedAt === null
    if (
      archiving &&
      !window.confirm(
        `أرشفة «${row.name}»؟ تختفي من اختيار المعسكرات ومن صفحتها العامة، وتبقى على ${formatArNumber(row.bootcampCount)} معسكر قُدِّم بها.`,
      )
    ) {
      return
    }
    setBusyId(row.id)
    setError(null)
    try {
      await backendPost(`/partners/${row.id}/${archiving ? 'archive' : 'unarchive'}`, {})
      partners.retry()
      setNotice(archiving ? `أُرشفت «${row.name}».` : `أُعيدت «${row.name}».`)
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر تحديث حالة الشريك.'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Container>
      <PageHeader
        title="شركاء المعسكرات"
        subtitle="الجهات التي تُقدَّم المعسكرات بالشراكة معها. أضف الجهة هنا، ثم اخترها ونوع العلاقة من نموذج المعسكر."
        actions={
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <Button variant="ghost" to="/admin/bootcamps">
              إدارة المعسكرات
            </Button>
            <Button variant="primary" onClick={showForm ? () => setShowForm(false) : openCreate}>
              {showForm ? 'إلغاء' : 'إضافة شريك +'}
            </Button>
          </div>
        }
      />

      {error ? (
        <p className="etra-small" role="alert" style={{ fontWeight: 700, marginBottom: 12 }}>
          {error}
        </p>
      ) : null}
      {notice && !error ? (
        <p className="etra-small" role="status" style={{ marginBottom: 12 }}>
          {notice}
        </p>
      ) : null}

      {showForm ? (
        <Card style={{ marginBottom: 16, display: 'grid', gap: 12 }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))',
              gap: 12,
            }}
          >
            <InputField
              id="partner-name"
              label="اسم الجهة"
              value={form.name}
              placeholder="جامعة الملك سعود"
              onChange={(e) => {
                const name = e.target.value
                // المعرّف يتبع الاسم عند الإنشاء ما لم يُعدَّل يدوياً: تغييره
                // لجهة قائمة يكسر رابط صفحتها المُشارَك.
                const followsName = !editingId && form.slug === suggestPartnerSlug(form.name)
                set(followsName ? { name, slug: suggestPartnerSlug(name) } : { name })
              }}
            />
            <InputField
              id="partner-slug"
              label="المعرّف في الرابط (إنجليزي)"
              value={form.slug}
              dir="ltr"
              placeholder="king-saud-university"
              hint={form.slug ? `etra.sa/partners/${form.slug}` : undefined}
              onChange={(e) => set({ slug: e.target.value.toLowerCase() })}
            />
            <InputField
              id="partner-website"
              label="الموقع الرسمي (اختياري)"
              value={form.websiteUrl}
              dir="ltr"
              placeholder="https://"
              onChange={(e) => set({ websiteUrl: e.target.value })}
            />
            <SelectField
              id="partner-published"
              label="صفحة الشريك العامة"
              value={form.published ? 'yes' : 'no'}
              onChange={(e) => set({ published: e.target.value === 'yes' })}
            >
              <option value="yes">منشورة — تُربط من صفحات المعسكرات</option>
              <option value="no">مخفية — يظهر اسمه وشعاره بلا صفحة</option>
            </SelectField>
          </div>
          <TextAreaField
            id="partner-bio"
            label={`نبذة عن الجهة (اختيارية — حتى ${formatArNumber(PARTNER_BIO_MAX)} حرف)`}
            value={form.bio}
            maxLength={PARTNER_BIO_MAX}
            onChange={(e) => set({ bio: e.target.value })}
          />
          <ImageUploader
            label="شعار الجهة (اختياري)"
            spec="partnerLogo"
            value={form.logoUrl || null}
            onChange={(url) => set({ logoUrl: url ?? '' })}
            onBusyChange={setLogoBusy}
          />
          <div>
            <Button variant="primary" onClick={() => void save()} disabled={busyId !== null || logoBusy}>
              {busyId !== null
                ? 'جارٍ الحفظ...'
                : logoBusy
                  ? 'اعتمد الشعار أولاً'
                  : editingId
                    ? 'حفظ التعديل'
                    : 'إضافة الشريك'}
            </Button>
          </div>
        </Card>
      ) : null}

      <DashboardResourceState
        state={partners}
        emptyTitle="لا شركاء بعد"
        emptyDescription="أضف أول جهة شريكة، ثم اخترها من نموذج المعسكر ليظهر «بالشراكة مع» في صفحته وشهادته."
        emptyAction={<Button onClick={openCreate}>إضافة شريك</Button>}
        onRetry={partners.retry}
      >
        {(rows) => (
          <Table
            rowKey={(row) => row.id}
            rows={rows}
            columns={[
              {
                key: 'partner',
                header: 'الجهة',
                render: (row) => (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <PartnerLogo partner={row} size="md" />
                    <strong style={{ overflowWrap: 'anywhere' }}>{row.name}</strong>
                  </div>
                ),
              },
              {
                key: 'bootcamps',
                header: 'المعسكرات',
                render: (row) => formatArNumber(row.bootcampCount),
              },
              {
                key: 'status',
                header: 'الحالة',
                render: (row) =>
                  row.archivedAt ? (
                    <Badge tone="gray">مؤرشفة</Badge>
                  ) : row.publishedAt ? (
                    <Badge tone="success">صفحتها منشورة</Badge>
                  ) : (
                    <Badge tone="warning">بلا صفحة عامة</Badge>
                  ),
              },
              {
                key: 'actions',
                header: '',
                render: (row) => (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {row.publishedAt && !row.archivedAt ? (
                      <Button size="sm" variant="ghost" to={`/partners/${row.slug}`}>
                        عرض الصفحة
                      </Button>
                    ) : null}
                    <Button size="sm" variant="ghost" disabled={busyId === row.id} onClick={() => openEdit(row)}>
                      تعديل
                    </Button>
                    <Button
                      size="sm"
                      variant={row.archivedAt ? 'secondary' : 'danger'}
                      disabled={busyId === row.id}
                      onClick={() => void toggleArchive(row)}
                    >
                      {row.archivedAt ? 'إعادة' : 'أرشفة'}
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        )}
      </DashboardResourceState>
    </Container>
  )
}
