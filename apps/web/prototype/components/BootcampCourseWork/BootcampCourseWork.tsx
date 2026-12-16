import { useMemo, useState } from 'react'
import { Badge } from '../Badge/Badge'
import { PlainProse } from '../PlainProse/PlainProse'
import { AnalyticsEvent, track } from '../../../lib/analytics'
import { backendErrorMessage, backendPost } from '../../lib/backendClient'
import { formatBootcampDateTime } from '../../lib/bootcamps'
import {
  assignmentState,
  assignmentTiming,
  canResubmit,
  mergeCourseWork,
  safeExternalUrl,
  type CourseAssignment,
  type LearnerCourseWork,
  type StudentSubmission,
} from '../../lib/bootcampLearning'
import { formatArNumber } from '../../lib/formatAr'
import { useBackendResource } from '../../lib/useBackendResource'
import './BootcampCourseWork.css'

const EMPTY_ASSIGNMENTS: CourseAssignment[] = []
const EMPTY_SUBMISSIONS: StudentSubmission[] = []
const noRows = <T,>(rows: T[]) => rows.length === 0

type SaveState = { kind: 'idle' | 'saving' | 'ok' | 'error'; message?: string }
type Draft = { content: string; fileUrl: string }

const FAILED = new Set(['error', 'unauthorized', 'forbidden'])

/**
 * مهام المعسكر مدموجةً بتسليمات الطالب.
 *
 * خطّاف لا جزء من المكوّن: صفحة المعسكر تحتاج الصفوف نفسها لبطاقة «طريقك إلى
 * الشهادة» ولروابط التنقّل — وجلبها مرّتين يعني حالتين قد تختلفان.
 */
export function useBootcampCourseWork(courseId: string) {
  const assignments = useBackendResource<CourseAssignment[]>({
    path: `/assignments?courseId=${encodeURIComponent(courseId)}`,
    initial: EMPTY_ASSIGNMENTS,
    isEmpty: noRows,
    errorMessage: 'تعذّر تحميل مهام المعسكر.',
  })
  const submissions = useBackendResource<StudentSubmission[]>({
    path: '/assignments/mine',
    initial: EMPTY_SUBMISSIONS,
    isEmpty: noRows,
    errorMessage: 'تعذّر تحميل تسليماتك.',
  })
  const rows = useMemo(
    () => mergeCourseWork(assignments.data, submissions.data),
    [assignments.data, submissions.data],
  )
  const loading = assignments.status === 'loading' || submissions.status === 'loading'
  const failed = FAILED.has(assignments.status)
    ? assignments
    : FAILED.has(submissions.status)
      ? submissions
      : null
  return {
    rows,
    loading,
    error: failed ? failed.error : null,
    retry: () => {
      assignments.retry()
      submissions.retry()
    },
    reloadSubmissions: submissions.retry,
  }
}

export type BootcampCourseWorkState = ReturnType<typeof useBootcampCourseWork>

function dueLabel(value?: string | null) {
  const when = formatBootcampDateTime(value)
  return when ? `موعد التسليم: ${when} بتوقيت الرياض` : 'بلا موعد نهائي'
}

function BriefBlock({ title, value }: { title: string; value?: string | null }) {
  if (!value?.trim()) return null
  return (
    <section className="bootcamp-work__brief">
      <h4>{title}</h4>
      <PlainProse source={value} />
    </section>
  )
}

