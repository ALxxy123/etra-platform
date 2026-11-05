import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { GUIDANCE_ENROLLMENT_STATUS_LABELS, GUIDANCE_PACKAGE_TIER_LABELS, GUIDANCE_PROJECT_STATUS_LABELS } from '@etra/validators'
import { Badge } from '../../components/Badge/Badge'
import { Button } from '../../components/Button/Button'
import { Card } from '../../components/Card/Card'
import { Container } from '../../components/Container/Container'
import { TextAreaField } from '../../components/InputField/InputField'
import { PageHeader } from '../../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../../components/ResourceState/ResourceState'
import { backendPost } from '../../lib/backendClient'
import {
  REPORT_SCOPE_NOTE,
  assessmentNeeds,
  graduated,
  groupedCode,
  levelText,
  nextRequirement,
  skillChange,
  verifyUrl,
  type CertificateView,
  type PublicCertificate,
  type ReportView,
} from '../../lib/guidanceCompletion'
import { riyadhDayLabel } from '../../lib/guidanceIntro'
import { PROJECT_TONE } from '../../lib/guidanceProject'
import { useBackendResource } from '../../lib/useBackendResource'
import { ScoreLines, Section, useAction } from './GuidanceReviewParts'
import './admin-guidance.css'
import { confirmDialog, promptDialog } from '../../components/ConfirmDialog/ConfirmDialog'

/**
 * التخرج والشهادة والتقرير (§21). التقرير للطالب في كل حال: من لم يستوفِ الشروط يرى
 * تقدّمه وما ينقصه. الشهادة تصدر بتسجيل المرشد التقييم الختامي بعد اكتمال الشروط —
 * لا بانتهاء المدة ولا بسداد الرسوم.
 */

const ar = (n: number) => n.toLocaleString('ar-SA')

/** الشهادة واجهة حقيقية تُطبع كما تُعرض — لا صورة. */
function Certificate({
  certificate,
  origin,
  revoked = false,
}: {
  certificate: Pick<CertificateView, 'title' | 'holderName' | 'trackTitle' | 'number' | 'issuedAt'> & { verifyCode?: string }
  origin: string
  revoked?: boolean
}) {
  return (
    <article className={`guidance-certificate${revoked ? ' is-revoked' : ''}`} aria-label={revoked ? `${certificate.title} — ملغاة` : certificate.title}>
      {revoked ? <p className="guidance-certificate__revoked">ملغاة</p> : null}
      <p className="guidance-certificate__brand">ETRA</p>
      <h2>{certificate.title}</h2>
      <p>تشهد إترا بأن</p>
      <p className="guidance-certificate__name">{certificate.holderName}</p>
      <p>أتمّ مسار</p>
      <p className="guidance-certificate__track">{certificate.trackTitle}</p>
      <p className="guidance-certificate__meta">باجتياز مراحله الإلزامية ومشروعه النهائي وتقييمه الختامي.</p>
      <dl>
        <div>
          <dt>رقم الشهادة</dt>
          <dd dir="ltr">{certificate.number}</dd>
        </div>
        <div>
          <dt>تاريخ الإصدار</dt>
          <dd>{riyadhDayLabel(certificate.issuedAt)}</dd>
        </div>
        {certificate.verifyCode ? (
          <div>
            <dt>رمز التحقق</dt>
            <dd dir="ltr">{groupedCode(certificate.verifyCode)}</dd>
          </div>
        ) : null}
      </dl>
      {certificate.verifyCode ? (
        <p className="guidance-certificate__verify">
          للتحقق: <bdi dir="ltr">{verifyUrl(origin, certificate.verifyCode)}</bdi>
        </p>
      ) : null}
    </article>
  )
}

function Checks({ report }: { report: ReportView }) {
  return (
    <ul className="guidance-completion__checks">
      {report.checks.map((c) => (
        <li key={c.key} className={c.met ? 'is-met' : ''}>
          <span aria-hidden="true">{c.met ? '✓' : '○'}</span>
          <div>
            <strong>{c.label}</strong>
            <span className="visually-hidden">{c.met ? ' (تحقق)' : ' (لم يتحقق)'}</span>
            {c.hint ? <p className="guidance-admin__muted">{c.hint}</p> : null}
          </div>
        </li>
      ))}
    </ul>
  )
}

