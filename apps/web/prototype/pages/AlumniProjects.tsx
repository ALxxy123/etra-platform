import { useState, type FormEvent } from 'react'
import { ArrowLeft, ExternalLink, GraduationCap } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Container } from '../components/Container/Container'
import { Modal } from '../components/Modal/Modal'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { backendDelete, backendErrorMessage, backendPut } from '../lib/backendClient'
import { formatArNumber } from '../lib/formatAr'
import { useBackendResource } from '../lib/useBackendResource'
import './alumni-projects.css'

type Project = { title: string; summary: string; publicUrl: string; credit: string | null }
type PublicProject = Project & { id: string; course: { title: string; slug: string } }
type Draft = Project & { submissionId: string; status: 'PENDING' | 'APPROVED' | 'REJECTED'; updatedAt: string }
type Mine = { id: string; assignmentTitle: string; eligible: boolean; draft: Draft | null }
type Review = Draft & { submission: { assignment: { course: PublicProject['course'] } } }
const EMPTY_PAGE = { items: [] as PublicProject[], totalPages: 0 }
const EMPTY_MINE: Mine[] = []
const EMPTY_REVIEWS: Review[] = []
const statusLabel = { PENDING: 'قيد المراجعة', APPROVED: 'منشور', REJECTED: 'لم يُعتمد' } as const

function ProjectLink({ url }: { url: string }) {
  return url.startsWith('https://') ? (
    <a href={url} className="etra-btn etra-btn--secondary etra-btn--sm" target="_blank" rel="noopener noreferrer">
      افتح المشروع <ExternalLink size={15} aria-hidden />
    </a>
  ) : null
}

export function AlumniProjectsPage() {
  const [page, setPage] = useState(1)
  const resource = useBackendResource({
    path: `/alumni-projects?page=${page}`, auth: false, initial: EMPTY_PAGE,
    isEmpty: (data) => !data.items?.length, errorMessage: 'تعذّر تحميل مشاريع الخريجين.',
  })
  return (
    <div className="alumni-gallery">
      <header className="alumni-gallery__hero">
        <Container>
          <p><GraduationCap size={20} aria-hidden /> من التعلّم إلى التطبيق</p>
          <h1>معرض مشاريع الخريجين</h1>
          <p>تصفّح مشاريع شاركها خرّيجو معسكرات إترا واستكشف ما بنوه خلال رحلتهم.</p>
        </Container>
      </header>
      <Container className="alumni-gallery__content">
        <DashboardResourceState state={resource} emptyTitle="لم تُنشر مشاريع في المعرض بعد" onRetry={resource.retry}>
          {({ items }) => <div className="alumni-gallery__grid">
            {items.map((project) => (
              <article className="alumni-project" key={project.id}>
                <Link className="alumni-project__course" to={`/bootcamps/${encodeURIComponent(project.course.slug)}`}>{project.course.title}</Link>
                <h2>{project.title}</h2>
                <p>{project.summary}</p>
                <p className="alumni-project__credit">{project.credit || 'أحد خرّيجي إترا'}</p>
                <ProjectLink url={project.publicUrl} />
              </article>
            ))}
          </div>}
        </DashboardResourceState>
        {page > 1 || resource.data.totalPages > 1 ? (
          <nav className="alumni-project__actions" aria-label="صفحات المشاريع">
            <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>السابق</Button>
            <span>صفحة {formatArNumber(page)}</span>
            <Button variant="secondary" disabled={page >= resource.data.totalPages} onClick={() => setPage(page + 1)}>التالي</Button>
          </nav>
        ) : null}
      </Container>
    </div>
  )
}