export function BootcampCourseWork({ work }: { work: BootcampCourseWorkState }) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [saves, setSaves] = useState<Record<string, SaveState>>({})
  const [open, setOpen] = useState<Record<string, boolean>>({})

  if (work.loading) {
    return <p className="student-bootcamp__empty" role="status">جارٍ تحميل الواجبات والمشاريع...</p>
  }
  if (work.error) {
    return (
      <div className="bootcamp-work__error" role="alert">
        <p>{work.error}</p>
        <button className="etra-btn etra-btn--secondary etra-btn--sm" type="button" onClick={work.retry}>أعد المحاولة</button>
      </div>
    )
  }

  const homework = work.rows.filter((row) => row.kind === 'HOMEWORK')
  const projects = work.rows.filter((row) => row.kind === 'PROJECT')

  const draftFor = (row: LearnerCourseWork): Draft =>
    drafts[row.id] ?? {
      content: row.submission?.content ?? '',
      fileUrl: row.submission?.fileUrl ?? '',
    }

  const actions: CardActions = {
    draftFor,
    saveFor: (row) => saves[row.id] ?? { kind: 'idle' },
    isOpen: (row) => open[row.id] === true,
    toggle: (row) => setOpen((current) => ({ ...current, [row.id]: !current[row.id] })),
    change: (row, patch) =>
      setDrafts((current) => ({ ...current, [row.id]: { ...draftFor(row), ...patch } })),
    submit: async (row) => {
      const draft = draftFor(row)
      const content = draft.content.trim()
      const fileUrl = draft.fileUrl.trim()
      const fail = (message: string) =>
        setSaves((state) => ({ ...state, [row.id]: { kind: 'error', message } }))
      if (!content && !fileUrl) return fail('اكتب التسليم أو أضف رابط الملف.')
      if (fileUrl && !safeExternalUrl(fileUrl)) return fail('رابط الملف يجب أن يبدأ بـ http أو https.')
      setSaves((state) => ({ ...state, [row.id]: { kind: 'saving' } }))
      try {
        await backendPost(`/assignments/${row.id}/submit`, {
          content: content || undefined,
          fileUrl: fileUrl ? safeExternalUrl(fileUrl) : undefined,
        })
        track(AnalyticsEvent.ASSIGNMENT_SUBMITTED, {
          assignmentId: row.id,
          kind: row.kind,
          withFile: Boolean(fileUrl),
        })
        setSaves((state) => ({ ...state, [row.id]: { kind: 'ok', message: 'وصل تسليمك إلى المرشد.' } }))
        setOpen((current) => ({ ...current, [row.id]: false }))
        work.reloadSubmissions()
      } catch (error) {
        fail(backendErrorMessage(error, 'تعذّر إرسال التسليم.'))
      }
    },
  }

  /*
   * قسم فارغ بجوار قسم ممتلئ ضجيج: معسكر بمشروع واحد لا يحتاج «لا توجد
   * واجبات». والرسالة الواحدة تبقى حين يخلو الاثنان — ليعرف أين ستظهر المهام.
   */
  if (!homework.length && !projects.length) {
    return (
      <section className="bootcamp-work__section" id="homework">
        <h2 className="student-bootcamp__section">الواجبات والمشاريع</h2>
        <p className="student-bootcamp__empty">
          لم يُضف المرشد واجبات أو مشاريع بعد — تظهر هنا فور نشرها.
        </p>
      </section>
    )
  }

  return (
    <div className="bootcamp-work">
      {homework.length ? (
        <WorkSection id="homework" title="الواجبات" rows={homework} actions={actions} />
      ) : null}
      {projects.length ? (
        <WorkSection id="projects" title="المشاريع" rows={projects} actions={actions} />
      ) : null}
    </div>
  )
}

/**
 * أثر المشروع على الشهادة بصياغة لا تناقض حالته: مشروعٌ معاد للتعديل لا يُقال
 * عنه «معتمد»، ومشروعٌ قيد المراجعة لا يُقال عنه «مُنجز».
 */
function projectCertificateNote(row: LearnerCourseWork): string | null {
  if (row.kind !== 'PROJECT' || !row.submission) return null
  const required = row.isRequired
  switch (row.submission.status) {
    case 'RETURNED':
      return required
        ? 'اعتماد هذا المشروع معلّق حتى يقيّم المرشد نسختك المعدّلة — وهو مطلوب لاستحقاق الشهادة.'
        : 'اعتماد هذا المشروع معلّق حتى يقيّم المرشد نسختك المعدّلة.'
    case 'SUBMITTED':
    case 'REVIEWED':
      return 'بانتظار قرار المرشد باعتماد المشروع.'
    case 'GRADED':
      return row.submission.certificatePassed === true
        ? 'اعتمد المرشد اجتياز هذا المشروع.'
        : 'قيّم المرشد المشروع دون اعتماد اجتيازه — راجع ملاحظاته أو تواصل معه.'
    default:
      return null
  }
}

