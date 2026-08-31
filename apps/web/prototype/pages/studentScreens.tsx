import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  Bell,
  BookOpen,
  CalendarDays,
  ClipboardList,
  Lock,
  Star,
} from 'lucide-react'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Avatar } from '../components/Avatar/Avatar'
import { ImageUploader } from '../components/ImageUploader/ImageUploader'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { Modal } from '../components/Modal/Modal'
import {
  AchievementBadge,
  LockedAchievementBadge,
} from '../components/AchievementBadge/AchievementBadge'
import {
  NO_BADGES,
  NO_CATALOGUE,
  formatAwardedAt,
  lockedBadges,
  rarityLabel,
  rarityTone,
  type ApiBadge,
  type ApiUserBadge,
} from '../lib/badgesData'
import {
  API_URL,
  backendErrorMessage,
  backendGet,
  backendPatch,
  backendPost,
  firstName,
  useBackendUser,
} from '../lib/backendClient'
import type { ResourceState } from '../lib/backendResource'
import { updateBackendUser } from '../lib/cartStorage'
import { copyText } from '../lib/clipboard'
import { formatArNumber, formatArPercent } from '../lib/formatAr'
import { pageItems } from '../lib/pagedResource'
import { notificationTypeLabel } from '../lib/studentLabels'
import { useBackendResource } from '../lib/useBackendResource'
import './student-dashboard.css'

type Tone = 'brand' | 'success' | 'warning' | 'error' | 'info' | 'gray'

type StudentEnrollment = {
  id: string
  courseId: string
  progressPercent: number
  status: string
  course: {
    title: string
    /** `COURSE` أو `BOOTCAMP` — يقرّر إلى أين تقود البطاقة. */
    kind?: string | null
    level?: string | null
    durationMinutes?: number | null
    category?: { name?: string | null } | null
  }
}

type StudentAssignment = {
  id: string
  assignmentId?: string | null
  score?: number | null
  status: string
  content?: string | null
  feedback?: string | null
  createdAt?: string
  submittedAt?: string | null
  assignment?: { title?: string | null; courseId?: string | null } | null
}

type StudentNotification = {
  id: string
  title: string
  message: string
  type: string
  createdAt: string
}

type StudentCertificate = {
  id: string
  certificateNumber: string
  /** مفتاح مستند الشهادة والتحقق العام — لا يقبل الخادم `certificateNumber`. */
  verificationCode: string
  status: string
  course?: { title?: string | null } | null
}

type StudentCourseView = {
  courseId: string
  title: string
  /** المعسكر ليس دورة: لا دروس فيه ولا نسبة إنجاز. */
  isBootcamp: boolean
  domain: string
  /**
   * لا حقل `mentor` هنا: `GET /enrollments/my-courses` لا يعيد المرشد، وكان
   * يُملأ باسم المنصة فيظهر «منصة إترا» مدرّباً لكل دورة. ما لا يعرفه الباكند
   * لا يُعرض.
   */
  progress: number
  state: string
  duration: string
}

const EMPTY_ENROLLMENTS: StudentEnrollment[] = []
const EMPTY_ASSIGNMENTS: StudentAssignment[] = []
const EMPTY_NOTIFICATIONS: StudentNotification[] = []
const EMPTY_CERTIFICATES: StudentCertificate[] = []
const noRows = <T,>(rows: T[]) => rows.length === 0

function loadedEmpty<T>(state: ResourceState<T>): ResourceState<T> {
  return state.status === 'empty'
    ? { status: 'success', data: state.data, error: null, errorStatus: null }
    : state
}

function useStudentData() {
  return {
    user: useBackendUser(),
    enrollments: useBackendResource({
      path: '/enrollments/my-courses',
      initial: EMPTY_ENROLLMENTS,
      isEmpty: noRows,
      errorMessage: 'تعذّر تحميل دوراتك.',
    }),
    assignments: useBackendResource({
      path: '/assignments/mine',
      initial: EMPTY_ASSIGNMENTS,
      isEmpty: noRows,
      errorMessage: 'تعذّر تحميل واجباتك.',
    }),
    notifications: useBackendResource<StudentNotification[]>({
      path: '/notifications',
      initial: EMPTY_NOTIFICATIONS,
      isEmpty: noRows,
      // الخادم يُرقّم هذه القائمة — تُفكّ هنا لا في كل موضع يقرأها.
      select: (raw) => pageItems<StudentNotification>(raw),
      errorMessage: 'تعذّر تحميل إشعاراتك.',
    }),
  }
}

function todayLabel() {
  return new Intl.DateTimeFormat('ar-SA', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date())
}

function courseView(enrollment: StudentEnrollment): StudentCourseView {
  const progress = enrollment.progressPercent ?? 0
  const isBootcamp = enrollment.course.kind === 'BOOTCAMP'
  return {
    courseId: enrollment.courseId,
    title: enrollment.course.title,
    isBootcamp,
    domain:
      enrollment.course.category?.name ?? levelLabel(enrollment.course.level),
    progress,
    /*
     * المعسكر لا يُقاس بنسبة إنجاز دروس — لا دروس فيه. وكان يُعرض «غير
     * مبدوءة» لمعسكر مباشر لم ينطلق موعده بعد: جملة بلا معنى تُقرأ عطلاً.
     */
    state: isBootcamp
      ? 'معسكر مباشر'
      : progress >= 100
        ? 'مكتملة'
        : progress > 0
          ? 'قيد التعلّم'
          : 'غير مبدوءة',
    duration:
      enrollment.course.durationMinutes && enrollment.course.durationMinutes > 0
        ? `${formatArNumber(Math.max(1, Math.round(enrollment.course.durationMinutes / 60)))} ساعة`
        : 'المدة غير محددة',
  }
}

function levelLabel(level?: string | null) {
  if (level === 'BEGINNER') return 'مبتدئ'
  if (level === 'INTERMEDIATE') return 'متوسط'
  if (level === 'ADVANCED') return 'متقدم'
  return 'تعليم'
}

function assignmentView(assignment: StudentAssignment) {
  const submitted = assignment.status === 'SUBMITTED'
  const graded = assignment.status === 'GRADED'
  const returned = assignment.status === 'RETURNED'
  return {
    id: assignment.id,
    title: assignment.assignment?.title ?? 'مهمة بدون عنوان',
    timing: assignment.submittedAt
      ? `تاريخ التسليم: ${new Intl.DateTimeFormat('ar-SA', { dateStyle: 'medium' }).format(new Date(assignment.submittedAt))}`
      : 'لم يُرسل بعد',
    status: graded
      ? 'مُقيَّم'
      : returned
        ? 'مُعاد'
        : submitted
          ? 'مُقدَّم'
          : 'معلق',
    tone: graded
      ? ('success' as Tone)
      : returned
        ? ('error' as Tone)
        : submitted
          ? ('info' as Tone)
          : ('warning' as Tone),
    grade:
      assignment.score === null || assignment.score === undefined
        ? 'بانتظار التقييم'
        : formatArNumber(assignment.score),
  }
}

