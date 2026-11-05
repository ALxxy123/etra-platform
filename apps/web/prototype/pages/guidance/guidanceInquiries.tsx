import { useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { GUIDANCE_INQUIRY_STATUS_LABELS, type GuidanceInquiryStatus } from '@etra/validators'
import { Badge } from '../../components/Badge/Badge'
import { Button } from '../../components/Button/Button'
import { Card } from '../../components/Card/Card'
import { Container } from '../../components/Container/Container'
import { InputField, SelectField, TextAreaField } from '../../components/InputField/InputField'
import { PageHeader } from '../../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../../components/ResourceState/ResourceState'
import { backendPost } from '../../lib/backendClient'
import {
  INQUIRY_TONE,
  MESSAGE_KIND_LABEL,
  WORK_HOURS_NOTE,
  workHoursNote,
  packageNote,
  remainingText,
  studentSlaText,
  workDuration,
  type InquirySummary,
  type InquiryThread,
  type StudentInquiries,
} from '../../lib/guidanceInquiries'
import { riyadhDayLabel, riyadhTimeLabel } from '../../lib/guidanceIntro'
import { useBackendResource } from '../../lib/useBackendResource'
import { useAction } from './GuidanceReviewParts'
import './admin-guidance.css'
import { confirmDialog } from '../../components/ConfirmDialog/ConfirmDialog'

/**
 * أسئلة الطالب لمرشده بمستوى خدمة معلن (§32). الباقة تحدّد عمّ يسأل الطالب ومتى يُجاب،
 * والمهلة بساعات العمل تُعرض بموعدها المحسوب. طلب المرشد معلومةً يوقف العدّاد — ويُقال
 * ذلك للطرفين صراحة.
 */

const ar = (n: number) => n.toLocaleString('ar-SA')
const when = (iso: string) => `${riyadhDayLabel(iso)}، ${riyadhTimeLabel(iso)}`

/** للمرشد والمشرف الحالة من جهتهما: «بانتظار ردّك» في القاموس مكتوبة للطالب. */
const STAFF_STATUS: Record<GuidanceInquiryStatus, string> = {
  WAITING_MENTOR: 'بانتظار الإجابة',
  WAITING_STUDENT: 'بانتظار معلومة من الطالب',
  ANSWERED: 'أُجيب',
  CLOSED: 'أغلقه الطالب',
}

function Messages({ thread, viewer }: { thread: InquiryThread; viewer: 'STUDENT' | 'STAFF' }) {
  return (
    <ol className="guidance-inquiry__messages" aria-label="رسائل السؤال">
      {thread.messages.map((m) => {
        const mine = viewer === 'STUDENT' ? m.from === 'STUDENT' : m.from === 'MENTOR'
        const author = m.from === 'STUDENT' ? (viewer === 'STUDENT' ? 'أنت' : thread.student.fullName) : (thread.mentor ?? 'المرشد')
        return (
          <li key={m.id} className={mine ? 'is-mine' : ''}>
            <div className="guidance-inquiry__meta">
              <strong>{author}</strong>
              <span>
                {MESSAGE_KIND_LABEL[m.kind]} · {when(m.createdAt)}
              </span>
            </div>
            <p className="guidance-progress__text">{m.body}</p>
          </li>
        )
      })}
    </ol>
  )
}

// ─────────────────────────────── الطالب ───────────────────────────────

export function StudentGuidanceInquiriesPage() {
  const { enrollmentId = '' } = useParams()
  const [search] = useSearchParams()
  const base = `/student/guidance/${encodeURIComponent(enrollmentId)}`
  const api = `/guidance/enrollments/${encodeURIComponent(enrollmentId)}/inquiries`
  const overview = useBackendResource<StudentInquiries | null>({
    path: api,
    initial: null,
    isEmpty: (v) => v === null,
    errorMessage: 'تعذّر تحميل أسئلتك.',
  })
  const { busy, act, messages } = useAction(overview.retry)
  // حالة النموذج فوق حالة التحميل: رفض الخادم لا يمحو ما كتبه الطالب.
  const [milestoneId, setMilestoneId] = useState(search.get('milestone') ?? '')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="أسئلتي لمرشدي"
          subtitle={overview.data ? (overview.data.package.included ? `${overview.data.trackTitle} — بين الجلسات، بمهلة ردّ معلنة.` : overview.data.trackTitle) : undefined}
          actions={
            <div className="guidance-admin__actions">
              <Button variant="secondary" to={`${base}/milestones`}>مراحلي</Button>
              <Button variant="secondary" to={base}>جلساتي</Button>
              <Button variant="ghost" to="/student/guidance">إرشادي</Button>
            </div>
          }
        />
        {messages}
        <DashboardResourceState state={overview} emptyTitle="الاشتراك غير موجود" emptyDescription="عُد إلى «إرشادي»." onRetry={overview.retry}>
          {(o) => {
            if (!o) return null
            return (
              <>
                <Card className="guidance-editor__section">
                  <h2 style={{ margin: 0, fontSize: 17 }}>اسأل مرشدك</h2>
                  <p className="guidance-admin__muted">{packageNote(o.package, o.businessCalendar)}</p>
                  {o.canAsk ? (
                    <>
                      <SelectField
                        id="iq-milestone"
                        label={o.package.direct ? 'المرحلة (اختياري)' : 'المرحلة التي يخصّها سؤالك'}
                        value={milestoneId}
                        onChange={(e) => setMilestoneId(e.target.value)}
                      >
                        <option value="">{o.package.direct ? 'سؤال عام — بلا مرحلة' : 'اختر المرحلة'}</option>
                        {o.milestones.map((m) => (
                          <option key={m.milestoneId} value={m.milestoneId}>{m.title}</option>
                        ))}
                      </SelectField>
                      <InputField id="iq-subject" label="عنوان السؤال" value={subject} onChange={(e) => setSubject(e.target.value)} />
                      <TextAreaField
                        id="iq-body"
                        label="سؤالك"
                        hint="ما حاولته، وما حدث، وما توقّعته — سؤال مكتمل يُجاب من أول ردّ."
                        value={body}
                        onChange={(e) => setBody(e.target.value)}
                      />
                      <div>
                        <Button
                          variant="primary"
                          disabled={busy}
                          onClick={() =>
                            act(async () => {
                              await backendPost(api, { subject, body, ...(milestoneId ? { milestoneId } : {}) })
                              setSubject('')
                              setBody('')
                              return 'أُرسل سؤالك لمرشدك. موعد الردّ محسوب بساعات العمل ويظهر مع السؤال.'
                            })
                          }
                        >
                          أرسل السؤال
                        </Button>
                      </div>
                    </>
                  ) : o.package.included ? (
                    <p className="guidance-editor__readonly">
                      {o.openLimit.open >= o.openLimit.max
                        ? `لديك ${ar(o.openLimit.open)} أسئلة مفتوحة — الحدّ ${ar(o.openLimit.max)}. أغلق ما أُجيب منها أو انتظر الردّ.`
                        : 'تُفتح الأسئلة مع مرشدك أثناء مدة باقتك وبعد اعتماد خطتك.'}
                    </p>
                  ) : null}
                </Card>

                <Card className="guidance-editor__section">
                  <h2 style={{ margin: 0, fontSize: 17 }}>أسئلتي</h2>
                  {o.inquiries.length === 0 ? (
                    <p className="guidance-admin__muted">لا أسئلة بعد.</p>
                  ) : (
                    <ul className="guidance-dashboard__tasks">
                      {o.inquiries.map((q) => (
                        <li key={q.id}>
                          <div className="guidance-dashboard__task">
                            <div className="guidance-admin__actions">
                              <Badge tone={INQUIRY_TONE[q.status]}>{GUIDANCE_INQUIRY_STATUS_LABELS[q.status]}</Badge>
                              <strong>{q.subject}</strong>
                            </div>
                            {q.milestoneTitle ? <span className="guidance-admin__muted">{q.milestoneTitle}</span> : null}
                            <span>{studentSlaText(q, q.sla.dueAt ? when(q.sla.dueAt) : null)}</span>
                          </div>
                          <Button size="sm" variant={q.status === 'WAITING_STUDENT' ? 'primary' : 'secondary'} to={`${base}/inquiries/${q.id}`}>
                            {q.status === 'WAITING_STUDENT' ? 'أجب مرشدك' : 'افتح'}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </>
            )
          }}
        </DashboardResourceState>
      </div>
    </Container>
  )
}

export function StudentGuidanceInquiryPage() {
  const { enrollmentId = '', inquiryId = '' } = useParams()
  const base = `/student/guidance/${encodeURIComponent(enrollmentId)}`
  const api = `/guidance/inquiries/${encodeURIComponent(inquiryId)}`
  const thread = useBackendResource<InquiryThread | null>({
    path: api,
    initial: null,
    isEmpty: (v) => v === null,
    errorMessage: 'تعذّر تحميل السؤال.',
  })
  const { busy, act, messages } = useAction(thread.retry)
  const [body, setBody] = useState('')

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title={thread.data?.subject ?? 'السؤال'}
          subtitle={thread.data ? studentSlaText(thread.data, thread.data.sla.dueAt ? when(thread.data.sla.dueAt) : null) : undefined}
          actions={<Button variant="secondary" to={`${base}/inquiries`}>أسئلتي</Button>}
        />
        {messages}
        <DashboardResourceState state={thread} emptyTitle="السؤال غير موجود" emptyDescription="عُد إلى أسئلتك." onRetry={thread.retry}>
          {(t) => {
            if (!t) return null
            const closed = t.status === 'CLOSED'
            return (
              <>
                <Card className="guidance-editor__section">
                  <div className="guidance-editor__section-head">
                    <h2>{t.milestoneTitle ?? 'سؤال عام'}</h2>
                    <Badge tone={INQUIRY_TONE[t.status]}>{GUIDANCE_INQUIRY_STATUS_LABELS[t.status]}</Badge>
                  </div>
                  <p className="guidance-admin__muted">
                    مهلة الردّ في باقتك {ar(t.sla.hours)} ساعة عمل. {workHoursNote(t.sla.calendar)}
                  </p>
                  <Messages thread={t} viewer="STUDENT" />
                </Card>
                {!closed && t.canMessage ? (
                  <Card className="guidance-editor__section">
                    <h2 style={{ margin: 0, fontSize: 17 }}>{t.status === 'WAITING_STUDENT' ? 'أجب مرشدك' : 'أضف متابعة'}</h2>
                    {t.status === 'WAITING_STUDENT' ? (
                      <p className="guidance-admin__muted">مرشدك ينتظر هذه المعلومة ليجيب — مهلة الردّ تُستأنف حين ترسلها.</p>
                    ) : null}
                    <TextAreaField id="iq-reply" label="رسالتك" value={body} onChange={(e) => setBody(e.target.value)} />
                    <div className="guidance-admin__actions">
                      <Button
                        variant="primary"
                        disabled={busy}
                        onClick={() =>
                          act(async () => {
                            await backendPost(`${api}/messages`, { body })
                            setBody('')
                            return 'أُرسلت رسالتك لمرشدك.'
                          })
                        }
                      >
                        أرسل
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={busy}
                        onClick={async () => {
                          if (!(await confirmDialog('إغلاق السؤال؟ لا تُضاف إليه رسائل بعدها.'))) return
                          void act(async () => {
                            await backendPost(`${api}/close`, {})
                            return 'أُغلق السؤال.'
                          })
                        }}
                      >
                        تمّ — أغلق السؤال
                      </Button>
                    </div>
                  </Card>
                ) : null}
              </>
            )
          }}
        </DashboardResourceState>
      </div>
    </Container>
  )
}

// ─────────────────────────────── المرشد ───────────────────────────────

function SlaBadge({ inquiry }: { inquiry: InquirySummary }) {
  if (inquiry.status !== 'WAITING_MENTOR') return null
  const { sla } = inquiry
  return <Badge tone={sla.overdue ? 'error' : sla.escalated ? 'warning' : 'gray'}>{remainingText(sla)}</Badge>
}

function StaffList({ rows, link, withMentor }: { rows: InquirySummary[]; link: (q: InquirySummary) => string; withMentor?: boolean }) {
  return (
    <ul className="guidance-dashboard__tasks">
      {rows.map((q) => (
        <li key={q.id}>
          <div className="guidance-dashboard__task">
            <div className="guidance-admin__actions">
              <Badge tone={INQUIRY_TONE[q.status]}>{STAFF_STATUS[q.status]}</Badge>
              <SlaBadge inquiry={q} />
              <strong>{q.subject}</strong>
            </div>
            <span>
              {q.student.fullName}
              {withMentor ? ` · المرشد: ${q.mentor ?? '—'}` : ''}
              {q.milestoneTitle ? ` · ${q.milestoneTitle}` : ''}
            </span>
            <span className="guidance-admin__muted">
              {q.trackTitle} · مهلة {ar(q.sla.hours)} ساعة عمل
              {q.sla.dueAt ? ` · الموعد ${when(q.sla.dueAt)}` : ''}
              {q.sla.firstResponseMinutes !== null ? ` · أول ردّ بعد ${workDuration(q.sla.firstResponseMinutes)}` : ''}
              {q.sla.breached ? ' · تجاوز المهلة' : ''}
            </span>
          </div>
          <Button size="sm" variant={q.status === 'WAITING_MENTOR' && !withMentor ? 'primary' : 'secondary'} to={link(q)}>
            {q.status === 'WAITING_MENTOR' && !withMentor ? 'أجب' : 'افتح'}
          </Button>
        </li>
      ))}
    </ul>
  )
}

export function MentorGuidanceInquiriesPage() {
  const list = useBackendResource<InquirySummary[]>({
    path: '/guidance/mentor/inquiries',
    initial: [],
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل أسئلة طلابك.',
  })
  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="أسئلة الطلاب"
          subtitle={`ما ينتظر إجابتك أولاً بأقرب موعد. ${WORK_HOURS_NOTE}`}
          actions={<Button variant="secondary" to="/mentor/guidance">لوحة الإرشاد</Button>}
        />
        <DashboardResourceState state={list} emptyTitle="لا أسئلة من طلابك" emptyDescription="تظهر هنا أسئلة طلابك المعيَّنين لك فور إرسالها." onRetry={list.retry}>
          {(rows) => (
            <Card className="guidance-editor__section">
              <StaffList rows={rows} link={(q) => `/mentor/guidance/inquiries/${q.id}`} />
            </Card>
          )}
        </DashboardResourceState>
      </div>
    </Container>
  )
}

export function MentorGuidanceInquiryPage() {
  return <StaffInquiryPage role="MENTOR" />
}

export function AdminGuidanceInquiryPage() {
  return <StaffInquiryPage role="ADMIN" />
}

function StaffInquiryPage({ role }: { role: 'MENTOR' | 'ADMIN' }) {
  const { inquiryId = '' } = useParams()
  const mentor = role === 'MENTOR'
  const api = `/guidance/mentor/inquiries/${encodeURIComponent(inquiryId)}`
  const thread = useBackendResource<InquiryThread | null>({
    path: api,
    initial: null,
    isEmpty: (v) => v === null,
    errorMessage: 'تعذّر تحميل السؤال.',
  })
  const { busy, act, messages } = useAction(thread.retry)
  // النص فوق حالة التحميل: رفض الخادم لا يمحو ما كتبه المرشد.
  const [body, setBody] = useState('')

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title={thread.data?.subject ?? 'السؤال'}
          subtitle={thread.data ? `${thread.data.student.fullName} — ${thread.data.trackTitle}${thread.data.milestoneTitle ? ` · ${thread.data.milestoneTitle}` : ''}` : undefined}
          actions={
            mentor ? (
              <Button variant="secondary" to="/mentor/guidance/inquiries">أسئلة الطلاب</Button>
            ) : (
              <Button variant="secondary" to="/admin/guidance/inquiries">أسئلة الإرشاد</Button>
            )
          }
        />
        {messages}
        <DashboardResourceState state={thread} emptyTitle="السؤال غير موجود" emptyDescription="عُد إلى القائمة." onRetry={thread.retry}>
          {(t) => {
            if (!t) return null
            const waiting = t.status === 'WAITING_MENTOR'
            const canReply = mentor && t.canMessage && (waiting || t.status === 'ANSWERED')
            return (
              <>
                <Card className="guidance-editor__section">
                  <div className="guidance-editor__section-head">
                    <h2>{t.milestoneTitle ?? 'سؤال عام'}</h2>
                    <div className="guidance-admin__actions">
                      <SlaBadge inquiry={t} />
                      <Badge tone={INQUIRY_TONE[t.status]}>{STAFF_STATUS[t.status]}</Badge>
                    </div>
                  </div>
                  <p className="guidance-admin__muted">
                    مهلة الردّ {ar(t.sla.hours)} ساعة عمل
                    {t.sla.dueAt ? ` — الموعد ${when(t.sla.dueAt)}` : ''}
                    {t.sla.firstResponseMinutes !== null ? ` — أول ردّ بعد ${workDuration(t.sla.firstResponseMinutes)}` : ''}
                    {!mentor && t.mentor ? ` — المرشد: ${t.mentor}` : ''}
                    {t.sla.breached ? ' — تجاوز المهلة' : ''}. {workHoursNote(t.sla.calendar)}
                  </p>
                  <Messages thread={t} viewer="STAFF" />
                </Card>
                {canReply ? (
                  <Card className="guidance-editor__section">
                    <h2 style={{ margin: 0, fontSize: 17 }}>{waiting ? 'ردّك' : 'توضيح إضافي'}</h2>
                    <TextAreaField
                      id="iq-answer"
                      label="رسالتك للطالب"
                      hint={waiting ? 'إجابة مفيدة تُنهي المهلة. إن احتجت معلومة لتجيب فاطلبها — يتوقف العدّاد حتى يردّ الطالب.' : undefined}
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                    />
                    <div className="guidance-admin__actions">
                      <Button
                        variant="primary"
                        disabled={busy}
                        onClick={() =>
                          act(async () => {
                            await backendPost(`${api}/reply`, { body })
                            setBody('')
                            return 'أُرسلت إجابتك للطالب.'
                          })
                        }
                      >
                        أرسل الإجابة
                      </Button>
                      {waiting ? (
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() =>
                            act(async () => {
                              await backendPost(`${api}/request-info`, { body })
                              setBody('')
                              return 'طُلبت المعلومة من الطالب وتوقّف عدّاد المهلة حتى يردّ.'
                            })
                          }
                        >
                          اطلب معلومة من الطالب
                        </Button>
                      ) : null}
                    </div>
                  </Card>
                ) : null}
              </>
            )
          }}
        </DashboardResourceState>
      </div>
    </Container>
  )
}

// ─────────────────────────────── الأدمن ───────────────────────────────

export function AdminGuidanceInquiriesPage() {
  const list = useBackendResource<InquirySummary[]>({
    path: '/guidance/admin/inquiries',
    initial: [],
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل أسئلة الإرشاد.',
  })
  const [onlyLate, setOnlyLate] = useState(false)
  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader title="أسئلة الإرشاد" subtitle={`أسئلة الطلاب لمرشديهم بحال مهلتها — تدخّل قبل تجاوزها. ${WORK_HOURS_NOTE}`} />
        <label className="guidance-editor__checks">
          <input type="checkbox" checked={onlyLate} onChange={(e) => setOnlyLate(e.target.checked)} />
          ما اقترب من مهلته أو تجاوزها فقط
        </label>
        <DashboardResourceState state={list} emptyTitle="لا أسئلة بعد" emptyDescription="تظهر هنا أسئلة الطلاب لمرشديهم." onRetry={list.retry}>
          {(rows) => {
            const shown = onlyLate ? rows.filter((q) => q.sla.breached || q.sla.overdue || (q.status === 'WAITING_MENTOR' && q.sla.escalated)) : rows
            return (
              <Card className="guidance-editor__section">
                {shown.length === 0 ? (
                  <p className="guidance-admin__notice" role="status">لا سؤال متأخر أو قريب من مهلته.</p>
                ) : (
                  <StaffList rows={shown} withMentor link={(q) => `/admin/guidance/inquiries/${q.id}`} />
                )}
              </Card>
            )
          }}
        </DashboardResourceState>
      </div>
    </Container>
  )
}