function ReturnedNotice({ row, submission }: { row: LearnerCourseWork; submission: StudentSubmission }) {
  return (
    <div className="bootcamp-work__returned" role="note">
      <strong>{submission.reopenedAt ? 'أعاد مرشدك فتح هذا التسليم لتعدّله' : 'طلب مرشدك تعديل هذا التسليم'}</strong>
      {submission.reopenReason ? <p><span>السبب:</span> {submission.reopenReason}</p> : null}
      {submission.reopenInstructions ? (
        <div className="bootcamp-work__feedback">
          <span>تعليمات المرشد</span>
          <PlainProse source={submission.reopenInstructions} />
        </div>
      ) : null}
      <p>
        <span>المطلوب منك:</span> عدّل عملك وفق الملاحظات ثم اضغط «أرسل النسخة المعدّلة»
        {submission.resubmitDueAt ? ` قبل ${formatBootcampDateTime(submission.resubmitDueAt)} بتوقيت الرياض` : ''}.
        {row.kind === 'PROJECT' ? ' تعود نسختك إلى المرشد للتقييم فور إرسالها.' : ''}
      </p>
    </div>
  )
}

type CardActions = {
  draftFor: (row: LearnerCourseWork) => Draft
  saveFor: (row: LearnerCourseWork) => SaveState
  isOpen: (row: LearnerCourseWork) => boolean
  toggle: (row: LearnerCourseWork) => void
  change: (row: LearnerCourseWork, patch: Partial<Draft>) => void
  submit: (row: LearnerCourseWork) => Promise<void>
}

function WorkSection({ id, title, rows, actions }: {
  id: string
  title: string
  rows: LearnerCourseWork[]
  actions: CardActions
}) {
  return (
    <section className="bootcamp-work__section" id={id}>
      <h2 className="student-bootcamp__section">{title}</h2>
      {rows.map((row) => <WorkCard key={row.id} row={row} actions={actions} />)}
    </section>
  )
}