const ASSIGNMENT_TABS = ['الكل', 'معلق', 'مُقدَّم', 'مُقيَّم', 'مُعاد'] as const
type AssignmentTab = (typeof ASSIGNMENT_TABS)[number]

function EmptyLine({ text }: { text: string }) {
  return <p className="student-empty-line">{text}</p>
}

/** يؤكّد النسخ حين ينجح وحده — منطق النسخ نفسه في `lib/clipboard`. */
async function copyToClipboard(
  text: string,
  onCopied: (value: string) => void,
) {
  if (!(await copyText(text))) return
  onCopied(text)
  window.setTimeout(() => onCopied(''), 2500)
}

function StudentPage({
  title,
  eyebrow,
  children,
  action,
}: {
  title: string
  eyebrow?: string
  children: React.ReactNode
  action?: React.ReactNode
}) {
  return (
    <section className="student-page">
      <div className="student-page__header">
        <div>
          {eyebrow ? <p className="student-page__eyebrow">{eyebrow}</p> : null}
          <h1>{title}</h1>
        </div>
        {action ? <div className="student-page__action">{action}</div> : null}
      </div>
      {children}
    </section>
  )
}

function Panel({
  title,
  children,
  className = '',
}: {
  title?: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <article className={`student-panel ${className}`.trim()}>
      {title ? <h2 className="student-panel__title">{title}</h2> : null}
      {children}
    </article>
  )
}

function Progress({ value }: { value: number }) {
  return (
    <div className="student-progress" aria-label={`نسبة التقدّم ${value}%`}>
      <span style={{ width: `${value}%` }} />
    </div>
  )
}

function CourseTile({ course }: { course: StudentCourseView }) {
  return (
    <article className="student-course-tile">
      {/*
        سطح متدرّج بأيقونة، لا نصّ.
        كان الغلاف يطبع اسم التصنيف ثم يتكرّر التصنيف نفسه في سطر البيانات
        أسفله — نفس الكلمة مرّتين في بطاقة واحدة، حشوٌ يُقرأ عطلاً.
      */}
      <div className="student-course-tile__thumb" aria-hidden>
        {course.isBootcamp ? (
          <CalendarDays size={28} strokeWidth={1.6} />
        ) : (
          <BookOpen size={28} strokeWidth={1.6} />
        )}
      </div>
      <div className="student-course-tile__body">
        <Badge
          tone={
            course.progress === 100
              ? 'success'
              : course.progress === 0
                ? 'gray'
                : 'brand'
          }
        >
          {course.state}
        </Badge>
        <h3>{course.title}</h3>
        <p>
          {course.domain} · {course.duration}
        </p>
        {/*
          شريط التقدّم للدورات وحدها: المعسكر لا دروس فيه تُحتسب، فالشريط
          يبقى صفراً أبداً ويُقرأ تعثّراً.
        */}
        {course.isBootcamp ? null : (
          <div className="student-course-tile__progress-row">
            <Progress value={course.progress} />
            <strong>{formatArPercent(course.progress)}</strong>
          </div>
        )}
        {/*
          وجهة البطاقة تتبع نوع المنتج. كان المعسكر يقود إلى مشغّل دورة بلا
          دروس — شاشة فارغة لمن دفع للتوّ.
        */}
        <Button
          to={
            course.isBootcamp
              ? `/student/bootcamps/${course.courseId}`
              : `/student/courses/${course.courseId}`
          }
          variant="primary"
          size="sm"
        >
          {course.isBootcamp
            ? 'افتح المعسكر'
            : course.progress >= 100
              ? 'مراجعة الدورة'
              : course.progress > 0
                ? 'متابعة التعلّم'
                : 'ابدأ الدورة'}
        </Button>
      </div>
    </article>
  )
}

