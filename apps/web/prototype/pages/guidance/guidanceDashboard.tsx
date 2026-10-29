import { GUIDANCE_SESSION_PURPOSE_LABELS, type GuidanceSessionPurpose } from '@etra/validators'
import { Badge } from '../../components/Badge/Badge'
import { Button } from '../../components/Button/Button'
import { Card } from '../../components/Card/Card'
import { Container } from '../../components/Container/Container'
import { PageHeader } from '../../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../../components/ResourceState/ResourceState'
import {
  TASK_LABEL,
  daysLeftText,
  mentorTaskLink,
  nextActionButton,
  nextActionLink,
  waitingText,
  type MentorDashboard,
  type StudentDashboard,
} from '../../lib/guidanceDashboard'
import { remainingText } from '../../lib/guidanceInquiries'
import { riyadhDayLabel, riyadhTimeLabel } from '../../lib/guidanceIntro'
import { useBackendResource } from '../../lib/useBackendResource'
import './admin-guidance.css'

/**
 * لوحتا الطالب والمرشد (§34). الطالب يرى إجراءه التالي أولاً — وإن كان ينتظر فمن ينتظر
 * ولماذا — ثم ما حوله: المرحلة والجلسة والتغذية الراجعة والمدة والرصيد. والمرشد يبدأ
 * بطابور ما ينتظره مرتّباً بالأقدم.
 */

const ar = (n: number) => n.toLocaleString('ar-SA')
const purposeLabel = (purpose: string) => GUIDANCE_SESSION_PURPOSE_LABELS[purpose as GuidanceSessionPurpose] ?? 'جلسة'

const KIND_TONE = { ACT: 'brand', WAIT: 'info', DONE: 'success' } as const
const KIND_LABEL = { ACT: 'خطوتك الآن', WAIT: 'بانتظار', DONE: 'اكتمل' } as const

/** «الإجراء التالي» في بطاقة اشتراك الطالب. يحمّل بياناته وحده ولا يحجب البطاقة إن تعذّر. */
export function EnrollmentNextAction({ enrollmentId }: { enrollmentId: string }) {
  const dashboard = useBackendResource<StudentDashboard | null>({
    path: `/guidance/enrollments/${encodeURIComponent(enrollmentId)}/dashboard`,
    initial: null,
    isEmpty: (v) => v === null,
    errorMessage: 'تعذّر تحميل إجرائك التالي.',
  })
  const d = dashboard.data
  if (dashboard.status === 'loading') return <p className="guidance-admin__muted" role="status">جارٍ تحميل إجرائك التالي…</p>
  if (dashboard.status === 'error' && dashboard.errorStatus !== 404) return <div className="guidance-admin__alert" role="alert">
    تعذّر تحميل خطوتك التالية. يمكنك إعادة المحاولة أو استخدام روابط اشتراكك أدناه.
    <Button size="sm" variant="secondary" onClick={dashboard.retry}>أعد تحميل الخطوة التالية</Button>
  </div>
  if (!d) return null
  const { next } = d
  return (
    <div className="guidance-dashboard">
      <div className={`guidance-dashboard__next is-${next.kind.toLowerCase()}`}>
        <Badge tone={KIND_TONE[next.kind]}>{KIND_LABEL[next.kind]}</Badge>
        <strong>{next.title}</strong>
        <span>{next.detail}</span>
        <div>
          <Button variant={next.kind === 'ACT' ? 'primary' : 'secondary'} to={nextActionLink(enrollmentId, next)}>
            {nextActionButton(next)}
          </Button>
        </div>
      </div>
      <dl className="guidance-dashboard__facts">
        {d.progress.total > 0 ? (
          <div>
            <dt>المراحل</dt>
            <dd>
              {ar(d.progress.passed)} من {ar(d.progress.total)}
              {d.current ? ` · الآن: ${d.current.title}` : ''}
            </dd>
          </div>
        ) : null}
        <div>
          <dt>المدة</dt>
          <dd>{daysLeftText(d.duration)}</dd>
        </div>
        {d.session ? (
          <div>
            <dt>جلستك القادمة</dt>
            <dd>
              {purposeLabel(d.session.purpose)} — {riyadhDayLabel(d.session.startAt)}، {riyadhTimeLabel(d.session.startAt)}
            </dd>
          </div>
        ) : null}
        {d.feedback[0] ? (
          <div>
            <dt>آخر مراجعة</dt>
            <dd>
              {d.feedback[0].title}: {d.feedback[0].decision === 'CHANGES_REQUESTED' ? 'مطلوب تعديل' : d.feedback[0].decision === 'ASSESSED' ? 'قُيّم' : 'اجتيز'} ·{' '}
              {riyadhDayLabel(d.feedback[0].createdAt)}
            </dd>
          </div>
        ) : null}
        {d.skills.total > 0 ? (
          <div>
            <dt>مهارات مثبتة بدليل</dt>
            <dd>
              {ar(d.skills.measured)} من {ar(d.skills.total)}
            </dd>
          </div>
        ) : null}
      </dl>
    </div>
  )
}

