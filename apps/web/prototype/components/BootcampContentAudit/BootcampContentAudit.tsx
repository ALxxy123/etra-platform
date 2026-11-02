import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '../Badge/Badge'
import { PlainProse } from '../PlainProse/PlainProse'
import { formatBootcampDateTime } from '../../lib/bootcamps'
import {
  auditBootcamp,
  auditCounts,
  type AuditAssignment,
  type AuditIssue,
  type AuditModule,
  type AuditQuiz,
} from '../../lib/bootcampAudit'
import { formatArNumber, formatArPercent } from '../../lib/formatAr'
import { questionsLabel } from '../../lib/studentWork'
import { useBackendResource } from '../../lib/useBackendResource'
import './BootcampContentAudit.css'

const EMPTY_ASSIGNMENTS: AuditAssignment[] = []
const EMPTY_QUIZZES: AuditQuiz[] = []
const noRows = <T,>(rows: T[]) => rows.length === 0
const FAILED = new Set(['error', 'unauthorized', 'forbidden'])

const SEVERITY: Record<AuditIssue['severity'], { label: string; tone: 'error' | 'warning' | 'info' }> = {
  error: { label: 'عطل', tone: 'error' },
  warning: { label: 'ناقص', tone: 'warning' },
  info: { label: 'للعلم', tone: 'info' },
}

/** مسارات كل دور: النتائج للاثنين، والتعديل للمرشد وحده (الأدمن لا يحرّر محتوى المرشد). */
const ROLE_LINKS = {
  admin: { results: '/admin/quizzes', editQuizzes: null, editWork: null },
  mentor: { results: '/mentor/quizzes', editQuizzes: '/mentor/quizzes', editWork: '/mentor/assignments' },
} as const

export type AuditRole = keyof typeof ROLE_LINKS

/**
 * «ما أرفقه المرشد» في معاينة المعسكر: كل واجب ومشروع بتفاصيله، وكل اختبار
 * بأسئلته وحلوله، وفحص جودة يرصد الناقص قبل أن يراه الطالب. يُعرض في معاينة
 * الأدمن والمرشد وحدها — الطالب لا يرى الحلول.
 */