export function StudentHome() {
  const { user, enrollments, assignments, notifications } = useStudentData()
  const courseCards = enrollments.data.map(courseView)
  /*
   * الدورات وحدها تُقاس بنسبة إنجاز. المعسكر له شاشته بجدوله وجلساته، ودخوله
   * هنا كان يكرّره في مكانين ويخفض متوسط التقدّم بصفرٍ لا يعني تعثّراً.
   */
  const teachingCourses = courseCards.filter((course) => !course.isBootcamp)
  const currentCourse =
    teachingCourses.find((course) => course.progress < 100) ??
    teachingCourses[0] ??
    courseCards[0]
  const completedCount = teachingCourses.filter(
    (course) => course.progress >= 100,
  ).length
  const pendingAssignments = assignments.data.filter(
    (assignment) => assignment.status !== 'GRADED',
  )
  const stats = [
    {
      icon: <BookOpen size={18} strokeWidth={1.8} aria-hidden />,
      label: 'الدورات المكتملة',
      value: `${formatArNumber(completedCount)} من ${formatArNumber(teachingCourses.length)}`,
      hint: teachingCourses.length
        ? 'من بيانات تسجيلك الحالية'
        : 'لا توجد دورات مسجّلة',
    },
    {
      icon: <ClipboardList size={18} strokeWidth={1.8} aria-hidden />,
      label: 'الواجبات المعلقة',
      value: formatArNumber(pendingAssignments.length),
      hint: pendingAssignments.length
        ? 'بانتظار الإجراء أو التقييم'
        : 'لا توجد واجبات معلقة',
    },
    {
      icon: <Star size={18} strokeWidth={1.8} aria-hidden />,
      label: 'متوسط التقدّم',
      value: formatArPercent(
        teachingCourses.length
          ? teachingCourses.reduce((sum, course) => sum + course.progress, 0) /
              teachingCourses.length
          : 0,
      ),
      hint: 'محسوب من دوراتك المسجّلة',
    },
  ]

  return (
    <StudentPage
      title={`مرحباً، ${firstName(user?.fullName)}`}
      eyebrow={todayLabel()}
      action={
        <div className="student-header-badges">
          <Badge tone="brand">متعلم</Badge>
        </div>
      }
    >
      <DashboardResourceState
        state={loadedEmpty(enrollments)}
        emptyTitle="لا توجد دورات مسجّلة"
        onRetry={enrollments.retry}
      >
        {() => (
          <DashboardResourceState
            state={loadedEmpty(assignments)}
            emptyTitle="لا توجد واجبات"
            onRetry={assignments.retry}
          >
            {() => (
              <DashboardResourceState
                state={loadedEmpty(notifications)}
                emptyTitle="لا توجد إشعارات"
                onRetry={notifications.retry}
              >
                {() => (
                  <>
                    <div className="student-stats-grid">
                      {stats.map((stat) => (
                        <Panel key={stat.label} className="student-stat">
                          <span className="student-stat__icon">
                            {stat.icon}
                          </span>
                          <p>{stat.label}</p>
                          <strong>{stat.value}</strong>
                          <small>{stat.hint}</small>
                        </Panel>
                      ))}
                    </div>

                    <div className="student-layout student-layout--main">
                      <Panel title="استمر من حيث توقفت">
                        {currentCourse ? (
                          <div className="student-current-course">
                            {/* أيقونة لا نصّ: التصنيف مذكور في الشارة أسفلها. */}
                            <div
                              className="student-current-course__visual"
                              aria-hidden
                            >
                              {currentCourse.isBootcamp ? (
                                <CalendarDays size={32} strokeWidth={1.6} />
                              ) : (
                                <BookOpen size={32} strokeWidth={1.6} />
                              )}
                            </div>
                            <div>
                              <Badge tone="brand">{currentCourse.domain}</Badge>
                              <h3>{currentCourse.title}</h3>
                              {/*
                                «آخر تقدّم محفوظ» عبارة إنشائية لا تخبر بشيء.
                                المدة والتصنيف معلومتان حقيقيتان من الخادم.
                              */}
                              <p>{currentCourse.duration}</p>
                              {/*
                                الشريط كان بلا رقم هنا بينما تعرضه بطاقة
                                «دوراتي» — شريطٌ بلا نسبة لا يُقرأ.
                              */}
                              {currentCourse.isBootcamp ? null : (
                                <div className="student-course-tile__progress-row">
                                  <Progress value={currentCourse.progress} />
                                  <strong>
                                    {formatArPercent(currentCourse.progress)}
                                  </strong>
                                </div>
                              )}
                              <div className="student-actions-row">
                                {/* وجهة تتبع النوع كبطاقة «دوراتي» تماماً. */}
                                <Button
                                  to={
                                    currentCourse.isBootcamp
                                      ? `/student/bootcamps/${currentCourse.courseId}`
                                      : `/student/courses/${currentCourse.courseId}`
                                  }
                                  variant="primary"
                                >
                                  {currentCourse.isBootcamp
                                    ? 'افتح المعسكر'
                                    : 'متابعة التعلّم'}
                                </Button>
                                <Button
                                  to="/student/progress-map"
                                  variant="secondary"
                                >
                                  عرض الخريطة
                                </Button>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <EmptyLine text="لا توجد دورات مسجّلة لهذا الحساب بعد." />
                        )}
                      </Panel>

                      <Panel title="إجراءات سريعة">
                        <div className="student-quick-actions">
                          <Button to="/student/assignments" variant="secondary">
                            رفع واجب
                          </Button>
                          <Button
                            to="/student/sessions-calendar"
                            variant="secondary"
                          >
                            احجز جلسة
                          </Button>
                          {/*
                            الثلاثة إجراءات متكافئة، فأسلوبها واحد. كان
                            الثالث `ghost` نصّياً بلا إطار بين زرّين مؤطّرين،
                            فيُقرأ رابطاً ثانوياً لا إجراءً.
                          */}
                          <Button to="/student/community" variant="secondary">
                            المجتمع
                          </Button>
                        </div>
                      </Panel>
                    </div>

                    <Panel
                      title="آخر نشاط"
                      /* رابط إلى القائمة الكاملة: أربعة أسطر ليست كلّ الخبر. */
                    >
                      {notifications.data.length ? (
                        <>
                          {/*
                            صفوف مبنيّة لا سطور ملتفّة.
                            كانت قائمة نقطية تصل العنوان بالنصّ بشرطة، فتلتفّ
                            على الجوال بلا فاصل بين إشعار وآخر ولا وقت يرتّبها.
                          */}
                          <ul className="student-activity">
                            {notifications.data
                              .slice(0, 4)
                              .map((notification) => (
                                <li key={notification.id}>
                                  <strong>{notification.title}</strong>
                                  <span>{notification.message}</span>
                                  <small>
                                    {new Intl.DateTimeFormat('ar-SA', {
                                      dateStyle: 'medium',
                                      timeStyle: 'short',
                                    }).format(new Date(notification.createdAt))}
                                  </small>
                                </li>
                              ))}
                          </ul>
                          <Link
                            className="student-text-link"
                            to="/student/notifications"
                          >
                            عرض كل الإشعارات
                          </Link>
                        </>
                      ) : (
                        <EmptyLine text="لا يوجد نشاط حديث لهذا الحساب." />
                      )}
                    </Panel>
                  </>
                )}
              </DashboardResourceState>
            )}
          </DashboardResourceState>
        )}
      </DashboardResourceState>
    </StudentPage>
  )
}

const COURSE_TABS = ['الكل', 'قيد التعلّم', 'مكتملة', 'غير مبدوءة'] as const
type CourseTab = (typeof COURSE_TABS)[number]

function matchesTab(course: StudentCourseView, tab: CourseTab): boolean {
  if (tab === 'مكتملة') return course.progress >= 100
  if (tab === 'قيد التعلّم') return course.progress > 0 && course.progress < 100
  if (tab === 'غير مبدوءة') return course.progress === 0
  return true
}

export function StudentCourses() {
  const { enrollments } = useStudentData()
  const [tab, setTab] = useState<CourseTab>('الكل')
  /*
   * «دوراتي» للدورات وحدها. المعسكر له `/student/bootcamps` بجدوله وروابط
   * دخوله، وعرضه هنا كان يكرّره في شاشتين ويُظهر له شريط تقدّم بلا معنى.
   */
  const courses = useMemo(
    () => enrollments.data.map(courseView).filter((course) => !course.isBootcamp),
    [enrollments.data],
  )
  const visible = useMemo(
    () => courses.filter((course) => matchesTab(course, tab)),
    [courses, tab],
  )

  return (
    <StudentPage title="دوراتي" eyebrow="تابع تقدّمك في المسارات المسجّلة">
      <DashboardResourceState
        state={enrollments}
        emptyTitle="لا توجد دورات مسجّلة بعد"
        emptyDescription="ستظهر دوراتك هنا بعد التسجيل."
        onRetry={enrollments.retry}
      >
        {() => (
          <>
            <div className="student-tabs">
              {COURSE_TABS.map((courseTab) => (
                <button
                  className={courseTab === tab ? 'is-active' : ''}
                  key={courseTab}
                  type="button"
                  aria-pressed={courseTab === tab}
                  onClick={() => setTab(courseTab)}
                >
                  {courseTab}
                </button>
              ))}
            </div>
            <div className="student-courses-grid">
              {visible.length ? (
                visible.map((course) => (
                  <CourseTile key={course.courseId} course={course} />
                ))
              ) : (
                <EmptyLine text="لا توجد دورات ضمن هذا التصنيف." />
              )}
            </div>
          </>
        )}
      </DashboardResourceState>
    </StudentPage>
  )
}

