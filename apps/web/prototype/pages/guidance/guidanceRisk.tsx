import { useState } from 'react'
import {
  GUIDANCE_ENROLLMENT_STATUS_LABELS,
  GUIDANCE_MENTOR_STATUS_LABELS,
  GUIDANCE_RISK_INTERVENTIONS,
  GUIDANCE_RISK_INTERVENTION_LABELS,
  GUIDANCE_RISK_SEVERITY_LABELS,
  GUIDANCE_RISK_TYPE_LABELS,
  type GuidanceRiskIntervention,
} from '@etra/validators'
import { Badge } from '../../components/Badge/Badge'
import { Button } from '../../components/Button/Button'
import { Card } from '../../components/Card/Card'
import { Container } from '../../components/Container/Container'
import { InputField, SelectField, TextAreaField } from '../../components/InputField/InputField'
import { PageHeader } from '../../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../../components/ResourceState/ResourceState'
import { backendPost } from '../../lib/backendClient'
import { riyadhDayLabel } from '../../lib/guidanceIntro'
import {
  LOAD_LABEL,
  LOAD_TONE,
  SEAT_LABEL,
  SEAT_TONE,
  SEVERITY_TONE,
  costText,
  hoursText,
  minFollowUpDay,
  money,
  oldestReviewText,
  ownerName,
  seatsText,
  slaRateText,
  splitFlags,
  type GuidanceOverview,
  type RiskFlag,
} from '../../lib/guidanceRisk'
import { useBackendResource } from '../../lib/useBackendResource'
import { useAction } from './GuidanceReviewParts'
import { GuidanceSetupChecklist, type GuidanceSetupStatus } from './guidanceSetup'
import './admin-guidance.css'

/**
 * تنبيهات التعثّر للفريق (§33) ولوحة الإدارة (§34). التنبيه إشارة لا حكم على الطالب: سببه
 * ودليله ومالك إجرائه وموعد متابعته، ويُغلق بتوثيق التدخّل. لا صفحة للطالب من هذا كله.
 */

const ar = (n: number) => n.toLocaleString('ar-SA')

type Mode = 'resolve' | 'follow-up'

