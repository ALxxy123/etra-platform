import { useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { CircleCheck, Percent, UserX, Users } from 'lucide-react'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Card } from '../components/Card/Card'
import { Container } from '../components/Container/Container'
import { Modal } from '../components/Modal/Modal'
import { PageHeader } from '../components/PageHeader/PageHeader'
import {
  QuizAttemptReview,
  QuizBreakdownBar,
} from '../components/QuizAttemptReview/QuizAttemptReview'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { StatCard } from '../components/StatCard/StatCard'
import { backendErrorMessage, backendGet } from '../lib/backendClient'
import { datedFileName, downloadCsv } from '../lib/csv'
import { formatArNumber, formatArPercent } from '../lib/formatAr'
import { questionsLabel, type AttemptReview, type QuizBreakdown } from '../lib/studentWork'
import { useBackendResource } from '../lib/useBackendResource'
import './mentor-dashboard.css'
import './mentorQuizResults.css'

type AttemptResult = QuizBreakdown & {
  id: string
  attemptNo: number
  status: 'IN_PROGRESS' | 'SUBMITTED' | 'GRADED' | string
  score: number | null
  passed: boolean
  startedAt?: string | null
  submittedAt?: string | null
}

type StudentResult = {
  student: { id: string; fullName: string }
  attemptsUsed: number
  passed: boolean
  best: AttemptResult | null
  latest: AttemptResult | null
  attempts: AttemptResult[]
}

type QuizResults = {
  quiz: {
    id: string
    title: string
    passingScore: number
    maxAttempts: number
    timeLimitMin: number | null
    questionCount: number
  }
  course: { id: string; title: string } | null
  summary: {
    enrolled: number
    attempted: number
    passed: number
    notStarted: number
    averageBestScore: number | null
  }
  students: StudentResult[]
  notStarted: { id: string; fullName: string }[]
  questions: {
    questionId: string
    text: string
    order: number
    answered: number
    correct: number
    correctRate: number | null
    commonWrongOption: { id: string; text: string; count: number } | null
  }[]
}

type ReviewState =
  | { kind: 'closed' }
  | { kind: 'loading'; name: string }
  | { kind: 'error'; name: string; message: string; attemptId: string }
  | { kind: 'ready'; review: AttemptReview }

const submittedAt = new Intl.DateTimeFormat('ar-SA', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Riyadh',
})

function when(value?: string | null) {
  return value ? submittedAt.format(new Date(value)) : '—'
}

/**
 * نتائج اختبار للمرشد: كل طالب كم أصاب وكم أخطأ في كل محاولة، وإجاباته سؤالاً
 * سؤالاً، ومن لم يبدأ، وأيّ الأسئلة أصعب. الأرقام كلها من الخادم — الصفحة لا
 * تعيد حساب درجة.
 */
export function MentorQuizResults({ role = 'mentor' }: { role?: 'mentor' | 'admin' }) {
  const { quizId = '' } = useParams<{ quizId: string }>()
  const results = useBackendResource<QuizResults | null>({
    path: quizId ? `/quizzes/${quizId}/results` : null,
    initial: null,
    isEmpty: (value) => value === null,
    errorMessage: 'تعذّر تحميل نتائج الاختبار.',
  })

  return (
    <Container>
      <DashboardResourceState
        state={results}
        emptyTitle="الاختبار غير موجود"
        onRetry={results.retry}
      >
        {(data) => (data ? <ResultsView data={data} role={role} /> : null)}
      </DashboardResourceState>
    </Container>
  )
}

type SortKey = 'best' | 'name' | 'attempts'