export function StudentProgressMap() {
  const { enrollments, assignments } = useStudentData()
  const courses = enrollments.data.map(courseView)
  // خريطة التقدّم تصف رحلة الدروس، والمعسكر لا دروس فيه تُقاس.
  const teachingCourses = courses.filter((course) => !course.isBootcamp)
  const avgProgress = teachingCourses.length
    ? teachingCourses.reduce((sum, course) => sum + course.progress, 0) /
      teachingCourses.length
    : 0
  const nodes = ['بداية', 'تعلم', 'تطبيق', 'مراجعة', 'إتمام', 'شهادة']
  return (
    <StudentPage title="خريطة التقدّم" eyebrow="مسارك من أول درس حتى الشهادة">
      <DashboardResourceState
        state={loadedEmpty(enrollments)}
        emptyTitle="لا يوجد تقدّم بعد"
        onRetry={enrollments.retry}
      >
        {() => (
          <DashboardResourceState
            state={loadedEmpty(assignments)}
            emptyTitle="لا توجد واجبات"
            onRetry={assignments.retry}
          >
            {() => (
              <>
                <Panel>
                  <div className="student-roadmap">
                    {nodes.map((node, index) => (
                      <div
                        key={node}
                        className={
                          avgProgress >= (index + 1) * 16
                            ? 'is-done'
                            : avgProgress > index * 16
                              ? 'is-current'
                              : 'is-locked'
                        }
                      >
                        <span>
                          {avgProgress >= (index + 1) * 16 ? (
                            '✓'
                          ) : avgProgress > index * 16 ? (
                            '•'
                          ) : (
                            <Lock size={14} strokeWidth={1.8} aria-hidden />
                          )}
                        </span>
                        <strong>{node}</strong>
                        <small>
                          {avgProgress >= (index + 1) * 16
                            ? 'مكتمل'
                            : avgProgress > index * 16
                              ? 'الحالي'
                              : 'قيد الانتظار'}
                        </small>
                      </div>
                    ))}
                  </div>
                </Panel>
                <Panel title="ملخص التقدّم">
                  <div className="student-summary-row">
                    <Badge tone="success">
                      {formatArNumber(
                        teachingCourses.filter(
                          (course) => course.progress >= 100,
                        ).length,
                      )}{' '}
                      مكتمل
                    </Badge>
                    <Badge tone="brand">
                      {formatArPercent(avgProgress)} متوسط التقدّم
                    </Badge>
                    <Badge tone="warning">
                      {formatArNumber(
                        assignments.data.filter(
                          (assignment) => assignment.status !== 'GRADED',
                        ).length,
                      )}{' '}
                      مهام متبقية
                    </Badge>
                  </div>
                </Panel>
              </>
            )}
          </DashboardResourceState>
        )}
      </DashboardResourceState>
    </StudentPage>
  )
}

export function StudentAssignments() {
  const { assignments } = useStudentData()
  const [assignmentTab, setAssignmentTab] = useState<AssignmentTab>('الكل')
  const rows = assignments.data.map(assignmentView)
  const filteredAssignments =
    assignmentTab === 'الكل'
      ? rows
      : rows.filter((assignment) => assignment.status === assignmentTab)

  return (
    <StudentPage title="الواجبات" eyebrow="مرتبة حسب أقرب موعد تسليم">
      <DashboardResourceState
        state={assignments}
        emptyTitle="لا توجد واجبات مرتبطة بحسابك"
        onRetry={assignments.retry}
      >
        {() => (
          <>
            <div className="student-tabs">
              {ASSIGNMENT_TABS.map((tab) => (
                <button
                  type="button"
                  className={assignmentTab === tab ? 'is-active' : ''}
                  key={tab}
                  aria-pressed={assignmentTab === tab}
                  onClick={() => setAssignmentTab(tab)}
                >
                  {tab}
                </button>
              ))}
            </div>
            <div className="student-card-list">
              {filteredAssignments.length ? (
                filteredAssignments.map((assignment) => (
                  <Panel
                    key={assignment.id}
                    className="student-assignment-card"
                  >
                    <div>
                      <Badge tone={assignment.tone}>{assignment.status}</Badge>
                      <h3>{assignment.title}</h3>
                      <p>
                        {assignment.timing} · الدرجة: {assignment.grade}
                      </p>
                    </div>
                    <Button
                      to={`/student/assignments/${assignment.id}`}
                      variant="secondary"
                    >
                      عرض التفاصيل
                    </Button>
                  </Panel>
                ))
              ) : (
                <EmptyLine text="لا توجد واجبات ضمن هذا التصنيف." />
              )}
            </div>
          </>
        )}
      </DashboardResourceState>
    </StudentPage>
  )
}