function WorkCard({ row, actions }: { row: LearnerCourseWork; actions: CardActions }) {
  const state = assignmentState(row.submission)
  const timing = assignmentTiming(row.dueAt, row.submission)
  const save = actions.saveFor(row)
  const draft = actions.draftFor(row)
  const open = actions.isOpen(row)
  const editable = canResubmit(row.submission)
  const returned = row.submission?.status === 'RETURNED'
  const certificateNote = projectCertificateNote(row)
  const formId = `work-form-${row.id}`
  const toggleLabel = !row.submission
    ? 'ابدأ التسليم'
    : row.submission.status === 'RETURNED'
      ? 'أرسل النسخة المعدّلة'
      : 'عدّل تسليمك'

  return (
    <article className="bootcamp-work__card" id={`work-${row.id}`}>
      <header className="bootcamp-work__card-head">
        <div className="bootcamp-work__badges">
          <Badge tone={state.tone}>{state.label}</Badge>
          {row.isRequired ? <Badge tone="warning">مطلوب للشهادة</Badge> : <Badge tone="gray">اختياري</Badge>}
          {timing === 'OVERDUE' ? <Badge tone="warning">تجاوز الموعد</Badge> : null}
          {timing === 'LATE' ? <Badge tone="gray">سُلِّم بعد الموعد</Badge> : null}
        </div>
        <h3>{row.title}</h3>
        <p>{dueLabel(row.dueAt)} · الدرجة القصوى {formatArNumber(row.maxScore)}</p>
        {returned && row.submission?.resubmitDueAt ? (
          <p className="bootcamp-work__due-override">موعد نسختك المعدّلة: {formatBootcampDateTime(row.submission.resubmitDueAt)} بتوقيت الرياض</p>
        ) : null}
      </header>

      {[row.description, row.requirements, row.deliverables, row.rubric].some((value) => value?.trim()) ? (
        <div className="bootcamp-work__brief-list">
          <BriefBlock title={row.kind === 'PROJECT' ? 'فكرة المشروع وهدفه' : 'وصف المهمة'} value={row.description} />
          <BriefBlock title="المتطلبات وخطوات التنفيذ" value={row.requirements} />
          <BriefBlock title="المطلوب تسليمه" value={row.deliverables} />
          <BriefBlock title="معايير التقييم" value={row.rubric} />
        </div>
      ) : null}

      {row.submission?.status === 'RETURNED' ? (
        <ReturnedNotice row={row} submission={row.submission} />
      ) : null}

      {row.submission ? (
        <div className="bootcamp-work__review">
          <strong>{returned ? 'التقييم السابق' : 'نتيجة التسليم'}</strong>
          <p>
            الدرجة:{' '}
            {row.submission.score == null
              ? returned
                ? 'لا درجة سابقة'
                : 'بانتظار التقييم'
              : `${formatArNumber(row.submission.score)} من ${formatArNumber(row.maxScore)}`}
            {row.submission.status === 'SUBMITTED' && (row.submission.attempt ?? 1) > 1
              ? ` — النسخة ${formatArNumber(row.submission.attempt ?? 1)} قيد مراجعة المرشد`
              : ''}
          </p>
          {row.submission.feedback ? (
            <div className="bootcamp-work__feedback">
              <span>{returned ? 'ملاحظات التقييم السابق' : 'ملاحظات المرشد'}</span>
              <PlainProse source={row.submission.feedback} />
            </div>
          ) : (
            <p>لم يُضف المرشد ملاحظات بعد.</p>
          )}
          {certificateNote ? <p className="bootcamp-work__cert-note">{certificateNote}</p> : null}
        </div>
      ) : null}

      {save.message && !open ? (
        <p className={`bootcamp-work__message bootcamp-work__message--${save.kind}`} role="status">{save.message}</p>
      ) : null}

      {!editable ? (
        <p className="bootcamp-work__locked">قُيّمت هذه المهمة نهائياً — لا يمكن تعديل التسليم.</p>
      ) : open ? (
        <div className="bootcamp-work__form" id={formId}>
          <label>نص التسليم<textarea rows={5} maxLength={10000} value={draft.content} disabled={save.kind === 'saving'} onChange={(event) => actions.change(row, { content: event.target.value })} placeholder="اكتب الحل، أو ملخّص ما نفّذته وقراراتك فيه..." /></label>
          <label>رابط الملف أو المشروع<input type="url" inputMode="url" dir="ltr" value={draft.fileUrl} disabled={save.kind === 'saving'} onChange={(event) => actions.change(row, { fileUrl: event.target.value })} placeholder="https://github.com/..." /></label>
          {save.message ? <p className={`bootcamp-work__message bootcamp-work__message--${save.kind}`} role="status">{save.message}</p> : null}
          <div className="bootcamp-work__form-actions">
            <button className="etra-btn etra-btn--primary etra-btn--sm" type="button" disabled={save.kind === 'saving'} onClick={() => void actions.submit(row)}>
              {save.kind === 'saving' ? 'جارٍ الإرسال...' : row.submission ? 'إعادة التسليم' : 'إرسال التسليم'}
            </button>
            <button className="etra-btn etra-btn--ghost etra-btn--sm" type="button" disabled={save.kind === 'saving'} onClick={() => actions.toggle(row)}>
              إلغاء
            </button>
          </div>
        </div>
      ) : (
        <button
          className={`etra-btn etra-btn--sm ${row.submission ? 'etra-btn--secondary' : 'etra-btn--primary'} bootcamp-work__open`}
          type="button"
          aria-expanded={false}
          aria-controls={formId}
          onClick={() => actions.toggle(row)}
        >
          {toggleLabel}
        </button>
      )}
    </article>
  )
}
