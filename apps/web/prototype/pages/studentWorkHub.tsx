import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AlarmClock, ClipboardCheck, ClipboardList, Target } from 'lucide-react'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { StatCard } from '../components/StatCard/StatCard'
import { AssignmentWorkCard, QuizWorkCard } from '../components/StudentWorkCards/StudentWorkCards'
import type { ResourceState } from '../lib/backendResource'
import { formatArNumber, formatArPercent } from '../lib/formatAr'
import {
  quizStage,
  sortTodo,
  workCourses,
  workStage,
  workSummary,
  type EnrolledAssignment,
  type MyQuiz,
} from '../lib/studentWork'
import { useBackendResource } from '../lib/useBackendResource'
import './student-dashboard.css'
import './studentWorkHub.css'

const EMPTY_ASSIGNMENTS: EnrolledAssignment[] = []
const EMPTY_QUIZZES: MyQuiz[] = []
const noRows = <T,>(rows: T[]) => rows.length === 0

type Tab = 'assignments' | 'quizzes'
type Work = { assignments: EnrolledAssignment[]; quizzes: MyQuiz[] }

/**
 * حالتان في حالة واحدة للصفحة: التحميل أو الفشل في أيٍّ منهما يحكم، والفراغ
 * حين يخلو الاثنان معاً — معسكر باختبارات بلا واجبات ليس «صفحة فارغة».
 */
function combine(
  assignments: ResourceState<EnrolledAssignment[]>,
  quizzes: ResourceState<MyQuiz[]>,
): ResourceState<Work> {
  const data = { assignments: assignments.data, quizzes: quizzes.data }
  for (const state of [assignments, quizzes]) {
    if (state.status === 'loading') return { status: 'loading', data, error: null, errorStatus: null }
  }
  for (const state of [assignments, quizzes]) {
    if (state.status === 'error' || state.status === 'unauthorized' || state.status === 'forbidden') {
      return { ...state, data } as ResourceState<Work>
    }
  }
  return !data.assignments.length && !data.quizzes.length
    ? { status: 'empty', data, error: null, errorStatus: null }
    : { status: 'success', data, error: null, errorStatus: null }
}

/**
 * «الواجبات والاختبارات» — كل ما ينتظر الطالب في معسكراته في مكان واحد.
 * التسليم يجري في صفحة المعسكر، والاختبار في صفحته؛ هذه الصفحة تجيب
 * «ماذا عليّ الآن؟» وتقود إليه.
 */
export function StudentWorkHub() {
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('tab') === 'quizzes' ? 'quizzes' : 'assignments'
  const courseFilter = params.get('course') ?? ''

  const assignments = useBackendResource<EnrolledAssignment[]>({
    path: '/assignments/my-work',
    initial: EMPTY_ASSIGNMENTS,
    isEmpty: noRows,
    errorMessage: 'تعذّر تحميل الواجبات.',
  })
  const quizzes = useBackendResource<MyQuiz[]>({
    path: '/quizzes/mine',
    initial: EMPTY_QUIZZES,
    isEmpty: noRows,
    errorMessage: 'تعذّر تحميل الاختبارات.',
  })
  const state = combine(assignments, quizzes)
  const retry = () => {
    assignments.retry()
    quizzes.retry()
  }

  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setParams(next, { replace: true })
  }

  return (
    <section className="student-page work-hub">
      <div className="student-page__header">
        <div>
          <p className="student-page__eyebrow">كل ما ينتظرك في معسكراتك في مكان واحد</p>
          <h1>الواجبات والاختبارات</h1>
        </div>
      </div>

      <DashboardResourceState
        state={state}
        emptyTitle="لا واجبات ولا اختبارات بعد"
        emptyDescription="حين ينشر مرشد معسكرك واجباً أو اختباراً يظهر هنا مباشرة."
        onRetry={retry}
      >
        {(data) => (
          <WorkHubBody
            data={data}
            tab={tab}
            courseFilter={courseFilter}
            onTab={(value) => update({ tab: value === 'assignments' ? '' : value })}
            onCourse={(value) => update({ course: value })}
          />
        )}
      </DashboardResourceState>
    </section>
  )
}

