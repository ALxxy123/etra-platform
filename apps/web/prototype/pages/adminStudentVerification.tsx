import { AdminVerifiedStudents } from './AdminVerifiedStudents'
import { useState } from 'react'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Card } from '../components/Card/Card'
import { Container } from '../components/Container/Container'
import {
  InputField,
  SelectField,
  TextAreaField,
} from '../components/InputField/InputField'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { Table } from '../components/Table/Table'
import {
  backendDelete,
  backendErrorMessage,
  backendGetBlob,
  backendPatch,
  backendPost,
} from '../lib/backendClient'
import { useBackendResource } from '../lib/useBackendResource'
import {
  PROOF_STATUS_LABEL,
  proofStatusTone,
  universityPayload,
  validateUniversityForm,
  type AdminUniversity,
  type ProofRequest,
  type UniversityForm,
} from '../lib/adminStudentVerificationForm'
import { confirmDialog } from '../components/ConfirmDialog/ConfirmDialog'

/**
 * مراجعة طلبات التوثيق الطلابي وإدارة الجامعات.
 *
 * القبول من هنا يمرّ بنفس دالة المنح التي يمرّ بها مسار الرمز على الخادم،
 * فمدة الصلاحية والإشعار واحدة مهما كان طريق التوثيق.
 */

const NO_REQUESTS: ProofRequest[] = []
const NO_UNIVERSITIES: AdminUniversity[] = []

const EMPTY_UNIVERSITY: UniversityForm = {
  name: '',
  slug: '',
  domains: '',
  active: true,
}