export function MyAlumniProjectsPage() {
  const resource = useBackendResource({
    path: '/alumni-projects/mine', initial: EMPTY_MINE,
    isEmpty: (rows) => !rows.length, errorMessage: 'تعذّر تحميل مشاريعك المؤهلة.',
  })
  const [editing, setEditing] = useState<{ id: string; fields: Project } | null>(null)
  const [withdrawing, setWithdrawing] = useState<Mine | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!editing || busy) return
    setNotice(null)
    setBusy(true)
    try {
      await backendPut(`/alumni-projects/mine/${editing.id}`, { ...editing.fields, credit: editing.fields.credit ?? '' })
      setEditing(null)
      setNotice({ text: 'أُرسل المشروع للمراجعة. سيظهر في المعرض بعد اعتماده.' })
      resource.retry()
    } catch (error) {
      setNotice({ text: backendErrorMessage(error, 'تعذّر إرسال المشروع.'), error: true })
    } finally {
      setBusy(false)
    }
  }

  async function withdraw() {
    if (!withdrawing || busy) return
    setNotice(null)
    setBusy(true)
    try {
      await backendDelete(`/alumni-projects/mine/${withdrawing.id}`)
      setWithdrawing(null)
      setNotice({ text: 'أُزيل المشروع من المعرض وطلبات المراجعة.' })
      resource.retry()
    } catch (error) {
      setNotice({ text: backendErrorMessage(error, 'تعذّر سحب المشروع.'), error: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="student-page alumni-workspace">
      <header className="student-page__header">
        <div><p className="student-page__eyebrow">ملف الإنجاز</p><h1>مشاريعي في المعرض</h1></div>
        <Button variant="secondary" to="/alumni-projects">تصفّح المعرض <ArrowLeft size={16} aria-hidden /></Button>
      </header>
      <p>يمكنك ترشيح مشروع مقيّم من معسكر حصلت على شهادته. يراجع فريق إترا البيانات التي تختارها للنشر، ويبقى تسليمك ودرجتك وملاحظات المرشد خاصة.</p>
      {notice && !editing && !withdrawing ? <p role={notice.error ? 'alert' : 'status'}>{notice.text}</p> : null}
      <DashboardResourceState state={resource} onRetry={resource.retry} emptyTitle="لا توجد مشاريع مؤهلة للنشر بعد">
        {(items) => <div className="alumni-workspace__list">{items.map((item) => (
          <article className="alumni-project" key={item.id}>
            <h2>{item.draft?.title || item.assignmentTitle}</h2>
            {item.draft ? <Badge tone={item.draft.status === 'APPROVED' && item.eligible ? 'success' : 'gray'}>{item.eligible ? statusLabel[item.draft.status] : 'غير ظاهر في المعرض'}</Badge> : null}
            <div className="alumni-project__actions">
              {item.eligible ? <Button size="sm" onClick={() => {
                setNotice(null)
                const draft = item.draft
                setEditing({ id: item.id, fields: draft
                  ? { title: draft.title, summary: draft.summary, publicUrl: draft.publicUrl, credit: draft.credit }
                  : { title: item.assignmentTitle.slice(0, 100), summary: '', publicUrl: '', credit: '' } })
              }}>{item.draft ? 'عدّل طلب النشر' : 'رشّح للنشر'}</Button> : null}
              {item.draft ? <Button variant="ghost" size="sm" onClick={() => { setNotice(null); setWithdrawing(item) }}>اسحب من المعرض</Button> : null}
            </div>
          </article>
        ))}</div>}
      </DashboardResourceState>
      {editing ? <Modal open title="بيانات المشروع للنشر" onClose={() => { if (!busy) setEditing(null) }}>
        <form className="alumni-project__form" onSubmit={save}>
          <p>سيظهر العنوان والوصف والرابط والاسم الذي تختاره للجميع بعد المراجعة. تعديل مشروع منشور يعيده للمراجعة.</p>
          {([
            ['title', 'عنوان المشروع', 3, 100, 'text'],
            ['publicUrl', 'رابط العرض العام (HTTPS)', 8, 500, 'url'],
            ['credit', 'اسم العرض أو الاسم المستعار (اختياري)', 0, 60, 'text'],
          ] as const).map(([field, label, min, max, type]) => (
            <label key={field}>{label}
              <input type={type} dir="auto" required={min > 0} minLength={min} maxLength={max} value={editing.fields[field] ?? ''} onChange={(event) => setEditing({ ...editing, fields: { ...editing.fields, [field]: event.target.value } })} />
            </label>
          ))}
          <label>وصف المشروع (٢٠–٦٠٠ حرفًا)
            <textarea rows={4} required minLength={20} maxLength={600} value={editing.fields.summary} onChange={(event) => setEditing({ ...editing, fields: { ...editing.fields, summary: event.target.value } })} />
          </label>
          {notice ? <p role="alert">{notice.text}</p> : null}
          <Button type="submit" disabled={busy}>{busy ? 'جارٍ الإرسال…' : 'أرسل للمراجعة'}</Button>
        </form>
      </Modal> : null}
      {withdrawing ? <Modal open title="سحب المشروع من المعرض" onClose={() => { if (!busy) setWithdrawing(null) }}>
        <p>سيختفي المشروع من المعرض. يبقى تسليمك الأصلي في ملف الإنجاز.</p>
        {notice ? <p role="alert">{notice.text}</p> : null}
        <Button variant="danger" disabled={busy} onClick={() => void withdraw()}>أكّد السحب</Button>
      </Modal> : null}
    </section>
  )
}

export function AlumniProjectsAdminPage() {
  const resource = useBackendResource({
    path: '/alumni-projects/admin', initial: EMPTY_REVIEWS,
    isEmpty: (rows) => !rows.length, errorMessage: 'تعذّر تحميل طلبات النشر.',
  })
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  async function review(project: Review, approved: boolean) {
    setBusy(true)
    setNotice(null)
    try {
      await backendPut(`/alumni-projects/admin/${project.submissionId}`, { approved, revision: project.updatedAt })
      setNotice({ text: approved ? 'اعتُمد المشروع ونُشر في المعرض.' : 'أُخفي المشروع من المعرض.' })
      resource.retry()
    } catch (error) {
      setNotice({ text: backendErrorMessage(error, 'تعذّر تحديث حالة المشروع.'), error: true })
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="student-page alumni-workspace">
      <header className="student-page__header">
        <div><p className="student-page__eyebrow">مراجعة المحتوى العام</p><h1>مشاريع الخريجين</h1></div>
        <Button variant="secondary" to="/alumni-projects">عرض المعرض</Button>
      </header>
      <p>راجع الوصف ورابط العرض قبل الاعتماد. ما تنشره هنا يظهر لجميع الزوار.</p>
      {notice ? <p role={notice.error ? 'alert' : 'status'}>{notice.text}</p> : null}
      <DashboardResourceState state={resource} onRetry={resource.retry} emptyTitle="لا توجد طلبات للنشر">
        {(rows) => <div className="alumni-workspace__list">{rows.map((project) => (
          <article className="alumni-project" key={project.submissionId}>
            <Badge tone={project.status === 'APPROVED' ? 'success' : 'warning'}>{statusLabel[project.status]}</Badge>
            <h2>{project.title}</h2>
            <p>{project.summary}</p>
            <p className="alumni-project__credit">{project.credit || 'أحد خرّيجي إترا'} · {project.submission.assignment.course.title}</p>
            <div className="alumni-project__actions">
              <ProjectLink url={project.publicUrl} />
              {project.status === 'PENDING' ? <Button size="sm" disabled={busy} onClick={() => void review(project, true)}>اعتمد وانشر</Button> : null}
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void review(project, false)}>
                {project.status === 'PENDING' ? 'ارفض الطلب' : 'أخفِ المشروع'}
              </Button>
            </div>
          </article>
        ))}</div>}
      </DashboardResourceState>
    </section>
  )
}