function ResultsView({ data, role }: { data: QuizResults; role: 'mentor' | 'admin' }) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortKey>('best')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [review, setReview] = useState<ReviewState>({ kind: 'closed' })
  const [hardestFirst, setHardestFirst] = useState(true)

  const students = useMemo(() => {
    const needle = query.trim()
    const rows = needle
      ? data.students.filter((row) => row.student.fullName.includes(needle))
      : data.students
    return [...rows].sort((a, b) => {
      if (sort === 'name') return a.student.fullName.localeCompare(b.student.fullName, 'ar')
      if (sort === 'attempts') return b.attemptsUsed - a.attemptsUsed
      return (b.best?.score ?? -1) - (a.best?.score ?? -1)
    })
  }, [data.students, query, sort])

  const questions = useMemo(
    () =>
      hardestFirst
        ? [...data.questions].sort((a, b) => (a.correctRate ?? 101) - (b.correctRate ?? 101))
        : data.questions,
    [data.questions, hardestFirst],
  )

  async function openReview(attemptId: string, name: string) {
    setReview({ kind: 'loading', name })
    try {
      setReview({
        kind: 'ready',
        review: await backendGet<AttemptReview>(`/quizzes/attempts/${attemptId}/review`),
      })
    } catch (error) {
      setReview({
        kind: 'error',
        name,
        attemptId,
        message: backendErrorMessage(error, 'تعذّر تحميل الإجابات.'),
      })
    }
  }

  function exportCsv() {
    downloadCsv(
      datedFileName(`quiz-results-${data.quiz.title.slice(0, 30)}`),
      [
        'الطالب',
        'المحاولات',
        'أفضل درجة ٪',
        'صحيحة (أفضل محاولة)',
        'خاطئة (أفضل محاولة)',
        'متروكة (أفضل محاولة)',
        'الحالة',
        'آخر تسليم',
      ],
      [
        ...data.students.map((row) => [
          row.student.fullName,
          row.attemptsUsed,
          row.best?.score ?? '',
          row.best?.correct ?? '',
          row.best?.wrong ?? '',
          row.best?.unanswered ?? '',
          row.passed ? 'ناجح' : row.best ? 'لم يجتز' : 'لم يسلّم',
          when(row.latest?.submittedAt),
        ]),
        ...data.notStarted.map((student) => [student.fullName, 0, '', '', '', '', 'لم يبدأ', '']),
      ],
    )
  }

  const passRate = data.summary.attempted
    ? Math.round((data.summary.passed / data.summary.attempted) * 100)
    : null
  // بعد التحميل يحمل رأسُ المراجعة اسمَ الطالب ورقم المحاولة، فعنوان النافذة
  // يسمّي الاختبار بدل أن يكرّر السطر نفسه فوقه.
  const modalTitle =
    review.kind === 'ready'
      ? data.quiz.title
      : review.kind === 'closed'
        ? 'إجابات الطالب'
        : `إجابات ${review.name}`

  return (
    <>
      <PageHeader
        title={`نتائج: ${data.quiz.title}`}
        subtitle={[
          data.course?.title,
          questionsLabel(data.quiz.questionCount),
          `النجاح ${formatArPercent(data.quiz.passingScore)}`,
          data.quiz.maxAttempts ? `${formatArNumber(data.quiz.maxAttempts)} محاولات` : 'محاولات غير محدودة',
        ]
          .filter(Boolean)
          .join(' · ')}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={exportCsv}>
              تصدير CSV
            </Button>
            {/* الأدمن يصل من معاينة المعسكر، والمرشد من منشئ الاختبارات. */}
            <Button
              variant="ghost"
              size="sm"
              to={role === 'admin' && data.course ? `/admin/preview/courses/${data.course.id}` : '/mentor/quizzes'}
            >
              {role === 'admin' ? 'معاينة المعسكر' : 'منشئ الاختبارات'}
            </Button>
          </>
        }
      />

      <div className="quiz-results__stats">
        <StatCard
          icon={<Users size={20} aria-hidden />}
          label="خاضوا الاختبار"
          value={`${formatArNumber(data.summary.attempted)} من ${formatArNumber(data.summary.enrolled)}`}
        />
        <StatCard
          icon={<CircleCheck size={20} aria-hidden />}
          label="نجحوا"
          value={passRate === null ? '—' : `${formatArNumber(data.summary.passed)} (${formatArPercent(passRate)})`}
        />
        <StatCard
          icon={<Percent size={20} aria-hidden />}
          label="متوسط أفضل درجة"
          value={data.summary.averageBestScore === null ? '—' : formatArPercent(data.summary.averageBestScore)}
        />
        <StatCard
          icon={<UserX size={20} aria-hidden />}
          label="لم يبدؤوا بعد"
          value={formatArNumber(data.summary.notStarted)}
        />
      </div>

      <Card className="mentor-card quiz-results__card">
        <div className="mentor-card__head">
          <h3>نتائج الطلاب</h3>
          <div className="quiz-results__tools">
            <label>
              <span className="visually-hidden">ابحث باسم الطالب</span>
              <input
                type="search"
                value={query}
                placeholder="ابحث باسم الطالب"
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <label>
              <span className="visually-hidden">الترتيب</span>
              <select value={sort} onChange={(event) => setSort(event.target.value as SortKey)}>
                <option value="best">الأعلى درجة</option>
                <option value="name">الاسم</option>
                <option value="attempts">الأكثر محاولات</option>
              </select>
            </label>
          </div>
        </div>

        {students.length ? (
          <ul className="quiz-results__students">
            {students.map((row) => {
              const open = expanded === row.student.id
              const shown = row.best ?? row.latest
              return (
                <li key={row.student.id} className={`quiz-results__student ${open ? 'is-open' : ''}`.trim()}>
                  <div className="quiz-results__row">
                    <div className="quiz-results__who">
                      <strong>{row.student.fullName}</strong>
                      <small>
                        {formatArNumber(row.attemptsUsed)}{' '}
                        {row.attemptsUsed === 1 ? 'محاولة' : 'محاولات'} · آخر تسليم {when(row.latest?.submittedAt)}
                      </small>
                    </div>
                    <div className="quiz-results__score">
                      <span>{shown?.score === null || shown?.score === undefined ? '—' : formatArPercent(shown.score)}</span>
                      <small>أفضل درجة</small>
                    </div>
                    <div className="quiz-results__bar">
                      {shown ? <QuizBreakdownBar breakdown={shown} compact /> : <small>لم يسلّم محاولة بعد</small>}
                    </div>
                    <Badge tone={row.passed ? 'success' : shown ? 'error' : 'gray'}>
                      {row.passed ? 'ناجح' : shown ? 'لم يجتز' : 'لم يسلّم'}
                    </Badge>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-expanded={open}
                      onClick={() => setExpanded(open ? null : row.student.id)}
                    >
                      {open ? 'إخفاء المحاولات' : 'المحاولات'}
                    </Button>
                  </div>

                  {open ? (
                    <ol className="quiz-results__attempts">
                      {row.attempts.map((attempt) => (
                        <li key={attempt.id}>
                          <span className="quiz-results__attempt-no">
                            المحاولة {formatArNumber(attempt.attemptNo)}
                          </span>
                          {attempt.status === 'GRADED' ? (
                            <>
                              <span className="quiz-results__attempt-score">
                                {formatArPercent(attempt.score ?? 0)}
                              </span>
                              <span className="quiz-results__counts">
                                <span className="is-correct">✓ {formatArNumber(attempt.correct)} صحيحة</span>
                                <span className="is-wrong">✗ {formatArNumber(attempt.wrong)} خاطئة</span>
                                {attempt.unanswered ? (
                                  <span>— {formatArNumber(attempt.unanswered)} متروكة</span>
                                ) : null}
                              </span>
                              <small>{when(attempt.submittedAt)}</small>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => void openReview(attempt.id, row.student.fullName)}
                              >
                                عرض الإجابات
                              </Button>
                            </>
                          ) : (
                            <small>بدأها {when(attempt.startedAt)} ولم يسلّمها</small>
                          )}
                        </li>
                      ))}
                    </ol>
                  ) : null}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="mentor-empty-line">
            {data.students.length ? 'لا طالب بهذا الاسم.' : 'لم يخض أحد هذا الاختبار بعد.'}
          </p>
        )}
      </Card>

      {data.notStarted.length ? (
        <Card className="mentor-card quiz-results__card">
          <div className="mentor-card__head">
            <h3>لم يبدؤوا بعد ({formatArNumber(data.notStarted.length)})</h3>
          </div>
          <ul className="quiz-results__chips">
            {data.notStarted.map((student) => (
              <li key={student.id}>{student.fullName}</li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card className="mentor-card quiz-results__card">
        <div className="mentor-card__head">
          <div>
            <h3>تحليل الأسئلة</h3>
            <p className="quiz-results__note">
              من المحاولة الأولى لكل طالب — المحاولات اللاحقة تقيس ما تعلّمه من سابقتها.
            </p>
          </div>
          <Button size="sm" variant="ghost" onClick={() => setHardestFirst((value) => !value)}>
            {hardestFirst ? 'بترتيب الاختبار' : 'الأصعب أولاً'}
          </Button>
        </div>
        <ol className="quiz-results__questions">
          {questions.map((question) => {
            const rate = question.correctRate
            const tone = rate === null ? 'none' : rate < 50 ? 'hard' : rate < 75 ? 'mid' : 'easy'
            return (
              <li key={question.questionId} className={`quiz-results__question is-${tone}`}>
                <div className="quiz-results__question-head">
                  <span className="quiz-results__q-no">سؤال {formatArNumber(question.order + 1)}</span>
                  <strong>{rate === null ? 'لا إجابات' : `${formatArPercent(rate)} أجابوا صحيحاً`}</strong>
                </div>
                <p>{question.text}</p>
                <div className="quiz-results__rate" aria-hidden="true">
                  <span style={{ width: `${rate ?? 0}%` }} />
                </div>
                <small>
                  {question.answered
                    ? `${formatArNumber(question.correct)} من ${formatArNumber(question.answered)} مجيبين`
                    : 'لم يُجب عنه أحد في محاولته الأولى'}
                  {question.commonWrongOption
                    ? ` · أكثر خطأ شيوعاً: «${question.commonWrongOption.text}» (${formatArNumber(question.commonWrongOption.count)})`
                    : ''}
                </small>
              </li>
            )
          })}
        </ol>
      </Card>

      <Modal
        open={review.kind !== 'closed'}
        title={modalTitle}
        size="lg"
        onClose={() => setReview({ kind: 'closed' })}
      >
        {review.kind === 'loading' ? (
          <p role="status">جارٍ تحميل الإجابات...</p>
        ) : review.kind === 'error' ? (
          <div className="quiz-results__review-error">
            <p>{review.message}</p>
            <Button size="sm" variant="secondary" onClick={() => void openReview(review.attemptId, review.name)}>
              أعد المحاولة
            </Button>
          </div>
        ) : review.kind === 'ready' ? (
          <QuizAttemptReview review={review.review} audience="mentor" />
        ) : null}
      </Modal>
    </>
  )
}
