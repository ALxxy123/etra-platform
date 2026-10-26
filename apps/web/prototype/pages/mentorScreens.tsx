import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Avatar } from '../components/Avatar/Avatar'
import { ImageUploader } from '../components/ImageUploader/ImageUploader'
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
import { PlainProse } from '../components/PlainProse/PlainProse'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { SaudiRiyalAmount } from '../components/SaudiRiyalAmount/SaudiRiyalAmount'
import { StatCard } from '../components/StatCard/StatCard'
import { Table } from '../components/Table/Table'
import {
  backendErrorMessage,
  backendGet,
  backendPatch,
  backendPost,
  firstName,
  useBackendUser,
} from '../lib/backendClient'
import { updateBackendUser } from '../lib/cartStorage'
import { collectAllPages } from '../lib/collectPages'
import { datedFileName, downloadCsv } from '../lib/csv'
import { formatArNumber, formatArPercent } from '../lib/formatAr'
import {
  pageOf,
  shouldStepBackAfterEmptyPage,
  type ResourcePage,
} from '../lib/pagedResource'
import { useBackendResource } from '../lib/useBackendResource'
import { safeExternalUrl } from '../lib/bootcampLearning'
import { MentorAssignmentsAuthoring } from './mentorAssignmentsAuthoring'
import {
  formatRiyadhDateTime,
  formatRiyadhToday,
  orderUpcomingSessions,
  sessionStatusLabel,
  startsIn,
} from './mentorHomeModel'
import './mentor-dashboard.css'

type MentorStudent = {
  id: string
  name: string
  avatarUrl?: string | null
  email: string
  status: string
  track: string
  progress: number
  lastActive?: string | null
}

type MentorDashboardData = {
  totalStudents: number
  pendingSubmissions: number
  pendingLabSubmissions?: number
  labTrackCount?: number
  reviewedSubmissions: number
  recentStudents: MentorStudent[]
}

type MentorSubmission = {
  id: string
  status: string
  content?: string | null
  fileUrl?: string | null
  score?: number | null
  feedback?: string | null
  submittedAt?: string | null
  assignment?: { title?: string | null; maxScore?: number; kind?: 'HOMEWORK' | 'PROJECT'; rubric?: string | null; deliverables?: string | null; requirements?: string | null } | null
  student?: { fullName?: string | null } | null
}

type MentorSession = {
  id: string
  title: string
  status: string
  startAt: string
  endAt?: string | null
}

type MentorEarningsRow = {
  id: string
  studentName: string
  courseTitle: string
  grossAmount: number
  shareAmount: number
  paidAt: string
}

/**
 * `rows` وحدها مُرقَّمة. `totalAmount` كل التاريخ و`series` آخر ستة أشهر —
 * فتقليب الصفحات لا يحرّك البطاقات ولا الرسم.
 */
