import { Link } from 'react-router-dom'
import { Badge } from '../Badge/Badge'
import { QuizBreakdownBar } from '../QuizAttemptReview/QuizAttemptReview'
import { assignmentState, effectiveDueAt } from '../../lib/bootcampLearning'
import { formatBootcampDateTime } from '../../lib/bootcamps'
import { formatArNumber, formatArPercent } from '../../lib/formatAr'
import {
  QUIZ_STAGE_LABEL,
  assignmentHref,
  questionsLabel,
  quizStage,
  relativeDue,
  workStage,
  type EnrolledAssignment,
  type MyQuiz,
} from '../../lib/studentWork'
import './StudentWorkCards.css'

/**
 * بطاقة مهمة في الصفحة الجامعة. التسليم نفسه في صفحة المعسكر (`#work-<id>`)
 * حيث تفاصيل المهمة ونموذجها كاملاً — نسخة ثانية من النموذج هنا تعني مسارين
 * للتسليم يفترقان يوم يُعدَّل أحدهما.
 */
export function AssignmentWorkCard({ row, showCourse = true }: { row: EnrolledAssignment; showCourse?: boolean }) {
  const stage = workStage(row.submission)
  const state = assignmentState(row.submission)
  // موعد إعادة التسليم الاستثنائي لهذا الطالب (إن أعاد المرشد فتحه) يسبق موعد المهمة العام.
  const dueAt = effectiveDueAt(row.dueAt, row.submission)
  const due = stage === 'TODO' ? relativeDue(dueAt) : null
  const when = formatBootcampDateTime(dueAt)
  const score = row.submission?.score
  const cta =
    stage !== 'TODO'
      ? 'عرض التسليم'
      : row.submission?.status === 'RETURNED'
        ? 'أرسل التعديل'
        : 'سلّم الآن'

  return (
    <article className={`work-card work-card--${stage.toLowerCase()} ${due?.overdue ? 'is-overdue' : ''}`.trim()}>
      <div className="work-card__main">
        <div className="work-card__badges">
          <Badge tone="gray">{row.kind === 'PROJECT' ? 'مشروع' : 'واجب'}</Badge>
          <Badge tone={state.tone}>{state.label}</Badge>
          {row.isRequired ? <Badge tone="warning">مطلوب للشهادة</Badge> : null}
        </div>
        <h3 className="work-card__title">
          <Link to={assignmentHref(row)}>{row.title}</Link>
        </h3>
        <p className="work-card__meta">
          {showCourse ? <span>{row.course.title}</span> : null}
          <span>{when ? `التسليم ${when}` : 'بلا موعد نهائي'}</span>
        </p>
      </div>
      <div className="work-card__side">
        {due ? (
          <span className={`work-card__due ${due.urgent ? 'is-urgent' : ''} ${due.overdue ? 'is-overdue' : ''}`.trim()}>
            {due.label}
          </span>
        ) : null}
        {typeof score === 'number' ? (
          <span className="work-card__score">
            <strong>{formatArNumber(score)}</strong>
            <small> / {formatArNumber(row.maxScore)}</small>
          </span>
        ) : null}
        <Link
          className={`etra-btn etra-btn--sm ${stage === 'TODO' ? 'etra-btn--primary' : 'etra-btn--secondary'}`}
          to={assignmentHref(row)}
        >
          {cta}
        </Link>
      </div>
    </article>
  )
}

export function QuizWorkCard({ quiz, showCourse = true }: { quiz: MyQuiz; showCourse?: boolean }) {
  const stage = quizStage(quiz)
  const label = QUIZ_STAGE_LABEL[stage]
  const href = `/student/quiz/${quiz.id}`
  const last = quiz.lastAttempt
  const facts = [
    questionsLabel(quiz.questionCount),
    quiz.timeLimitMin ? `${formatArNumber(quiz.timeLimitMin)} دقيقة` : 'بلا حد زمني',
    `النجاح ${formatArPercent(quiz.passingScore)}`,
    quiz.maxAttempts > 0
      ? `${formatArNumber(quiz.attemptsUsed)} من ${formatArNumber(quiz.maxAttempts)} محاولات`
      : quiz.attemptsUsed
        ? `${formatArNumber(quiz.attemptsUsed)} محاولات · غير محدودة`
        : 'محاولات غير محدودة',
  ]

  return (
    <article className={`quiz-card quiz-card--${stage.toLowerCase()}`}>
      <header className="quiz-card__head">
        <Badge tone={label.tone}>{label.label}</Badge>
        {quiz.bestScore !== null ? (
          <span className="quiz-card__best" title="أفضل نتيجة">
            {formatArPercent(quiz.bestScore)}
          </span>
        ) : null}
      </header>
      <h3 className="quiz-card__title">
        <Link to={href}>{quiz.title}</Link>
      </h3>
      <p className="quiz-card__context">
        {[showCourse ? quiz.course.title : null, quiz.lesson ? `درس: ${quiz.lesson.title}` : null]
          .filter(Boolean)
          .join(' · ') || 'اختبار المعسكر'}
      </p>
      <ul className="quiz-card__facts">
        {facts.map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ul>

      {last ? (
        <div className="quiz-card__last">
          <span className="quiz-card__last-title">
            آخر محاولة: {formatArPercent(last.score ?? 0)}
          </span>
          <QuizBreakdownBar breakdown={last} compact />
        </div>
      ) : null}

      <div className="quiz-card__actions">
        {stage === 'NOT_STARTED' || stage === 'RETRY' ? (
          <Link className="etra-btn etra-btn--primary etra-btn--sm" to={href}>
            {stage === 'NOT_STARTED' ? 'ابدأ الاختبار' : 'أعد المحاولة'}
          </Link>
        ) : null}
        {last ? (
          <Link
            className={`etra-btn etra-btn--sm ${stage === 'NOT_STARTED' || stage === 'RETRY' ? 'etra-btn--ghost' : 'etra-btn--secondary'}`}
            to={`${href}?review=${last.id}`}
          >
            {last.wrong + last.unanswered > 0 ? 'راجع أخطاءك' : 'راجع إجاباتك'}
          </Link>
        ) : null}
      </div>
    </article>
  )
}