function SkillsBeforeAfter({ report }: { report: ReportView }) {
  return (
    <Card className="guidance-editor__section">
      <h2 style={{ margin: 0, fontSize: 17 }}>المهارات قبل وبعد</h2>
      <p className="guidance-admin__muted">«قبل» من تقييمك قبل الاشتراك، و«بعد» من الأدلة التي راجعها مرشدك. {REPORT_SCOPE_NOTE}</p>
      <div className="guidance-admin__table-scroll">
        <table className="guidance-admin__table guidance-admin__table--stack">
          <thead>
            <tr>
              <th>المهارة</th>
              <th>قبل</th>
              <th>بعد</th>
              <th>المستهدف</th>
              <th>التغيّر</th>
              <th>الدليل</th>
            </tr>
          </thead>
          <tbody>
            {report.skills.map((s) => (
              <tr key={s.skillId}>
                <td data-label="المهارة">{s.name}</td>
                <td data-label="قبل">{levelText(s.before)}</td>
                <td data-label="بعد">{levelText(s.after)}</td>
                <td data-label="المستهدف">{ar(s.targetLevel)}</td>
                <td data-label="التغيّر">{skillChange(s)}</td>
                <td data-label="الدليل">{s.evidence.length > 0 ? s.evidence.join('، ') : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

/** أقسام التقرير المشتركة بين الطالب والفريق — بعمق باقة الطالب كما حدّده الخادم. */
function ReportBody({ report }: { report: ReportView }) {
  const a = report.assessment
  return (
    <>
      <SkillsBeforeAfter report={report} />

      <Card className="guidance-editor__section">
        <h2 style={{ margin: 0, fontSize: 17 }}>المخرجات المنجزة</h2>
        {report.outputs.length === 0 ? (
          <p className="guidance-admin__muted">لا مرحلة مجتازة بعد.</p>
        ) : (
          <ul className="guidance-admin__list">
            {report.outputs.map((o) => (
              <li key={o.title}>
                <strong>{o.title}</strong> — {o.expectedOutput}
                {o.passedAt ? <span className="guidance-admin__muted"> · {riyadhDayLabel(o.passedAt)}</span> : null}
              </li>
            ))}
          </ul>
        )}
        {report.project ? (
          <div className="guidance-editor__nested">
            <div className="guidance-admin__actions">
              <strong>المشروع النهائي: {report.project.title}</strong>
              <Badge tone={PROJECT_TONE[report.project.status]}>{GUIDANCE_PROJECT_STATUS_LABELS[report.project.status]}</Badge>
            </div>
            {report.project.review?.scorePercent != null ? <span>نتيجة التقييم: {ar(report.project.review.scorePercent)}٪</span> : null}
            {report.project.review ? <ScoreLines scores={report.project.review.scores} /> : null}
            {report.project.defenseNotes ? <span>ملاحظات الدفاع: {report.project.defenseNotes}</span> : null}
          </div>
        ) : null}
      </Card>

      {report.rubric && report.rubric.length > 0 ? (
        <Card className="guidance-editor__section">
          <h2 style={{ margin: 0, fontSize: 17 }}>تفصيل التقييم بالمعايير</h2>
          {report.rubric.map((r) => (
            <div className="guidance-editor__nested" key={r.title}>
              <strong>
                {r.title}
                {r.scorePercent != null ? ` — ${ar(r.scorePercent)}٪` : ''}
              </strong>
              <ScoreLines scores={r.scores} />
            </div>
          ))}
        </Card>
      ) : null}

      {a ? (
        <Card className="guidance-editor__section">
          <h2 style={{ margin: 0, fontSize: 17 }}>التقييم الختامي</h2>
          <p className="guidance-admin__muted">
            {a.assessor} · {riyadhDayLabel(a.assessedAt)}
          </p>
          <Section title="ما أُنجز" text={a.summary} />
          <Section title="نقاط التطوير" text={a.developmentPoints} />
          <Section title="التحقق من الفهم" text={a.verification} />
          <Section title="الاستعداد المهني" text={a.readiness} />
          <Section title="التوصية التالية" text={a.recommendation} />
        </Card>
      ) : null}
    </>
  )
}

// ─────────────────────────────── الطالب ───────────────────────────────

export function StudentGuidanceReportPage() {
  const { enrollmentId = '' } = useParams()
  const base = `/student/guidance/${encodeURIComponent(enrollmentId)}`
  const report = useBackendResource<ReportView | null>({
    path: `/guidance/enrollments/${encodeURIComponent(enrollmentId)}/report`,
    initial: null,
    isEmpty: (v) => v === null,
    errorMessage: 'تعذّر تحميل تقريرك.',
  })

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="تقريري وشهادتي"
          subtitle={report.data ? `${report.data.trackTitle} · ${GUIDANCE_PACKAGE_TIER_LABELS[report.data.package.tier]}` : undefined}
          actions={
            <div className="guidance-admin__actions">
              <Button variant="secondary" to={`${base}/milestones`}>مراحلي</Button>
              <Button variant="secondary" to={`${base}/project`}>مشروعي النهائي</Button>
              <Button variant="ghost" to="/student/guidance">إرشادي</Button>
            </div>
          }
        />
        <DashboardResourceState state={report} emptyTitle="الاشتراك غير موجود" emptyDescription="عُد إلى «إرشادي»." onRetry={report.retry}>
          {(r) => {
            if (!r) return null
            const next = nextRequirement(r.checks)
            const certificate = r.certificate
            return (
              <>
                {certificate ? (
                  <Card className="guidance-editor__section">
                    {certificate.revokedAt ? (
                      <p className="guidance-admin__alert" role="alert">
                        أُلغيت هذه الشهادة {riyadhDayLabel(certificate.revokedAt)}{certificate.revokeReason ? ` — ${certificate.revokeReason}` : ''}. تظهر ملغاة لمن يتحقق منها.
                      </p>
                    ) : null}
                    <Certificate certificate={certificate} origin={window.location.origin} revoked={certificate.revokedAt !== null} />
                    {!certificate.revokedAt ? (
                      <div className="guidance-admin__actions guidance-completion__noprint">
                        <Button variant="primary" onClick={() => window.print()}>اطبع الشهادة أو احفظها PDF</Button>
                        <Button variant="secondary" to={`/guidance/verify/${certificate.verifyCode}`}>صفحة التحقق العامة</Button>
                      </div>
                    ) : null}
                  </Card>
                ) : (
                  <Card className="guidance-editor__section">
                    <div className="guidance-editor__section-head">
                      <h2>شروط التخرج</h2>
                      <Badge tone="info">{GUIDANCE_ENROLLMENT_STATUS_LABELS[r.status]}</Badge>
                    </div>
                    <p className="guidance-admin__muted">
                      تصدر شهادتك باكتمال هذه الشروط — لا بانتهاء المدة ولا بسداد الرسوم. تقريرك أدناه محفوظ لك في كل حال.
                    </p>
                    <Checks report={r} />
                    {next ? (
                      <p className="guidance-editor__readonly">
                        <strong>خطوتك التالية: </strong>
                        {next.label}
                        {next.hint ? ` — ${next.hint}` : ''}
                      </p>
                    ) : null}
                  </Card>
                )}
                <ReportBody report={r} />
              </>
            )
          }}
        </DashboardResourceState>
      </div>
    </Container>
  )
}

// ─────────────────────────────── المرشد والأدمن ───────────────────────────────

export function MentorGuidanceCompletionPage() {
  return <StaffCompletionPage role="MENTOR" />
}

export function AdminGuidanceReportPage() {
  return <StaffCompletionPage role="ADMIN" />
}

function StaffCompletionPage({ role }: { role: 'MENTOR' | 'ADMIN' }) {
  const { enrollmentId = '' } = useParams()
  const mentor = role === 'MENTOR'
  const base = `/guidance/mentor/enrollments/${encodeURIComponent(enrollmentId)}`
  const report = useBackendResource<ReportView | null>({
    path: `${base}/report`,
    initial: null,
    isEmpty: (v) => v === null,
    errorMessage: 'تعذّر تحميل تقرير الطالب.',
  })
  const { busy, act, messages } = useAction(report.retry)
  // النموذج فوق حالة التحميل: رفض الخادم لا يمحو ما كتبه المرشد.
  const [summary, setSummary] = useState('')
  const [developmentPoints, setDevelopmentPoints] = useState('')
  const [verification, setVerification] = useState('')
  const [readiness, setReadiness] = useState('')
  const [recommendation, setRecommendation] = useState('')

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title={mentor ? 'التقييم الختامي' : 'تقرير الطالب'}
          subtitle={report.data ? `${report.data.student.fullName} — ${report.data.trackTitle} · ${GUIDANCE_PACKAGE_TIER_LABELS[report.data.package.tier]}` : undefined}
          actions={
            mentor ? (
              <Button variant="secondary" to={`/mentor/guidance/students/${encodeURIComponent(enrollmentId)}`}>رحلة الطالب</Button>
            ) : (
              <Button variant="secondary" to="/admin/guidance/packages">الباقات والاشتراكات</Button>
            )
          }
        />
        {messages}
        <DashboardResourceState state={report} emptyTitle="الاشتراك غير موجود" emptyDescription="عُد إلى طلابك." onRetry={report.retry}>
          {(r) => {
            if (!r) return null
            const done = graduated(r)
            const ready = r.checks.filter((c) => c.key !== 'assessment').every((c) => c.met)
            const needs = assessmentNeeds(r)
            return (
              <>
                <Card className="guidance-editor__section">
                  <div className="guidance-editor__section-head">
                    <h2>شروط التخرج</h2>
                    <Badge tone={done ? 'success' : 'info'}>{done ? 'تخرّج' : GUIDANCE_ENROLLMENT_STATUS_LABELS[r.status]}</Badge>
                  </div>
                  <Checks report={r} />
                  {r.certificate ? (
                    <p className={r.certificate.revokedAt ? 'guidance-admin__alert' : 'guidance-admin__notice'} role="status">
                      {r.certificate.title} رقم <bdi dir="ltr">{r.certificate.number}</bdi>
                      {r.certificate.revokedAt ? ' — ملغاة.' : ` — صدرت ${riyadhDayLabel(r.certificate.issuedAt)}.`}
                    </p>
                  ) : null}
                </Card>

                {mentor && !r.assessment ? (
                  <Card className="guidance-editor__section">
                    <h2 style={{ margin: 0, fontSize: 17 }}>سجّل التقييم الختامي</h2>
                    {ready ? (
                      <p className="guidance-admin__muted">اكتملت الشروط. بحفظ التقييم تصدر شهادة الطالب ويكتمل اشتراكه — ولا يُعدَّل بعدها.</p>
                    ) : (
                      <p className="guidance-editor__readonly">يُسجَّل التقييم الختامي بعد اكتمال الشروط أعلاه — لا شهادة لانتهاء المدة وحده.</p>
                    )}
                    <TextAreaField id="fa-summary" label="ما أنجزه الطالب" hint="المخرجات التي يستطيع عرضها — يدخل تقريره." value={summary} onChange={(e) => setSummary(e.target.value)} />
                    <TextAreaField id="fa-development" label="نقاط التطوير" value={developmentPoints} onChange={(e) => setDevelopmentPoints(e.target.value)} />
                    {needs.verification ? (
                      <TextAreaField
                        id="fa-verification"
                        label="أسئلة التحقق من الفهم ونتيجتها"
                        hint="لا دفاع في هذه الباقة: ما سألته للتأكد أن العمل عمله، وكيف أجاب."
                        value={verification}
                        onChange={(e) => setVerification(e.target.value)}
                      />
                    ) : null}
                    {needs.career ? (
                      <>
                        <TextAreaField id="fa-readiness" label="الاستعداد المهني" hint="لأي دور هو جاهز، وبأي قدر من الإشراف." value={readiness} onChange={(e) => setReadiness(e.target.value)} />
                        <TextAreaField id="fa-recommendation" label="التوصية التالية" value={recommendation} onChange={(e) => setRecommendation(e.target.value)} />
                      </>
                    ) : null}
                    <div>
                      <Button
                        variant="primary"
                        disabled={busy || !ready}
                        onClick={async () => {
                          if (!(await confirmDialog('حفظ التقييم الختامي يصدر شهادة الطالب ولا يُعدَّل بعده. متابعة؟'))) return
                          void act(async () => {
                            const res = await backendPost<{ certificate: { number: string } }>(`${base}/final-assessment`, {
                              summary,
                              developmentPoints,
                              ...(needs.verification && verification.trim() ? { verification } : {}),
                              ...(needs.career && readiness.trim() ? { readiness } : {}),
                              ...(needs.career && recommendation.trim() ? { recommendation } : {}),
                            })
                            return `سُجّل التقييم الختامي وصدرت الشهادة رقم ${res.certificate.number}.`
                          })
                        }}
                      >
                        احفظ التقييم وأصدر الشهادة
                      </Button>
                    </div>
                  </Card>
                ) : null}

                <ReportBody report={r} />
              </>
            )
          }}
        </DashboardResourceState>
      </div>
    </Container>
  )
}

// ─────────────────────────────── التحقق العام ───────────────────────────────

export function GuidanceCertificateVerifyPage() {
  const { code = '' } = useParams()
  const found = useBackendResource<PublicCertificate | null>({
    path: `/guidance/certificates/verify/${encodeURIComponent(code)}`,
    initial: null,
    auth: false,
    isEmpty: (v) => v === null,
    errorMessage: 'لا شهادة بهذا الرمز.',
  })

  return (
    <Container>
      <div className="guidance-admin guidance-completion__verify">
        <PageHeader title="التحقق من شهادة" subtitle="إرشاد إترا — يعرض ما يثبت صحة الشهادة فقط." />
        {found.errorStatus === 404 ? (
          // رمز لا يطابق شهادة: جواب صريح للمتحقق — لا «ربما حُذف العنصر» العامة.
          <Card className="guidance-editor__section">
            <p className="guidance-admin__alert" role="alert">لا شهادة بهذا الرمز.</p>
            <p className="guidance-admin__muted">تأكد من الرمز كما هو مطبوع على الشهادة: ١٦ حرفاً ورقماً. شهادة لا يتحقق رمزها هنا ليست صادرة عن إرشاد إترا.</p>
          </Card>
        ) : (
          <DashboardResourceState
            state={found}
            emptyTitle="لا شهادة بهذا الرمز"
            emptyDescription="تأكد من الرمز كما هو مطبوع على الشهادة."
            onRetry={found.retry}
          >
            {(c) =>
              c ? (
                <Card className="guidance-editor__section">
                  {c.valid ? (
                    <p className="guidance-admin__notice" role="status">شهادة صحيحة صادرة عن إترا.</p>
                  ) : (
                    <p className="guidance-admin__alert" role="alert">هذه الشهادة ملغاة ولا يُعتدّ بها.</p>
                  )}
                  <Certificate certificate={c} origin={window.location.origin} revoked={c.revoked} />
                </Card>
              ) : null
            }
          </DashboardResourceState>
        )}
      </div>
    </Container>
  )
}

// ─────────────────────────────── الأدمن: الشهادات ───────────────────────────────

export function AdminGuidanceCertificatesPage() {
  const certificates = useBackendResource<CertificateView[]>({
    path: '/guidance/admin/certificates',
    initial: [],
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل الشهادات.',
  })
  const { busy, act, messages } = useAction(certificates.retry)

  async function revoke(certificate: CertificateView) {
    const reason = (await promptDialog(`سبب إلغاء الشهادة ${certificate.number}؟ تبقى برقمها ورمزها وتظهر ملغاة لمن يتحقق منها.`))
    if (!reason?.trim()) return
    void act(async () => {
      await backendPost(`/guidance/admin/certificates/${certificate.id}/revoke`, { reason })
      return `أُلغيت الشهادة ${certificate.number} وأُبلغ صاحبها.`
    })
  }

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader title="شهادات الإرشاد" subtitle="الشهادات الصادرة بأرقامها. الإلغاء وسمٌ بسبب — لا تُحذف شهادة ولا يُعاد رقمها." />
        {messages}
        <DashboardResourceState state={certificates} emptyTitle="لا شهادات بعد" emptyDescription="تظهر هنا شهادات الطلاب فور صدورها." onRetry={certificates.retry}>
          {(rows) => (
            <Card className="guidance-admin__table-scroll">
              <table className="guidance-admin__table guidance-admin__table--stack">
                <thead>
                  <tr>
                    <th>الرقم</th>
                    <th>الطالب</th>
                    <th>المسار</th>
                    <th>الشهادة</th>
                    <th>الإصدار</th>
                    <th>الحالة</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((c) => (
                    <tr key={c.id}>
                      <td data-label="الرقم"><bdi dir="ltr">{c.number}</bdi></td>
                      <td data-label="الطالب">{c.holderName}</td>
                      <td data-label="المسار">{c.trackTitle}</td>
                      <td data-label="الشهادة">{c.title}</td>
                      <td data-label="الإصدار">{riyadhDayLabel(c.issuedAt)}</td>
                      <td data-label="الحالة">
                        {c.revokedAt ? <Badge tone="error">ملغاة</Badge> : <Badge tone="success">سارية</Badge>}
                        {c.revokeReason ? <div className="guidance-admin__muted">{c.revokeReason}</div> : null}
                      </td>
                      <td data-label="إجراء">
                        <div className="guidance-admin__actions">
                          <Button size="sm" variant="ghost" to={`/guidance/verify/${c.verifyCode}`}>تحقق</Button>
                          {!c.revokedAt ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => revoke(c)}>إلغاء</Button> : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </DashboardResourceState>
      </div>
    </Container>
  )
}
