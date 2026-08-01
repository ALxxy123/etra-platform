import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Avatar } from '../components/Avatar/Avatar'
import {
  backendErrorMessage,
  backendGet,
  backendPatch,
  backendPost,
  firstName,
  useBackendData,
  useBackendUser,
} from '../lib/backendClient'
import { updateBackendUser } from '../lib/cartStorage'
import { formatArNumber, formatArPercent } from '../lib/formatAr'
import './student-dashboard.css'

type Tone = 'brand' | 'success' | 'warning' | 'error' | 'info' | 'gray'

type StudentEnrollment = {
  id: string
  progressPercent: number
  status: string
  course: {
    title: string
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
  status: string
  course?: { title?: string | null } | null
}

type StudentCourseView = {
  title: string
  domain: string
  mentor: string
  progress: number
  state: string
  duration: string
}

const EMPTY_ENROLLMENTS: StudentEnrollment[] = []
const EMPTY_ASSIGNMENTS: StudentAssignment[] = []
const EMPTY_NOTIFICATIONS: StudentNotification[] = []
const EMPTY_CERTIFICATES: StudentCertificate[] = []

function useStudentData() {
  return {
    user: useBackendUser(),
    enrollments: useBackendData('/enrollments/my-courses', EMPTY_ENROLLMENTS),
    assignments: useBackendData('/assignments/mine', EMPTY_ASSIGNMENTS),
    notifications: useBackendData('/notifications', EMPTY_NOTIFICATIONS),
  }
}

function todayLabel() {
  return new Intl.DateTimeFormat('ar-SA', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date())
}

function courseView(enrollment: StudentEnrollment): StudentCourseView {
  const progress = enrollment.progressPercent ?? 0
  return {
    title: enrollment.course.title,
    domain: enrollment.course.category?.name ?? levelLabel(enrollment.course.level),
    mentor: 'منصة إترا',
    progress,
    state: progress >= 100 ? 'مكتملة' : progress > 0 ? 'قيد التعلم' : 'غير مبدوءة',
    duration: `${formatArNumber(Math.max(1, Math.round((enrollment.course.durationMinutes ?? 60) / 60)))} ساعة`,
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
  return {
    id: assignment.id,
    title: assignment.assignment?.title ?? 'مهمة بدون عنوان',
    course: 'منصة إترا',
    due: assignment.submittedAt ? new Intl.DateTimeFormat('ar-SA', { dateStyle: 'medium' }).format(new Date(assignment.submittedAt)) : 'لم يحدد',
    status: graded ? 'مُقيَّم' : submitted ? 'مُقدَّم' : 'معلق',
    tone: graded ? 'success' as Tone : submitted ? 'info' as Tone : 'warning' as Tone,
    grade: assignment.score === null || assignment.score === undefined ? 'بانتظار التقييم' : formatArNumber(assignment.score),
  }
}

function EmptyLine({ text }: { text: string }) {
  return <p className="student-empty-line">{text}</p>
}

function StudentPage({ title, eyebrow, children, action }: { title: string; eyebrow?: string; children: React.ReactNode; action?: React.ReactNode }) {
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

function Panel({ title, children, className = '' }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <article className={`student-panel ${className}`.trim()}>
      {title ? <h2 className="student-panel__title">{title}</h2> : null}
      {children}
    </article>
  )
}

function Progress({ value }: { value: number }) {
  return (
    <div className="student-progress" aria-label={`نسبة التقدم ${value}%`}>
      <span style={{ width: `${value}%` }} />
    </div>
  )
}

function CourseTile({ course }: { course: StudentCourseView }) {
  return (
    <article className="student-course-tile">
      <div className="student-course-tile__thumb">
        <span>{course.domain}</span>
      </div>
      <div className="student-course-tile__body">
        <Badge tone={course.progress === 100 ? 'success' : course.progress === 0 ? 'gray' : 'brand'}>{course.state}</Badge>
        <h3>{course.title}</h3>
        <p>{course.mentor} · {course.duration}</p>
        <div className="student-course-tile__progress-row">
          <Progress value={course.progress} />
          <strong>{course.progress}٪</strong>
        </div>
        <Button to="/student/learn/video" variant="primary" size="sm">
          متابعة التعلم
        </Button>
      </div>
    </article>
  )
}

export function StudentHome() {
  const { user, enrollments, assignments, notifications } = useStudentData()
  const courseCards = enrollments.map(courseView)
  const currentCourse = courseCards.find((course) => course.progress < 100) ?? courseCards[0]
  const completedCount = courseCards.filter((course) => course.progress >= 100).length
  const pendingAssignments = assignments.filter((assignment) => assignment.status !== 'GRADED')
  const stats = [
    {
      icon: '📚',
      label: 'الدورات المكتملة',
      value: `${formatArNumber(completedCount)} من ${formatArNumber(courseCards.length)}`,
      hint: courseCards.length ? 'من بيانات تسجيلك الحالية' : 'لا توجد دورات مسجلة',
    },
    {
      icon: '📝',
      label: 'الواجبات المعلقة',
      value: formatArNumber(pendingAssignments.length),
      hint: pendingAssignments.length ? 'بانتظار الإجراء أو التقييم' : 'لا توجد واجبات معلقة',
    },
    {
      icon: '🎥',
      label: 'الجلسة القادمة',
      value: 'لا توجد',
      hint: 'تظهر هنا عند جدولة جلسة من الباكند',
    },
    {
      icon: '⭐',
      label: 'متوسط التقدم',
      value: formatArPercent(courseCards.length ? courseCards.reduce((sum, course) => sum + course.progress, 0) / courseCards.length : 0),
      hint: 'محسوب من تسجيلاتك',
    },
  ]

  return (
    <StudentPage
      title={`مرحباً، ${firstName(user?.fullName)}`}
      eyebrow={todayLabel()}
      action={
        <div className="student-header-badges">
          <Badge tone="brand">متعلم</Badge>
          <Badge tone="warning">٧ أيام متتالية 🔥</Badge>
          <Badge tone="info">المستوى: متوسط</Badge>
        </div>
      }
    >
      <div className="student-stats-grid">
        {stats.map((s) => (
          <Panel key={s.label} className="student-stat">
            <span className="student-stat__icon">{s.icon}</span>
            <p>{s.label}</p>
            <strong>{s.value}</strong>
            <small>{s.hint}</small>
          </Panel>
        ))}
      </div>

      <div className="student-layout student-layout--main">
        <Panel title="استمر من حيث توقفت">
          {currentCourse ? (
            <div className="student-current-course">
              <div className="student-current-course__visual">{currentCourse.domain}</div>
              <div>
                <Badge tone="brand">{currentCourse.domain}</Badge>
                <h3>{currentCourse.title}</h3>
                <p>آخر تقدم محفوظ من الباكند</p>
                <Progress value={currentCourse.progress} />
                <div className="student-actions-row">
                  <Button to="/student/learn/video" variant="primary">متابعة التعلم</Button>
                  <Button to="/student/progress-map" variant="secondary">عرض الخريطة</Button>
                </div>
              </div>
            </div>
          ) : (
            <EmptyLine text="لا توجد دورات مسجلة لهذا الحساب بعد." />
          )}
        </Panel>

        <Panel title="جلساتك القادمة">
          <EmptyLine text="لا توجد جلسات مجدولة حالياً." />
          <Link to="/student/sessions-calendar" className="student-text-link">عرض الجدول الكامل</Link>
        </Panel>
      </div>

      <div className="student-layout">
        <Panel title="آخر نشاط">
          {notifications.length ? (
            <ol className="student-timeline">
              {notifications.slice(0, 4).map((notification) => (
                <li key={notification.id}>{notification.title} — {notification.message}</li>
              ))}
            </ol>
          ) : (
            <EmptyLine text="لا يوجد نشاط حديث لهذا الحساب." />
          )}
        </Panel>
        <Panel title="إجراءات سريعة">
          <div className="student-quick-actions">
            <Button to="/student/assignments" variant="secondary">رفع واجب</Button>
            <Button to="/student/sessions-calendar" variant="secondary">احجز جلسة</Button>
            <Button to="/student/community" variant="ghost">المجتمع</Button>
          </div>
        </Panel>
      </div>
    </StudentPage>
  )
}

const COURSE_TABS = ['الكل', 'قيد التعلم', 'مكتملة', 'غير مبدوءة'] as const
type CourseTab = (typeof COURSE_TABS)[number]

function matchesTab(course: StudentCourseView, tab: CourseTab): boolean {
  if (tab === 'مكتملة') return course.progress >= 100
  if (tab === 'قيد التعلم') return course.progress > 0 && course.progress < 100
  if (tab === 'غير مبدوءة') return course.progress === 0
  return true
}

export function StudentCourses() {
  const { enrollments } = useStudentData()
  const [tab, setTab] = useState<CourseTab>('الكل')
  const courses = useMemo(() => enrollments.map(courseView), [enrollments])
  const visible = useMemo(() => courses.filter((course) => matchesTab(course, tab)), [courses, tab])

  return (
    <StudentPage title="دوراتي" eyebrow="تابع تقدمك في المسارات المسجلة">
      <div className="student-tabs">
        {COURSE_TABS.map((t) => (
          <button className={t === tab ? 'is-active' : ''} key={t} type="button" onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>
      <div className="student-courses-grid">
        {visible.length ? (
          visible.map((course) => <CourseTile key={course.title} course={course} />)
        ) : (
          <EmptyLine text={courses.length ? 'لا توجد دورات ضمن هذا التصنيف.' : 'لا توجد دورات مسجلة بعد.'} />
        )}
      </div>
    </StudentPage>
  )
}

export function StudentVideoLesson() {
  const { enrollments } = useStudentData()
  const currentCourse = enrollments.map(courseView).find((course) => course.progress < 100) ?? enrollments.map(courseView)[0]
  const modules = ['محتوى الدورة']
  return (
    <StudentPage title="درس الفيديو" eyebrow={currentCourse?.title ?? 'لا توجد دورة محددة'}>
      <div className="student-player-layout">
        <aside className="student-lesson-sidebar">
          <h2>محتوى الدورة</h2>
          {modules.map((m, index) => (
            <details key={m} open={index < 2}>
              <summary>{m}<span>{formatArNumber(0)} دروس</span></summary>
              <button type="button" className={index === 0 ? 'is-current' : ''}>▶ يظهر الدرس هنا بعد إضافة المحتوى</button>
              <button type="button" disabled>🔒 اختبار الوحدة</button>
            </details>
          ))}
        </aside>
        <Panel className="student-player-panel">
          <div className="student-video-box">
            <button type="button">▶</button>
            <span>مشغل الفيديو · ١٦:٩</span>
          </div>
          <div className="student-video-controls">
            <span>٠:٢٤</span>
            <Progress value={38} />
            <span>١٢:٤٠</span>
            <Badge tone="gray">1.25x</Badge>
            <Badge tone="gray">1080p</Badge>
          </div>
          <div className="student-tabs">
            {['الملاحظات', 'الموارد', 'المناقشة'].map((t, i) => <button type="button" className={i === 0 ? 'is-active' : ''} key={t}>{t}</button>)}
          </div>
          <textarea className="student-textarea" placeholder="اكتب ملاحظاتك وسيتم حفظها تلقائياً..." rows={5} />
          <div className="student-actions-row">
            <Button variant="ghost">الدرس السابق</Button>
            <Button to="/student/learn/code" variant="primary">الدرس التالي</Button>
          </div>
        </Panel>
      </div>
    </StudentPage>
  )
}

export function StudentCodePlayground() {
  return (
    <StudentPage title="محرر الأكواد" eyebrow="طبّق أثناء التعلم">
      <div className="student-code-layout">
        <Panel title="الفيديو المصغّر">
          <div className="student-mini-video">▶ شرح التحدي</div>
        </Panel>
        <Panel title="محرر Python">
          <pre className="student-code-editor">{`items = []\nfor item in items:\n    print(item)`}</pre>
          <div className="student-actions-row">
            <Button variant="gradient">تشغيل الكود</Button>
            <Button variant="secondary">ملء الشاشة</Button>
          </div>
          <pre className="student-console">Console: لا توجد مخرجات حتى الآن</pre>
        </Panel>
      </div>
    </StudentPage>
  )
}

export function StudentQuiz() {
  return (
    <StudentPage title="اختبار الوحدة الثانية" eyebrow="السؤال ٣ من ١٠">
      <Panel>
        <div className="student-quiz-head">
          <Badge tone="warning">الوقت المتبقي ٧:٣٢</Badge>
          <Progress value={30} />
        </div>
        <h2 className="student-question">ما الفرق بين let و const في JavaScript؟</h2>
        <div className="student-options">
          {['let قابل لإعادة التعيين و const ثابت', 'كلاهما ثابت دائماً', 'لا يوجد فرق بينهما', 'const يستخدم للدوال فقط'].map((o, i) => (
            <button key={o} type="button" className={i === 0 ? 'is-selected' : ''}>{o}</button>
          ))}
        </div>
        <div className="student-actions-row">
          <Button variant="ghost">السابق</Button>
          <Button variant="primary">التالي</Button>
          <Button variant="secondary">إنهاء الاختبار</Button>
        </div>
      </Panel>
    </StudentPage>
  )
}

export function StudentLiveSessions() {
  return (
    <StudentPage title="الجلسات المباشرة" eyebrow="تقويم أسبوعي وجلسات Discord" action={<Button to="/student/sessions-calendar" variant="primary">احجز جلسة جديدة</Button>}>
      <Panel title="جلساتي القادمة">
        <div className="student-week-calendar">
          {['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'].map((d) => (
            <div key={d}>
              <strong>{d}</strong>
              <span>لا يوجد</span>
            </div>
          ))}
        </div>
      </Panel>
      <div className="student-layout">
        <Panel title="Discord">
          <div className="student-discord-card">
            <strong>جلسة مراجعة المشروع</strong>
            <p>سيتم فتح رابط Discord قبل الموعد بـ ١٥ دقيقة.</p>
            <Button variant="discord">انضم للجلسة</Button>
          </div>
        </Panel>
        <Panel title="التسجيلات السابقة">
          <EmptyLine text="لا توجد تسجيلات مرتبطة بحسابك حالياً." />
        </Panel>
      </div>
    </StudentPage>
  )
}

export function StudentProgressMap() {
  const { enrollments, assignments } = useStudentData()
  const courses = enrollments.map(courseView)
  const avgProgress = courses.length ? courses.reduce((sum, course) => sum + course.progress, 0) / courses.length : 0
  const nodes = ['بداية', 'تعلم', 'تطبيق', 'مراجعة', 'إتمام', 'شهادة']
  return (
    <StudentPage title="خريطة التقدم" eyebrow="رحلتك من البداية حتى الشهادة">
      <Panel>
        <div className="student-roadmap">
          {nodes.map((n, i) => (
            <div key={`${n}-${i}`} className={i < 3 ? 'is-done' : i === 3 ? 'is-current' : 'is-locked'}>
              <span>{avgProgress >= (i + 1) * 16 ? '✓' : avgProgress > i * 16 ? '•' : '🔒'}</span>
              <strong>{n}</strong>
              <small>{avgProgress >= (i + 1) * 16 ? 'مكتمل' : avgProgress > i * 16 ? 'الحالي' : 'قيد الانتظار'}</small>
            </div>
          ))}
        </div>
      </Panel>
      <Panel title="ملخص التقدم">
        <div className="student-summary-row">
          <Badge tone="success">{formatArNumber(courses.filter((course) => course.progress >= 100).length)} مكتمل</Badge>
          <Badge tone="brand">{formatArPercent(avgProgress)} متوسط التقدم</Badge>
          <Badge tone="warning">{formatArNumber(assignments.filter((assignment) => assignment.status !== 'GRADED').length)} مهام متبقية</Badge>
        </div>
      </Panel>
    </StudentPage>
  )
}

export function StudentAssignments() {
  const { assignments } = useStudentData()
  const rows = assignments.map(assignmentView)

  return (
    <StudentPage title="الواجبات" eyebrow="مرتبة حسب أقرب موعد تسليم">
      <div className="student-tabs">
        {['الكل', 'معلق', 'مُقدَّم', 'مُقيَّم', 'مُعاد'].map((t, i) => <button type="button" className={i === 0 ? 'is-active' : ''} key={t}>{t}</button>)}
      </div>
      <div className="student-card-list">
        {rows.length ? rows.map((a) => (
          <Panel key={a.id} className="student-assignment-card">
            <div>
              <Badge tone={a.tone}>{a.status}</Badge>
              <h3>{a.title}</h3>
              <p>{a.course} · الموعد: {a.due} · الدرجة: {a.grade}</p>
            </div>
            <Button to={`/student/assignments/${a.id}`} variant="secondary">عرض التفاصيل</Button>
          </Panel>
        )) : <EmptyLine text="لا توجد واجبات مرتبطة بحسابك حالياً." />}
      </div>
    </StudentPage>
  )
}

export function StudentAssignmentDetail() {
  const params = useParams<{ id: string }>()
  const [reloadKey, setReloadKey] = useState(0)
  const submissions = useBackendData('/assignments/mine', EMPTY_ASSIGNMENTS, true, reloadKey)
  const submission = submissions.find((s) => s.id === params.id)
  const [content, setContent] = useState('')
  const [save, setSave] = useState<SaveState>({ kind: 'idle' })

  useEffect(() => {
    setContent(submission?.content ?? '')
  }, [submission?.id, submission?.content])

  const graded = submission?.status === 'GRADED'

  async function submit() {
    if (!submission?.assignmentId) {
      setSave({ kind: 'error', message: 'تعذّر تحديد المهمة المرتبطة بهذا التسليم.' })
      return
    }
    setSave({ kind: 'saving' })
    try {
      await backendPost(`/assignments/${submission.assignmentId}/submit`, { content: content.trim() })
      setReloadKey((k) => k + 1)
      setSave({ kind: 'ok', message: 'تم إرسال التسليم بنجاح.' })
    } catch {
      setSave({ kind: 'error', message: 'تعذّر الإرسال. تأكد من تسجيل الدخول وأن الواجب متاح.' })
    }
  }

  return (
    <StudentPage
      title="تفاصيل الواجب"
      eyebrow={submission?.assignment?.title ?? 'اختر مهمة من قائمة الواجبات'}
      action={submission ? <Badge tone={graded ? 'success' : 'info'}>{graded ? 'مُقيَّم' : 'قيد المتابعة'}</Badge> : <Badge tone="gray">غير محدد</Badge>}
    >
      {submission ? (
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
              <p className={save.kind === 'error' ? 'student-empty-line' : 'student-text-link'} role="status">{save.message}</p>
            ) : null}
            <Button variant="primary" onClick={submit} disabled={save.kind === 'saving' || graded}>
              {graded ? 'تم التقييم' : save.kind === 'saving' ? 'جارٍ الإرسال...' : 'تقديم الواجب'}
            </Button>
          </Panel>
          <Panel title="التقييم">
            <div className="student-feedback">
              <strong>الدرجة</strong>
              <p>{submission.score === null || submission.score === undefined ? 'بانتظار التقييم' : formatArNumber(submission.score)}</p>
              <strong>ملاحظات المرشد</strong>
              <p>{submission.feedback ?? 'سيظهر التقييم هنا بعد المراجعة.'}</p>
            </div>
          </Panel>
        </div>
      ) : (
        <Panel>
          <EmptyLine text="لم يُعثر على هذا التسليم. ارجع لقائمة الواجبات واختر مهمة." />
          <Link to="/student/assignments" className="student-text-link">العودة للواجبات</Link>
        </Panel>
      )}
    </StudentPage>
  )
}

export function StudentSessionsCalendar() {
  return (
    <StudentPage title="جدولة الجلسات" eyebrow="اختر وقتاً مناسباً مع مرشدك">
      <div className="student-calendar-grid">
        {Array.from({ length: 28 }, (_, i) => (
          <button key={i} type="button">
            <strong>{i + 1}</strong>
            <span>—</span>
          </button>
        ))}
      </div>
      <Panel title="تأكيد الحجز">
        <div className="student-booking-flow">
          <span>١. اختر الموعد</span>
          <span>٢. اكتب أهداف الجلسة</span>
          <span>٣. استلم رابط Discord</span>
        </div>
      </Panel>
    </StudentPage>
  )
}

export function StudentSessionDetail() {
  return (
    <StudentPage title="تفاصيل الجلسة" eyebrow="لا توجد جلسة محددة">
      <div className="student-layout">
        <Panel title="أهداف الجلسة">
          <ul className="student-checklist">
            <li>تظهر أهداف الجلسة بعد إنشائها من الباكند.</li>
          </ul>
        </Panel>
        <Panel title="ملاحظات مشتركة">
          <textarea className="student-textarea" rows={6} defaultValue="" />
        </Panel>
      </div>
      <Panel title="المهام بعد الجلسة">
        <div className="student-card-list">
          <EmptyLine text="لا توجد مهام بعد الجلسة حالياً." />
        </div>
      </Panel>
    </StudentPage>
  )
}

export function StudentCertificates() {
  const certificates = useBackendData('/certificates/mine', EMPTY_CERTIFICATES)

  return (
    <StudentPage title="الشهادات" eyebrow="شهاداتك المكتملة وقيد الإنجاز">
      <div className="student-certificate-grid">
        {certificates.length ? certificates.map((certificate) => (
          <Panel key={certificate.id} className="student-certificate">
            <div className="student-certificate__frame">
              <span>ETRA</span>
              <strong>شهادة إتمام</strong>
              <small>{certificate.course?.title ?? certificate.certificateNumber}</small>
              <em>QR</em>
            </div>
            <div className="student-actions-row">
              <Button variant="secondary" size="sm">تحميل PDF</Button>
              <Button variant="ghost" size="sm">مشاركة</Button>
            </div>
            <Badge tone={certificate.status === 'ISSUED' ? 'success' : 'gray'}>{certificate.status === 'ISSUED' ? 'مكتملة' : 'غير نشطة'}</Badge>
          </Panel>
        )) : <EmptyLine text="لا توجد شهادات صادرة لهذا الحساب بعد." />}
      </div>
    </StudentPage>
  )
}

export function StudentAchievements() {
  const { user, enrollments, assignments } = useStudentData()
  const courseCards = enrollments.map(courseView)
  const avgProgress = courseCards.length ? courseCards.reduce((sum, course) => sum + course.progress, 0) / courseCards.length : 0

  return (
    <StudentPage title="إنجازاتي" eyebrow="مستواك وشاراتك داخل إترا">
      <Panel className="student-achievement-hero">
        <Avatar name={user?.fullName ?? 'المستخدم'} size="xl" />
        <div>
          <h2>{user?.fullName ?? 'المستخدم'}</h2>
          <Badge tone="brand">متعلم</Badge>
          <Progress value={avgProgress} />
          <p>تظهر النقاط والمستويات بعد تسجيل نشاط حقيقي.</p>
        </div>
      </Panel>
      <div className="student-stats-grid">
        <Panel className="student-stat"><strong>{formatArNumber(courseCards.filter((course) => course.progress >= 100).length)}</strong><p>الدورات المكتملة</p></Panel>
        <Panel className="student-stat"><strong>{formatArNumber(assignments.length)}</strong><p>الواجبات المسجلة</p></Panel>
        <Panel className="student-stat"><strong>{formatArPercent(avgProgress)}</strong><p>متوسط التقدم</p></Panel>
        <Panel className="student-stat"><strong>{formatArNumber(0)}</strong><p>اختبارات ناجحة</p></Panel>
      </div>
      <Panel title="الشارات">
        <div className="student-badges-grid">
          <span>لا توجد شارات صادرة لهذا الحساب بعد.</span>
        </div>
      </Panel>
      <Panel title="لوحة المتصدرين">
        <div className="student-leaderboard">
          <EmptyLine text="لا توجد بيانات ترتيب منشورة بعد." />
        </div>
      </Panel>
    </StudentPage>
  )
}

export function StudentCommunity() {
  return (
    <StudentPage title="المجتمع" eyebrow="نقاشات المتعلمين والمرشدين" action={<Button variant="primary">إنشاء موضوع جديد</Button>}>
      <div className="student-community-layout">
        <Panel title="الفئات">
          {['الكل', 'الأمن السيبراني', 'تطوير الويب', 'تحليل البيانات', 'تصميم UI/UX'].map((c) => <button className="student-category" type="button" key={c}>{c}</button>)}
        </Panel>
        <div className="student-card-list">
          <Panel>
            <EmptyLine text="لا توجد منشورات مجتمع منشورة بعد." />
          </Panel>
        </div>
      </div>
    </StudentPage>
  )
}

export function StudentChat() {
  return (
    <StudentPage title="المحادثات" eyebrow="تواصل مباشر مع المرشدين والدعم">
      <div className="student-chat-layout">
        <Panel>
          <input className="student-search-input" placeholder="ابحث في المحادثات..." />
          <EmptyLine text="لا توجد محادثات محفوظة لهذا الحساب." />
        </Panel>
        <Panel className="student-thread">
          <div className="student-thread__head"><Avatar name="إترا" size="sm" /><strong>المحادثة</strong><Badge tone="gray">فارغة</Badge></div>
          <EmptyLine text="اختر محادثة عند توفر رسائل حقيقية." />
          <div className="student-thread__input"><input placeholder="اكتب رسالة..." /><Button variant="primary">إرسال</Button></div>
        </Panel>
      </div>
    </StudentPage>
  )
}

export function StudentNotifications() {
  const [reloadKey, setReloadKey] = useState(0)
  const [busy, setBusy] = useState(false)
  const notifications = useBackendData('/notifications', EMPTY_NOTIFICATIONS, true, reloadKey)
  const reload = () => setReloadKey((k) => k + 1)

  async function markAllRead() {
    setBusy(true)
    try {
      await backendPatch('/notifications/read-all', {})
      reload()
    } catch {
      // تجاهل بصمت — تبقى الإشعارات ظاهرة
    } finally {
      setBusy(false)
    }
  }

  async function markOneRead(id: string) {
    try {
      await backendPatch(`/notifications/${id}/read`, {})
      reload()
    } catch {
      // تجاهل بصمت
    }
  }

  return (
    <StudentPage
      title="الإشعارات"
      eyebrow="كل تحديثاتك في مكان واحد"
      action={
        <Button variant="ghost" onClick={markAllRead} disabled={busy || notifications.length === 0}>
          {busy ? 'جارٍ التعليم...' : 'تعليم الكل كمقروء'}
        </Button>
      }
    >
      <Panel title="الأحدث">
        <div className="student-card-list">
          {notifications.length ? notifications.map((n) => (
            <button className="student-notification" key={n.id} type="button" onClick={() => markOneRead(n.id)} title="تعليم كمقروء">
              <span>🔔</span>
              <div><strong>{n.title}</strong><small>{n.type} · {new Intl.DateTimeFormat('ar-SA', { dateStyle: 'medium' }).format(new Date(n.createdAt))}</small></div>
              <i />
            </button>
          )) : <EmptyLine text="لا توجد إشعارات حالياً." />}
        </div>
      </Panel>
    </StudentPage>
  )
}

type ProfileData = {
  id: string
  email: string
  fullName: string
  phone?: string | null
  bio?: string | null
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
  const profile = useBackendData<ProfileData>('/users/me', fallback)

  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [bio, setBio] = useState('')
  const [save, setSave] = useState<SaveState>({ kind: 'idle' })

  // ازرع الحقول من بيانات الباكند عند وصولها.
  useEffect(() => {
    setFullName(profile.fullName ?? '')
    setPhone(profile.phone ?? '')
    setBio(profile.bio ?? '')
  }, [profile.id, profile.fullName, profile.phone, profile.bio])

  async function handleSave() {
    setSave({ kind: 'saving' })
    try {
      const updated = await backendPatch<ProfileData>('/users/me', {
        fullName: fullName.trim(),
        phone: phone.trim(),
        bio: bio.trim(),
      })
      updateBackendUser({ fullName: updated.fullName })
      setSave({ kind: 'ok', message: 'تم حفظ التغييرات بنجاح.' })
    } catch {
      setSave({ kind: 'error', message: 'تعذّر الحفظ. تأكد من صحة رقم الجوال (صيغة سعودية) وأنك مسجّل الدخول.' })
    }
  }

  return (
    <StudentPage title="الملف الشخصي" eyebrow="إعدادات الحساب والأمان">
      <div className="student-profile-layout">
        <Panel>
          {['المعلومات الشخصية', 'الأمان', 'الإشعارات', 'حساب Discord', 'المدفوعات'].map((t, i) => <button className={i === 0 ? 'is-active' : ''} type="button" key={t}>{t}</button>)}
        </Panel>
        <Panel title="المعلومات الشخصية">
          <div className="student-form-grid">
            <label>الاسم الكامل<input value={fullName} onChange={(e) => setFullName(e.target.value)} /></label>
            <label>البريد الإلكتروني<input value={profile.email} readOnly disabled /></label>
            <label>رقم الجوال<input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="05xxxxxxxx" inputMode="tel" /></label>
          </div>
          <label className="student-form-wide">نبذة مختصرة<textarea value={bio} onChange={(e) => setBio(e.target.value)} maxLength={1000} /></label>
          {save.message ? (
            <p className={save.kind === 'error' ? 'student-empty-line' : 'student-text-link'} role="status">{save.message}</p>
          ) : null}
          <Button variant="primary" onClick={handleSave} disabled={save.kind === 'saving'}>
            {save.kind === 'saving' ? 'جارٍ الحفظ...' : 'حفظ التغييرات'}
          </Button>
        </Panel>
      </div>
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
  const [reloadKey, setReloadKey] = useState(0)
  const [form, setForm] = useState(NEW_TICKET_FORM)
  const [open, setOpen] = useState<MyTicketDetail | null>(null)
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const tickets = useBackendData('/support/tickets/mine', EMPTY_MY_TICKETS, true, reloadKey)

  async function submit() {
    setMessage(null)
    if (form.subject.trim().length < 3 || form.body.trim().length < 2) {
      setMessage({ kind: 'error', text: 'اكتب موضوعاً (٣ أحرف+) ووصفاً للمشكلة.' })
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
      setMessage({ kind: 'ok', text: 'أُرسلت التذكرة — سيصلك إشعار عند الرد.' })
      setReloadKey((k) => k + 1)
    } catch (error) {
      setMessage({ kind: 'error', text: backendErrorMessage(error, 'تعذّر إرسال التذكرة.') })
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
      setMessage({ kind: 'error', text: backendErrorMessage(error, 'تعذّر فتح التذكرة.') })
    }
  }

  async function sendReply() {
    if (!open || reply.trim().length < 2) return
    setBusy(true)
    setMessage(null)
    try {
      await backendPost(`/support/tickets/${open.id}/messages`, { body: reply.trim() })
      await openTicket(open.id)
      setReloadKey((k) => k + 1)
    } catch (error) {
      setMessage({ kind: 'error', text: backendErrorMessage(error, 'تعذّر إرسال الرد.') })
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
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="TECHNICAL">تقني</option>
                <option value="BILLING">فوترة</option>
                <option value="CONTENT">محتوى</option>
                <option value="OTHER">أخرى</option>
              </select>
            </label>
            <label>
              الأولوية
              <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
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
            <p className={message.kind === 'error' ? 'student-empty-line' : 'student-text-link'} role="status">
              {message.text}
            </p>
          ) : null}
          <Button variant="primary" disabled={busy} onClick={submit}>
            {busy ? 'جارٍ الإرسال...' : 'إرسال التذكرة'}
          </Button>
        </Panel>

        <Panel title="تذاكري">
          <div className="student-card-list">
            {tickets.length ? (
              tickets.map((ticket) => (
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
              ))
            ) : (
              <EmptyLine text="لا توجد تذاكر دعم محفوظة لهذا الحساب." />
            )}
          </div>
        </Panel>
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
                  background: item.isStaff ? 'var(--bg-section-gray)' : 'transparent',
                }}
              >
                <p className="etra-xs" style={{ margin: 0, fontWeight: 700 }}>
                  {item.isStaff ? 'فريق الدعم' : 'أنت'}
                </p>
                <p style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>{item.body}</p>
              </div>
            ))}
          </div>
          {open.status !== 'CLOSED' ? (
            <>
              <label className="student-form-wide">
                ردّك
                <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={3} />
              </label>
              <Button variant="primary" disabled={busy || reply.trim().length < 2} onClick={sendReply}>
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