export function AdminStudentVerification() {
  const [status, setStatus] = useState<'PENDING' | 'APPROVED' | 'REJECTED'>(
    'PENDING',
  )
  const [note, setNote] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  /**
   * الوثيقة خاصة: تُجلب بجلسة الأدمن ثم تُفتح من ذاكرة المتصفح. التبويب يُفتح
   * قبل الجلب — فتحه بعد انتظار شبكي يحجبه مانع النوافذ المنبثقة.
   */
  async function openProof(requestId: string) {
    const tab = window.open('about:blank', '_blank')
    try {
      const blob = await backendGetBlob(
        `/student-verification/admin/requests/${requestId}/proof`,
      )
      const url = URL.createObjectURL(blob)
      if (tab) tab.location.href = url
      else window.location.assign(url)
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (err) {
      tab?.close()
      setError(backendErrorMessage(err, 'تعذّر فتح الوثيقة.'))
    }
  }
  const [verificationRevision, setVerificationRevision] = useState(0)

  const [showUni, setShowUni] = useState(false)
  const [editingUniId, setEditingUniId] = useState<string | null>(null)
  const [uniForm, setUniForm] = useState<UniversityForm>(EMPTY_UNIVERSITY)

  const requests = useBackendResource<ProofRequest[]>({
    path: `/student-verification/admin/requests?status=${status}`,
    initial: NO_REQUESTS,
    isEmpty: (items) => items.length === 0,
    errorMessage: 'تعذّر تحميل طلبات التوثيق.',
  })

  const universities = useBackendResource<AdminUniversity[]>({
    path: '/student-verification/admin/universities',
    initial: NO_UNIVERSITIES,
    isEmpty: (items) => items.length === 0,
    errorMessage: 'تعذّر تحميل الجامعات.',
  })

  async function review(row: ProofRequest, approve: boolean) {
    const label = approve ? 'قبول' : 'رفض'
    if (
      !(await confirmDialog(
        `${label} طلب «${row.user.fullName}»؟${
          approve ? ' سيُفعَّل خصم الطالب على حسابه فوراً.' : ''
        }`,
      ))
    ) {
      return
    }
    setBusyId(row.id)
    setError(null)
    try {
      await backendPatch(`/student-verification/admin/requests/${row.id}`, {
        approve,
        note: note.trim() || undefined,
      })
      setNote('')
      setNotice(approve ? 'قُبل الطلب ووُثِّق الحساب.' : 'رُفض الطلب.')
      requests.retry()
      setVerificationRevision((value) => value + 1)
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر تنفيذ المراجعة.'))
    } finally {
      setBusyId(null)
    }
  }

  async function saveUniversity() {
    const problem = validateUniversityForm(uniForm)
    if (problem) {
      setError(problem)
      return
    }
    setBusyId('uni')
    setError(null)
    try {
      const body = universityPayload(uniForm)
      if (editingUniId) {
        await backendPatch(
          `/student-verification/admin/universities/${editingUniId}`,
          body,
        )
      } else {
        await backendPost('/student-verification/admin/universities', body)
      }
      setUniForm(EMPTY_UNIVERSITY)
      setEditingUniId(null)
      setShowUni(false)
      universities.retry()
      setNotice('حُفظت الجامعة.')
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر حفظ الجامعة.'))
    } finally {
      setBusyId(null)
    }
  }

  async function removeUniversity(row: AdminUniversity) {
    if (
      !(await confirmDialog(
        `حذف «${row.name}»؟ من وُثّق بها يحتفظ بتوثيقه، لكن لن يتوثّق بها أحد بعد الآن.`,
      ))
    ) {
      return
    }
    setBusyId(row.id)
    try {
      await backendDelete(
        `/student-verification/admin/universities/${row.id}`,
      )
      universities.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر حذف الجامعة.'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Container>
      <PageHeader
        title="التوثيق الطلابي"
        subtitle="تابع الحسابات الموثّقة، وراجع طلبات الإثبات اليدوي، وأدر الجامعات."
        actions={
          <Button
            variant="primary"
            onClick={
              showUni
                ? () => setShowUni(false)
                : () => {
                    setEditingUniId(null)
                    setUniForm(EMPTY_UNIVERSITY)
                    setShowUni(true)
                  }
            }
          >
            {showUni ? 'إلغاء' : 'إضافة جامعة +'}
          </Button>
        }
      />

      {error ? (
        <p
          className="etra-small"
          role="alert"
          style={{ fontWeight: 700, marginBottom: 12 }}
        >
          {error}
        </p>
      ) : null}
      {notice && !error ? (
        <p className="etra-small" role="status" style={{ marginBottom: 12 }}>
          {notice}
        </p>
      ) : null}

      {showUni ? (
        <Card style={{ marginBottom: 16, display: 'grid', gap: 12 }}>
          <div
            style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}
          >
            <InputField
              id="uni-name"
              label="اسم الجامعة"
              value={uniForm.name}
              placeholder="جامعة الملك سعود"
              onChange={(e) =>
                setUniForm((f) => ({ ...f, name: e.target.value }))
              }
            />
            <InputField
              id="uni-slug"
              label="المعرّف (إنجليزي)"
              value={uniForm.slug}
              placeholder="ksu"
              dir="ltr"
              onChange={(e) =>
                setUniForm((f) => ({ ...f, slug: e.target.value }))
              }
            />
          </div>
          <TextAreaField
            id="uni-domains"
            label="النطاقات المقبولة"
            value={uniForm.domains}
            placeholder="ksu.edu.sa، students.ksu.edu.sa"
            dir="ltr"
            onChange={(e) =>
              setUniForm((f) => ({ ...f, domains: e.target.value }))
            }
          />
          <p className="etra-small">
            افصل بينها بفاصلة أو سطر. النطاق يشمل نطاقاته الفرعية تلقائياً —
            فـ«ksu.edu.sa» يقبل «students.ksu.edu.sa».
          </p>
          <div>
            <Button
              variant="primary"
              onClick={saveUniversity}
              disabled={busyId !== null}
            >
              {editingUniId ? 'حفظ التعديل' : 'إضافة الجامعة'}
            </Button>
          </div>
        </Card>
      ) : null}

      <AdminVerifiedStudents refreshKey={verificationRevision} />

      {/* ── طابور المراجعة ── */}
      <Card style={{ marginBottom: 24, display: 'grid', gap: 12 }}>
        <SelectField
          id="req-status"
          label="حالة الطلبات"
          value={status}
          onChange={(e) =>
            setStatus(e.target.value as 'PENDING' | 'APPROVED' | 'REJECTED')
          }
        >
          <option value="PENDING">قيد المراجعة</option>
          <option value="APPROVED">مقبولة</option>
          <option value="REJECTED">مرفوضة</option>
        </SelectField>

        {status === 'PENDING' ? (
          <TextAreaField
            id="req-note"
            label="ملاحظة المراجعة (تصل للمستخدم عند الرفض)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        ) : null}

        <DashboardResourceState
          state={requests}
          emptyTitle="لا طلبات في هذه الحالة"
          onRetry={requests.retry}
        >
          {(rows) => (
            <Table
              rowKey={(r) => r.id}
              rows={rows}
              columns={[
                {
                  key: 'user',
                  header: 'المستخدم',
                  render: (r) => (
                    <div>
                      <div>{r.user.fullName}</div>
                      <div className="etra-small" dir="ltr">
                        {r.user.email}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'university',
                  header: 'الجامعة',
                  render: (r) =>
                    r.university?.name ?? r.universityNameRaw ?? '—',
                },
                {
                  key: 'proof',
                  header: 'الإثبات',
                  render: (r) =>
                    r.file ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void openProof(r.id)}
                      >
                        عرض الوثيقة
                      </Button>
                    ) : r.proofUrl ? (
                      // طلب قديم: وثيقته في التخزين العام قبل نقلها للخاص.
                      <a
                        href={r.proofUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        عرض الملف
                      </a>
                    ) : (
                      '—'
                    ),
                },
                {
                  key: 'status',
                  header: 'الحالة',
                  render: (r) => (
                    <Badge tone={proofStatusTone(r.status)}>
                      {PROOF_STATUS_LABEL[r.status] ?? r.status}
                    </Badge>
                  ),
                },
                {
                  key: 'actions',
                  header: '',
                  render: (r) =>
                    r.status === 'PENDING' ? (
                      <div style={{ display: 'flex', gap: 6 }}>
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={busyId === r.id}
                          onClick={() => review(r, true)}
                        >
                          قبول
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={busyId === r.id}
                          onClick={() => review(r, false)}
                        >
                          رفض
                        </Button>
                      </div>
                    ) : (
                      <span className="etra-small">{r.reviewNote ?? ''}</span>
                    ),
                },
              ]}
            />
          )}
        </DashboardResourceState>
      </Card>

      {/* ── الجامعات ── */}
      <PageHeader title="الجامعات المدعومة" subtitle="" />
      <DashboardResourceState
        state={universities}
        emptyTitle="لا جامعات مسجّلة"
        emptyDescription="بلا جامعة واحدة على الأقل لا يستطيع أحد التوثيق ببريده الجامعي."
        onRetry={universities.retry}
      >
        {(rows) => (
          <Table
            rowKey={(r) => r.id}
            rows={rows}
            columns={[
              { key: 'name', header: 'الجامعة', render: (r) => r.name },
              {
                key: 'domains',
                header: 'النطاقات',
                render: (r) => (
                  <span dir="ltr">{r.acceptedDomains.join('، ')}</span>
                ),
              },
              {
                key: 'active',
                header: 'الحالة',
                render: (r) => (
                  <Badge tone={r.active ? 'success' : 'gray'}>
                    {r.active ? 'فعّالة' : 'معطّلة'}
                  </Badge>
                ),
              },
              {
                key: 'actions',
                header: '',
                render: (r) => (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditingUniId(r.id)
                        setUniForm({
                          name: r.name,
                          slug: r.slug,
                          domains: r.acceptedDomains.join('، '),
                          active: r.active,
                        })
                        setShowUni(true)
                      }}
                    >
                      تعديل
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={busyId === r.id}
                      onClick={() => removeUniversity(r)}
                    >
                      حذف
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
