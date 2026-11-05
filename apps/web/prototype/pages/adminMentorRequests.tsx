import { useEffect, useState } from 'react'
import { MENTOR_FILTER_DOMAINS } from '@etra/validators'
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
  backendErrorMessage,
  backendPatch,
  backendGetBlob,
} from '../lib/backendClient'
import { useBackendResource } from '../lib/useBackendResource'
import './mentor-applications.css'
import { confirmDialog } from '../components/ConfirmDialog/ConfirmDialog'

export type MentorApplication = {
  id: string
  fullName: string
  email: string
  phone?: string | null
  domain: string
  yearsOfExperience: number
  link?: string | null
  bio: string
  city?: string | null
  qualification?: string | null
  weeklyHours?: number | null
  topics?: string | null
  teachingExperience?: string | null
  cvFileName?: string | null
  shortlisted: boolean
  rating: number
  internalNote?: string | null
  status: 'PENDING' | 'APPROVED' | 'REJECTED'
  reviewNote?: string | null
  reviewedAt?: string | null
  reviewedBy?: { id: string; fullName: string } | null
  createdAt: string
}
type Results = {
  items: MentorApplication[]
  total: number
  page: number
  totalPages: number
}
const EMPTY: Results = { items: [], total: 0, page: 1, totalPages: 0 }
const LABEL = { PENDING: 'قيد المراجعة', APPROVED: 'مقبول', REJECTED: 'مرفوض' }
function formatDate(iso?: string | null) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return '—'
  return new Intl.DateTimeFormat('ar-SA', {
    dateStyle: 'medium',
    calendar: 'gregory',
    timeZone: 'Asia/Riyadh',
  }).format(new Date(iso))
}

