import { certificateStudentNameSchema } from '@etra/validators'
import { partnershipLine, type PartnershipType } from '../lib/partners'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createAuthenticatedSocket } from '../../lib/socket'
import { Link, useParams } from 'react-router-dom'
import {
  Award,
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  ClipboardList,
  Lock,
  MessagesSquare,
  Star,
  Upload,
} from 'lucide-react'
import { Badge } from '../components/Badge/Badge'
import { DiscordAccountPanel } from '../components/DiscordAccountPanel/DiscordAccountPanel'
import { Button } from '../components/Button/Button'
import { CertificateLinkedIn } from '../components/CertificateLinkedIn/CertificateLinkedIn'
import { Avatar } from '../components/Avatar/Avatar'
import { ImageUploader } from '../components/ImageUploader/ImageUploader'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { Modal } from '../components/Modal/Modal'
import {
  StudentVerificationSummary,
  StudentVerifiedMark,
} from '../components/StudentVerifiedMark/StudentVerifiedMark'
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
import { ETRA_AUTH_CHANGED, readBackendAccessToken, updateBackendUser } from '../lib/cartStorage'
import { subscribeToCertificateReady } from '../lib/certificateSocket'
import { BootcampFeedbackForm } from '../components/BootcampFeedbackForm/BootcampFeedbackForm'
import { BootcampMyReviews } from '../components/BootcampFeedbackForm/BootcampMyReviews'
import { copyText } from '../lib/clipboard'
import { formatArNumber, formatArPercent } from '../lib/formatAr'
import { accessSummary } from '../lib/lifecycleUi'
import { pageItems } from '../lib/pagedResource'
import { notificationTypeLabel } from '../lib/studentLabels'
import { selectDashboardAction } from '../lib/studentPortfolio'
import { useBackendResource } from '../lib/useBackendResource'
import {
  greetingFor,
  journeyDoneCount,
  learningJourney,
} from './studentHomeModel'
import './student-dashboard.css'

type StudentEnrollment = {
  id: string
  courseId: string
  progressPercent: number
  status: string
  /** يحسبها الخادم: الحالة ونافذة الوصول معاً — راجع `isActiveEnrollment`. */
  hasAccess?: boolean
  accessExpired?: boolean
  expiresAt?: string | null
  /** تاريخ إزالة الإدارة للمعسكر — `null` للقائم، ويغيب عن استجابة أقدم. */
  courseRemovedAt?: string | null
  course: {
    title: string
    /**
     * `LIVE` أو `RECORDED` — يقرّر ما تعرضه البطاقة.
     *
     * حلّ محلّ `kind` بعد حذف الدورات: كل ما يشتريه الطالب صار معسكراً، فما
     * عاد `kind` يميّز شيئاً. والتمييز الذي يهمّ فعلاً هو هذا: المسجّل له
     * وحدات ودروس ونسبة إنجاز، والمباشر له جدول جلسات ورابط دخول.
     */
    deliveryMode?: string | null
    level?: string | null
    durationMinutes?: number | null
    category?: { name?: string | null } | null
    /** الجهات الشريكة بالاسم والنوع — تغيب عن استجابة أقدم فلا تُخترع. */
    partners?: Array<{
      type: PartnershipType
      partner: { name: string; logoUrl: string | null }
    }> | null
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
  data?: { kind?: string; slug?: string; scope?: string; threadId?: string; link?: string } | null
}

type StudentCertificate = {
  id: string
  certificateNumber: string
  /** مفتاح مستند الشهادة والتحقق العام — لا يقبل الخادم `certificateNumber`. */
  verificationCode: string
  status: string
  issuedAt?: string
  course?: { title?: string | null } | null
}

type StudentCourseView = {
  courseId: string
  title: string
  /** معسكر مسجّل: له وحدات ودروس ونسبة إنجاز. المباشر لا شيء من ذلك. */
  isRecorded: boolean
  domain: string
  /**
   * لا حقل `mentor` هنا: `GET /enrollments/my-courses` لا يعيد المرشد، وكان
   * يُملأ باسم المنصة فيظهر «منصة إترا» مدرّباً لكل دورة. ما لا يعرفه الباكند
   * لا يُعرض.
   */
  progress: number
  state: string
  duration: string
  /** وصول سارٍ الآن — المنتهي أو المسحوب لا يُقترح «متابعته». */
  hasAccess: boolean
  /** أزالته الإدارة: لا يُتابَع ولا يدخل الإحصاء، ويُبلَّغ الطالب به. */
  removed: boolean
  /** «ينتهي الوصول في …» — يغيب عن التسجيل القديم بلا مدة */
  accessLabel: string | null
  /** «بالشراكة مع …» — فارغ لمعسكر بلا شريك. */
  partnership: string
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
      errorMessage: 'تعذّر تحميل معسكراتك.',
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
    calendar: 'gregory',
    timeZone: 'Asia/Riyadh',
  }).format(new Date())
}

/** حلقة تقدّم — النسبة نفسها التي يعرضها الشريط، بشكل يُقرأ بنظرة. */
function ProgressRing({ value }: { value: number }) {
  const clamped = Math.max(0, Math.min(100, value))
  const radius = 42
  const circumference = 2 * Math.PI * radius
  return (
    <div
      className="student-ring"
      role="img"
      aria-label={`أنجزت ${formatArPercent(clamped)} من المعسكر`}
    >
      <svg viewBox="0 0 100 100" aria-hidden>
        <circle className="student-ring__track" cx="50" cy="50" r={radius} />
        <circle
          className="student-ring__value"
          cx="50"
          cy="50"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped / 100)}
        />
      </svg>
      <span>
        <strong>{formatArPercent(clamped)}</strong>
        <small>منجز</small>
      </span>
    </div>
  )
}

