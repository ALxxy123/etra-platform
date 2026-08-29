import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  Activity,
  ClipboardList,
  Hourglass,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Avatar } from '../components/Avatar/Avatar'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Card } from '../components/Card/Card'
import { Container } from '../components/Container/Container'
import { InputField, SelectField, TextAreaField } from '../components/InputField/InputField'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { StatCard } from '../components/StatCard/StatCard'
import { Table } from '../components/Table/Table'
import { firstName, useBackendData, useBackendUser } from '../lib/backendClient'
import { formatArCurrency, formatArNumber, formatArPercent } from '../lib/formatAr'
import './mentor-dashboard.css'

type MentorStudent = {
  id: string
  name: string
  email: string
  status: string
  track: string
  progress: number
  lastActive?: string | null
}

type MentorDashboardData = {
  totalStudents: number
  pendingSubmissions: number
  reviewedSubmissions: number
  recentStudents: MentorStudent[]
}

type MentorSubmission = {
  id: string
  status: string
  submittedAt?: string | null
  assignment?: { title?: string | null } | null
  student?: { fullName?: string | null } | null
}

type MentorCourse = {
  id: string
  title: string
  status?: string
}

type MentorCoursePage = {
  items: MentorCourse[]
  total: number
}

type MentorStudentRow = {
  id: string
  name: string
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
const EMPTY_SUBMISSIONS: MentorSubmission[] = []
const EMPTY_EARNINGS: Array<{ month: string; value: number }> = []
const EMPTY_COURSE_PAGE: MentorCoursePage = { items: [], total: 0 }
const EMPTY_DASHBOARD: MentorDashboardData = {
  totalStudents: 0,
  pendingSubmissions: 0,
  reviewedSubmissions: 0,
  recentStudents: [],
}

function useMentorData() {
  return {
    user: useBackendUser(),
    dashboard: useBackendData('/users/mentor/dashboard', EMPTY_DASHBOARD),
    students: useBackendData('/users/mentor/students', EMPTY_STUDENTS),
    submissions: useBackendData('/assignments/submissions/pending', EMPTY_SUBMISSIONS),
    courses: useBackendData('/courses/admin?pageSize=100', EMPTY_COURSE_PAGE),
  }
}

function studentRow(student: MentorStudent): MentorStudentRow {
  return {
    id: student.id,
    name: student.name,
    track: student.track || 'غير محدد',
    progress: formatArPercent(student.progress ?? 0),
    active: student.lastActive ? new Intl.DateTimeFormat('ar-SA', { dateStyle: 'medium' }).format(new Date(student.lastActive)) : 'لا يوجد نشاط',
    plan: student.status === 'ACTIVE' ? 'نشط' : 'غير نشط',
  }
}

function submissionRow(submission: MentorSubmission): MentorSubmissionRow {
  return {
    id: submission.id,
    student: submission.student?.fullName ?? 'طالب',
    assignment: submission.assignment?.title ?? 'مهمة بدون عنوان',
    submitted: submission.submittedAt ? new Intl.DateTimeFormat('ar-SA', { dateStyle: 'medium' }).format(new Date(submission.submittedAt)) : 'غير محدد',
    status: submission.status === 'SUBMITTED' ? 'بانتظار التقييم' : submission.status,
  }
}

function MentorEmpty({ text }: { text: string }) {
  return <p className="mentor-empty-line">{text}</p>
}

function MentorPanel({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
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
  const { user, dashboard, submissions } = useMentorData()
  const pendingRows = submissions.map(submissionRow)

  return (
    <Container>
      <PageHeader title={`مرحباً، ${firstName(user?.fullName)}`} meta="لوحة متابعة الطلاب، الجلسات، التسليمات، والأرباح." />
      <section className="mentor-hero">
        <div>
          {/* لا شارة تخصّص مكتوبة: كانت «مرشد تطوير ويب» تظهر لكل مرشد أياً
              كان مجاله، والباكند لا يعيد تخصّصاً في لوحة المرشد. */}
          <Badge tone="brand">لوحة المرشد</Badge>
          <h2>تابع أداء متعلّميك ووجّههم بخطوات واضحة</h2>
          <p>إدارة جلساتك ومحتواك وتسليمات طلابك في مكان واحد.</p>
        </div>
        <div className="mentor-hero__actions">
          <Button to="/mentor/sessions" variant="secondary">إضافة وقت متاح</Button>
          <Button to="/mentor/content" variant="primary">إدارة المحتوى</Button>
        </div>
      </section>

      <div className="mentor-stats">
        <StatCard icon={<Users size={18} strokeWidth={1.8} aria-hidden />} label="إجمالي الطلاب" value={formatArNumber(dashboard.totalStudents)} />
        <StatCard icon={<Activity size={18} strokeWidth={1.8} aria-hidden />} label="الطلاب النشطون" value={formatArNumber(dashboard.recentStudents.length)} />
        <StatCard icon={<ClipboardList size={18} strokeWidth={1.8} aria-hidden />} label="الواجبات المعلقة" value={formatArNumber(dashboard.pendingSubmissions)} />
        <StatCard icon={<Wallet size={18} strokeWidth={1.8} aria-hidden />} label="أرباح هذا الشهر" value={formatArCurrency(0)} />
      </div>

      <div className="mentor-grid mentor-grid--home">
        <MentorPanel title="جدول اليوم" action={<Button to="/mentor/sessions" size="sm" variant="ghost">عرض التقويم</Button>}>
          <MentorEmpty text="لا توجد جلسات مجدولة اليوم." />
        </MentorPanel>
        <MentorPanel title="أحدث التسليمات" action={<Button to="/mentor/assignments" size="sm" variant="ghost">كل الواجبات</Button>}>
          <div className="mentor-list">
            {pendingRows.length ? pendingRows.map((item) => (
              <div key={item.id} className="mentor-list__item">
                <div>
                  <strong>{item.student}</strong>
                  <span>{item.assignment} — {item.submitted}</span>
                </div>
                <Button to="/mentor/assignments" size="sm" variant="primary">تقييم</Button>
              </div>
            )) : <MentorEmpty text="لا توجد تسليمات بانتظار التقييم." />}
          </div>
        </MentorPanel>
      </div>

      <MentorPanel title="أرباح الشهر">
        <div className="mentor-chart">
          <ResponsiveContainer>
            <LineChart data={EMPTY_EARNINGS}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(82,52,183,0.12)" />
              <XAxis dataKey="month" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip />
              <Line type="monotone" dataKey="value" stroke="#5234B7" strokeWidth={3} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </MentorPanel>
    </Container>
  )
}

export function MentorStudents() {
  const { students } = useMentorData()
  const rows = students.map(studentRow)

  return (
    <Container>
      <PageHeader title="طلابي" actions={<Button variant="secondary">تصدير القائمة</Button>} />
      <div className="mentor-filters">
        <InputField label="بحث" placeholder="ابحث باسم الطالب" />
        <SelectField label="المسار" defaultValue="all">
          <option value="all">كل المسارات</option>
          <option value="web">تطوير الويب</option>
          <option value="cyber">الأمن السيبراني</option>
        </SelectField>
        <SelectField label="النشاط" defaultValue="active">
          <option value="active">الأكثر نشاطاً</option>
          <option value="low">يحتاج متابعة</option>
        </SelectField>
      </div>
      <MentorPanel title="قائمة الطلاب">
        <Table
          rowKey={(r) => r.id}
          columns={[
            {
              key: 'name',
              header: 'الطالب',
              render: (r) => <span className="mentor-person"><Avatar name={r.name} size="sm" />{r.name}</span>,
            },
            { key: 'track', header: 'المسار', render: (r) => r.track },
            { key: 'progress', header: 'التقدّم', render: (r) => <ProgressBar value={r.progress} /> },
            { key: 'active', header: 'آخر نشاط', render: (r) => r.active },
            { key: 'plan', header: 'الاشتراك', render: (r) => <Badge tone="brand">{r.plan}</Badge> },
            { key: 'action', header: '', render: (r) => <Button to={`/mentor/students/${r.id}`} size="sm" variant="ghost">عرض</Button> },
          ]}
          rows={rows}
        />
        {!rows.length ? <MentorEmpty text="لا يوجد طلاب مرتبطون بهذا المرشد حالياً." /> : null}
      </MentorPanel>
    </Container>
  )
}

export function MentorStudentDetail() {
  return (
    <Container>
      <section className="mentor-student-hero">
        <Avatar name="طالب" size="lg" />
        <div>
          <h2>تفاصيل الطالب</h2>
          <p>اختر طالباً من القائمة لعرض بياناته الحقيقية.</p>
          <div className="mentor-inline-actions">
            <Button variant="secondary">إرسال رسالة</Button>
            <Button to="/mentor/sessions" variant="primary">جدولة جلسة</Button>
          </div>
        </div>
        <Badge tone="success">نشط</Badge>
      </section>
      <div className="mentor-tabs">
        {['مسار التعلّم', 'الواجبات', 'الجلسات', 'ملاحظاتي الخاصة'].map((tab, index) => (
          <Badge key={tab} tone={index === 0 ? 'brand' : 'gray'}>{tab}</Badge>
        ))}
      </div>
      <div className="mentor-grid mentor-grid--student">
        <MentorPanel title="مسار التعلّم">
          <MentorEmpty text="لا توجد بيانات مسار لهذا الطالب حالياً." />
        </MentorPanel>
        <MentorPanel title="ملاحظات خاصة">
          <TextAreaField label="ملاحظات لا تظهر للطالب" rows={8} defaultValue="" />
          <Button variant="primary" style={{ marginTop: 14 }}>حفظ الملاحظة</Button>
        </MentorPanel>
      </div>
    </Container>
  )
}

export function MentorAssignments() {
  const { submissions } = useMentorData()
  const rows = submissions.map(submissionRow)

  return (
    <Container>
      <PageHeader title="قائمة انتظار الواجبات" actions={<Button variant="secondary">تقييم جماعي</Button>} />
      <div className="mentor-grid mentor-grid--assignments">
        <MentorPanel title="التسليمات">
          <Table
            rowKey={(r) => r.id}
            columns={[
              { key: 'student', header: 'الطالب', render: (r) => r.student },
              { key: 'assignment', header: 'الواجب', render: (r) => r.assignment },
              { key: 'submitted', header: 'وقت التسليم', render: (r) => r.submitted },
              { key: 'status', header: 'الحالة', render: (r) => <Badge tone={r.status === 'إعادة مراجعة' ? 'warning' : 'brand'}>{r.status}</Badge> },
            ]}
            rows={rows}
          />
          {!rows.length ? <MentorEmpty text="لا توجد تسليمات بانتظار التقييم." /> : null}
        </MentorPanel>
        <MentorPanel title="لوحة التقييم">
          <div className="mentor-submission-preview">معاينة ملف الطالب / ZIP / PDF</div>
          <InputField label="الدرجة من ٢٠" defaultValue="" />
          <TextAreaField label="ملاحظات للطالب" rows={4} defaultValue="" />
          <div className="mentor-inline-actions">
            <Button variant="secondary">إرجاع للتعديل</Button>
            <Button variant="primary">اعتماد التقييم</Button>
          </div>
        </MentorPanel>
      </div>
    </Container>
  )
}

export function MentorCertificates() {
  const { students } = useMentorData()
  const rows = students.map(studentRow)

  return (
    <Container>
      <PageHeader title="اعتماد الشهادات" />
      <MentorPanel title="طلاب مكتملو المتطلبات">
        <Table
          rowKey={(r) => r.id}
          columns={[
            { key: 'name', header: 'الطالب', render: (r) => r.name },
            { key: 'lessons', header: 'الدروس', render: () => <Badge tone="gray">بانتظار تحقق</Badge> },
            { key: 'quizzes', header: 'الاختبارات', render: () => <Badge tone="gray">بانتظار تحقق</Badge> },
            { key: 'assignments', header: 'الواجبات', render: () => <Badge tone="gray">بانتظار تحقق</Badge> },
            { key: 'project', header: 'المشروع', render: () => <Badge tone="gray">بانتظار تحقق</Badge> },
            { key: 'action', header: '', render: () => <Button size="sm" variant="primary">اعتماد الشهادة</Button> },
          ]}
          rows={rows}
        />
        {!rows.length ? <MentorEmpty text="لا يوجد طلاب مؤهلون للشهادة حالياً." /> : null}
      </MentorPanel>
    </Container>
  )
}

export function MentorEarnings() {
  const { students } = useMentorData()
  const rows = students.map(studentRow)

  return (
    <Container>
      <PageHeader title="لوحة الأرباح" actions={<Button variant="secondary">تصدير CSV</Button>} />
      <div className="mentor-stats mentor-stats--three">
        <StatCard icon={<Wallet size={18} strokeWidth={1.8} aria-hidden />} label="أرباح هذا الشهر" value={formatArCurrency(0)} />
        <StatCard icon={<TrendingUp size={18} strokeWidth={1.8} aria-hidden />} label="إجمالي الأرباح" value={formatArCurrency(0)} />
        <StatCard icon={<Hourglass size={18} strokeWidth={1.8} aria-hidden />} label="المدفوعات القادمة" value={formatArCurrency(0)} />
      </div>
      <div className="mentor-grid mentor-grid--earnings">
        <MentorPanel title="أرباح آخر ٦ أشهر">
          <div className="mentor-chart">
            <ResponsiveContainer>
              <BarChart data={EMPTY_EARNINGS}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(82,52,183,0.12)" />
                <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="value" fill="#9E59CD" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </MentorPanel>
        {/* بلا نسبة مكتوبة: `finance.mentorSharePct` إعداد يعدّله الأدمن
            (افتراضه ٤٠) ويعيده الباكند في `mentorSharePct`. تثبيت «٤٠٪» هنا
            يعرض على المرشد نسبةً خاطئة عن مستحقّاته إن غُيّر الإعداد. */}
        <MentorPanel title="تفصيل الإيرادات">
          <Table
            rowKey={(r) => r.id}
            columns={[
              { key: 'name', header: 'الطالب', render: (r) => r.name },
              { key: 'plan', header: 'الخطة', render: (r) => r.plan },
              { key: 'amount', header: 'المبلغ', render: () => formatArCurrency(0) },
              { key: 'share', header: 'حصتي', render: () => formatArCurrency(0) },
            ]}
            rows={rows}
          />
          {!rows.length ? <MentorEmpty text="لا توجد إيرادات مسجّلة لهذا المرشد حالياً." /> : null}
        </MentorPanel>
      </div>
    </Container>
  )
}

export function MentorProfile() {
  const user = useBackendUser()

  return (
    <Container>
      <PageHeader title="الملف الشخصي" />
      <div className="mentor-grid mentor-grid--profile">
        <MentorPanel title="بطاقة المرشد">
          <div className="mentor-profile-card">
            <Avatar name={user?.fullName ?? 'المرشد'} size="lg" />
            <h3>{user?.fullName ?? 'المرشد'}</h3>
            <p>مرشد في منصة إترا</p>
            <Badge tone="brand">مرشد معتمد</Badge>
          </div>
        </MentorPanel>
        <MentorPanel title="بيانات الحساب">
          <div className="mentor-form-grid">
            <InputField label="الاسم" defaultValue={user?.fullName ?? ''} />
            <InputField label="البريد الإلكتروني" defaultValue={user?.email ?? ''} />
            <InputField label="رقم الجوال" defaultValue="" />
            <InputField label="التخصص" defaultValue="" />
          </div>
          <TextAreaField label="نبذة مختصرة" rows={4} defaultValue="" />
          <Button variant="primary" style={{ marginTop: 14 }}>حفظ التغييرات</Button>
        </MentorPanel>
      </div>
    </Container>
  )
}