// ─────────────────────────────── المرشد ───────────────────────────────

const EMPTY: MentorDashboard = { workload: { students: 0, pendingReviews: 0, openQuestions: 0, openRisks: 0, tasks: 0, sessionsToday: 0 }, tasks: [], sessionsToday: [] }

export function MentorGuidanceDashboardPage() {
  const dashboard = useBackendResource<MentorDashboard>({
    path: '/guidance/mentor/dashboard',
    initial: EMPTY,
    // اللوحة تُعرض ولو خلا الطابور: «لا شيء ينتظرك» جواب مفيد.
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل لوحة الإرشاد.',
  })

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="لوحة الإرشاد"
          subtitle="ما ينتظرك عند طلابك — الأقدم أولاً."
          actions={
            <div className="guidance-admin__actions">
              <Button variant="secondary" to="/mentor/guidance/students">طلابي</Button>
              <Button variant="secondary" to="/mentor/guidance/inquiries">أسئلة الطلاب</Button>
              <Button variant="secondary" to="/mentor/guidance/risk">متابعة الطلاب</Button>
              <Button variant="ghost" to="/mentor/guidance/sessions">مواعيدي</Button>
            </div>
          }
        />
        <DashboardResourceState state={dashboard} emptyTitle="لا بيانات" emptyDescription="" onRetry={dashboard.retry}>
          {(d) => (
            <>
              <dl className="guidance-dashboard__stats">
                <div>
                  <dt>طلابي القائمون</dt>
                  <dd>{ar(d.workload.students)}</dd>
                </div>
                <div>
                  <dt>ينتظر إجراءً مني</dt>
                  <dd>{ar(d.workload.tasks)}</dd>
                </div>
                <div>
                  <dt>مراجعات منتظرة</dt>
                  <dd>{ar(d.workload.pendingReviews)}</dd>
                </div>
                <div>
                  <dt>أسئلة تنتظر ردّي</dt>
                  <dd>{ar(d.workload.openQuestions)}</dd>
                </div>
                <div>
                  <dt>طلاب يحتاجون متابعة</dt>
                  <dd>{ar(d.workload.openRisks)}</dd>
                </div>
                <div>
                  <dt>جلسات اليوم</dt>
                  <dd>{ar(d.workload.sessionsToday)}</dd>
                </div>
              </dl>

              <Card className="guidance-editor__section">
                <h2 style={{ margin: 0, fontSize: 17 }}>طابور الإجراءات</h2>
                {d.tasks.length === 0 ? (
                  <p className="guidance-admin__notice" role="status">لا شيء ينتظرك الآن.</p>
                ) : (
                  <ul className="guidance-dashboard__tasks">
                    {d.tasks.map((task, i) => (
                      <li key={`${task.enrollmentId}:${task.type}:${task.submissionId ?? task.inquiryId ?? task.riskFlagId ?? i}`}>
                        <div className="guidance-dashboard__task">
                          <div className="guidance-admin__actions">
                            <Badge tone={task.urgent ? 'error' : task.type === 'REMEDIAL' ? 'warning' : task.type === 'REVIEW' ? 'brand' : 'info'}>{TASK_LABEL[task.type]}</Badge>
                            <strong>{task.student.fullName}</strong>
                          </div>
                          <span>{task.title}</span>
                          <span className="guidance-admin__muted">
                            {task.trackTitle} ·{' '}
                            {task.remainingMinutes !== undefined
                              ? `مهلة الردّ: ${remainingText({ remainingMinutes: task.remainingMinutes, overdue: task.remainingMinutes < 0 || (task.remainingMinutes === 0 && Boolean(task.urgent)) })}`
                              : waitingText(task.waitingHours)}
                          </span>
                        </div>
                        <Button size="sm" variant="primary" to={mentorTaskLink(task)}>افتح</Button>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <Card className="guidance-editor__section">
                <h2 style={{ margin: 0, fontSize: 17 }}>جلسات اليوم</h2>
                {d.sessionsToday.length === 0 ? (
                  <p className="guidance-admin__muted">لا جلسات محجوزة اليوم.</p>
                ) : (
                  <ul className="guidance-dashboard__tasks">
                    {d.sessionsToday.map((s) => (
                      <li key={s.id}>
                        <div className="guidance-dashboard__task">
                          <strong>{s.student.fullName}</strong>
                          <span>
                            {purposeLabel(s.purpose)} — {riyadhTimeLabel(s.startAt)}
                          </span>
                        </div>
                        <Button size="sm" variant="secondary" to="/mentor/guidance/sessions">التفاصيل</Button>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </>
          )}
        </DashboardResourceState>
      </div>
    </Container>
  )
}