type MentorEarningsData = {
  monthAmount: number
  totalAmount: number
  sharePct: number
  series: Array<{ month: string; value: number }>
  rows: MentorEarningsRow[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

type MentorStudentDetailData = {
  id: string
  fullName: string
  avatarUrl?: string | null
  email: string
  status: string
  lastLoginAt?: string | null
  enrollments: Array<{
    id: string
    status: string
    progressPercent: number
    enrolledAt: string
    completedAt?: string | null
    course: { id: string; title: string }
  }>
  submissions: Array<{
    id: string
    status: string
    score?: number | null
    feedback?: string | null
    submittedAt?: string | null
    reviewedAt?: string | null
    assignment: { id: string; title: string }
  }>
  sessionParticipation: Array<{
    attended: boolean
    goals?: string | null
    session: {
      id: string
      title: string
      status: string
      startAt: string
      endAt: string
    }
  }>
}

type MentorProfileData = {
  id: string
  email: string
  fullName: string
  phone?: string | null
  bio?: string | null
  avatarUrl?: string | null
}

type MentorStudentRow = {
  id: string
  name: string
  avatarUrl?: string | null
  track: string
  progress: string
  active: string
  plan: string
}

type MentorSubmissionRow = {
  id: string
  student: string
  assignment: string
  submitted: string
  status: string
}

const EMPTY_STUDENTS: MentorStudent[] = []

/** حجم صفحة طابور المراجعة — ثابت واحد تقرؤه الشاشة والاختبار معاً. */
export const SUBMISSIONS_PAGE_SIZE = 20
type SubmissionsPage = ResourcePage<MentorSubmission>
const EMPTY_SUBMISSIONS: SubmissionsPage = {
  items: [],
  total: 0,
  page: 1,
  pageSize: SUBMISSIONS_PAGE_SIZE,
  totalPages: 0,
}
const EMPTY_SESSIONS: MentorSession[] = []
/** حجم صفحة سجلّ الأرباح المعروض. */
export const EARNINGS_PAGE_SIZE = 20
/** حجم صفحة التصدير — السقف المسموح به من الخادم، فأقلّ نداءات لملفٍ واحد. */
export const EXPORT_FETCH_SIZE = 100

const BLANK_MENTOR_REVENUE: MentorEarningsData = {
  monthAmount: 0,
  totalAmount: 0,
  sharePct: 0,
  series: [],
  rows: [],
  total: 0,
  page: 1,
  pageSize: EARNINGS_PAGE_SIZE,
  totalPages: 0,
}
const EMPTY_STUDENT_DETAIL: MentorStudentDetailData = {
  id: '',
  fullName: '',
  email: '',
  status: '',
  enrollments: [],
  submissions: [],
  sessionParticipation: [],
}
const EMPTY_PROFILE: MentorProfileData = { id: '', email: '', fullName: '' }
const EMPTY_DASHBOARD: MentorDashboardData = {
  totalStudents: 0,
  pendingSubmissions: 0,
  reviewedSubmissions: 0,
  recentStudents: [],
}

/**
 * @param submissionsPage صفحة طابور المراجعة. لوحة المرشد لا تمرّرها (تعرض
 *   أحدث أربعة من الصفحة الأولى)، وشاشة الواجبات وحدها تديرها.
 *
 * ⚠️ ملاحظة موثَّقة لا تُصلَح في هذه الدفعة: كل مستهلك لهذا الخطّاف يُطلق
 * نداءات الموارد الخمسة كلها، فشاشة الواجبات تجلب خمسة موارد لتعرض واحداً.
 * عيبٌ قائم قبل الترقيم، ومعالجته تقسيمُ الخطّاف — خارج نطاق هذه الدفعة.
 */
function useMentorData(submissionsPage = 1) {
  return {
    user: useBackendUser(),
    dashboard: useBackendResource({
      path: '/users/mentor/dashboard',
      initial: EMPTY_DASHBOARD,
      isEmpty: () => false,
      errorMessage: 'تعذّر تحميل ملخص لوحة المرشد',
    }),
    students: useBackendResource({
      path: '/users/mentor/students',
      initial: EMPTY_STUDENTS,
      isEmpty: () => false,
      errorMessage: 'تعذّر تحميل الطلاب المرتبطين بك',
    }),
    submissions: useBackendResource<SubmissionsPage>({
      path: `/assignments/submissions/pending?page=${submissionsPage}&pageSize=${SUBMISSIONS_PAGE_SIZE}`,
      initial: EMPTY_SUBMISSIONS,
      isEmpty: () => false,
      // الخادم يُرقّم هذا المسار — يُفكّ هنا لا في كل شاشة تقرأه.
      select: (raw) => pageOf<MentorSubmission>(raw, SUBMISSIONS_PAGE_SIZE),
      errorMessage: 'تعذّر تحميل التسليمات',
    }),
    sessions: useBackendResource({
      path: '/sessions/mine?scope=upcoming',
      initial: EMPTY_SESSIONS,
      isEmpty: () => false,
      errorMessage: 'تعذّر تحميل الجلسات القادمة',
    }),
    earnings: useBackendResource({
      path: '/reports/mentor/earnings',
      initial: BLANK_MENTOR_REVENUE,
      isEmpty: () => false,
      errorMessage: 'تعذّر تحميل بيانات الأرباح',
    }),
  }
}

function studentRow(student: MentorStudent): MentorStudentRow {
  return {
    id: student.id,
    name: student.name,
    avatarUrl: student.avatarUrl,
    track: student.track || 'غير محدد',
    progress: formatArPercent(student.progress ?? 0),
    active: student.lastActive
      ? new Intl.DateTimeFormat('ar-SA', {
          dateStyle: 'medium',
          calendar: 'gregory',
          timeZone: 'Asia/Riyadh',
        }).format(
          new Date(student.lastActive),
        )
      : 'لا يوجد نشاط',
    plan: student.status === 'ACTIVE' ? 'نشط' : 'غير نشط',
  }
}

function submissionRow(submission: MentorSubmission): MentorSubmissionRow {
  return {
    id: submission.id,
    student: submission.student?.fullName ?? 'طالب',
    assignment: submission.assignment?.title ?? 'مهمة بدون عنوان',
    submitted: submission.submittedAt
      ? new Intl.DateTimeFormat('ar-SA', {
          dateStyle: 'medium',
          calendar: 'gregory',
          timeZone: 'Asia/Riyadh',
        }).format(
          new Date(submission.submittedAt),
        )
      : 'غير محدد',
    status:
      submission.status === 'SUBMITTED' ? 'بانتظار التقييم' : submission.status,
  }
}

function MentorEmpty({ text }: { text: string }) {
  return <p className="mentor-empty-line">{text}</p>
}

function MentorPanel({
  title,
  children,
  action,
}: {
  title: string
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <Card className="mentor-card">
      <div className="mentor-card__head">
        <h3>{title}</h3>
        {action}
      </div>
      {children}
    </Card>
  )
}

function ProgressBar({ value }: { value: string }) {
  const width = value.replace('٪', '')
  return (
    <div className="mentor-progress">
      <span style={{ width: `${width}%` }} />
      <strong>{value}</strong>
    </div>
  )
}

export function MentorHome() {
  const { user, dashboard, submissions, sessions, earnings } = useMentorData()
  const name = firstName(user?.fullName)
  const summary = dashboard.status === 'success' ? dashboard.data : null
  const upcomingCount =
    sessions.status === 'success'
      ? sessions.data.filter((session) => session.status === 'SCHEDULED').length
      : null

  return (
    <Container>
      <PageHeader
        title={name ? `مرحباً، ${name}` : 'مرحباً بك'}
        meta={
          <span className="mentor-today">
            <CalendarDays size={15} strokeWidth={1.8} aria-hidden />
            {formatRiyadhToday()}
          </span>
        }
        actions={
          <>
            <Button to="/mentor/sessions" variant="secondary">
              إضافة وقت متاح
            </Button>
            <Button to="/mentor/content" variant="primary">
              إدارة المحتوى
            </Button>
          </>
        }
      />

      {/*
        الشريط نفسه في الصفحة الرئيسية للإدارة: ما ينتظر المرشد أولاً، بأرقام
        حيّة من الخادم. لا رقم يُعرض قبل وصوله — زرّ بلا عدد أصدق من صفر مؤقت.
      */}
      <section className="admin-work-queue" aria-label="متابعة العمل">
        <strong>متابعة العمل</strong>
        <Button
          to="/mentor/assignments"
          variant={summary?.pendingSubmissions ? 'primary' : 'secondary'}
        >
          {summary
            ? `التسليمات · ${formatArNumber(summary.pendingSubmissions)} بانتظار التقييم`
            : 'التسليمات'}
        </Button>
        {!!summary?.labTrackCount && <Button to="/mentor/guidance/labs?panel=reviews&trackId=all" variant={summary.pendingLabSubmissions ? 'primary' : 'secondary'}>تسليمات اللابات · {formatArNumber(summary.pendingLabSubmissions ?? 0)} بانتظار المراجعة</Button>}
        <Button to="/mentor/sessions" variant="ghost">
          {upcomingCount === null
            ? 'الجلسات القادمة'
            : `الجلسات القادمة · ${formatArNumber(upcomingCount)}`}
        </Button>
        <Button to="/mentor/students" variant="ghost">
          {summary
            ? `طلابي · ${formatArNumber(summary.totalStudents)}`
            : 'طلابي'}
        </Button>
      </section>

      <DashboardResourceState
        state={dashboard}
        emptyTitle="لا توجد بيانات للوحة المرشد"
        onRetry={dashboard.retry}
      >
        {(data) => (
          <div className="mentor-stats">
            <StatCard
              icon={<Users size={18} strokeWidth={1.8} aria-hidden />}
              label="إجمالي الطلاب"
              value={formatArNumber(data.totalStudents)}
            />
            <StatCard
              icon={<ClipboardList size={18} strokeWidth={1.8} aria-hidden />}
              label="واجبات بانتظار التقييم"
              value={formatArNumber(data.pendingSubmissions)}
            />
            <StatCard
              icon={<CheckCircle2 size={18} strokeWidth={1.8} aria-hidden />}
              label="التقييمات المكتملة"
              value={formatArNumber(data.reviewedSubmissions)}
            />
            {/*
              الأرباح من مورد مستقل: تعثّرها لا يُسقط ملخص الطلاب والتسليمات
              كما كان حين تداخلت الحالتان.
            */}
            <StatCard
              icon={<Wallet size={18} strokeWidth={1.8} aria-hidden />}
              label="أرباح هذا الشهر"
              value={
                earnings.status === 'success' ? (
                  <SaudiRiyalAmount amount={earnings.data.monthAmount} />
                ) : earnings.status === 'loading' ? (
                  '…'
                ) : (
                  '—'
                )
              }
            />
          </div>
        )}
      </DashboardResourceState>

      <div className="mentor-grid mentor-grid--home">
        <DashboardResourceState
          state={sessions}
          emptyTitle="لا توجد جلسات قادمة"
          onRetry={sessions.retry}
        >
          {(sessionRows) => {
            const { next, rest } = orderUpcomingSessions(sessionRows)
            return (
              <MentorPanel
                title="الجلسات القادمة"
                action={
                  <Button to="/mentor/sessions" size="sm" variant="ghost">
                    عرض التقويم
                  </Button>
                }
              >
                {next ? (
                  <div className="mentor-next-session" aria-label="الجلسة التالية">
                    <span className="mentor-next-session__eyebrow">
                      الجلسة التالية · {startsIn(next.startAt)}
                    </span>
                    <strong>{next.title}</strong>
                    <span>{formatRiyadhDateTime(next.startAt)}</span>
                  </div>
                ) : null}
                <div className="mentor-list">
                  {rest.slice(0, next ? 3 : 4).map((session) => (
                    <div key={session.id} className="mentor-list__item">
                      <div>
                        <strong>{session.title}</strong>
                        <span>{formatRiyadhDateTime(session.startAt)}</span>
                      </div>
                      <Badge
                        tone={session.status === 'SCHEDULED' ? 'brand' : 'gray'}
                      >
                        {sessionStatusLabel(session.status)}
                      </Badge>
                    </div>
                  ))}
                  {!next && !rest.length ? (
                    <MentorEmpty text="لا توجد جلسات قادمة في حسابك. أضف وقتاً متاحاً ليحجز طلابك." />
                  ) : null}
                </div>
              </MentorPanel>
            )
          }}
        </DashboardResourceState>
        <DashboardResourceState
          state={submissions}
          emptyTitle="لا توجد تسليمات"
          onRetry={submissions.retry}
        >
          {(submissionData) => {
            // `.items` لا الكائن: اللوحة تعرض أحدث أربعة من الصفحة الأولى.
            const pendingRows = submissionData.items.map(submissionRow)
            const shown = Math.min(pendingRows.length, 4)
            return (
              <MentorPanel
                title="بانتظار التقييم"
                action={
                  <Button to="/mentor/assignments" size="sm" variant="ghost">
                    كل الواجبات
                  </Button>
                }
              >
                <div className="mentor-list">
                  {pendingRows.length ? (
                    pendingRows.slice(0, 4).map((item) => (
                      <div key={item.id} className="mentor-list__item">
                        <div>
                          <strong>{item.student}</strong>
                          <span>
                            {item.assignment} — {item.submitted}
                          </span>
                        </div>
                        <Button
                          to="/mentor/assignments"
                          size="sm"
                          variant="primary"
                          aria-label={`تقييم تسليم ${item.student}`}
                        >
                          تقييم
                        </Button>
                      </div>
                    ))
                  ) : (
                    <MentorEmpty text="لا توجد واجبات بانتظار التقييم هنا. تسليمات لابات الإرشاد لها طابور مستقل في استوديو اللابات." />
                  )}
                </div>
                {submissionData.total > shown ? (
                  <p className="mentor-muted mentor-panel-foot">
                    و{formatArNumber(submissionData.total - shown)} غيرها في
                    طابور المراجعة.
                  </p>
                ) : null}
              </MentorPanel>
            )
          }}
        </DashboardResourceState>
      </div>

      <DashboardResourceState
        state={earnings}
        emptyTitle="لا توجد بيانات أرباح"
        onRetry={earnings.retry}
      >
        {(earningsData) => (
          <MentorPanel
            title="أرباح آخر ٦ أشهر"
            action={
              <Button to="/mentor/earnings" size="sm" variant="ghost">
                تفاصيل الأرباح
              </Button>
            }
          >
            {earningsData.series.some((entry) => entry.value > 0) ? (
              <div className="mentor-chart">
                <ResponsiveContainer>
                  <BarChart data={earningsData.series}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(82,52,183,0.12)"
                    />
                    <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="value" fill="#9E59CD" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <MentorEmpty text="لا توجد أرباح مدفوعة خلال الأشهر الستة الأخيرة." />
            )}
          </MentorPanel>
        )}
      </DashboardResourceState>
    </Container>
  )
}

export function MentorStudents() {
  const { students } = useMentorData()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [track, setTrack] = useState('all')
  const [status, setStatus] = useState<'all' | 'active' | 'inactive'>('all')
  const [startingChatId, setStartingChatId] = useState<string | null>(null)
  const [chatError, setChatError] = useState('')

  async function startChat(studentId: string) {
    if (startingChatId) return
    setStartingChatId(studentId)
    setChatError('')
    try {
      const conversation = await backendPost<{ id: string }>('/chat/conversations', {
        userId: studentId,
      })
      navigate(`/mentor/chat/${conversation.id}`)
    } catch (error) {
      setChatError(backendErrorMessage(error, 'تعذّر فتح المحادثة مع الطالب'))
    } finally {
      setStartingChatId(null)
    }
  }

  return (
    <Container>
      <PageHeader
        title="طلابي"
        meta="تابع تقدّم كل طالب، وراسله، وافتح ملفه بنقرة."
      />
      {chatError ? <p role="alert" className="mentor-empty-line">{chatError}</p> : null}
      <DashboardResourceState
        state={students}
        emptyTitle="لا يوجد طلاب مرتبطون بك حالياً"
        onRetry={students.retry}
      >
        {(data) => {
          const tracks = Array.from(
            new Set(data.map((student) => student.track).filter(Boolean)),
          )
          const query = search.trim().toLocaleLowerCase('ar')
          const visible = data.filter((student) => {
            const matchesSearch =
              !query ||
              `${student.name} ${student.email}`
                .toLocaleLowerCase('ar')
                .includes(query)
            const matchesStatus =
              status === 'all' ||
              (status === 'active') === (student.status === 'ACTIVE')
            return (
              matchesSearch &&
              matchesStatus &&
              (track === 'all' || student.track === track)
            )
          })
          const filtered = Boolean(query) || track !== 'all' || status !== 'all'
          const clearFilters = () => {
            setSearch('')
            setTrack('all')
            setStatus('all')
          }
          const rows = visible.map(studentRow)
          return (
            <>
              <div className="mentor-filters">
                <InputField
                  label="بحث"
                  placeholder="ابحث باسم الطالب أو بريده"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                <SelectField
                  label="المسار"
                  value={track}
                  onChange={(event) => setTrack(event.target.value)}
                >
                  <option value="all">كل المسارات</option>
                  {tracks.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  label="الحالة"
                  value={status}
                  onChange={(event) =>
                    setStatus(event.target.value as typeof status)
                  }
                >
                  <option value="all">كل الحالات</option>
                  <option value="active">نشط</option>
                  <option value="inactive">غير نشط</option>
                </SelectField>
                <Button
                  variant="secondary"
                  disabled={!rows.length}
                  onClick={() =>
                    downloadCsv(
                      datedFileName('etra-mentor-students'),
                      [
                        'الطالب',
                        'البريد الإلكتروني',
                        'المسار',
                        'التقدم',
                        'آخر نشاط',
                        'الحالة',
                      ],
                      visible.map((student) => [
                        student.name,
                        student.email,
                        student.track,
                        student.progress,
                        student.lastActive ?? '',
                        student.status,
                      ]),
                    )
                  }
                >
                  تصدير القائمة
                </Button>
              </div>
              <MentorPanel
                title="قائمة الطلاب"
                action={
                  <span className="mentor-result-count" role="status">
                    {filtered
                      ? `${formatArNumber(rows.length)} من ${formatArNumber(data.length)} طالب`
                      : `${formatArNumber(data.length)} طالب`}
                  </span>
                }
              >
                <Table
                  rowKey={(r) => r.id}
                  columns={[
                    {
                      key: 'name',
                      header: 'الطالب',
                      render: (r) => (
                        <span className="mentor-person">
                          <Avatar name={r.name} src={r.avatarUrl ?? undefined} size="sm" viewable caption="طالب" />
                          {r.name}
                        </span>
                      ),
                    },
                    { key: 'track', header: 'المسار', render: (r) => r.track },
                    {
                      key: 'progress',
                      header: 'التقدّم',
                      render: (r) => <ProgressBar value={r.progress} />,
                    },
                    {
                      key: 'active',
                      header: 'آخر نشاط',
                      render: (r) => r.active,
                    },
                    {
                      key: 'plan',
                      header: 'الحالة',
                      render: (r) => (
                        <Badge tone={r.plan === 'نشط' ? 'success' : 'gray'}>
                          {r.plan}
                        </Badge>
                      ),
                    },
                    {
                      key: 'action',
                      header: '',
                      render: (r) => (
                        <div className="mentor-inline-actions">
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={startingChatId !== null}
                            onClick={() => void startChat(r.id)}
                          >
                            {startingChatId === r.id ? 'جارٍ الفتح…' : 'مراسلة'}
                          </Button>
                          <Button
                            to={`/mentor/students/${r.id}`}
                            size="sm"
                            variant="ghost"
                          >
                            عرض
                          </Button>
                        </div>
                      ),
                    },
                  ]}
                  rows={rows}
                />
                {!rows.length ? (
                  <div className="mentor-no-results">
                    <MentorEmpty text="لا توجد نتائج مطابقة للبحث." />
                    {filtered ? (
                      <Button size="sm" variant="secondary" onClick={clearFilters}>
                        مسح الفلاتر
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </MentorPanel>
            </>
          )
        }}
      </DashboardResourceState>
    </Container>
  )
}

export function MentorStudentDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [chatBusy, setChatBusy] = useState(false)
  const [chatError, setChatError] = useState('')
  const student = useBackendResource({
    path: id ? `/users/mentor/students/${id}` : null,
    initial: EMPTY_STUDENT_DETAIL,
    isEmpty: (value) => !value.id,
    errorMessage: 'تعذّر تحميل بيانات الطالب',
  })

  async function startChat() {
    if (!id || chatBusy) return
    setChatBusy(true)
    setChatError('')
    try {
      const conversation = await backendPost<{ id: string }>('/chat/conversations', {
        userId: id,
      })
      navigate(`/mentor/chat/${conversation.id}`)
    } catch (error) {
      setChatError(backendErrorMessage(error, 'تعذّر فتح المحادثة مع الطالب'))
    } finally {
      setChatBusy(false)
    }
  }

  return (
    <Container>
      {chatError ? <p role="alert" className="mentor-empty-line">{chatError}</p> : null}
      <DashboardResourceState
        state={student}
        emptyTitle="لم يتم تحديد طالب"
        notFoundTitle="الطالب غير مرتبط بك"
        notFoundDescription="لا يمكنك عرض طالب غير مرتبط بحساب المرشد الخاص بك."
        onRetry={student.retry}
      >
        {(data) => (
          <>
            <section className="mentor-student-hero">
              <Avatar name={data.fullName} src={data.avatarUrl ?? undefined} size="xl" viewable caption="طالب" />
              <div>
                <h2>{data.fullName}</h2>
                <p>{data.email}</p>
                <div className="mentor-inline-actions">
                  <Button variant="primary" disabled={chatBusy} onClick={() => void startChat()}>
                    {chatBusy ? 'جارٍ فتح المحادثة…' : 'إرسال رسالة'}
                  </Button>
                  <Button to="/mentor/sessions" variant="secondary">
                    جدولة جلسة
                  </Button>
                </div>
              </div>
              <Badge tone={data.status === 'ACTIVE' ? 'success' : 'gray'}>
                {data.status === 'ACTIVE' ? 'نشط' : data.status}
              </Badge>
            </section>
            <div className="mentor-grid mentor-grid--student">
              <MentorPanel title="مسار التعلّم">
                <Table
                  rowKey={(row) => row.id}
                  columns={[
                    {
                      key: 'course',
                      header: 'المعسكر',
                      render: (row) => row.course.title,
                    },
                    {
                      key: 'progress',
                      header: 'التقدّم',
                      render: (row) => (
                        <ProgressBar
                          value={formatArPercent(row.progressPercent)}
                        />
                      ),
                    },
                    {
                      key: 'status',
                      header: 'الحالة',
                      render: (row) => <Badge tone="brand">{row.status}</Badge>,
                    },
                  ]}
                  rows={data.enrollments}
                />
                {!data.enrollments.length ? (
                  <MentorEmpty text="لا توجد تسجيلات دراسية لهذا الطالب." />
                ) : null}
              </MentorPanel>
              <MentorPanel title="الواجبات">
                <Table
                  rowKey={(row) => row.id}
                  columns={[
                    {
                      key: 'assignment',
                      header: 'الواجب',
                      render: (row) => row.assignment.title,
                    },
                    {
                      key: 'status',
                      header: 'الحالة',
                      render: (row) => row.status,
                    },
                    {
                      key: 'score',
                      header: 'الدرجة',
                      render: (row) => row.score ?? 'لم يُقيّم',
                    },
                    {
                      key: 'date',
                      header: 'تاريخ التسليم',
                      render: (row) =>
                        row.submittedAt
                          ? new Intl.DateTimeFormat('ar-SA', {
                              dateStyle: 'medium',
                            }).format(new Date(row.submittedAt))
                          : 'غير مسلّم',
                    },
                  ]}
                  rows={data.submissions}
                />
                {!data.submissions.length ? (
                  <MentorEmpty text="لا توجد واجبات مسجلة لهذا الطالب." />
                ) : null}
              </MentorPanel>
              <MentorPanel title="الجلسات">
                <Table
                  rowKey={(row) => row.session.id}
                  columns={[
                    {
                      key: 'title',
                      header: 'الجلسة',
                      render: (row) => row.session.title,
                    },
                    {
                      key: 'date',
                      header: 'الموعد',
                      render: (row) =>
                        new Intl.DateTimeFormat('ar-SA', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        }).format(new Date(row.session.startAt)),
                    },
                    {
                      key: 'attendance',
                      header: 'الحضور',
                      render: (row) => (row.attended ? 'حضر' : 'غير مسجل'),
                    },
                    {
                      key: 'status',
                      header: 'الحالة',
                      render: (row) => row.session.status,
                    },
                  ]}
                  rows={data.sessionParticipation}
                />
                {!data.sessionParticipation.length ? (
                  <MentorEmpty text="لا توجد جلسات مشتركة مع هذا الطالب." />
                ) : null}
              </MentorPanel>
            </div>
          </>
        )}
      </DashboardResourceState>
    </Container>
  )
}

export function MentorAssignments() {
  const [page, setPage] = useState(1)
  const { submissions } = useMentorData(page)
  const [selected, setSelected] = useState<MentorSubmission | null>(null)
  const [score, setScore] = useState('')
  const [feedback, setFeedback] = useState('')
  const [certificateDecision, setCertificateDecision] = useState('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')

  /*
   * صفحةٌ أفرغها التقييم لا يبقى المرشد فيها.
   *
   * راجَعَ آخر تسليم في الصفحة الثالثة ⇒ الجلب التالي يعيدها فارغة، ولا زرّ
   * «التالي» يعمل ولا محتوى يُعرض. فنتراجع صفحةً ويُعاد الجلب من تغيّر المسار.
   *
   * لا حلقة: الشرط `page > 1` يقف عند الأولى، وكل تراجع يستهلك صفحةً فالعدد
   * متناقص محدود. ولا نداء زائد: لا يعمل الشرط إلا بعد أن يستقرّ الجلب على
   * `success` بصفحة فارغة فعلاً — لا أثناء التحميل ولا قبل نجاح التقييم.
   */
  const submissionCount = submissions.data.items.length
  useEffect(() => {
    if (
      shouldStepBackAfterEmptyPage({
        status: submissions.status,
        page,
        itemCount: submissionCount,
      })
    ) {
      setPage((current) => current - 1)
    }
  }, [submissions.status, submissionCount, page])

  async function review(status: 'RETURNED' | 'GRADED') {
    if (!selected) return
    if (busy) return
    if (selected.assignment?.kind === 'PROJECT' && status === 'GRADED' && !certificateDecision) { setActionError('اختر اجتاز أو يحتاج تعديل للمشروع.'); return }
    const numericScore = Number(score)
    if (
      !score.trim() ||
      !Number.isInteger(numericScore) ||
      numericScore < 0 ||
      numericScore > (selected.assignment?.maxScore ?? 100)
    ) {
      setActionError(`أدخل درجة صحيحة من ٠ إلى ${formatArNumber(selected.assignment?.maxScore ?? 100)}`)
      return
    }
    setBusy(true)
    setActionError('')
    try {
      await backendPatch(`/assignments/submissions/${selected.id}/review`, {
        score: numericScore,
        feedback: feedback.trim() || undefined,
        status,
        ...(selected.assignment?.kind === 'PROJECT' ? { certificatePassed: status === 'GRADED' && certificateDecision === 'passed' } : {}),
      })
      setSelected(null)
      setScore('')
      setFeedback('')
      submissions.retry()
    } catch (error) {
      setActionError(backendErrorMessage(error, 'تعذّر حفظ التقييم'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Container>
      <PageHeader title="الواجبات والمشاريع" />
      <MentorAssignmentsAuthoring />
      <h2 className="mentor-review-heading">تسليمات بانتظار المراجعة</h2>
      <DashboardResourceState
        state={submissions}
        emptyTitle="لا توجد تسليمات بانتظار التقييم"
        onRetry={submissions.retry}
      >
        {(data) => {
          const rows = data.items.map(submissionRow)
          return (
            <div className="mentor-grid mentor-grid--assignments">
              <MentorPanel title="التسليمات">
                <Table
                  rowKey={(r) => r.id}
                  columns={[
                    {
                      key: 'student',
                      header: 'الطالب',
                      render: (r) => r.student,
                    },
                    {
                      key: 'assignment',
                      header: 'الواجب',
                      render: (r) => r.assignment,
                    },
                    {
                      key: 'submitted',
                      header: 'وقت التسليم',
                      render: (r) => r.submitted,
                    },
                    {
                      key: 'status',
                      header: 'الحالة',
                      render: (r) => <Badge tone="brand">{r.status}</Badge>,
                    },
                    {
                      key: 'action',
                      header: '',
                      render: (r) => (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            const source =
                              data.items.find((item) => item.id === r.id) ??
                              null
                            setSelected(source)
                            setScore(
                              source?.score === null ||
                                source?.score === undefined
                                ? ''
                                : String(source.score),
                            )
                            setFeedback(source?.feedback ?? '')
                            setCertificateDecision('')
                            setActionError('')
                          }}
                        >
                          فتح التقييم
                        </Button>
                      ),
                    },
                  ]}
                  rows={rows}
                />
                {!rows.length ? (
                  <MentorEmpty text="لا توجد تسليمات بانتظار التقييم." />
                ) : null}
                {/* شريط الصفحات على نمط «الحسابات الموثّقة» — لا نمط ثانٍ. */}
                <nav
                  aria-label="صفحات طابور المراجعة"
                  style={{ display: 'flex', gap: 12, alignItems: 'center' }}
                >
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={page <= 1}
                    onClick={() => setPage((current) => current - 1)}
                  >
                    السابق
                  </Button>
                  <span>
                    صفحة {page.toLocaleString('ar-SA')} من{' '}
                    {Math.max(1, data.totalPages).toLocaleString('ar-SA')}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={page >= data.totalPages}
                    onClick={() => setPage((current) => current + 1)}
                  >
                    التالي
                  </Button>
                </nav>
              </MentorPanel>
              <MentorPanel title="لوحة التقييم">
                {selected ? (
                  <>
                    <div className="mentor-submission-preview">
                      <strong>{selected.student?.fullName ?? 'الطالب'}</strong>
                      <span>{selected.assignment?.title ?? 'الواجب'}</span>
                      {selected.assignment?.rubric ? <details><summary>معايير تقييم المهمة</summary><PlainProse source={selected.assignment.rubric} /></details> : null}
                      {selected.assignment?.deliverables ? <details><summary>المخرجات المطلوبة</summary><PlainProse source={selected.assignment.deliverables} /></details> : null}
                      {selected.content ? <PlainProse source={selected.content} /> : null}
                      {safeExternalUrl(selected.fileUrl) ? (
                        <a
                          href={safeExternalUrl(selected.fileUrl)!}
                          target="_blank"
                          rel="noreferrer"
                        >
                          فتح الملف المرفق
                        </a>
                      ) : null}
                      {!selected.content && !selected.fileUrl ? (
                        <MentorEmpty text="لم يرفق الطالب نصاً أو ملفاً." />
                      ) : null}
                    </div>
                    <InputField
                      label={`الدرجة من ${formatArNumber(selected.assignment?.maxScore ?? 100)}`}
                      type="number"
                      min={0}
                      max={selected.assignment?.maxScore ?? 100}
                      inputMode="numeric"
                      value={score}
                      onChange={(event) => setScore(event.target.value)}
                    />
                    {selected.assignment?.kind === 'PROJECT' ? <SelectField label="قرار اجتياز المشروع" value={certificateDecision} onChange={event => setCertificateDecision(event.target.value)}>
                      <option value="">اختر قراراً صريحاً</option><option value="passed">اجتاز</option><option value="revision">يحتاج تعديل</option>
                    </SelectField> : null}
                    <TextAreaField
                      id="assignment-review-feedback"
                      label="ملاحظات للطالب"
                      rows={4}
                      value={feedback}
                      onChange={(event) => setFeedback(event.target.value)}
                    />
                    {actionError ? (
                      <p role="alert" className="mentor-empty-line">
                        {actionError}
                      </p>
                    ) : null}
                    <div className="mentor-inline-actions">
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() => review('RETURNED')}
                      >
                        إرجاع للتعديل
                      </Button>
                      <Button
                        variant="primary"
                        disabled={busy}
                        onClick={() => review('GRADED')}
                      >
                        {busy ? 'جارٍ الحفظ…' : 'حفظ التقييم'}
                      </Button>
                    </div>
                  </>
                ) : (
                  <MentorEmpty text="اختر تسليماً من القائمة لعرض محتواه وتقييمه." />
                )}
              </MentorPanel>
            </div>
          )
        }}
      </DashboardResourceState>
    </Container>
  )
}

export function MentorCertificates() {
  const bootcamps = useBackendResource<Array<{ course: { id: string; title: string } }>>({
    path: '/courses/bootcamps/mentor/list', initial: [], isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل معسكراتك.',
  })
  return (
    <Container>
      <PageHeader title="الشهادات" />
      <DashboardResourceState state={bootcamps} onRetry={bootcamps.retry} emptyTitle="لا توجد معسكرات" emptyDescription="تظهر هنا المعسكرات المسندة إليك.">
        {(rows) => <div className="mentor-stack">{rows.map((row) => <MentorCertificateParticipants key={row.course.id} course={row.course} />)}</div>}
      </DashboardResourceState>
    </Container>
  )
}

type CertificateParticipant = { enrollmentId: string; attendanceRate: number; student: { fullName: string; email: string } }

function MentorCertificateParticipants({ course }: { course: { id: string; title: string } }) {
  const participants = useBackendResource<CertificateParticipant[]>({
    path: `/courses/bootcamps/${course.id}/participants`, initial: [], isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل المشاركين.',
  })
  const [busyId, setBusyId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  async function issue(enrollmentId: string) {
    setBusyId(enrollmentId); setNotice('')
    try {
      const result = await backendPost<{ alreadyIssued: boolean; emailed: boolean; pendingName?: boolean }>('/certificates/admin/issue', { enrollmentId })
      setNotice(result.pendingName ? 'انتظار تأكيد اسم الطالب' : result.alreadyIssued
        ? 'هذه الشهادة صادرة مسبقاً.'
        : result.emailed
          ? 'صدرت الشهادة وأُرسلت إلى الطالب.'
          : 'صدرت الشهادة، لكن تعذّر إرسال البريد ويمكن للأدمن إعادة إرساله لاحقاً.')
    } catch (error) { setNotice(backendErrorMessage(error, 'تعذّر تسليم الشهادة.')) }
    finally { setBusyId(null) }
  }
  return <MentorPanel title={course.title}>
    {notice ? <p role="status" className="mentor-empty-line">{notice}</p> : null}
    <DashboardResourceState state={participants} onRetry={participants.retry} emptyTitle="لا مشاركين" emptyDescription="لا يوجد تسجيل نشط في هذا المعسكر.">
      {(rows) => <div className="mentor-certificate-list">{rows.map((row) => <div key={row.enrollmentId} className="mentor-inline-actions"><span><strong>{row.student.fullName}</strong><br /><small>{row.student.email} · الحضور {formatArPercent(row.attendanceRate)}</small></span><Button size="sm" disabled={busyId !== null} onClick={() => void issue(row.enrollmentId)}>{busyId === row.enrollmentId ? 'جارٍ التسليم…' : 'تسليم شهادة'}</Button></div>)}</div>}
    </DashboardResourceState>
  </MentorPanel>
}

export function MentorEarnings() {
  const [page, setPage] = useState(1)
  const earnings = useBackendResource<MentorEarningsData>({
    path: `/reports/mentor/earnings?page=${page}&pageSize=${EARNINGS_PAGE_SIZE}`,
    initial: BLANK_MENTOR_REVENUE,
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل بيانات الأرباح',
  })
  const [exporting, setExporting] = useState<{
    loaded: number
    total: number
  } | null>(null)
  const [exportError, setExportError] = useState('')

  /**
   * التصدير يجمع **كل** الصفحات لا الصفحة المعروضة.
   *
   * ملفٌ يحمل عشرين صفاً من مئة ولا يقول ذلك أسوأ من زرٍّ لا يعمل: يُقرأ على
   * أنه سجلّ الأرباح كاملاً. و`collectAllPages` تضمن الثلاثة: سقف صريح يرمي
   * ولا يقتطع، وفشلٌ في المنتصف يرمي قبل أن يبدأ التنزيل، وتقدّمٌ مرئي.
   */
  async function exportAll() {
    if (exporting) return // حارس النقر المتكرّر — الزرّ معطّل، وهذا يسنده
    setExportError('')
    setExporting({ loaded: 0, total: 0 })
    try {
      const all = await collectAllPages<MentorEarningsRow>({
        fetchPage: (target) =>
          backendGet<MentorEarningsData>(
            `/reports/mentor/earnings?page=${target}&pageSize=${EXPORT_FETCH_SIZE}`,
          ),
        onProgress: (loaded, total) => setExporting({ loaded, total }),
      })
      // التنزيل بعد اكتمال الجمع وحده — لا ملف جزئي بحال.
      downloadCsv(
        datedFileName('etra-mentor-earnings'),
        ['الطالب', 'المعسكر', 'المبلغ المدفوع', 'حصة المرشد', 'تاريخ الدفع'],
        all.map((row) => [
          row.studentName,
          row.courseTitle,
          row.grossAmount,
          row.shareAmount,
          row.paidAt,
        ]),
      )
    } catch (error) {
      setExportError(
        backendErrorMessage(error, 'تعذّر تجهيز ملف التصدير — لم يُنزَّل شيء.'),
      )
    } finally {
      setExporting(null)
    }
  }

  /*
   * الأرقام العلوية لا تتبع الصفحة — فلا يصحّ أن ترتعش معها.
   *
   * `useBackendResource` يُفرغ البيانات إلى `initial` عند كل تغيّر مسار، فيعرض
   * `DashboardResourceState` هيكلاً عظمياً مكان كل شيء. ونتيجته أن «إجمالي
   * الأرباح» والرسم البياني يومضان عند كل ضغطة «التالي» رغم أنهما لا يتغيّران
   * أبداً بالصفحة.
   *
   * فنحتفظ بآخر لقطة ناجحة ونعرض ترويستها **أثناء التحميل وحده**. لا مساس
   * بـ`useBackendResource` نفسه: تغييره يمسّ كل شاشة في المنصّة، والحاجة هنا
   * محلّية. وحالات الخطأ والفراغ تمرّ كما هي — لا نُخفي فشلاً خلف أرقام قديمة.
   */
  const [lastLoaded, setLastLoaded] = useState<MentorEarningsData | null>(null)
  useEffect(() => {
    if (earnings.status === 'success') setLastLoaded(earnings.data)
  }, [earnings.status, earnings.data])
  /** آخر لقطة ناجحة تُعرض أثناء تحميل صفحة جديدة — أول تحميل لا لقطة له. */
  const keptWhileLoading =
    earnings.status === 'loading' ? lastLoaded : null

  const exportBar = (total: number) => (
    <div className="mentor-inline-actions">
      <Button
        variant="secondary"
        // معطّل أثناء التصدير: نقرة ثانية تُطلق جمعاً موازياً.
        disabled={!total || exporting !== null}
        onClick={() => void exportAll()}
      >
        {exporting
          ? `جارٍ تجهيز الملف… ${exporting.loaded.toLocaleString('ar-SA')} / ${exporting.total.toLocaleString('ar-SA')}`
          : 'تصدير CSV'}
      </Button>
      {exportError ? (
        <p role="alert" className="mentor-empty-line">
          {exportError}
        </p>
      ) : null}
    </div>
  )

  const renderBody = (data: MentorEarningsData) => (
          <>
            {exportBar(data.total)}
            <div className="mentor-stats mentor-stats--three">
              <StatCard
                icon={<Wallet size={18} strokeWidth={1.8} aria-hidden />}
                label="أرباح هذا الشهر"
                value={<SaudiRiyalAmount amount={data.monthAmount} />}
              />
              <StatCard
                icon={<TrendingUp size={18} strokeWidth={1.8} aria-hidden />}
                label="إجمالي الأرباح"
                value={<SaudiRiyalAmount amount={data.totalAmount} />}
              />
              <StatCard
                icon={<TrendingUp size={18} strokeWidth={1.8} aria-hidden />}
                label="نسبة المرشد الحالية"
                value={formatArPercent(data.sharePct)}
              />
            </div>
            <div className="mentor-grid mentor-grid--earnings">
              <MentorPanel title="أرباح آخر ٦ أشهر">
                {data.series.some((entry) => entry.value > 0) ? (
                  <div className="mentor-chart">
                    <ResponsiveContainer>
                      <BarChart data={data.series}>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="rgba(82,52,183,0.12)"
                        />
                        <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Bar
                          dataKey="value"
                          fill="#9E59CD"
                          radius={[8, 8, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <MentorEmpty text="لا توجد أرباح مدفوعة خلال الأشهر الستة الأخيرة." />
                )}
              </MentorPanel>
              <MentorPanel title="تفصيل الإيرادات">
                <Table
                  rowKey={(row) => row.id}
                  columns={[
                    {
                      key: 'student',
                      header: 'الطالب',
                      render: (row) => row.studentName,
                    },
                    {
                      key: 'course',
                      header: 'المعسكر',
                      render: (row) => row.courseTitle,
                    },
                    {
                      key: 'amount',
                      header: 'المبلغ المدفوع',
                      render: (row) => (
                        <SaudiRiyalAmount amount={row.grossAmount} />
                      ),
                    },
                    {
                      key: 'share',
                      header: 'حصتي',
                      render: (row) => (
                        <SaudiRiyalAmount amount={row.shareAmount} />
                      ),
                    },
                    {
                      key: 'date',
                      header: 'تاريخ الدفع',
                      render: (row) =>
                        new Intl.DateTimeFormat('ar-SA', {
                          dateStyle: 'medium',
                        }).format(new Date(row.paidAt)),
                    },
                  ]}
                  rows={data.rows}
                />
                {!data.rows.length ? (
                  <MentorEmpty text="لا توجد إيرادات مدفوعة مسجّلة لهذا المرشد حالياً." />
                ) : null}
                {/* نمط الصفحات نفسه المعتمد في بقيّة الشاشات. */}
                <nav
                  aria-label="صفحات سجلّ الإيرادات"
                  style={{ display: 'flex', gap: 12, alignItems: 'center' }}
                >
                  <Button
                    size="sm"
                    variant="ghost"
                    // معطّل أثناء الجلب أيضاً: ضغطتان متلاحقتان تقفزان صفحة.
                    disabled={page <= 1 || earnings.status === 'loading'}
                    onClick={() => setPage((current) => current - 1)}
                  >
                    السابق
                  </Button>
                  <span>
                    صفحة {page.toLocaleString('ar-SA')} من{' '}
                    {Math.max(1, data.totalPages).toLocaleString('ar-SA')}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={
                      page >= data.totalPages || earnings.status === 'loading'
                    }
                    onClick={() => setPage((current) => current + 1)}
                  >
                    التالي
                  </Button>
                </nav>
              </MentorPanel>
            </div>
          </>
  )

  return (
    <Container>
      <PageHeader title="لوحة الأرباح" />
      {keptWhileLoading ? (
        renderBody(keptWhileLoading)
      ) : (
        <DashboardResourceState
          state={earnings}
          emptyTitle="لا توجد بيانات أرباح"
          onRetry={earnings.retry}
        >
          {(data) => renderBody(data)}
        </DashboardResourceState>
      )}
    </Container>
  )
}

export function MentorProfile() {
  const profile = useBackendResource({
    path: '/users/me',
    initial: EMPTY_PROFILE,
    isEmpty: (value) => !value.id,
    errorMessage: 'تعذّر تحميل بيانات الحساب',
  })
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [bio, setBio] = useState('')
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (profile.status !== 'success') return
    setFullName(profile.data.fullName)
    setPhone(profile.data.phone ?? '')
    setBio(profile.data.bio ?? '')
    setAvatarUrl(profile.data.avatarUrl ?? null)
  }, [profile.data, profile.status])

  async function saveProfile() {
    if (!fullName.trim()) {
      setActionError('الاسم مطلوب')
      return
    }
    setBusy(true)
    setSaved(false)
    setActionError('')
    try {
      const updated = await backendPatch<MentorProfileData>('/users/me', {
        fullName: fullName.trim(),
        phone: phone.trim(),
        bio: bio.trim(),
        // فارغة لا `undefined`: الباكند يتجاهل `undefined` فلا تُمحى صورة.
        avatarUrl: avatarUrl ?? '',
      })
      updateBackendUser({
        fullName: updated.fullName,
        avatarUrl: updated.avatarUrl ?? null,
      })
      setFullName(updated.fullName)
      setPhone(updated.phone ?? '')
      setBio(updated.bio ?? '')
      setAvatarUrl(updated.avatarUrl ?? null)
      setSaved(true)
    } catch (error) {
      setActionError(backendErrorMessage(error, 'تعذّر حفظ بيانات الحساب'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Container>
      <PageHeader title="الملف الشخصي" />
      <DashboardResourceState
        state={profile}
        emptyTitle="تعذّر العثور على بيانات الحساب"
        onRetry={profile.retry}
      >
        {(data) => (
          <div className="mentor-grid mentor-grid--profile">
            <MentorPanel title="بطاقة المرشد">
              <div className="mentor-profile-card">
                <Avatar
                  name={fullName || data.fullName}
                  src={avatarUrl ?? undefined}
                  size="xl"
                  viewable
                  caption="مرشد في منصة إترا"
                />
                <h3>{fullName || data.fullName}</h3>
                <p>مرشد في منصة إترا</p>
                <Badge tone="brand">حساب مرشد</Badge>
              </div>
              {/*
                صورة المرشد تُعرض للطالب في بطاقة المعسكر وجدول الجلسات
                والمحادثة — فبقاؤها حرفاً واحداً يجعل المرشد مجهول الوجه في
                منتج يُباع على ثقة الطالب به.
              */}
              <ImageUploader
                label="صورتك الشخصية"
                spec="avatar"
                value={avatarUrl}
                onChange={setAvatarUrl}
                onBusyChange={setAvatarBusy}
              />
            </MentorPanel>
            <MentorPanel title="بيانات الحساب">
              <div className="mentor-form-grid">
                <InputField
                  label="الاسم"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                />
                <InputField
                  label="البريد الإلكتروني"
                  value={data.email}
                  readOnly
                />
                <InputField
                  label="رقم الجوال"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                />
              </div>
              <TextAreaField
                label="نبذة مختصرة"
                rows={4}
                value={bio}
                onChange={(event) => setBio(event.target.value)}
              />
              {actionError ? (
                <p role="alert" className="mentor-empty-line">
                  {actionError}
                </p>
              ) : null}
              {saved ? (
                <p role="status" className="mentor-empty-line">
                  تم حفظ التغييرات.
                </p>
              ) : null}
              <Button
                variant="primary"
                disabled={busy || avatarBusy}
                onClick={saveProfile}
                style={{ marginTop: 14 }}
              >
                {busy
                  ? 'جارٍ الحفظ…'
                  : avatarBusy
                    ? 'اعتمد الصورة أولاً'
                    : 'حفظ التغييرات'}
              </Button>
            </MentorPanel>
          </div>
        )}
      </DashboardResourceState>
    </Container>
  )
}