function courseView(enrollment: StudentEnrollment): StudentCourseView {
  const progress = enrollment.progressPercent ?? 0
  const isRecorded = enrollment.course.deliveryMode === 'RECORDED'
  const removed = Boolean(enrollment.courseRemovedAt)
  return {
    courseId: enrollment.courseId,
    title: enrollment.course.title,
    isRecorded,
    domain:
      enrollment.course.category?.name ?? levelLabel(enrollment.course.level),
    progress,
    /*
     * المعسكر المباشر لا يُقاس بنسبة إنجاز دروس — لا دروس فيه. وكان يُعرض
     * «غير مبدوءة» لمعسكر مباشر لم ينطلق موعده بعد: جملة بلا معنى تُقرأ عطلاً.
     */
    state: removed
      ? 'أُزيل المعسكر'
      : !isRecorded
      ? 'معسكر مباشر'
      : progress >= 100
        ? 'مكتمل'
        : progress > 0
          ? 'قيد التعلّم'
          : 'لم يبدأ بعد',
    duration:
      enrollment.course.durationMinutes && enrollment.course.durationMinutes > 0
        ? `${formatArNumber(Math.max(1, Math.round(enrollment.course.durationMinutes / 60)))} ساعة`
        : 'المدة غير محددة',
    hasAccess: !removed && (enrollment.hasAccess ?? enrollment.status !== 'CANCELLED'),
    removed,
    accessLabel: enrollment.expiresAt ? accessSummary(enrollment).label : null,
    partnership: enrollment.course.partners?.length
      ? partnershipLine(
          enrollment.course.partners.map(({ type, partner }) => ({
            type,
            name: partner.name,
          })),
        )
      : '',
  }
}

function levelLabel(level?: string | null) {
  if (level === 'BEGINNER') return 'مبتدئ'
  if (level === 'INTERMEDIATE') return 'متوسط'
  if (level === 'ADVANCED') return 'متقدم'
  return 'تعليم'
}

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

/*
 * سقطت بطاقة CourseTile مع شاشة «دوراتي» التي كانت تعرضها وحدها. صفحة
 * «معسكراتي» لها صفوفها الخاصة في studentBootcamps.tsx، وبطاقة الرئيسية
 * مكتوبة في موضعها.
 */