function FlagCard({ flag, admin, onAct }: { flag: RiskFlag; admin: boolean; onAct?: (mode: Mode) => void }) {
  const open = flag.status === 'OPEN'
  return (
    <div className="guidance-risk__flag">
      <div className="guidance-admin__actions">
        <Badge tone={open ? SEVERITY_TONE[flag.severity] : 'gray'}>{GUIDANCE_RISK_TYPE_LABELS[flag.type]}</Badge>
        {open ? <Badge tone={SEVERITY_TONE[flag.severity]}>{GUIDANCE_RISK_SEVERITY_LABELS[flag.severity]}</Badge> : <Badge tone="success">أُغلق</Badge>}
        {flag.followUpDue ? <Badge tone="info">حان موعد المتابعة</Badge> : null}
      </div>
      <strong>{flag.student.fullName}</strong>
      <span>{flag.reason}</span>
      <span className="guidance-admin__muted">
        {flag.trackTitle} · فُتح {riyadhDayLabel(flag.createdAt)}
        {admin ? ` · مالك الإجراء: ${ownerName(flag)}` : ''}
      </span>
      <dl className="guidance-risk__evidence">
        {flag.evidence.map((e) => (
          <div key={e.label}>
            <dt>{e.label}</dt>
            <dd>{e.value}</dd>
          </div>
        ))}
      </dl>
      {open ? (
        <p className="guidance-admin__muted">
          المتابعة: {riyadhDayLabel(flag.followUpAt)}
          {flag.followUpNote ? ` — ${flag.followUpNote}` : ''}
        </p>
      ) : (
        <p className="guidance-editor__readonly">
          {flag.intervention ? GUIDANCE_RISK_INTERVENTION_LABELS[flag.intervention] : 'تدخّل'}: {flag.resolutionNote}
          {flag.resolvedBy && flag.resolvedAt ? ` — ${flag.resolvedBy.fullName}، ${riyadhDayLabel(flag.resolvedAt)}` : ''}
        </p>
      )}
      <div className="guidance-admin__actions">
        {onAct ? (
          <>
            <Button size="sm" variant="primary" onClick={() => onAct('resolve')}>وثّق التدخّل وأغلق</Button>
            <Button size="sm" variant="secondary" onClick={() => onAct('follow-up')}>أجّل المتابعة</Button>
          </>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          to={admin ? `/admin/guidance/enrollments/${flag.enrollmentId}/report` : `/mentor/guidance/students/${flag.enrollmentId}`}
        >
          {admin ? 'تقرير الطالب' : 'رحلة الطالب'}
        </Button>
      </div>
    </div>
  )
}

function RiskBoard({ admin }: { admin: boolean }) {
  const flags = useBackendResource<RiskFlag[]>({
    path: admin ? '/guidance/admin/risk-flags' : '/guidance/mentor/risk-flags',
    initial: [],
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل تنبيهات المتابعة.',
  })
  const { busy, act, messages } = useAction(flags.retry)
  // حالة النموذج فوق حالة التحميل: رفض الخادم لا يمحو ما كتبه المرشد.
  const [active, setActive] = useState<{ id: string; mode: Mode } | null>(null)
  const [intervention, setIntervention] = useState<GuidanceRiskIntervention>('REMINDER')
  const [note, setNote] = useState('')
  const [day, setDay] = useState('')
  const [onlyHigh, setOnlyHigh] = useState(false)

  const pick = (id: string, mode: Mode) => {
    setActive({ id, mode })
    setNote('')
    setDay('')
  }
  const done = (message: string) => {
    setActive(null)
    setNote('')
    return message
  }

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title={admin ? 'تعثّر الإرشاد' : 'طلاب يحتاجون متابعة'}
          subtitle="إشارات للفريق لا حكم على الطالب — يُغلق التنبيه بعد معالجة سببه وتوثيق ما فُعل."
          actions={
            admin ? (
              <div className="guidance-admin__actions">
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    act(async () => {
                      const r = await backendPost<{ scanned: number; opened: number; escalated: number }>('/guidance/admin/risk-flags/scan', {})
                      return `اكتمل الفحص — اشتراكات نشطة: ${ar(r.scanned)} · تنبيهات جديدة: ${ar(r.opened)} · ارتفعت درجتها: ${ar(r.escalated)}.`
                    })
                  }
                >
                  افحص الآن
                </Button>
                <Button variant="ghost" to="/admin/guidance/overview">لوحة الإرشاد</Button>
              </div>
            ) : (
              <Button variant="secondary" to="/mentor/guidance">لوحة الإرشاد</Button>
            )
          }
        />
        {/* والنموذج مفتوح تظهر الرسالة بجواره — لا في رأس صفحة طويلة. */}
        {active ? null : messages}
        {admin ? (
          <label className="guidance-editor__checks">
            <input type="checkbox" checked={onlyHigh} onChange={(e) => setOnlyHigh(e.target.checked)} />
            ما يحتاج تدخّلاً أو حان موعد متابعته فقط
          </label>
        ) : null}
        <DashboardResourceState
          state={flags}
          emptyTitle="لا تنبيهات"
          emptyDescription={admin ? 'تظهر هنا تنبيهات تعثّر طلاب الإرشاد فور اكتشافها.' : 'لا طالب من طلابك يحتاج متابعة الآن.'}
          onRetry={flags.retry}
        >
          {(rows) => {
            const { open, resolved } = splitFlags(rows)
            const shown = onlyHigh ? open.filter((f) => f.severity === 'HIGH' || f.followUpDue) : open
            return (
              <>
                <Card className="guidance-editor__section">
                  <h2 style={{ margin: 0, fontSize: 17 }}>مفتوحة ({ar(shown.length)})</h2>
                  {shown.length === 0 ? (
                    <p className="guidance-admin__notice" role="status">لا تنبيه مفتوح.</p>
                  ) : (
                    <ul className="guidance-risk__list">
                      {shown.map((flag) => (
                        <li key={flag.id}>
                          <FlagCard flag={flag} admin={admin} onAct={(mode) => pick(flag.id, mode)} />
                          {active?.id === flag.id && active.mode === 'resolve' ? (
                            <div className="guidance-risk__form">
                              <SelectField
                                id="risk-intervention"
                                label="التدخّل الذي تمّ"
                                value={intervention}
                                onChange={(e) => setIntervention(e.target.value as GuidanceRiskIntervention)}
                              >
                                {GUIDANCE_RISK_INTERVENTIONS.map((i) => (
                                  <option key={i} value={i}>{GUIDANCE_RISK_INTERVENTION_LABELS[i]}</option>
                                ))}
                              </SelectField>
                              <TextAreaField
                                id="risk-note"
                                label="ما فعلته وما اتفقتما عليه"
                                hint="يبقى في سجل الاشتراك للفريق — الطالب لا يراه."
                                value={note}
                                onChange={(e) => setNote(e.target.value)}
                              />
                              {messages}
                              <div className="guidance-admin__actions">
                                <Button
                                  variant="primary"
                                  disabled={busy}
                                  onClick={() =>
                                    act(async () => {
                                      await backendPost(`/guidance/mentor/risk-flags/${flag.id}/resolve`, { intervention, note })
                                      return done('أُغلق التنبيه ووُثّق التدخّل.')
                                    })
                                  }
                                >
                                  أغلق التنبيه
                                </Button>
                                <Button variant="ghost" disabled={busy} onClick={() => setActive(null)}>تراجع</Button>
                              </div>
                            </div>
                          ) : null}
                          {active?.id === flag.id && active.mode === 'follow-up' ? (
                            <div className="guidance-risk__form">
                              <InputField
                                id="risk-followup-day"
                                type="date"
                                label="يوم المتابعة القادم"
                                hint="خلال ثلاثين يوماً. إن عولج السبب فأغلق التنبيه بدل تأجيله."
                                min={minFollowUpDay()}
                                value={day}
                                onChange={(e) => setDay(e.target.value)}
                              />
                              <TextAreaField id="risk-followup-note" label="ما تمّ حتى الآن" value={note} onChange={(e) => setNote(e.target.value)} />
                              {messages}
                              <div className="guidance-admin__actions">
                                <Button
                                  variant="primary"
                                  disabled={busy}
                                  onClick={() =>
                                    act(async () => {
                                      await backendPost(`/guidance/mentor/risk-flags/${flag.id}/follow-up`, { followUpOn: day, note })
                                      return done('أُجّلت المتابعة وسُجّل ما تمّ.')
                                    })
                                  }
                                >
                                  احفظ موعد المتابعة
                                </Button>
                                <Button variant="ghost" disabled={busy} onClick={() => setActive(null)}>تراجع</Button>
                              </div>
                            </div>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
                {resolved.length > 0 ? (
                  <Card className="guidance-editor__section">
                    <h2 style={{ margin: 0, fontSize: 17 }}>أُغلقت مؤخراً</h2>
                    <ul className="guidance-risk__list">
                      {resolved.map((flag) => (
                        <li key={flag.id}>
                          <FlagCard flag={flag} admin={admin} />
                        </li>
                      ))}
                    </ul>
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

export function MentorGuidanceRiskPage() {
  return <RiskBoard admin={false} />
}

export function AdminGuidanceRiskPage() {
  return <RiskBoard admin />
}

// ─────────────────────────────── لوحة الإدارة ───────────────────────────────

const LIVE = ['PENDING_MATCH', 'DIAGNOSIS', 'ACTIVE', 'PAUSED'] as const

export function AdminGuidanceOverviewPage() {
  // The checklist is readable while the service switch is off; the overview is not,
  // so it is only requested once the service runs (no error box before setup).
  const setup = useBackendResource<GuidanceSetupStatus | null>({
    path: '/guidance/admin/setup',
    initial: null,
    isEmpty: (v) => v === null,
    errorMessage: 'تعذّر تحميل خطوات التجهيز.',
  })
  const serviceEnabled = setup.status === 'success' && !!setup.data?.counts.serviceEnabled
  const overview = useBackendResource<GuidanceOverview | null>({
    path: serviceEnabled ? '/guidance/admin/overview' : null,
    initial: null,
    isEmpty: (v) => v === null,
    errorMessage: 'تعذّر تحميل لوحة الإرشاد.',
  })

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="لوحة الإرشاد"
          subtitle="ما ينتظر قراراً، والسعة، والتعثّر، ومستوى الخدمة — من بيانات الرحلة كما هي."
          actions={serviceEnabled ? (
            <div className="guidance-admin__actions">
              <Button variant="secondary" to="/admin/guidance/matching">المطابقة</Button>
              <Button variant="secondary" to="/admin/guidance/risk">المتابعة</Button>
              <Button variant="ghost" to="/admin/guidance/inquiries">الأسئلة</Button>
            </div>
          ) : undefined}
        />
        {setup.status === 'error' && (
          <DashboardResourceState state={setup} emptyTitle="" emptyDescription="" onRetry={setup.retry}>{() => null}</DashboardResourceState>
        )}
        <GuidanceSetupChecklist setup={setup} />
        {serviceEnabled && <DashboardResourceState state={overview} emptyTitle="لا بيانات" emptyDescription="" onRetry={overview.retry}>
          {(o) => {
            if (!o) return null
            const live = o.enrollments.filter((e) => (LIVE as readonly string[]).includes(e.status)).reduce((sum, e) => sum + e.count, 0)
            const decisions = [
              { count: o.attention.awaitingMatch, text: 'اشتراك بانتظار تعيين مرشد', to: '/admin/guidance/matching' },
              { count: o.attention.openAppeals, text: 'اعتراض ينتظر البتّ', to: '/admin/guidance/appeals' },
              { count: o.risk.high, text: 'طالب يحتاج تدخّلاً', to: '/admin/guidance/risk' },
              { count: o.risk.followUpDue, text: 'تنبيه حان موعد متابعته', to: '/admin/guidance/risk' },
              { count: o.sla.overdue, text: 'سؤال تجاوز مهلة الردّ', to: '/admin/guidance/inquiries' },
              { count: o.sla.near, text: 'سؤال يقترب من مهلته', to: '/admin/guidance/inquiries' },
            ].filter((d) => d.count > 0)
            return (
              <>
                <dl className="guidance-dashboard__stats">
                  <div>
                    <dt>اشتراكات قائمة</dt>
                    <dd>{ar(live)}</dd>
                  </div>
                  <div>
                    <dt>بانتظار تعيين مرشد</dt>
                    <dd>{ar(o.attention.awaitingMatch)}</dd>
                  </div>
                  <div>
                    <dt>تسليمات تنتظر المراجعة</dt>
                    <dd>{ar(o.attention.pendingReviews)}</dd>
                  </div>
                  <div>
                    <dt>تنبيهات تعثّر مفتوحة</dt>
                    <dd>{ar(o.risk.open)}</dd>
                  </div>
                  <div>
                    <dt>أسئلة عند المرشدين</dt>
                    <dd>{ar(o.sla.waiting)}</dd>
                  </div>
                </dl>

                <Card className="guidance-editor__section">
                  <h2 style={{ margin: 0, fontSize: 17 }}>يحتاج قراراً الآن</h2>
                  {decisions.length === 0 ? (
                    <p className="guidance-admin__notice" role="status">لا شيء ينتظر قراراً.</p>
                  ) : (
                    <ul className="guidance-dashboard__tasks">
                      {decisions.map((d) => (
                        <li key={d.text}>
                          <div className="guidance-dashboard__task">
                            <span>
                              <strong>{ar(d.count)}</strong> {d.text}
                            </span>
                          </div>
                          <Button size="sm" variant="secondary" to={d.to}>افتح</Button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="guidance-admin__muted">التسليمات المنتظرة: {oldestReviewText(o.attention.oldestReviewHours)}.</p>
                </Card>

                <Card className="guidance-editor__section">
                  <div className="guidance-editor__section-head">
                    <h2>سعة المسارات</h2>
                    <Button size="sm" variant="ghost" to="/admin/guidance/packages">عدّل السعة</Button>
                  </div>
                  {o.capacity.tracks.length === 0 ? (
                    <p className="guidance-admin__muted">لا مسار منشور.</p>
                  ) : (
                    <div className="guidance-admin__table-scroll">
                      <table className="guidance-admin__table guidance-admin__table--stack">
                        <thead>
                          <tr>
                            <th>المسار</th>
                            <th>المقاعد المشغولة</th>
                            <th>قائمة الانتظار</th>
                            <th>الحالة</th>
                          </tr>
                        </thead>
                        <tbody>
                          {o.capacity.tracks.map((t) => (
                            <tr key={t.id}>
                              <td data-label="المسار">{t.title}</td>
                              <td data-label="المقاعد">{seatsText(t)}</td>
                              <td data-label="الانتظار">{ar(t.waiting)}</td>
                              <td data-label="الحالة"><Badge tone={SEAT_TONE[t.seats]}>{SEAT_LABEL[t.seats]}</Badge></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>

                <Card className="guidance-editor__section">
                  <div className="guidance-editor__section-head">
                    <h2>سعة المرشدين</h2>
                    <span className="guidance-admin__muted">
                      {ar(o.capacity.mentorLoad)} من {ar(o.capacity.mentorMax)} مقعداً عند المرشدين المتاحين
                    </span>
                  </div>
                  {o.capacity.mentors.length === 0 ? (
                    <p className="guidance-admin__muted">لا مرشد إرشاد بعد.</p>
                  ) : (
                    <div className="guidance-admin__table-scroll">
                      <table className="guidance-admin__table guidance-admin__table--stack">
                        <thead>
                          <tr>
                            <th>المرشد</th>
                            <th>طلابه</th>
                            <th>مراجعات تنتظر</th>
                            <th>أسئلة عنده</th>
                            <th>تنبيهات تعثّر</th>
                            <th>الحالة</th>
                          </tr>
                        </thead>
                        <tbody>
                          {o.capacity.mentors.map((m) => (
                            <tr key={m.id}>
                              <td data-label="المرشد">{m.fullName}</td>
                              <td data-label="طلابه">
                                {ar(m.load)} من {ar(m.maxActive)}
                              </td>
                              <td data-label="مراجعات">{ar(m.pendingReviews)}</td>
                              <td data-label="أسئلة">{ar(m.openQuestions)}</td>
                              <td data-label="تعثّر">{ar(m.openRisks)}</td>
                              <td data-label="الحالة">
                                {m.status === 'ACTIVE' ? <Badge tone={LOAD_TONE[m.state]}>{LOAD_LABEL[m.state]}</Badge> : <Badge tone="gray">{GUIDANCE_MENTOR_STATUS_LABELS[m.status]}</Badge>}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>

                <Card className="guidance-editor__section">
                  <div className="guidance-editor__section-head">
                    <h2>التعثّر ومستوى الخدمة</h2>
                    <Button size="sm" variant="ghost" to="/admin/guidance/risk">كل التنبيهات</Button>
                  </div>
                  <dl className="guidance-dashboard__facts">
                    <div>
                      <dt>تنبيهات مفتوحة</dt>
                      <dd>
                        {ar(o.risk.open)} — منها {ar(o.risk.high)} {GUIDANCE_RISK_SEVERITY_LABELS.HIGH}
                      </dd>
                    </div>
                    <div>
                      <dt>بالنوع</dt>
                      <dd>{o.risk.byType.length === 0 ? 'لا تنبيه مفتوح' : o.risk.byType.map((t) => `${GUIDANCE_RISK_TYPE_LABELS[t.type]}: ${ar(t.count)}`).join(' · ')}</dd>
                    </div>
                    <div>
                      <dt>أسئلة عند المرشدين</dt>
                      <dd>
                        {ar(o.sla.waiting)} — تجاوز المهلة {ar(o.sla.overdue)}، ويقترب منها {ar(o.sla.near)}
                      </dd>
                    </div>
                    <div>
                      <dt>الالتزام بمهلة الردّ (آخر {ar(o.windowDays)} يوماً)</dt>
                      <dd>{slaRateText(o.sla)}</dd>
                    </div>
                  </dl>
                </Card>

                <Card className="guidance-editor__section">
                  <h2 style={{ margin: 0, fontSize: 17 }}>ما قُدّم في آخر {ar(o.windowDays)} يوماً</h2>
                  <dl className="guidance-dashboard__facts">
                    <div>
                      <dt>جلسات منفَّذة</dt>
                      <dd>
                        {ar(o.service.sessions.completed)} جلسة — {hoursText(o.service.sessions.minutes)}
                      </dd>
                    </div>
                    <div>
                      <dt>غياب عن الجلسات</dt>
                      <dd>
                        الطلاب {ar(o.service.sessions.studentNoShows)} · المرشدون {ar(o.service.sessions.mentorNoShows)}
                      </dd>
                    </div>
                    <div>
                      <dt>مراجعات وردود</dt>
                      <dd>
                        {ar(o.service.reviews)} مراجعة · {ar(o.service.replies)} إجابة عن سؤال
                      </dd>
                    </div>
                    <div>
                      <dt>شهادات صدرت</dt>
                      <dd>{ar(o.service.certificates)}</dd>
                    </div>
                    <div>
                      <dt>اشتراكات مدفوعة</dt>
                      <dd>
                        {ar(o.service.sales.count)} — {money(o.service.sales.revenue)}
                      </dd>
                    </div>
                    <div>
                      <dt>تكلفة الجلسات</dt>
                      <dd>{costText(o.cost)}</dd>
                    </div>
                  </dl>
                </Card>

                <Card className="guidance-editor__section">
                  <h2 style={{ margin: 0, fontSize: 17 }}>الاشتراكات المدفوعة بحالتها</h2>
                  {o.enrollments.length === 0 ? (
                    <p className="guidance-admin__muted">لا اشتراك مدفوع بعد.</p>
                  ) : (
                    <div className="guidance-admin__actions">
                      {o.enrollments.map((e) => (
                        <Badge key={e.status} tone="gray">
                          {GUIDANCE_ENROLLMENT_STATUS_LABELS[e.status]}: {ar(e.count)}
                        </Badge>
                      ))}
                    </div>
                  )}
                </Card>
              </>
            )
          }}
        </DashboardResourceState>}
      </div>
    </Container>
  )
}