function WorkHubBody({
  data,
  tab,
  courseFilter,
  onTab,
  onCourse,
}: {
  data: Work
  tab: Tab
  courseFilter: string
  onTab: (tab: Tab) => void
  onCourse: (courseId: string) => void
}) {
  const courses = useMemo(() => workCourses(data.assignments, data.quizzes), [data])
  // معسكرٌ لم يعد في القائمة (انتهى وصوله) لا يُبقي الصفحة فارغة بمرشّح عالق.
  const activeCourse = courses.some((course) => course.id === courseFilter) ? courseFilter : ''
  const assignments = activeCourse
    ? data.assignments.filter((row) => row.courseId === activeCourse)
    : data.assignments
  const quizzes = activeCourse ? data.quizzes.filter((row) => row.courseId === activeCourse) : data.quizzes
  const summary = workSummary(assignments, quizzes)
  const showCourse = !activeCourse && courses.length > 1

  return (
    <>
      <div className="work-hub__stats">
        <StatCard
          icon={<ClipboardList size={20} aria-hidden />}
          label="مهام بانتظار تسليمك"
          value={formatArNumber(summary.todo)}
        />
        <StatCard
          icon={<AlarmClock size={20} aria-hidden />}
          label="متأخرة عن موعدها"
          value={formatArNumber(summary.overdue)}
        />
        <StatCard
          icon={<ClipboardCheck size={20} aria-hidden />}
          label="اختبارات بانتظارك"
          value={formatArNumber(summary.quizzesWaiting)}
        />
        <StatCard
          icon={<Target size={20} aria-hidden />}
          label="متوسط أفضل درجاتك"
          value={summary.averageQuizScore === null ? '—' : formatArPercent(summary.averageQuizScore)}
        />
      </div>

      <div className="work-hub__toolbar">
        <div className="student-tabs work-hub__tabs" role="tablist" aria-label="نوع المهام">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'assignments'}
            className={tab === 'assignments' ? 'is-active' : ''}
            onClick={() => onTab('assignments')}
          >
            الواجبات والمشاريع ({formatArNumber(assignments.length)})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'quizzes'}
            className={tab === 'quizzes' ? 'is-active' : ''}
            onClick={() => onTab('quizzes')}
          >
            الاختبارات ({formatArNumber(quizzes.length)})
          </button>
        </div>
        {courses.length > 1 ? (
          <label className="work-hub__filter">
            <span>المعسكر</span>
            <select value={activeCourse} onChange={(event) => onCourse(event.target.value)}>
              <option value="">كل المعسكرات</option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      {tab === 'assignments' ? (
        <AssignmentsPanel rows={assignments} showCourse={showCourse} />
      ) : (
        <QuizzesPanel rows={quizzes} showCourse={showCourse} />
      )}
    </>
  )
}

function WorkGroup({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  if (!count) return null
  return (
    <section className="work-hub__group">
      <h2 className="work-hub__group-title">
        {title} <span>{formatArNumber(count)}</span>
      </h2>
      {children}
    </section>
  )
}

function AssignmentsPanel({ rows, showCourse }: { rows: EnrolledAssignment[]; showCourse: boolean }) {
  if (!rows.length) {
    return <p className="work-hub__empty">لم يُنشر في هذا المعسكر واجب أو مشروع بعد.</p>
  }
  const todo = sortTodo(rows.filter((row) => workStage(row.submission) === 'TODO'))
  const inReview = rows.filter((row) => workStage(row.submission) === 'IN_REVIEW')
  const graded = rows.filter((row) => workStage(row.submission) === 'GRADED')
  return (
    <div className="work-hub__groups">
      {!todo.length ? (
        <p className="work-hub__done">لا شيء بانتظار تسليمك — أنجزت كل المهام المنشورة.</p>
      ) : null}
      <WorkGroup title="بانتظار تسليمك" count={todo.length}>
        <div className="work-hub__list">
          {todo.map((row) => (
            <AssignmentWorkCard key={row.id} row={row} showCourse={showCourse} />
          ))}
        </div>
      </WorkGroup>
      <WorkGroup title="قيد مراجعة المرشد" count={inReview.length}>
        <div className="work-hub__list">
          {inReview.map((row) => (
            <AssignmentWorkCard key={row.id} row={row} showCourse={showCourse} />
          ))}
        </div>
      </WorkGroup>
      <WorkGroup title="مُقيَّمة" count={graded.length}>
        <div className="work-hub__list">
          {graded.map((row) => (
            <AssignmentWorkCard key={row.id} row={row} showCourse={showCourse} />
          ))}
        </div>
      </WorkGroup>
    </div>
  )
}

function QuizzesPanel({ rows, showCourse }: { rows: MyQuiz[]; showCourse: boolean }) {
  if (!rows.length) {
    return <p className="work-hub__empty">لم يُنشر في هذا المعسكر اختبار بعد.</p>
  }
  const waiting = rows.filter((quiz) => {
    const stage = quizStage(quiz)
    return stage === 'NOT_STARTED' || stage === 'RETRY'
  })
  const finished = rows.filter((quiz) => !waiting.includes(quiz))
  return (
    <div className="work-hub__groups">
      <WorkGroup title="بانتظارك" count={waiting.length}>
        <div className="quiz-card-grid">
          {waiting.map((quiz) => (
            <QuizWorkCard key={quiz.id} quiz={quiz} showCourse={showCourse} />
          ))}
        </div>
      </WorkGroup>
      <WorkGroup title="منتهية" count={finished.length}>
        <div className="quiz-card-grid">
          {finished.map((quiz) => (
            <QuizWorkCard key={quiz.id} quiz={quiz} showCourse={showCourse} />
          ))}
        </div>
      </WorkGroup>
    </div>
  )
}