export function StudentAssignmentDetail() {
  const params = useParams<{ id: string }>()
  const submissions = useBackendResource({
    path: '/assignments/mine',
    initial: EMPTY_ASSIGNMENTS,
    isEmpty: noRows,
    errorMessage: 'تعذّر تحميل تفاصيل الواجب.',
  })
  const submission = submissions.data.find((item) => item.id === params.id)
  const [content, setContent] = useState('')
  const [save, setSave] = useState<SaveState>({ kind: 'idle' })

  useEffect(() => {
    setContent(submission?.content ?? '')
  }, [submission?.id, submission?.content])

  const graded = submission?.status === 'GRADED'

  async function submit() {
    if (!submission?.assignmentId) {
      setSave({
        kind: 'error',
        message: 'تعذّر تحديد المهمة المرتبطة بهذا التسليم.',
      })
      return
    }
    setSave({ kind: 'saving' })
    try {
      await backendPost(`/assignments/${submission.assignmentId}/submit`, {
        content: content.trim(),
      })
      submissions.retry()
      setSave({ kind: 'ok', message: 'تم إرسال التسليم بنجاح.' })
    } catch {
      setSave({
        kind: 'error',
        message: 'تعذّر الإرسال. تأكد من تسجيل الدخول وأن الواجب متاح.',
      })
    }
  }

  return (
    <StudentPage
      title="تفاصيل الواجب"
      eyebrow={submission?.assignment?.title ?? 'اختر مهمة من قائمة الواجبات'}
      action={
        submission ? (
          <Badge tone={graded ? 'success' : 'info'}>
            {graded ? 'مُقيَّم' : 'قيد المتابعة'}
          </Badge>
        ) : (
          <Badge tone="gray">غير محدد</Badge>
        )
      }
    >
      <DashboardResourceState
        state={submissions}
        emptyTitle="لم يُعثر على هذا التسليم"
        emptyDescription="ارجع لقائمة الواجبات واختر مهمة."
        onRetry={submissions.retry}
      >
        {() =>
          submission ? (
            <div className="student-layout student-layout--main">
              <Panel title="التسليم">
                <label className="student-form-wide">
                  نص التسليم
                  <textarea
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    rows={8}
                    maxLength={10000}
                    placeholder="اكتب حلّك أو أرفق رابطاً للمستودع/الملف..."
                    disabled={graded}
                  />
                </label>
                {save.message ? (
                  <p
                    className={
                      save.kind === 'error'
                        ? 'student-empty-line'
                        : 'student-text-link'
                    }
                    role="status"
                  >
                    {save.message}
                  </p>
                ) : null}
                <Button
                  variant="primary"
                  onClick={submit}
                  disabled={save.kind === 'saving' || graded}
                >
                  {graded
                    ? 'تم التقييم'
                    : save.kind === 'saving'
                      ? 'جارٍ الإرسال...'
                      : 'تقديم الواجب'}
                </Button>
              </Panel>
              <Panel title="التقييم">
                <div className="student-feedback">
                  <strong>الدرجة</strong>
                  <p>
                    {submission.score === null || submission.score === undefined
                      ? 'بانتظار التقييم'
                      : formatArNumber(submission.score)}
                  </p>
                  <strong>ملاحظات المرشد</strong>
                  <p>
                    {submission.feedback ?? 'سيظهر التقييم هنا بعد المراجعة.'}
                  </p>
                </div>
              </Panel>
            </div>
          ) : (
            <Panel>
              <EmptyLine text="لم يُعثر على هذا التسليم. ارجع لقائمة الواجبات واختر مهمة." />
              <Link to="/student/assignments" className="student-text-link">
                العودة للواجبات
              </Link>
            </Panel>
          )
        }
      </DashboardResourceState>
    </StudentPage>
  )
}