export function StudentHome() {
  const { user, enrollments, assignments, notifications } = useStudentData()
  const certificates = useBackendResource({
    path: '/certificates/mine',
    initial: EMPTY_CERTIFICATES,
    isEmpty: noRows,
    errorMessage: 'تعذّر تحميل شهاداتك.',
  })
  const courseCards = enrollments.data.map(courseView)
  /*
   * المعسكر المسجّل وحده يُقاس بنسبة إنجاز — فيه دروس تُحتسب. والمباشر جدولُ
   * جلسات، ودخوله في المتوسط يخفضه بصفرٍ لا يعني تعثّراً.
   */
  const teachingCourses = courseCards.filter(
    (course) => course.isRecorded && !course.removed,
  )
  const removedCourses = courseCards.filter((course) => course.removed)
  // «استمر من حيث توقفت» لمعسكر يمكن متابعته فعلاً — لا لمنتهٍ أو مسحوب.
  const openCourses = courseCards.filter((course) => course.hasAccess)
  const currentCourse =
    openCourses.find((course) => course.isRecorded && course.progress < 100) ??
    openCourses.find((course) => course.isRecorded) ??
    openCourses[0]
  const completedCount = teachingCourses.filter(
    (course) => course.progress >= 100,
  ).length
  const pendingAssignments = assignments.data.filter(
    (assignment) => assignment.status !== 'GRADED',
  )
  const dashboardAction = selectDashboardAction(
    assignments.data,
    currentCourse
      ? {
          courseId: currentCourse.courseId,
          title: currentCourse.title,
          recorded: currentCourse.isRecorded,
        }
      : null,
    ['success', 'empty'].includes(assignments.status),
  )
  const issuedCertificates = certificates.data.filter(
    (row) => row.status === 'ISSUED',
  ).length
  const journey = learningJourney({
    enrolled: courseCards.length,
    // المباشر لا نسبة له، فالتسجيل في معسكر مباشر مفتوح يعدّ بدءاً للتعلّم.
    started: courseCards.some(
      (course) => course.progress > 0 || (!course.isRecorded && course.hasAccess),
    ),
    submitted: assignments.data.length,
    graded: assignments.data.filter((row) => row.status === 'GRADED').length,
    certificates: issuedCertificates,
  })
  const reviewedFeedback = assignments.data.filter((assignment) =>
    assignment.feedback?.trim(),
  )
  const stats = [
    {
      icon: <BookOpen size={18} strokeWidth={1.8} aria-hidden />,
      label: 'المعسكرات المكتملة',
      value: `${formatArNumber(completedCount)} من ${formatArNumber(teachingCourses.length)}`,
      hint: teachingCourses.length
        ? 'من بيانات تسجيلك الحالية'
        : 'لا توجد معسكرات مسجّلة',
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
      hint: 'محسوب من معسكراتك المسجّلة',
    },
  ]

  return (
    <StudentPage
      title={
        firstName(user?.fullName)
          ? `${greetingFor()}، ${firstName(user?.fullName)}`
          : greetingFor()
      }
      eyebrow={todayLabel()}
      action={
        <div className="student-header-badges">
          <Badge tone="brand">متعلم</Badge>
          {/*
            علامة الطالب الموثَّق بجوار صفته. تُخفي نفسها لغير الموثَّق، فلا
            حاجة لشرطٍ هنا — والشرط هناك أدقّ: الصلاحية تنتهي بمرور الوقت.
          */}
          <StudentVerifiedMark />
        </div>
      }
    >
      {/*
        مصدر واحد يحكم الصفحة: التسجيلات.

        كانت الثلاثة متعشّشة — التسجيلات ثم الواجبات ثم الإشعارات — فأيّ فشل
        في أيٍّ منها يمحو اللوحة كلّها: يتعطّل `/notifications` وحده فلا يرى
        الطالب معسكراته. والأسوأ أن `loadedEmpty` يعامل القائمة الفارغة حالةً
        تحجب المحتوى، فطالبٌ بلا واجبات — وهو الحال الطبيعي — كان يفقد لوحته.

        والواجبات والإشعارات معروضتان داخل بطاقتيهما وتعالجان الفراغ بنفسيهما
        (`EmptyLine` أدناه)، وقيمتاهما تعودان `[]` عند الفشل — فلا حاجة إلى
        غلافٍ ثالث يحكم على الصفحة نيابةً عنهما.
      */}
      <DashboardResourceState
        state={loadedEmpty(enrollments)}
        emptyTitle="لا توجد معسكرات في حسابك"
        onRetry={enrollments.retry}
      >
        {() => (
          <>
            {/*
              حذف المعسكر كان صامتاً: يبقى في اللوحة كأنه قائم ورابطه يفتح
              خطأ. التنبيه يقول ما جرى ويوصل إلى صفحته التي تشرح البقية.
            */}
            {removedCourses.length ? (
              <div className="student-removed-notice" role="status">
                <strong>
                  {removedCourses.length === 1
                    ? `أزالت الإدارة معسكر «${removedCourses[0]!.title}» من المنصة.`
                    : `أزالت الإدارة ${formatArNumber(removedCourses.length)} من معسكراتك من المنصة.`}
                </strong>
                <span>اشتراكك محفوظ في سجلّك، والدعم يجيبك عن الاسترداد أو البديل.</span>
                <Link
                  to={
                    removedCourses.length === 1
                      ? `/student/bootcamps/${removedCourses[0]!.courseId}`
                      : '/student/bootcamps'
                  }
                >
                  التفاصيل
                </Link>
              </div>
            ) : null}
            <Panel
              className={`student-daily-focus student-daily-focus--${dashboardAction.kind}`}
            >
              <div className="student-daily-focus__copy">
                <p className="student-daily-focus__eyebrow">
                  خطوتك التالية اليوم
                </p>
                <h2>{dashboardAction.title}</h2>
                <p>{dashboardAction.detail}</p>
                <Button
                  to={dashboardAction.href}
                  variant="primary"
                  className="student-daily-focus__cta"
                >
                  {dashboardAction.action}
                </Button>
              </div>
              {currentCourse?.isRecorded ? (
                <ProgressRing value={currentCourse.progress} />
              ) : (
                <div className="student-daily-focus__badge" aria-hidden>
                  {currentCourse ? (
                    <CalendarDays size={40} strokeWidth={1.5} />
                  ) : (
                    <BookOpen size={40} strokeWidth={1.5} />
                  )}
                </div>
              )}
              <div className="student-daily-focus__facts">
                <Link to="/student/assignments">
                  <strong>{formatArNumber(pendingAssignments.length)}</strong>
                  <span>تسليمات معلّقة أو قيد المراجعة</span>
                </Link>
                <Link to="/student/certificates">
                  <strong>{['success', 'empty'].includes(certificates.status) ? formatArNumber(issuedCertificates) : '—'}</strong>
                  <span>شهادات صادرة</span>
                </Link>
                <Link to="/student/portfolio">
                  <strong>
                    {formatArNumber(
                      assignments.data.filter((row) => row.status === 'GRADED')
                        .length,
                    )}
                  </strong>
                  <span>تسليمات مُقيَّمة — ملف الإنجاز</span>
                </Link>
              </div>
            </Panel>

            <Panel className="student-journey">
              <div className="student-journey__head">
                <h2 className="student-panel__title">رحلتك في إترا</h2>
                <span className="student-journey__count">
                  {formatArNumber(journeyDoneCount(journey))} من{' '}
                  {formatArNumber(journey.length)} مراحل
                </span>
              </div>
              <ol className="student-journey__steps">
                {journey.map((step, index) => (
                  <li
                    key={step.key}
                    className={`student-journey__step is-${step.state}`}
                    aria-current={step.state === 'current' ? 'step' : undefined}
                  >
                    <Link to={step.href}>
                      <span className="student-journey__dot" aria-hidden>
                        {step.state === 'done' ? (
                          <Check size={16} strokeWidth={2.4} />
                        ) : (
                          formatArNumber(index + 1)
                        )}
                      </span>
                      <strong>{step.label}</strong>
                      <small>
                        {step.state === 'current' ? 'أنت هنا الآن' : step.hint}
                      </small>
                    </Link>
                  </li>
                ))}
              </ol>
            </Panel>

            <div className="student-stats-grid">
              {stats.map((stat) => (
                <Panel key={stat.label} className="student-stat">
                  <span className="student-stat__icon">{stat.icon}</span>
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
                    <div className="student-current-course__visual" aria-hidden>
                      {currentCourse.isRecorded ? (
                        <BookOpen size={32} strokeWidth={1.6} />
                      ) : (
                        <CalendarDays size={32} strokeWidth={1.6} />
                      )}
                    </div>
                    <div>
                      <Badge tone="brand">{currentCourse.domain}</Badge>
                      <h3>{currentCourse.title}</h3>
                      {currentCourse.partnership ? (
                        <p className="student-current-course__partnership">
                          {currentCourse.partnership}
                        </p>
                      ) : null}
                      {/*
                                «آخر تقدّم محفوظ» عبارة إنشائية لا تخبر بشيء.
                                المدة والتصنيف معلومتان حقيقيتان من الخادم.
                              */}
                      <p>{currentCourse.duration}</p>
                      {currentCourse.accessLabel ? (
                        <p className="student-current-course__access">
                          {currentCourse.accessLabel}
                        </p>
                      ) : null}
                      {/*
                                الشريط كان بلا رقم هنا بينما تعرضه بطاقة
                                «معسكراتي» — شريطٌ بلا نسبة لا يُقرأ.
                              */}
                      {currentCourse.isRecorded ? (
                        <div className="student-course-tile__progress-row">
                          <Progress value={currentCourse.progress} />
                          <strong>
                            {formatArPercent(currentCourse.progress)}
                          </strong>
                        </div>
                      ) : null}
                      <div className="student-actions-row">
                        <Button
                          to={`/student/bootcamps/${currentCourse.courseId}`}
                          variant="primary"
                        >
                          {currentCourse.isRecorded
                            ? 'متابعة التعلّم'
                            : 'افتح المعسكر'}
                        </Button>
                        <Button to="/student/progress-map" variant="secondary">
                          عرض الخريطة
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <EmptyLine
                    text={
                      courseCards.length
                        ? 'لا معسكر مفتوح الآن — معسكراتك السابقة وتواريخها في «معسكراتي».'
                        : 'لا توجد معسكرات في هذا الحساب بعد.'
                    }
                  />
                )}
              </Panel>

              <Panel title="إجراءات سريعة">
                <div className="student-quick-actions">
                  {/*
                            «رفع واجب» يقصد مهام المعسكر نفسها: صفحة
                            «واجباتي» تعرض ما سُلِّم فقط، فلا يجد فيها الطالب
                            ما عليه تسليمه.
                          */}
                  <Link
                    className="student-quick-tile"
                    to={
                      currentCourse
                        ? `/student/bootcamps/${currentCourse.courseId}#homework`
                        : '/student/assignments'
                    }
                  >
                    <span aria-hidden>
                      <Upload size={20} strokeWidth={1.8} />
                    </span>
                    <strong>رفع واجب</strong>
                    <small>سلّم مهمة المعسكر</small>
                  </Link>
                  <Link className="student-quick-tile" to="/student/sessions-calendar">
                    <span aria-hidden>
                      <CalendarDays size={20} strokeWidth={1.8} />
                    </span>
                    <strong>احجز جلسة</strong>
                    <small>موعد مع مرشد</small>
                  </Link>
                  {/*
                            الثلاثة إجراءات متكافئة، فأسلوبها واحد. كان
                            الثالث `ghost` نصّياً بلا إطار بين زرّين مؤطّرين،
                            فيُقرأ رابطاً ثانوياً لا إجراءً.
                          */}
                  <Link className="student-quick-tile" to="/student/community">
                    <span aria-hidden>
                      <MessagesSquare size={20} strokeWidth={1.8} />
                    </span>
                    <strong>المجتمع</strong>
                    <small>اسأل وشارك زملاءك</small>
                  </Link>
                  <Link className="student-quick-tile" to="/student/certificates">
                    <span aria-hidden>
                      <Award size={20} strokeWidth={1.8} />
                    </span>
                    <strong>شهاداتي</strong>
                    <small>
                      {issuedCertificates
                        ? `${formatArNumber(issuedCertificates)} صادرة`
                        : 'تظهر عند الإتمام'}
                    </small>
                  </Link>
                </div>
              </Panel>
            </div>

            {openCourses.length > 1 ? (
              <Panel className="student-my-courses">
                <div className="student-journey__head">
                  <h2 className="student-panel__title">معسكراتك</h2>
                  <Link className="student-text-link" to="/student/bootcamps">
                    كل معسكراتي
                  </Link>
                </div>
                <ul>
                  {openCourses.slice(0, 4).map((course) => (
                    <li key={course.courseId}>
                      <Link to={`/student/bootcamps/${course.courseId}`}>
                        <span className="student-my-courses__icon" aria-hidden>
                          {course.isRecorded ? (
                            <BookOpen size={18} strokeWidth={1.8} />
                          ) : (
                            <CalendarDays size={18} strokeWidth={1.8} />
                          )}
                        </span>
                        <span className="student-my-courses__body">
                          <strong>{course.title}</strong>
                          {course.isRecorded ? (
                            <span className="student-course-tile__progress-row">
                              <Progress value={course.progress} />
                              <b>{formatArPercent(course.progress)}</b>
                            </span>
                          ) : (
                            <small>جلسات مباشرة بمواعيد</small>
                          )}
                        </span>
                        <Badge
                          tone={
                            course.state === 'مكتمل'
                              ? 'success'
                              : course.state === 'لم يبدأ بعد'
                                ? 'gray'
                                : 'brand'
                          }
                        >
                          {course.state}
                        </Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Panel>
            ) : null}

            <div className="student-layout student-dashboard-followup">
              <Panel title="أحدث ملاحظات المرشد">
                {reviewedFeedback.length ? (
                  <ul className="student-activity">
                    {reviewedFeedback.slice(0, 3).map((submission) => (
                      <li key={submission.id}>
                        <strong>
                          {submission.assignment?.title ?? 'تسليم مُراجع'}
                        </strong>
                        <span>{submission.feedback}</span>
                        <Link
                          className="student-text-link"
                          to={`/student/assignments/${submission.id}`}
                        >
                          عرض التسليم
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyLine text="لا توجد ملاحظات جديدة من المرشد." />
                )}
              </Panel>
              <Panel title="ملف إنجازك">
                <p>
                  اجمع تسليماتك المُقيَّمة وشهاداتك الصادرة في صفحة خاصة قابلة
                  للطباعة.
                </p>
                <Button to="/student/portfolio" variant="secondary">
                  افتح ملف الإنجاز
                </Button>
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
                    {notifications.data.slice(0, 4).map((notification) => (
                      <li key={notification.id}>
                        <strong>{notification.title}</strong>
                        <span>{notification.message}</span>
                        <small>
                          {new Intl.DateTimeFormat('ar-SA', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                            calendar: 'gregory',
                            timeZone: 'Asia/Riyadh',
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
    </StudentPage>
  )
}

/*
 * حُذفت شاشة «دوراتي» مع حذف الدورات: كانت ترشّح ما ليس معسكراً، فصارت فارغة
 * أبداً. «معسكراتي» (`/student/bootcamps`) هي قائمة ما اشتراه الطالب كلّه،
 * و`/student/courses` تُحيل إليها كي لا ينكسر رابط محفوظ.
 */

export function StudentProgressMap() {
  const { enrollments, assignments } = useStudentData()
  const courses = enrollments.data.map(courseView)
  // خريطة التقدّم تصف رحلة الدروس، والمعسكر المباشر لا دروس فيه تُقاس.
  const teachingCourses = courses.filter((course) => course.isRecorded)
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

type CertificateEligibility = {
  enrollmentId: string; courseId: string; courseTitle: string
  status: 'BLOCKED' | 'READY' | 'ISSUED' | 'REVOKED'
  reasons: { code: string; message: string }[]
  confirmedName: string | null
  /** شهادة معسكر لم تصدر: تُستلم بعد استبيان الختام. */
  feedbackRequired?: boolean
  feedbackSubmitted?: boolean
}

const needsFeedback = (row: CertificateEligibility) => Boolean(row.feedbackRequired && !row.feedbackSubmitted)

export function StudentCertificates() {
  const user = useBackendUser()
  const eligibility = useBackendResource<CertificateEligibility[]>({ path: '/certificates/eligibility', initial: [], isEmpty: noRows, errorMessage: 'تعذّر تحميل متطلبات الشهادات.' })
  const [refreshedEligibility, setRefreshedEligibility] = useState<CertificateEligibility[] | null>(null)
  const [claim, setClaim] = useState<CertificateEligibility | null>(null)
  const [studentName, setStudentName] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [claimBusy, setClaimBusy] = useState(false)
  const claimLock = useRef(false)
  const [claimError, setClaimError] = useState('')
  const [claimStep, setClaimStep] = useState<'feedback' | 'name'>('name')
  const [withFeedback, setWithFeedback] = useState(false)
  const [feedbackBusy, setFeedbackBusy] = useState(false)
  function openClaim(row: CertificateEligibility) {
    setClaim(row)
    setStudentName(row.confirmedName ?? user?.fullName ?? '')
    setConfirmed(false)
    setClaimError('')
    setWithFeedback(needsFeedback(row))
    setClaimStep(needsFeedback(row) ? 'feedback' : 'name')
  }
  function feedbackDone() {
    setClaim((current) => (current ? { ...current, feedbackSubmitted: true } : current))
    setRefreshedEligibility((rows) => rows?.map((row) => (row.enrollmentId === claim?.enrollmentId ? { ...row, feedbackSubmitted: true } : row)) ?? rows)
    setClaimStep('name')
  }
  async function issueClaim(event: React.FormEvent) {
    event.preventDefault()
    if (!claim || claimLock.current) return
    const parsedName = certificateStudentNameSchema.safeParse(studentName)
    if (!parsedName.success) { setClaimError('أدخل اسماً صحيحاً بالحروف العربية أو الإنجليزية من ٢ إلى ١٢٠ حرفاً.'); return }
    const normalized = parsedName.data
    if (!confirmed) { setClaimError('أكد الاسم الظاهر في معاينة الشهادة أولاً.'); return }
    claimLock.current = true
    setClaimBusy(true)
    setClaimError('')
    try {
      await backendPost('/certificates/claim', { enrollmentId: claim.enrollmentId, studentName: normalized, confirmed: true })
      setClaim(null)
      setRefreshedCertificates(null)
      setRefreshedEligibility(null)
      certificates.retry()
      eligibility.retry()
      const [rows, statuses] = await Promise.all([backendGet<StudentCertificate[]>('/certificates/mine'), backendGet<CertificateEligibility[]>('/certificates/eligibility')])
      setRefreshedCertificates(rows)
      setRefreshedEligibility(statuses)
    } catch (error) {
      const message = backendErrorMessage(error, 'تعذّر إصدار الشهادة. حاول مرة أخرى.')
      // حالة قديمة في المتصفح (استبيان لم يُحفظ): الخادم هو الحكم، فنعيد الطالب إليه.
      if (message.includes('استبيان')) { setWithFeedback(true); setClaimStep('feedback') }
      setClaimError(message)
      setRefreshedEligibility(null)
      eligibility.retry()
    }
    finally { claimLock.current = false; setClaimBusy(false) }
  }
  const certificates = useBackendResource({
    path: '/certificates/mine',
    initial: EMPTY_CERTIFICATES,
    isEmpty: noRows,
    errorMessage: 'تعذّر تحميل شهاداتك.',
  })
  const [copied, setCopied] = useState('')
  const [refreshedCertificates, setRefreshedCertificates] = useState<StudentCertificate[] | null>(null)
  const [linkedInCertificateId, setLinkedInCertificateId] = useState<string | null>(null)

  useEffect(() => {
    let disposed = false
    let fetching = false
    let refreshQueued = false
    const refreshVisible = () => {
      if (disposed || document.visibilityState !== 'visible') return
      if (fetching) { refreshQueued = true; return }
      fetching = true
      void Promise.all([backendGet<StudentCertificate[]>('/certificates/mine'), backendGet<CertificateEligibility[]>('/certificates/eligibility')]).then(([rows, statuses]) => { if (!disposed) { setRefreshedCertificates(rows); setRefreshedEligibility(statuses) } }).catch(() => {}).finally(() => {
        fetching = false
        if (refreshQueued) { refreshQueued = false; refreshVisible() }
      })
    }
    let stopSocket: (() => void) | undefined
    let socketToken: string | null = null
    const syncSocket = () => {
      const token = readBackendAccessToken()
      if (token === socketToken) return
      stopSocket?.()
      stopSocket = undefined
      socketToken = token
      if (!token) return
      const connection = createAuthenticatedSocket(token, process.env.NEXT_PUBLIC_WS_URL ?? new URL(API_URL, window.location.origin).origin)
      const stopCertificate = subscribeToCertificateReady(connection.socket, refreshVisible)
      stopSocket = () => { connection.stop(); stopCertificate() }
    }
    syncSocket()
    window.addEventListener(ETRA_AUTH_CHANGED, syncSocket)
    const timer = window.setInterval(refreshVisible, 30_000)
    document.addEventListener('visibilitychange', refreshVisible)
    window.addEventListener('focus', refreshVisible)
    return () => {
      disposed = true
      stopSocket?.()
      window.removeEventListener(ETRA_AUTH_CHANGED, syncSocket)
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshVisible)
      window.removeEventListener('focus', refreshVisible)
    }
  }, [])

  const visibleCertificates = refreshedCertificates ?? certificates.data
  const linkedInCertificate = visibleCertificates.find(
    (row) => row.id === linkedInCertificateId && row.status === 'ISSUED',
  )
  const certificateState = refreshedCertificates ? { status: refreshedCertificates.length ? 'success' as const : 'empty' as const, data: refreshedCertificates, error: null, errorStatus: null } : certificates

  return (
    <StudentPage title="الشهادات" eyebrow="شهاداتك المكتملة وقيد الإنجاز">
      <DashboardResourceState state={refreshedEligibility ? { error: null, errorStatus: null, status: refreshedEligibility.length ? 'success' : 'empty', data: refreshedEligibility } : eligibility} onRetry={() => { setRefreshedEligibility(null); eligibility.retry() }} emptyTitle="لا توجد معسكرات قيد الإنجاز">
        {() => <div className="student-certificate-grid">{(refreshedEligibility ?? eligibility.data).filter(row => row.status === 'READY' || row.status === 'BLOCKED').map(row => <Panel key={row.enrollmentId} className="student-certificate">
          <h2 className="student-certificate__title">{row.courseTitle}</h2>
          <Badge tone={row.status === 'READY' ? 'success' : 'warning'}>{row.status === 'READY' ? 'جاهزة للإصدار' : 'قيد الإنجاز'}</Badge>
          {row.reasons.length ? <ul>{row.reasons.map(reason => <li key={reason.code}>{reason.message}</li>)}</ul> : <p>{needsFeedback(row) ? 'اكتملت المتطلبات. أجب عن استبيان قصير لختام المعسكر ثم أكد اسمك لاستلام الشهادة.' : 'اكتملت المتطلبات. أكد اسمك لإصدار الشهادة.'}</p>}
          {row.status === 'READY' ? <Button variant="primary" onClick={() => openClaim(row)}>{needsFeedback(row) ? 'استلام الشهادة' : 'إصدار الشهادة'}</Button> : null}
        </Panel>)}</div>}
      </DashboardResourceState>
      <Modal open={claim !== null} title={claimStep === 'feedback' ? 'استبيان ختام المعسكر' : 'تأكيد الاسم على الشهادة'} onClose={() => { if (!claimLock.current && !feedbackBusy) setClaim(null) }}>
        {claim && claimStep === 'feedback' ? <BootcampFeedbackForm key={claim.enrollmentId} enrollmentId={claim.enrollmentId} courseTitle={claim.courseTitle} onSubmitted={feedbackDone} onBusyChange={setFeedbackBusy} /> : null}
        {claimStep === 'name' ? <form onSubmit={issueClaim} className="student-certificate-claim">
          {withFeedback ? <p className="student-certificate-claim__thanks" role="status">شكراً لمشاركتك رأيك! الخطوة ٢ من ٢: أكد اسمك لإصدار الشهادة.</p> : null}
          <p>{claim?.courseTitle}</p>
          <label htmlFor="certificate-student-name">الاسم كما سيظهر على الشهادة</label>
          <input id="certificate-student-name" value={studentName} autoComplete="name" maxLength={120} required disabled={claimBusy} onChange={event => { setStudentName(event.target.value); setConfirmed(false); setClaimError('') }} />
          <div className="student-certificate-claim__preview" aria-live="polite"><span>معاينة الاسم على الشهادة</span><strong>{studentName.normalize('NFC').trim().replace(/\s+/g, ' ') || 'اسم الطالب'}</strong></div>
          <label className="student-certificate-claim__confirmation"><input type="checkbox" checked={confirmed} disabled={claimBusy} onChange={event => setConfirmed(event.target.checked)} />أؤكد صحة الاسم وأفهم أنه سيُثبّت بعد إصدار الشهادة ولا يمكن تغييره.</label>
          <p>هذا الاسم للشهادة فقط، ولن يغيّر اسم حسابك.</p>
          {claimError ? <p role="alert">{claimError}</p> : null}
          <Button type="submit" variant="primary" disabled={claimBusy || !confirmed}>{claimBusy ? 'جارٍ إصدار الشهادة…' : 'تأكيد الاسم وإصدار الشهادة'}</Button>
        </form> : null}
      </Modal>
      <DashboardResourceState
        state={certificateState}
        emptyTitle="لا توجد شهادات صادرة بعد"
        emptyDescription="ستظهر الشهادة هنا بعد استيفاء متطلبات الإصدار."
        onRetry={certificates.retry}
      >
        {() => (
          <div className="student-certificate-grid">
            {visibleCertificates.map((certificate) => {
              const issued = certificate.status === 'ISSUED'
              // المستند صفحة HTML عامة برمز التحقق — تُطبع أو تُحفظ PDF من المتصفح،
              // ويصلح الرابط نفسه للمشاركة لأن التحقق لا يتطلب تسجيل دخول.
              const documentUrl = `${API_URL}/certificates/document/${certificate.verificationCode}`
              // الملف نفسه يُولَّد عند الطلب — هو ما يُرفق بسيرة ذاتية أو يُرفع على LinkedIn.
              const pdfUrl = `${documentUrl}/pdf`
              return (
                <Panel key={certificate.id} className="student-certificate">
                  {issued ? <iframe className="student-certificate__document" src={`${documentUrl}?embed=1`} title={`شهادة ${certificate.course?.title ?? certificate.certificateNumber}`} loading="lazy" /> : <div className="student-certificate__revoked">سُحبت هذه الشهادة</div>}
                  <h2 className="student-certificate__title">{certificate.course?.title ?? 'شهادة إتمام معسكر'}</h2>
                  <p className="student-certificate__number">رقم الشهادة: <bdi>{certificate.certificateNumber}</bdi></p>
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
                    {issued && certificate.verificationCode ? (
                      <Button variant="primary" size="sm" onClick={() => setLinkedInCertificateId(certificate.id)}>
                        أضف إلى LinkedIn
                      </Button>
                    ) : null}
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={!issued}
                      onClick={() => {
                        void copyToClipboard(`${window.location.origin}/verify/${certificate.verificationCode}`, setCopied)
                      }}
                    >
                      {copied === `${window.location.origin}/verify/${certificate.verificationCode}`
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
      {/* رأي الخرّيج المعدّ للنشر: لا يظهر إلا لمن أجاب عن استبيان معسكر. */}
      <BootcampMyReviews />
      {linkedInCertificate ? (
        <CertificateLinkedIn
          title={linkedInCertificate.course?.title ?? 'شهادة إتمام معسكر'}
          number={linkedInCertificate.certificateNumber}
          verificationCode={linkedInCertificate.verificationCode}
          issuedAt={linkedInCertificate.issuedAt}
          onClose={() => setLinkedInCertificateId(null)}
        />
      ) : null}
    </StudentPage>
  )
}

/**
 * الأوسمة قيد الإعداد.
 *
 * الميزة مكتملة في الخادم لكنها لم تُعلن بعد، ولا كتالوج أوسمة معتمداً
 * يستحقّ العرض. فبدل لوحٍ فارغ يقول «لا توجد أوسمة بعد» — وهو ما يُقرأ
 * عطلاً — تُعرض بطاقة «قريباً» صريحة. رفع العلم إلى `false` يعيد كل ما
 * تحته كما هو، بلا إعادة كتابة.
 */
const BADGES_COMING_SOON = true

export function StudentAchievements() {
  const { user, enrollments, assignments } = useStudentData()
  const courseCards = enrollments.data.map(courseView)
  /*
   * المعسكرات المسجّلة وحدها في المتوسط. كان طالبٌ في معسكر مسجّل بـ٤٥٪
   * وآخر مباشر بلا نسبة يرى «٢٣٪» — نصف إنجازه الحقيقي، لأن المباشر دخل
   * القسمة بصفر لا يعني تعثّراً.
   */
  const teachingCourses = courseCards.filter(
    (course) => course.isRecorded && !course.removed,
  )
  const [selected, setSelected] = useState<ApiUserBadge | null>(null)

  // أوسمة المستخدم وكتالوج ما يمكن نيله. الكتالوج يفشل صامتاً
  // (`errorMessage: ''`): غيابه يعني ألّا تظهر الأوسمة المقفلة، وهو نقص
  // في التحفيز لا عطب يستحق إنذاراً أحمر فوق إنجازات المستخدم.
  const myBadges = useBackendResource<ApiUserBadge[]>({
    // `path: null` وقت الإعلان المؤجّل: لا نداء لواجهةٍ لن يُعرض ردّها.
    path: BADGES_COMING_SOON ? null : '/badges/mine',
    initial: NO_BADGES,
    isEmpty: (items) => items.length === 0,
    errorMessage: 'تعذّر تحميل أوسمتك.',
  })
  const catalogue = useBackendResource<ApiBadge[]>({
    path: BADGES_COMING_SOON ? null : '/badges',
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
                    viewable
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
                    <p>المعسكرات المكتملة</p>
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
                {BADGES_COMING_SOON ? (
                  <Panel title="الشارات">
                    <div className="student-badges-soon" role="status">
                      <span className="student-badges-soon__flag">قريباً</span>
                      <h3>نظام الأوسمة على وشك الإطلاق</h3>
                      <p>
                        نعمل على أوسمة تُوثّق ما تنجزه في إترا خطوة بخطوة — من
                        إتمام معسكر إلى نيل شهادة. تابع تعلّمك الآن، وسيُحتسب لك
                        ما أنجزته فور إطلاق الميزة.
                      </p>
                    </div>
                  </Panel>
                ) : (
                  <>
                    <Panel title="الشارات">
                      <DashboardResourceState
                        state={myBadges}
                        emptyTitle="لا توجد أوسمة بعد"
                        emptyDescription="أكمل معسكراً أو نل شهادة، وستظهر أوسمتك هنا تلقائياً."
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
                  </>
                )}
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
  const role = useBackendUser()?.role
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

  async function markOneRead(id: string, refresh = true) {
    setActionError(null)
    try {
      await backendPatch(`/notifications/${id}/read`, {})
      if (refresh) notifications.retry()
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
      <p><Link to="/install-app">إشعارات الجوال: التفعيل والتجربة</Link></p>
      <DashboardResourceState
        state={notifications}
        emptyTitle="لا توجد إشعارات حالياً"
        onRetry={notifications.retry}
      >
        {() => (
          <Panel title="الأحدث">
            <div className="student-card-list">
              {notifications.data.map((notification) => {
                const data = notification.data
                const slug = data?.kind === 'bootcamp_waitlist' && typeof data.slug === 'string' ? data.slug : null
                let destination = slug ? `/bootcamps/${encodeURIComponent(slug)}` : null
                let actionLabel = slug ? 'افتح صفحة المعسكر' : null
                if (data?.kind === 'ambassador-chat') {
                  if (role === 'ADMIN') {
                    const thread = typeof data.threadId === 'string' ? `&thread=${encodeURIComponent(data.threadId)}` : ''
                    destination = data.scope === 'reports' ? '/admin/ambassadors?tab=community' : `/admin/ambassadors?tab=inbox${thread}`
                  } else if (data.scope === 'group' || data.scope === 'direct') {
                    const section = data.scope === 'group' ? 'community' : 'contact'
                    destination = role === 'AMBASSADOR'
                      ? `/ambassador/${section}`
                      : `/${role === 'MENTOR' ? 'mentor' : 'student'}/ambassador?section=${section}`
                  }
                  actionLabel = data.scope === 'reports' ? 'افتح الإشراف' : 'افتح المحادثة'
                }
                // رابط داخلي محفوظ مع الإشعار (إعلان، إشعار من الإدارة، دفعة) — `//host` لا يمرّ.
                if (!destination && typeof data?.link === 'string' && /^\/(?!\/)/.test(data.link)) {
                  destination = data.link
                  actionLabel = 'افتح'
                }
                const content = (
                  <>
                    <span><Bell size={18} strokeWidth={1.8} aria-hidden /></span>
                    <div>
                      <strong>{notification.title}</strong>
                      <p>{notification.message}</p>
                      <small>
                        {notificationTypeLabel(notification.type)} ·{' '}
                        {new Intl.DateTimeFormat('ar-SA', {
                          dateStyle: 'medium', timeStyle: 'short',
                        }).format(new Date(notification.createdAt))}
                      </small>
                      {destination ? <p><b>{actionLabel} ←</b></p> : null}
                    </div>
                    <i />
                  </>
                )
                return destination ? (
                  <Link
                    key={notification.id}
                    className="student-notification student-notification--link"
                    to={destination}
                    onClick={() => void markOneRead(notification.id, false)}
                  >
                    {content}
                  </Link>
                ) : (
                  <button
                  className="student-notification"
                  key={notification.id}
                  type="button"
                  onClick={() => markOneRead(notification.id)}
                  title="تعليم كمقروء"
                  >
                    {content}
                  </button>
                )
              })}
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
            {/*
              صفة الطالب في صفحة الحساب — الموضع الذي يُسأل فيه «ما حالتي؟».

              اللوح للموثَّق والدعوة لغيره: كلاهما يُخفي نفسه في الحالة
              الأخرى، فلا شرط هنا. وموضعه بعد المعلومات الشخصية لا قبلها:
              غرض الصفحة تعديل البيانات، والصفة إخبارٌ لا إجراء.
            */}
            <Panel title="التوثيق الطلابي">
              <StudentVerificationSummary />
            </Panel>
            {/* ربط Discord: مجتمعات المعسكرات وقنوات البث. يخفي نفسه (ولوحه) حين لا يكون التكامل متاحاً. */}
            <DiscordAccountPanel />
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