export function AdminMentorRequests() {
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState({
    status: '',
    domain: '',
    minExperience: '0',
    shortlisted: '',
    sort: 'newest',
    q: '',
  })
  const [selected, setSelected] = useState<MentorApplication | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const params = new URLSearchParams({ page: String(page), pageSize: '20' })
  for (const [key, value] of Object.entries(filters))
    if (value !== '') params.set(key, value)
  const resource = useBackendResource<Results>({
    path: `/mentor-applications/admin/search?${params}`,
    initial: EMPTY,
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل طلبات الإرشاد.',
  })
  function filter(key: keyof typeof filters, value: string) {
    setFilters((old) => ({ ...old, [key]: value }))
    setPage(1)
    setSelected(null)
  }
  function saved(row: MentorApplication, message: string) {
    setSelected(row)
    setNotice(message)
    resource.retry()
  }
  return (
    <Container>
      <PageHeader
        title="طلبات الانضمام للإرشاد"
        subtitle="راجع الخبرات والسير الذاتية، وابنِ قائمة المرشحين قبل اتخاذ قرار القبول."
      />
      <Card style={{ marginBottom: 20 }}>
        <form
          className="mentor-review-filters"
          onSubmit={(e) => {
            e.preventDefault()
            filter('q', query.trim())
          }}
        >
          <InputField
            id="mentor-search"
            label="الاسم، البريد، الجوال أو المهارات"
            value={query}
            maxLength={120}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Button type="submit">بحث</Button>
          <SelectField
            id="mentor-state"
            label="حالة الطلب"
            value={filters.status}
            onChange={(e) => filter('status', e.target.value)}
          >
            <option value="">كل الحالات</option>
            {Object.entries(LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
          <SelectField
            id="mentor-domain"
            label="المجال"
            value={filters.domain}
            onChange={(e) => filter('domain', e.target.value)}
          >
            <option value="">كل المجالات</option>
            {MENTOR_FILTER_DOMAINS.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </SelectField>
          <SelectField
            id="mentor-experience"
            label="الحد الأدنى للخبرة"
            value={filters.minExperience}
            onChange={(e) => filter('minExperience', e.target.value)}
          >
            {[0, 1, 3, 5, 10].map((n) => (
              <option key={n} value={n}>
                {n ? `${n} سنوات` : 'كل مستويات الخبرة'}
              </option>
            ))}
          </SelectField>
          <SelectField
            id="mentor-shortlist"
            label="قائمة المرشحين"
            value={filters.shortlisted}
            onChange={(e) => filter('shortlisted', e.target.value)}
          >
            <option value="">الجميع</option>
            <option value="true">المرشحون فقط</option>
            <option value="false">غير المرشحين</option>
          </SelectField>
          <SelectField
            id="mentor-sort"
            label="الترتيب"
            value={filters.sort}
            onChange={(e) => filter('sort', e.target.value)}
          >
            <option value="newest">الأحدث</option>
            <option value="oldest">الأقدم</option>
            <option value="experience">الأكثر خبرة</option>
            <option value="rating">الأعلى تقييمًا</option>
          </SelectField>
        </form>
        <div className="mentor-review-actions">
          <Button
            variant="ghost"
            onClick={() => {
              setFilters({
                status: '',
                domain: '',
                minExperience: '0',
                shortlisted: '',
                sort: 'newest',
                q: '',
              })
              setQuery('')
              setPage(1)
              setSelected(null)
            }}
          >
            مسح الفلاتر
          </Button>
          <Button variant="ghost" onClick={resource.retry}>
            تحديث الطلبات
          </Button>
        </div>
      </Card>
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      <DashboardResourceState
        state={resource}
        emptyTitle="لا توجد طلبات"
        onRetry={resource.retry}
      >
        {(data) => (
          <>
            <p role="status">
              {data.total.toLocaleString('ar-SA')} طلب يطابق التصفية
            </p>
            {data.items.length ? (
              <Table
                rows={data.items}
                rowKey={(r) => r.id}
                columns={[
                  {
                    key: 'name',
                    header: 'المتقدّم',
                    render: (r) => (
                      <div>
                        {r.fullName}
                        <div className="etra-small">
                          <bdi>{r.email}</bdi>
                        </div>
                      </div>
                    ),
                  },
                  { key: 'domain', header: 'المجال', render: (r) => r.domain },
                  {
                    key: 'years',
                    header: 'الخبرة',
                    render: (r) => `${r.yearsOfExperience} سنة`,
                  },
                  {
                    key: 'cv',
                    header: 'السيرة الذاتية',
                    render: (r) => (r.cvFileName ? 'مرفقة' : 'غير مرفقة'),
                  },
                  {
                    key: 'shortlist',
                    header: 'الترشيح والتقييم',
                    render: (r) => (
                      <span>
                        {r.shortlisted ? 'مرشّح · ' : ''}
                        {r.rating ? `${r.rating}/5` : 'لم يُقيّم'}
                      </span>
                    ),
                  },
                  {
                    key: 'status',
                    header: 'الحالة',
                    render: (r) => (
                      <Badge
                        tone={
                          r.status === 'APPROVED'
                            ? 'success'
                            : r.status === 'PENDING'
                              ? 'warning'
                              : 'gray'
                        }
                      >
                        {LABEL[r.status]}
                      </Badge>
                    ),
                  },
                  {
                    key: 'date',
                    header: 'التقديم',
                    render: (r) => formatDate(r.createdAt),
                  },
                  {
                    key: 'actions',
                    header: 'مراجعة',
                    render: (r) => (
                      <Button
                        size="sm"
                        onClick={() => {
                          setSelected(r)
                          setError(null)
                          setNotice(null)
                        }}
                      >
                        عرض الملف
                      </Button>
                    ),
                  },
                ]}
              />
            ) : (
              <Card>
                <p>لا توجد طلبات تطابق خياراتك. جرّب مسح الفلاتر.</p>
              </Card>
            )}
            <nav
              className="mentor-review-actions"
              aria-label="صفحات طلبات الإرشاد"
              style={{ marginTop: 16 }}
            >
              <Button
                disabled={page <= 1}
                onClick={() => {
                  setPage(page - 1)
                  setSelected(null)
                }}
              >
                السابق
              </Button>
              <span>
                صفحة {page} من {Math.max(1, data.totalPages)}
              </span>
              <Button
                disabled={page >= data.totalPages}
                onClick={() => {
                  setPage(page + 1)
                  setSelected(null)
                }}
              >
                التالي
              </Button>
            </nav>
          </>
        )}
      </DashboardResourceState>
      {selected ? (
        <MentorReview
          key={selected.id}
          row={selected}
          onSaved={saved}
          onError={setError}
          onClose={() => setSelected(null)}
        />
      ) : null}
    </Container>
  )
}

function MentorReview({
  row,
  onSaved,
  onError,
  onClose,
}: {
  row: MentorApplication
  onSaved: (row: MentorApplication, message: string) => void
  onError: (error: string | null) => void
  onClose: () => void
}) {
  useEffect(() => {
    document.getElementById(`mentor-review-${row.id}`)?.focus()
  }, [row.id])
  const [note, setNote] = useState('')
  const [internalNote, setInternalNote] = useState(row.internalNote ?? '')
  const [shortlisted, setShortlisted] = useState(row.shortlisted)
  const [rating, setRating] = useState(row.rating)
  const [busy, setBusy] = useState(false)
  const [downloading, setDownloading] = useState(false)
  async function save() {
    setBusy(true)
    onError(null)
    try {
      const updated = await backendPatch<MentorApplication>(
        `/mentor-applications/admin/${row.id}/triage`,
        { shortlisted, rating, internalNote },
      )
      onSaved(
        { ...row, ...updated },
        'حُفظ التقييم والترشيح والملاحظة الداخلية.',
      )
    } catch (error) {
      onError(backendErrorMessage(error, 'تعذّر حفظ التقييم.'))
    } finally {
      setBusy(false)
    }
  }
  async function review(status: 'APPROVED' | 'REJECTED') {
    if (
      !(await confirmDialog(
        status === 'APPROVED'
          ? `قبول ${row.fullName}؟ سيُنشأ أو يُفعّل له حساب مرشد وتُرسل تعليمات الدخول.`
          : `رفض طلب ${row.fullName} وإرسال نتيجة المراجعة؟`,
      ))
    )
      return
    setBusy(true)
    onError(null)
    try {
      const updated = await backendPatch<MentorApplication>(
        `/mentor-applications/admin/${row.id}`,
        { status, reviewNote: note },
      )
      onSaved({ ...row, ...updated }, 'حُفظ قرار المراجعة.')
      setNote('')
    } catch (error) {
      onError(backendErrorMessage(error, 'تعذّر حفظ القرار.'))
    } finally {
      setBusy(false)
    }
  }
  async function download() {
    setDownloading(true)
    onError(null)
    try {
      const blob = await backendGetBlob(
        `/mentor-applications/admin/${row.id}/cv`,
      )
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'CV.pdf'
      a.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (error) {
      onError(backendErrorMessage(error, 'تعذّر تنزيل السيرة الذاتية.'))
    } finally {
      setDownloading(false)
    }
  }
  return (
    <Card
      id={`mentor-review-${row.id}`}
      tabIndex={-1}
      aria-label={`ملف ${row.fullName}`}
      className="mentor-review-detail"
    >
      <div className="mentor-review-actions">
        <h2 style={{ margin: 0 }}>ملف {row.fullName}</h2>
        <Button variant="ghost" disabled={busy} onClick={onClose}>
          إغلاق الملف
        </Button>
      </div>
      <dl className="mentor-review-facts">
        {[
          ['البريد', row.email],
          ['الجوال', row.phone],
          ['المدينة', row.city],
          ['المجال', row.domain],
          ['الخبرة', `${row.yearsOfExperience} سنة`],
          ['المؤهل والشهادات', row.qualification],
          [
            'التفرغ الأسبوعي',
            row.weeklyHours ? `${row.weeklyHours} ساعة` : null,
          ],
          ['تاريخ التقديم', formatDate(row.createdAt)],
          ['النبذة', row.bio],
          ['الموضوعات المقترحة', row.topics],
          ['خبرة التدريب والإرشاد', row.teachingExperience],
          ['ملاحظة القرار السابق', row.reviewNote],
          ['المراجع', row.reviewedBy?.fullName],
          ['تاريخ القرار', formatDate(row.reviewedAt)],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value || 'غير مذكور'}</dd>
          </div>
        ))}
      </dl>
      <div className="mentor-review-actions">
        {row.cvFileName ? (
          <Button disabled={downloading} onClick={download}>
            {downloading ? 'جارٍ التحميل…' : 'تنزيل السيرة الذاتية'}
          </Button>
        ) : (
          <p>هذا الطلب لا يتضمن سيرة ذاتية.</p>
        )}
        {row.link && /^https?:\/\//i.test(row.link) ? (
          <a href={row.link} target="_blank" rel="noopener noreferrer">
            فتح الرابط المهني
          </a>
        ) : null}
      </div>
      <fieldset
        disabled={busy}
        style={{ border: 0, padding: 0, display: 'grid', gap: 16 }}
      >
        <legend>التقييم الداخلي — لا يظهر للمتقدّم</legend>
        <label>
          <input
            type="checkbox"
            checked={shortlisted}
            onChange={(e) => setShortlisted(e.target.checked)}
          />{' '}
          إضافة إلى قائمة المرشحين المختصرة
        </label>
        <SelectField
          id={`rating-${row.id}`}
          label="تقييم الملاءمة"
          value={rating}
          onChange={(e) => setRating(Number(e.target.value))}
        >
          {[0, 1, 2, 3, 4, 5].map((n) => (
            <option key={n} value={n}>
              {n ? `${n} من 5` : 'لم يُقيّم'}
            </option>
          ))}
        </SelectField>
        <TextAreaField
          id={`internal-${row.id}`}
          label="ملاحظة داخلية للفريق"
          value={internalNote}
          maxLength={2000}
          rows={3}
          onChange={(e) => setInternalNote(e.target.value)}
        />
        <Button disabled={busy} onClick={save}>
          {busy ? 'جارٍ الحفظ…' : 'حفظ التقييم والترشيح'}
        </Button>
      </fieldset>
      {row.status === 'PENDING' ? (
        <fieldset
          disabled={busy}
          style={{ border: 0, padding: 0, display: 'grid', gap: 12 }}
        >
          <legend>قرار الطلب</legend>
          <p>الترشيح لا ينشئ حسابًا. القبول أدناه هو القرار النهائي.</p>
          <TextAreaField
            id={`decision-${row.id}`}
            label="ملاحظة القرار — تُرسل للمتقدّم عند الرفض"
            maxLength={500}
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="mentor-review-actions">
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => review('APPROVED')}
            >
              قبول وإنشاء حساب المرشد
            </Button>
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => review('REJECTED')}
            >
              رفض الطلب
            </Button>
          </div>
        </fieldset>
      ) : (
        <p>حالة الطلب: {LABEL[row.status]}</p>
      )}
    </Card>
  )
}