export function StudentCertificates() {
  const certificates = useBackendResource({
    path: '/certificates/mine',
    initial: EMPTY_CERTIFICATES,
    isEmpty: noRows,
    errorMessage: 'تعذّر تحميل شهاداتك.',
  })
  const [copied, setCopied] = useState('')

  return (
    <StudentPage title="الشهادات" eyebrow="شهاداتك المكتملة وقيد الإنجاز">
      <DashboardResourceState
        state={certificates}
        emptyTitle="لا توجد شهادات صادرة بعد"
        emptyDescription="ستظهر الشهادة هنا بعد استيفاء متطلبات الإصدار."
        onRetry={certificates.retry}
      >
        {() => (
          <div className="student-certificate-grid">
            {certificates.data.map((certificate) => {
              const issued = certificate.status === 'ISSUED'
              // المستند صفحة HTML عامة برمز التحقق — تُطبع أو تُحفظ PDF من المتصفح،
              // ويصلح الرابط نفسه للمشاركة لأن التحقق لا يتطلب تسجيل دخول.
              const documentUrl = `${API_URL}/certificates/document/${certificate.verificationCode}`
              // الملف نفسه يُولَّد عند الطلب — هو ما يُرفق بسيرة ذاتية أو يُرفع على LinkedIn.
              const pdfUrl = `${documentUrl}/pdf`
              return (
                <Panel key={certificate.id} className="student-certificate">
                  <div className="student-certificate__frame">
                    <span>ETRA</span>
                    <strong>شهادة إتمام</strong>
                    <small>
                      {certificate.course?.title ??
                        certificate.certificateNumber}
                    </small>
                    <em>{certificate.certificateNumber}</em>
                  </div>
                  <div className="student-actions-row">
                    <a
                      className="etra-btn etra-btn--secondary etra-btn--sm"
                      href={documentUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-disabled={issued ? undefined : true}
                      onClick={(e) => {
                        if (!issued) e.preventDefault()
                      }}
                    >
                      عرض الشهادة
                    </a>
                    <a
                      className="etra-btn etra-btn--secondary etra-btn--sm"
                      href={pdfUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-disabled={issued ? undefined : true}
                      onClick={(e) => {
                        if (!issued) e.preventDefault()
                      }}
                    >
                      تحميل PDF
                    </a>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={!issued}
                      onClick={() => {
                        void copyToClipboard(documentUrl, setCopied)
                      }}
                    >
                      {copied === documentUrl
                        ? 'تم نسخ الرابط'
                        : 'نسخ رابط التحقق'}
                    </Button>
                  </div>
                  <Badge tone={issued ? 'success' : 'gray'}>
                    {issued ? 'صادرة' : 'ملغاة'}
                  </Badge>
                </Panel>
              )
            })}
          </div>
        )}
      </DashboardResourceState>
    </StudentPage>
  )
}

export function StudentAchievements() {
  const { user, enrollments, assignments } = useStudentData()
  const courseCards = enrollments.data.map(courseView)
  /*
   * الدورات وحدها في المتوسط. كان طالبٌ في دورة بـ٤٥٪ ومعسكرٍ بلا نسبة يرى
   * «٢٣٪» — نصف إنجازه الحقيقي، لأن المعسكر دخل القسمة بصفر لا يعني تعثّراً.
   */
  const teachingCourses = courseCards.filter((course) => !course.isBootcamp)
  const [selected, setSelected] = useState<ApiUserBadge | null>(null)

  // أوسمة المستخدم وكتالوج ما يمكن نيله. الكتالوج يفشل صامتاً
  // (`errorMessage: ''`): غيابه يعني ألّا تظهر الأوسمة المقفلة، وهو نقص
  // في التحفيز لا عطب يستحق إنذاراً أحمر فوق إنجازات المستخدم.
  const myBadges = useBackendResource<ApiUserBadge[]>({
    path: '/badges/mine',
    initial: NO_BADGES,
    isEmpty: (items) => items.length === 0,
    errorMessage: 'تعذّر تحميل أوسمتك.',
  })
  const catalogue = useBackendResource<ApiBadge[]>({
    path: '/badges',
    initial: NO_CATALOGUE,
    isEmpty: (items) => items.length === 0,
    errorMessage: '',
  })

  const locked = lockedBadges(catalogue.data, myBadges.data)
  const avgProgress = teachingCourses.length
    ? teachingCourses.reduce((sum, course) => sum + course.progress, 0) /
      teachingCourses.length
    : 0

  return (
    <StudentPage title="إنجازاتي" eyebrow="مستواك وشاراتك داخل إترا">
      <DashboardResourceState
        state={loadedEmpty(enrollments)}
        emptyTitle="لا توجد إنجازات بعد"
        onRetry={enrollments.retry}
      >
        {() => (
          <DashboardResourceState
            state={loadedEmpty(assignments)}
            emptyTitle="لا توجد واجبات"
            onRetry={assignments.retry}
          >
            {() => (
              <>
                <Panel className="student-achievement-hero">
                  <Avatar
                    name={user?.fullName ?? 'المستخدم'}
                    src={user?.avatarUrl ?? undefined}
                    size="xl"
                  />
                  {/*
                    عناصر متتابعة لا متراكبة: كان الشريط والنصّ يتداخلان
                    بصرياً لأن العناصر الأربعة رُصّت بلا بنية، فيُقرأ الشرح
                    فوق الشريط ويُقرأ الشريط بلا نسبة.
                  */}
                  <div className="student-achievement-hero__body">
                    <div className="student-achievement-hero__identity">
                      <h2>{user?.fullName ?? 'المستخدم'}</h2>
                      <Badge tone="brand">متعلم</Badge>
                    </div>
                    <div className="student-achievement-hero__progress">
                      <Progress value={avgProgress} />
                      <strong>{formatArPercent(avgProgress)}</strong>
                    </div>
                    <p>تظهر النقاط والمستويات بعد تسجيل نشاط حقيقي.</p>
                  </div>
                </Panel>
                {/*
                  نفس بنية بطاقة الإحصاء في الرئيسية: أيقونة ثم تسمية ثم رقم.
                  كانت هنا بلا أيقونة وبترتيب معكوس — مكوّن واحد بمظهرين على
                  شاشتين، وهو ما يجعل الواجهة تبدو مجمّعة لا مصمَّمة.
                */}
                <div className="student-stats-grid">
                  <Panel className="student-stat">
                    <span className="student-stat__icon">
                      <BookOpen size={18} strokeWidth={1.8} aria-hidden />
                    </span>
                    <p>الدورات المكتملة</p>
                    <strong>
                      {formatArNumber(
                        teachingCourses.filter(
                          (course) => course.progress >= 100,
                        ).length,
                      )}
                    </strong>
                  </Panel>
                  <Panel className="student-stat">
                    <span className="student-stat__icon">
                      <ClipboardList size={18} strokeWidth={1.8} aria-hidden />
                    </span>
                    <p>الواجبات المسجّلة</p>
                    <strong>{formatArNumber(assignments.data.length)}</strong>
                  </Panel>
                  <Panel className="student-stat">
                    <span className="student-stat__icon">
                      <Star size={18} strokeWidth={1.8} aria-hidden />
                    </span>
                    <p>متوسط التقدّم</p>
                    <strong>{formatArPercent(avgProgress)}</strong>
                  </Panel>
                </div>
                <Panel title="الشارات">
                  <DashboardResourceState
                    state={myBadges}
                    emptyTitle="لا توجد أوسمة بعد"
                    emptyDescription="أكمل دورة أو نل شهادة، وستظهر أوسمتك هنا تلقائياً."
                    onRetry={myBadges.retry}
                  >
                    {(awards) => (
                      <div className="student-badges-grid">
                        {awards.map((awardItem) => (
                          <AchievementBadge
                            key={awardItem.id}
                            award={awardItem}
                            onSelect={setSelected}
                          />
                        ))}
                      </div>
                    )}
                  </DashboardResourceState>
                </Panel>

                {/* الأوسمة المقفلة هدفٌ يُعرض، لا فراغ. تُخفى تماماً إن لم
                    يصل الكتالوج — لا نخترع ما لا يعرفه الخادم. */}
                {locked.length > 0 ? (
                  <Panel title="أوسمة بانتظارك">
                    <div className="student-badges-grid">
                      {locked.map((badgeItem) => (
                        <LockedAchievementBadge
                          key={badgeItem.id}
                          badge={badgeItem}
                        />
                      ))}
                    </div>
                  </Panel>
                ) : null}

                <Modal
                  open={selected !== null}
                  title={selected?.badge.name ?? ''}
                  onClose={() => setSelected(null)}
                >
                  {selected ? (
                    <div className="achievement-detail">
                      {selected.badge.icon ? (
                        <img
                          className="achievement-detail__icon"
                          src={selected.badge.icon}
                          alt={selected.badge.name}
                        />
                      ) : null}
                      {selected.badge.description ? (
                        <p className="achievement-detail__description">
                          {selected.badge.description}
                        </p>
                      ) : null}
                      <div className="achievement-detail__meta">
                        <Badge tone={rarityTone(selected.badge.rarity)}>
                          {rarityLabel(selected.badge.rarity)}
                        </Badge>
                        {formatAwardedAt(selected.awardedAt) ? (
                          <span>
                            نلتَه في {formatAwardedAt(selected.awardedAt)}
                          </span>
                        ) : null}
                      </div>
                      {selected.awardReason ? (
                        <p className="achievement-detail__description">
                          {selected.awardReason}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </Modal>
                <Panel title="لوحة المتصدرين">
                  <div className="student-leaderboard">
                    <EmptyLine text="لا توجد بيانات ترتيب منشورة بعد." />
                  </div>
                </Panel>
              </>
            )}
          </DashboardResourceState>
        )}
      </DashboardResourceState>
    </StudentPage>
  )
}

export function StudentNotifications() {
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const notifications = useBackendResource<StudentNotification[]>({
    path: '/notifications',
    initial: EMPTY_NOTIFICATIONS,
    isEmpty: noRows,
    select: (raw) => pageItems<StudentNotification>(raw),
    errorMessage: 'تعذّر تحميل الإشعارات.',
  })

  async function markAllRead() {
    setBusy(true)
    setActionError(null)
    try {
      await backendPatch('/notifications/read-all', {})
      notifications.retry()
    } catch (error) {
      setActionError(
        backendErrorMessage(error, 'تعذّر تعليم الإشعارات كمقروءة.'),
      )
    } finally {
      setBusy(false)
    }
  }

  async function markOneRead(id: string) {
    setActionError(null)
    try {
      await backendPatch(`/notifications/${id}/read`, {})
      notifications.retry()
    } catch (error) {
      setActionError(backendErrorMessage(error, 'تعذّر تحديث الإشعار.'))
    }
  }

  return (
    <StudentPage
      title="الإشعارات"
      eyebrow="كل تحديثاتك في مكان واحد"
      action={
        <Button
          variant="ghost"
          onClick={markAllRead}
          disabled={busy || notifications.data.length === 0}
        >
          {busy ? 'جارٍ التعليم...' : 'تعليم الكل كمقروء'}
        </Button>
      }
    >
      {actionError ? (
        <p className="student-empty-line" role="alert">
          {actionError}
        </p>
      ) : null}
      <DashboardResourceState
        state={notifications}
        emptyTitle="لا توجد إشعارات حالياً"
        onRetry={notifications.retry}
      >
        {() => (
          <Panel title="الأحدث">
            <div className="student-card-list">
              {notifications.data.map((notification) => (
                <button
                  className="student-notification"
                  key={notification.id}
                  type="button"
                  onClick={() => markOneRead(notification.id)}
                  title="تعليم كمقروء"
                >
                  <span>
                    <Bell size={18} strokeWidth={1.8} aria-hidden />
                  </span>
                  <div>
                    <strong>{notification.title}</strong>
                    {/*
                      نصّ الإشعار كان محجوباً: الخادم يرسل `message` ولم تعرضه
                      الشاشة، فيرى المستخدم عنواناً بلا خبر.
                    */}
                    <p>{notification.message}</p>
                    <small>
                      {/* كان يُطبع `SYSTEM` خاماً وسط واجهة عربية. */}
                      {notificationTypeLabel(notification.type)} ·{' '}
                      {/*
                        الوقت مع التاريخ: إشعارات اليوم كلها كانت تبدو
                        بتوقيت واحد فيتعذّر ترتيبها ذهنياً.
                      */}
                      {new Intl.DateTimeFormat('ar-SA', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      }).format(new Date(notification.createdAt))}
                    </small>
                  </div>
                  <i />
                </button>
              ))}
            </div>
          </Panel>
        )}
      </DashboardResourceState>
    </StudentPage>
  )
}

type ProfileData = {
  id: string
  email: string
  fullName: string
  phone?: string | null
  bio?: string | null
  avatarUrl?: string | null
}

type SaveState = { kind: 'idle' | 'saving' | 'ok' | 'error'; message?: string }

export function StudentProfile() {
  const sessionUser = useBackendUser()
  const fallback = useMemo<ProfileData>(
    () => ({
      id: sessionUser?.id ?? '',
      email: sessionUser?.email ?? '',
      fullName: sessionUser?.fullName ?? '',
      phone: '',
      bio: '',
    }),
    [sessionUser?.id, sessionUser?.email, sessionUser?.fullName],
  )
  const profile = useBackendResource<ProfileData>({
    path: '/users/me',
    initial: fallback,
    isEmpty: (value) => !value.id,
    errorMessage: 'تعذّر تحميل ملفك الشخصي.',
  })

  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [bio, setBio] = useState('')
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [save, setSave] = useState<SaveState>({ kind: 'idle' })

  // ازرع الحقول من بيانات الباكند عند وصولها.
  useEffect(() => {
    setFullName(profile.data.fullName ?? '')
    setPhone(profile.data.phone ?? '')
    setBio(profile.data.bio ?? '')
    setAvatarUrl(profile.data.avatarUrl ?? null)
  }, [
    profile.data.id,
    profile.data.fullName,
    profile.data.phone,
    profile.data.bio,
    profile.data.avatarUrl,
  ])

  async function handleSave() {
    setSave({ kind: 'saving' })
    try {
      const updated = await backendPatch<ProfileData>('/users/me', {
        fullName: fullName.trim(),
        phone: phone.trim(),
        bio: bio.trim(),
        /*
         * سلسلة فارغة لا `undefined` عند الإزالة: الباكند يتجاهل
         * `undefined` صراحةً («لا نمسح حقولاً بالخطأ»)، فمن أزال صورته
         * كان سيراها باقية بعد الحفظ.
         */
        avatarUrl: avatarUrl ?? '',
      })
      updateBackendUser({
        fullName: updated.fullName,
        avatarUrl: updated.avatarUrl ?? null,
      })
      setSave({ kind: 'ok', message: 'تم حفظ التغييرات بنجاح.' })
    } catch {
      setSave({
        kind: 'error',
        message:
          'تعذّر الحفظ. تأكد من صحة رقم الجوال (صيغة سعودية) وأنك مسجّل الدخول.',
      })
    }
  }

  return (
    <StudentPage title="الملف الشخصي" eyebrow="إعدادات الحساب والأمان">
      <DashboardResourceState
        state={profile}
        emptyTitle="تعذّر تحديد الحساب"
        onRetry={profile.retry}
      >
        {() => (
          /*
           * المعلومات الشخصية هي غرض الصفحة، فهي العمود الرئيسي والصورة
           * جانبية. وكان الترتيب معكوساً مع بطاقة فارغة تتصدّرها — بقايا
           * شريط تنقّل محذوف — فينزلق النموذج إلى عمود ٢٤٠ بكسل تُقطع فيه
           * القيم («طالب التد»، «tra.local»).
           */
          <div className="student-profile-layout">
            <Panel title="المعلومات الشخصية">
              <div className="student-form-grid">
                <label>
                  الاسم الكامل
                  <input
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                  />
                </label>
                <label>
                  البريد الإلكتروني
                  <input value={profile.data.email} readOnly disabled />
                </label>
                <label>
                  رقم الجوال
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="05xxxxxxxx"
                    inputMode="tel"
                  />
                </label>
              </div>
              <label className="student-form-wide">
                نبذة مختصرة
                <textarea
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  maxLength={1000}
                />
              </label>
              {save.message ? (
                <p
                  className={
                    save.kind === 'error'
                      ? 'student-empty-line'
                      : 'student-text-link'
                  }
                  role="status"
                >
                  {save.message}
                </p>
              ) : null}
              <Button
                variant="primary"
                onClick={handleSave}
                disabled={save.kind === 'saving' || avatarBusy}
              >
                {save.kind === 'saving'
                  ? 'جارٍ الحفظ...'
                  : avatarBusy
                    ? 'اعتمد الصورة أولاً'
                    : 'حفظ التغييرات'}
              </Button>
            </Panel>
            <Panel title="صورة الحساب">
              {/*
                كانت صورة الحساب حقلاً في القاعدة (`avatarUrl`) بلا أي واجهة
                لملئه: يقرؤه المجتمع والمحادثات والمدوّنة، ولا سبيل لأحد
                لوضع صورته إلا تسجيل الدخول بقوقل. والباقون حرفٌ واحد أبداً.
              */}
              <ImageUploader
                label="صورتك الشخصية"
                spec="avatar"
                value={avatarUrl}
                onChange={setAvatarUrl}
                onBusyChange={setAvatarBusy}
              />
            </Panel>
          </div>
        )}
      </DashboardResourceState>
    </StudentPage>
  )
}

type MyTicket = {
  id: string
  subject: string
  category: string
  priority: string
  status: string
  lastReplyAt: string
  _count?: { messages: number }
}

type MyTicketMessage = {
  id: string
  body: string
  isStaff: boolean
  createdAt: string
}

type MyTicketDetail = MyTicket & { messages: MyTicketMessage[] }

const EMPTY_MY_TICKETS: MyTicket[] = []

const MY_TICKET_STATUS: Record<string, string> = {
  OPEN: 'مفتوحة',
  PENDING: 'بانتظار ردّك',
  RESOLVED: 'محلولة',
  CLOSED: 'مغلقة',
}

const NEW_TICKET_FORM = {
  subject: '',
  category: 'TECHNICAL',
  priority: 'MEDIUM',
  body: '',
}

export function StudentSupport() {
  const [form, setForm] = useState(NEW_TICKET_FORM)
  const [open, setOpen] = useState<MyTicketDetail | null>(null)
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{
    kind: 'ok' | 'error'
    text: string
  } | null>(null)
  const tickets = useBackendResource({
    path: '/support/tickets/mine',
    initial: EMPTY_MY_TICKETS,
    isEmpty: noRows,
    errorMessage: 'تعذّر تحميل تذاكر الدعم.',
  })

  async function submit() {
    setMessage(null)
    if (form.subject.trim().length < 3 || form.body.trim().length < 2) {
      setMessage({
        kind: 'error',
        text: 'اكتب موضوعاً (٣ أحرف+) ووصفاً للمشكلة.',
      })
      return
    }
    setBusy(true)
    try {
      await backendPost('/support/tickets', {
        subject: form.subject.trim(),
        category: form.category,
        priority: form.priority,
        body: form.body.trim(),
      })
      setForm(NEW_TICKET_FORM)
      setMessage({
        kind: 'ok',
        text: 'أُرسلت التذكرة — سيصلك إشعار عند الرد.',
      })
      tickets.retry()
    } catch (error) {
      setMessage({
        kind: 'error',
        text: backendErrorMessage(error, 'تعذّر إرسال التذكرة.'),
      })
    } finally {
      setBusy(false)
    }
  }

  async function openTicket(id: string) {
    setMessage(null)
    try {
      setOpen(await backendGet<MyTicketDetail>(`/support/tickets/${id}`))
      setReply('')
    } catch (error) {
      setMessage({
        kind: 'error',
        text: backendErrorMessage(error, 'تعذّر فتح التذكرة.'),
      })
    }
  }

  async function sendReply() {
    if (!open || reply.trim().length < 2) return
    setBusy(true)
    setMessage(null)
    try {
      await backendPost(`/support/tickets/${open.id}/messages`, {
        body: reply.trim(),
      })
      await openTicket(open.id)
      tickets.retry()
    } catch (error) {
      setMessage({
        kind: 'error',
        text: backendErrorMessage(error, 'تعذّر إرسال الرد.'),
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <StudentPage title="الدعم الفني" eyebrow="افتح تذكرة وتابع الردود">
      <div className="student-layout">
        <Panel title="تذكرة جديدة">
          <div className="student-form-grid">
            <label>
              الموضوع
              <input
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
              />
            </label>
            <label>
              التصنيف
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              >
                <option value="TECHNICAL">تقني</option>
                <option value="BILLING">فوترة</option>
                <option value="CONTENT">محتوى</option>
                <option value="OTHER">أخرى</option>
              </select>
            </label>
            <label>
              الأولوية
              <select
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value })}
              >
                <option value="MEDIUM">متوسطة</option>
                <option value="HIGH">عالية</option>
                <option value="LOW">منخفضة</option>
              </select>
            </label>
          </div>
          <label className="student-form-wide">
            الوصف
            <textarea
              placeholder="اكتب تفاصيل المشكلة..."
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
            />
          </label>
          {message ? (
            <p
              className={
                message.kind === 'error'
                  ? 'student-empty-line'
                  : 'student-text-link'
              }
              role="status"
            >
              {message.text}
            </p>
          ) : null}
          <Button variant="primary" disabled={busy} onClick={submit}>
            {busy ? 'جارٍ الإرسال...' : 'إرسال التذكرة'}
          </Button>
        </Panel>

        <DashboardResourceState
          state={tickets}
          emptyTitle="لا توجد تذاكر دعم"
          onRetry={tickets.retry}
        >
          {() => (
            <Panel title="تذاكري">
              <div className="student-card-list">
                {tickets.data.map((ticket) => (
                  <button
                    key={ticket.id}
                    type="button"
                    className="student-card-row"
                    onClick={() => openTicket(ticket.id)}
                    style={{ textAlign: 'start', cursor: 'pointer' }}
                  >
                    <strong>{ticket.subject}</strong>
                    <span className="student-text-link">
                      {MY_TICKET_STATUS[ticket.status] ?? ticket.status} ·{' '}
                      {formatArNumber(ticket._count?.messages ?? 0)} رسالة
                    </span>
                  </button>
                ))}
              </div>
            </Panel>
          )}
        </DashboardResourceState>
      </div>

      {open ? (
        <Panel title={open.subject}>
          <div style={{ display: 'grid', gap: 10 }}>
            {open.messages.map((item) => (
              <div
                key={item.id}
                style={{
                  border: '1px solid var(--border-default)',
                  borderRadius: 'var(--radius-card)',
                  padding: 12,
                  background: item.isStaff
                    ? 'var(--bg-section-gray)'
                    : 'transparent',
                }}
              >
                <p className="etra-xs" style={{ margin: 0, fontWeight: 700 }}>
                  {item.isStaff ? 'فريق الدعم' : 'أنت'}
                </p>
                <p style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>
                  {item.body}
                </p>
              </div>
            ))}
          </div>
          {open.status !== 'CLOSED' ? (
            <>
              <label className="student-form-wide">
                ردّك
                <textarea
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  rows={3}
                />
              </label>
              <Button
                variant="primary"
                disabled={busy || reply.trim().length < 2}
                onClick={sendReply}
              >
                {busy ? 'جارٍ الإرسال...' : 'إرسال'}
              </Button>
            </>
          ) : (
            <EmptyLine text="هذه التذكرة مغلقة. افتح تذكرة جديدة إن بقيت المشكلة." />
          )}
        </Panel>
      ) : null}
    </StudentPage>
  )
}