export function BootcampContentAudit({
  courseId,
  modules,
  role,
  lessonHref,
}: {
  courseId: string
  modules: AuditModule[]
  role: AuditRole
  /** رابط الدرس داخل المعاينة نفسها — لملاحظات الدروس. */
  lessonHref?: (lessonId: string) => string
}) {
  const assignments = useBackendResource<AuditAssignment[]>({
    path: `/assignments?courseId=${encodeURIComponent(courseId)}`,
    initial: EMPTY_ASSIGNMENTS,
    isEmpty: noRows,
    errorMessage: 'تعذّر تحميل الواجبات.',
  })
  const quizzes = useBackendResource<AuditQuiz[]>({
    path: `/quizzes/course/${encodeURIComponent(courseId)}/full`,
    initial: EMPTY_QUIZZES,
    isEmpty: noRows,
    errorMessage: 'تعذّر تحميل الاختبارات.',
  })
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const links = ROLE_LINKS[role]

  const loading = assignments.status === 'loading' || quizzes.status === 'loading'
  const failed = FAILED.has(assignments.status) ? assignments : FAILED.has(quizzes.status) ? quizzes : null
  const issues = useMemo(
    () => auditBootcamp({ modules, assignments: assignments.data, quizzes: quizzes.data }),
    [modules, assignments.data, quizzes.data],
  )

  if (loading) {
    return (
      <section className="content-audit" aria-busy="true">
        <p className="content-audit__status" role="status">جارٍ تحميل ما أرفقه المرشد...</p>
      </section>
    )
  }
  if (failed) {
    return (
      <section className="content-audit">
        <div className="content-audit__failed" role="alert">
          <p>{failed.error}</p>
          <button
            type="button"
            className="etra-btn etra-btn--secondary etra-btn--sm"
            onClick={() => {
              assignments.retry()
              quizzes.retry()
            }}
          >
            أعد المحاولة
          </button>
        </div>
      </section>
    )
  }

  const counts = auditCounts(issues)
  const lessons = modules.reduce((sum, module) => sum + module.lessons.length, 0)
  const questions = quizzes.data.reduce((sum, quiz) => sum + quiz.questions.length, 0)
  const lessonTitle = new Map(modules.flatMap((module) => module.lessons.map((lesson) => [lesson.id, lesson.title])))
  const allIds = [...assignments.data.map((row) => `work-${row.id}`), ...quizzes.data.map((quiz) => `quiz-${quiz.id}`)]
  const allOpen = allIds.length > 0 && allIds.every((id) => open.has(id))

  const toggle = (id: string, value: boolean) =>
    setOpen((current) => {
      const next = new Set(current)
      if (value) next.add(id)
      else next.delete(id)
      return next
    })
  const jumpTo = (anchor: string) => {
    toggle(anchor.replace(/^audit-/, ''), true)
    window.requestAnimationFrame(() =>
      document.getElementById(anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    )
  }

  return (
    <section className="content-audit" aria-labelledby="content-audit-title">
      <header className="content-audit__head">
        <div>
          <h2 id="content-audit-title">ما أرفقه المرشد</h2>
          <p>كل ما يخصّ المعسكر في مكان واحد — مع حلول الاختبارات التي لا يراها الطالب.</p>
        </div>
        {allIds.length ? (
          <button
            type="button"
            className="etra-btn etra-btn--ghost etra-btn--sm"
            onClick={() => setOpen(allOpen ? new Set() : new Set(allIds))}
          >
            {allOpen ? 'طيّ الكل' : 'توسيع الكل'}
          </button>
        ) : null}
      </header>

      <ul className="content-audit__totals">
        <li><strong>{formatArNumber(modules.length)}</strong> وحدات</li>
        <li><strong>{formatArNumber(lessons)}</strong> دروس</li>
        <li><strong>{formatArNumber(assignments.data.filter((row) => row.kind !== 'PROJECT').length)}</strong> واجبات</li>
        <li><strong>{formatArNumber(assignments.data.filter((row) => row.kind === 'PROJECT').length)}</strong> مشاريع</li>
        <li><strong>{formatArNumber(quizzes.data.length)}</strong> اختبارات ({questionsLabel(questions)})</li>
      </ul>

      <article className={`content-audit__check ${issues.length ? '' : 'is-clean'}`.trim()}>
        <h3>
          فحص الجودة
          {issues.length ? (
            <span className="content-audit__check-counts">
              {counts.error ? <Badge tone="error">{formatArNumber(counts.error)} عطل</Badge> : null}
              {counts.warning ? <Badge tone="warning">{formatArNumber(counts.warning)} ناقص</Badge> : null}
              {counts.info ? <Badge tone="info">{formatArNumber(counts.info)} للعلم</Badge> : null}
            </span>
          ) : null}
        </h3>
        {issues.length ? (
          <ul className="content-audit__issues">
            {issues.map((issue, index) => (
              <li key={`${issue.where}-${index}`} className={`is-${issue.severity}`}>
                <Badge tone={SEVERITY[issue.severity].tone}>{SEVERITY[issue.severity].label}</Badge>
                <div>
                  <strong>{issue.where}</strong>
                  <span>{issue.message}</span>
                </div>
                {issue.anchor ? (
                  <button type="button" className="content-audit__jump" onClick={() => jumpTo(issue.anchor!)}>
                    اذهب إليه
                  </button>
                ) : issue.lessonId && lessonHref ? (
                  <Link className="content-audit__jump" to={lessonHref(issue.lessonId)}>
                    افتح الدرس
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p>لا ملاحظات — الدروس والواجبات والاختبارات مكتملة.</p>
        )}
      </article>

      <div className="content-audit__group">
        <div className="content-audit__group-head">
          <h3>الواجبات والمشاريع ({formatArNumber(assignments.data.length)})</h3>
          {links.editWork ? (
            <Link className="etra-btn etra-btn--ghost etra-btn--sm" to={links.editWork}>تعديلها</Link>
          ) : null}
        </div>
        {assignments.data.length ? (
          assignments.data.map((row) => {
            const id = `work-${row.id}`
            const due = formatBootcampDateTime(row.dueAt)
            const lesson = row.lessonId ? lessonTitle.get(row.lessonId) : null
            return (
              <details
                key={row.id}
                id={`audit-${id}`}
                className="content-audit__item"
                open={open.has(id)}
                onToggle={(event) => toggle(id, (event.currentTarget as HTMLDetailsElement).open)}
              >
                <summary>
                  <span className="content-audit__item-title">{row.title}</span>
                  <span className="content-audit__item-badges">
                    <Badge tone="gray">{row.kind === 'PROJECT' ? 'مشروع' : 'واجب'}</Badge>
                    {row.isRequired ? <Badge tone="warning">مطلوب للشهادة</Badge> : <Badge tone="gray">اختياري</Badge>}
                    <Badge tone="brand">{formatArNumber(row._count?.submissions ?? 0)} تسليم</Badge>
                  </span>
                </summary>
                <dl className="content-audit__facts">
                  <div><dt>موعد التسليم</dt><dd>{due ? `${due} بتوقيت الرياض` : 'بلا موعد'}</dd></div>
                  <div><dt>الدرجة القصوى</dt><dd>{formatArNumber(row.maxScore)}</dd></div>
                  <div><dt>مرتبط بدرس</dt><dd>{lesson ?? 'على مستوى المعسكر'}</dd></div>
                </dl>
                <Brief title={row.kind === 'PROJECT' ? 'فكرة المشروع وهدفه' : 'وصف المهمة'} value={row.description} />
                <Brief title="المتطلبات وخطوات التنفيذ" value={row.requirements} />
                <Brief title="المطلوب تسليمه" value={row.deliverables} />
                <Brief title="معايير التقييم" value={row.rubric} />
              </details>
            )
          })
        ) : (
          <p className="content-audit__empty">لا واجبات ولا مشاريع في هذا المعسكر.</p>
        )}
      </div>

      <div className="content-audit__group">
        <div className="content-audit__group-head">
          <h3>الاختبارات ({formatArNumber(quizzes.data.length)})</h3>
          {links.editQuizzes ? (
            <Link className="etra-btn etra-btn--ghost etra-btn--sm" to={links.editQuizzes}>منشئ الاختبارات</Link>
          ) : null}
        </div>
        {quizzes.data.length ? (
          quizzes.data.map((quiz) => {
            const id = `quiz-${quiz.id}`
            const attempts = quiz._count?.attempts ?? 0
            return (
              <details
                key={quiz.id}
                id={`audit-${id}`}
                className="content-audit__item"
                open={open.has(id)}
                onToggle={(event) => toggle(id, (event.currentTarget as HTMLDetailsElement).open)}
              >
                <summary>
                  <span className="content-audit__item-title">{quiz.title}</span>
                  <span className="content-audit__item-badges">
                    <Badge tone={quiz.questions.length ? 'gray' : 'error'}>
                      {quiz.questions.length ? questionsLabel(quiz.questions.length) : 'بلا أسئلة'}
                    </Badge>
                    <Badge tone="brand">{formatArNumber(attempts)} محاولة</Badge>
                  </span>
                </summary>
                <dl className="content-audit__facts">
                  <div><dt>درجة النجاح</dt><dd>{formatArPercent(quiz.passingScore)}</dd></div>
                  <div><dt>المدة</dt><dd>{quiz.timeLimitMin ? `${formatArNumber(quiz.timeLimitMin)} دقيقة` : 'بلا حد زمني'}</dd></div>
                  <div><dt>المحاولات</dt><dd>{quiz.maxAttempts ? formatArNumber(quiz.maxAttempts) : 'غير محدودة'}</dd></div>
                  <div><dt>مرتبط بدرس</dt><dd>{quiz.lesson?.title ?? 'على مستوى المعسكر'}</dd></div>
                </dl>
                {quiz.description?.trim() ? <Brief title="وصف الاختبار" value={quiz.description} /> : null}
                {quiz.questions.length ? (
                  <ol className="content-audit__questions">
                    {quiz.questions.map((question, index) => (
                      <li key={question.id}>
                        <div className="content-audit__q-head">
                          <span>سؤال {formatArNumber(index + 1)}</span>
                          <span>
                            {question.type === 'TRUE_FALSE' ? 'صح/خطأ' : 'اختيار متعدد'} ·{' '}
                            {formatArNumber(question.points)} نقطة
                          </span>
                        </div>
                        <p>{question.text}</p>
                        <ul>
                          {question.options.map((option) => (
                            <li key={option.id} className={option.isCorrect ? 'is-correct' : ''}>
                              <span aria-hidden="true">{option.isCorrect ? '✓' : ''}</span>
                              {option.text}
                              {option.isCorrect ? <em>الإجابة الصحيحة</em> : null}
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="content-audit__empty">لم تُضف أسئلة — الاختبار مخفي عن الطلاب حتى تُضاف.</p>
                )}
                {attempts ? (
                  <Link className="etra-btn etra-btn--secondary etra-btn--sm content-audit__results" to={`${links.results}/${quiz.id}/results`}>
                    نتائج الطلاب
                  </Link>
                ) : null}
              </details>
            )
          })
        ) : (
          <p className="content-audit__empty">لا اختبارات في هذا المعسكر.</p>
        )}
      </div>
    </section>
  )
}

function Brief({ title, value }: { title: string; value?: string | null }) {
  if (!value?.trim()) return null
  return (
    <section className="content-audit__brief">
      <h4>{title}</h4>
      <PlainProse source={value} />
    </section>
  )
}
