import { useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  GUIDANCE_APPEAL_STATUSES,
  GUIDANCE_APPEAL_STATUS_LABELS,
  GUIDANCE_CRITERION_LEVEL_LABELS,
  GUIDANCE_MILESTONE_STATUS_LABELS,
  type GuidanceAppealStatus,
} from '@etra/validators'
import { Badge } from '../../components/Badge/Badge'
import { Button } from '../../components/Button/Button'
import { Card } from '../../components/Card/Card'
import { Container } from '../../components/Container/Container'
import { InputField, SelectField, TextAreaField } from '../../components/InputField/InputField'
import { PageHeader } from '../../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../../components/ResourceState/ResourceState'
import { backendPost } from '../../lib/backendClient'
import { EVIDENCE_LABEL } from '../../lib/guidanceCatalogAdmin'
import { riyadhDayLabel } from '../../lib/guidanceIntro'
import { emptyEvidence, evidencePayload, type EvidenceRow } from '../../lib/guidanceJourney'
import {
  APPEAL_TONE,
  MILESTONE_TONE,
  attemptsText,
  currentMilestone,
  dueAtIso,
  needsRemedial,
  nextStepText,
  passBlock,
  progressPercent,
  scorePayload,
  scorePreview,
  skillLevelText,
  type AdminAppeal,
  type LevelChoice,
  type MilestoneContent,
  type MilestoneRow,
  type ProgressOverview,
  type QueueItem,
  type ReviewSubmission,
  type SkillRow,
  type StudentMilestone,
} from '../../lib/guidanceProgress'
import { useBackendResource } from '../../lib/useBackendResource'
import { EvidenceForm, EvidenceList } from './GuidanceEvidence'
import { GuidanceContentAssets } from './GuidanceContentAssets'
import { AppealForm, Attempt, RubricScoring, ScoreLines, Section, useAction } from './GuidanceReviewParts'
import './admin-guidance.css'
import { confirmDialog } from '../../components/ConfirmDialog/ConfirmDialog'

/**
 * مراحل الخطة (§17–§19): الطالب يبدأ المرحلة ويسلّم دليلها ويرى مراجعتها، والمرشد
 * المعيَّن يقيّم بالـRubric، ومالك المسار يبتّ في الاعتراض. فتح المرحلة التالية
 * ودليل المهارة يقرّرهما الخادم — هنا عرضٌ لما قرّره.
 */

const ar = (n: number) => n.toLocaleString('ar-SA')

/** `guide`: سطر «ما عليك فعله الآن» — مكتوب للطالب، فلا يُعرض للمرشد. */
function MilestoneList({ rows, link, guide = false }: { rows: MilestoneRow[]; link?: (row: MilestoneRow) => string | null; guide?: boolean }) {
  return (
    <ol className="guidance-progress__list">
      {rows.map((row) => {
        const to = link?.(row) ?? null
        return (
          <li key={row.progressId} className={`is-${row.status.toLowerCase().replace('_', '-')}`}>
            <span className="guidance-progress__index" aria-hidden="true">{row.status === 'PASSED' ? '✓' : ar(row.position)}</span>
            <div className="guidance-progress__body">
              <div className="guidance-progress__title">
                <strong>{row.title}</strong>
                <Badge tone={MILESTONE_TONE[row.status]}>{GUIDANCE_MILESTONE_STATUS_LABELS[row.status]}</Badge>
              </div>
              <span className="guidance-admin__muted">
                {ar(row.estimatedHours)} ساعة{row.targetWeek ? ` · الأسبوع ${ar(row.targetWeek)}` : ''}
                {row.isRequired ? '' : ' · اختيارية'}
                {row.attemptsUsed > 0 ? ` · ${attemptsText(row)}` : ''}
              </span>
              {guide ? <span>{nextStepText(row)}</span> : null}
              {row.note ? <span className="guidance-admin__muted">ملاحظة المرشد: {row.note}</span> : null}
            </div>
            {to ? <Button size="sm" variant={row.status === 'PASSED' ? 'ghost' : 'secondary'} to={to}>افتح</Button> : null}
          </li>
        )
      })}
    </ol>
  )
}

function SkillsTable({ skills }: { skills: SkillRow[] }) {
  if (skills.length === 0) return null
  return (
    <div className="guidance-admin__table-scroll">
      <table className="guidance-admin__table">
        <thead>
          <tr>
            <th>المهارة</th>
            <th>المستوى</th>
            <th>الدليل</th>
          </tr>
        </thead>
        <tbody>
          {skills.map((s) => (
            <tr key={s.skillId}>
              <td>{s.name}</td>
              <td>{skillLevelText(s.level, s.targetLevel)}</td>
              <td>{s.evidence.length > 0 ? s.evidence.map((e) => e.milestoneTitle).join('، ') : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function MilestoneBrief({ content, full }: { content: MilestoneContent; full: boolean }) {
  return (
    <>
      <Section title="المشكلة" text={content.problem} />
      {full ? <Section title="المفهوم" text={content.concept} /> : null}
      {full ? <Section title="مثال مشروح" text={content.demo} /> : null}
      {full ? <Section title="تطبيق" text={content.practice} /> : null}
      {content.challenges.map((c) => <Section key={c.title} title={`التحدي: ${c.title}`} text={c.prompt} />)}
      <Section title="المخرج المتوقع" text={content.expectedOutput} />
      <Section title="شروط القبول" text={content.acceptanceCriteria} />
      {full ? <Section title="من خبرة المرشد" text={content.mentorInsight} /> : null}
      {full && content.resources.length > 0 ? (
        <section className="guidance-progress__section">
          <h3>مصادر</h3>
          <ul className="guidance-admin__list">
            {content.resources.map((r) => (
              <li key={r.url}>
                <a href={r.url} target="_blank" rel="noreferrer noopener">{r.title}</a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  )
}

function RubricSummary({ content }: { content: MilestoneContent }) {
  if (!content.rubric) return null
  return (
    <section className="guidance-progress__section">
      <h3>كيف تُقيَّم</h3>
      <p className="guidance-admin__muted">
        حدّ النجاح {ar(content.rubric.passingScore)}٪، ولا تُجاز المرحلة ومعيار حرج دون «{GUIDANCE_CRITERION_LEVEL_LABELS[2]}».
      </p>
      <ul className="guidance-admin__list">
        {content.rubric.criteria.map((c) => (
          <li key={c.id}>
            {c.title} — {ar(c.weight)}٪{c.isCritical ? ' · حرج' : ''}
            {c.description ? `: ${c.description}` : ''}
          </li>
        ))}
      </ul>
    </section>
  )
}

// ─────────────────────────────── الطالب ───────────────────────────────

export function StudentGuidanceMilestonesPage() {
  const { enrollmentId = '' } = useParams()
  const base = `/student/guidance/${encodeURIComponent(enrollmentId)}`
  const overview = useBackendResource<ProgressOverview | null>({
    path: `/guidance/enrollments/${encodeURIComponent(enrollmentId)}/progress`,
    initial: null,
    isEmpty: (v) => v === null,
    errorMessage: 'تعذّر تحميل مراحلك.',
  })

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="مراحلي"
          subtitle={overview.data ? `${overview.data.trackTitle} — مرحلة بعد مرحلة، وكل مهارة تُثبَت بدليل.` : undefined}
          actions={
            <div className="guidance-admin__actions">
              <Button variant="secondary" to={`${base}/plan`}>خطتي</Button>
              <Button variant="secondary" to={`${base}/project`}>مشروعي النهائي</Button>
              <Button variant="secondary" to={`${base}/report`}>تقريري</Button>
              <Button variant="secondary" to={base}>جلساتي</Button>
              <Button variant="ghost" to="/student/guidance">إرشادي</Button>
            </div>
          }
        />
        <DashboardResourceState state={overview} emptyTitle="الاشتراك غير موجود" emptyDescription="عُد إلى «إرشادي»." onRetry={overview.retry}>
          {(o) => {
            if (!o) return null
            if (o.milestones.length === 0) {
              return (
                <Card className="guidance-editor__section">
                  <p role="status">تظهر مراحلك هنا بعد اعتمادك خطتك.</p>
                  <div>
                    <Button variant="primary" to={`${base}/plan`}>خطتي والتحدي الأساسي</Button>
                  </div>
                </Card>
              )
            }
            const current = currentMilestone(o.milestones)
            const percent = progressPercent(o.milestones)
            return (
              <>
                <Card className="guidance-editor__section">
                  <label className="guidance-progress__bar">
                    <span>
                      اجتزت {ar(o.passed)} من {ar(o.milestones.length)} مرحلة
                    </span>
                    <progress max={100} value={percent}>{ar(percent)}٪</progress>
                  </label>
                  {o.endsAt ? <p className="guidance-admin__muted">تنتهي مدة باقتك {riyadhDayLabel(o.endsAt)}.</p> : null}
                  {current ? (
                    <div className="guidance-editor__nested">
                      <strong>الآن: {current.title}</strong>
                      <span>{nextStepText(current)}</span>
                      <div>
                        <Button variant="primary" to={`${base}/milestones/${current.milestoneId}`}>افتح المرحلة</Button>
                      </div>
                    </div>
                  ) : (
                    <p className="guidance-admin__notice" role="status">اجتزت كل مراحل خطتك. أحسنت!</p>
                  )}
                </Card>
                <Card className="guidance-editor__section">
                  <h2 style={{ margin: 0, fontSize: 17 }}>مراحل خطتي</h2>
                  <MilestoneList guide rows={o.milestones} link={(row) => (row.status === 'LOCKED' ? null : `${base}/milestones/${row.milestoneId}`)} />
                </Card>
                <Card className="guidance-editor__section">
                  <h2 style={{ margin: 0, fontSize: 17 }}>مهاراتي</h2>
                  <p className="guidance-admin__muted">يرتفع مستوى المهارة باجتياز مرحلة تثبتها — لا بمشاهدة ولا بحضور.</p>
                  <SkillsTable skills={o.skills} />
                </Card>
                <GuidanceContentAssets enrollmentId={enrollmentId} audience="student" />
              </>
            )
          }}
        </DashboardResourceState>
      </div>
    </Container>
  )
}

export function StudentGuidanceMilestonePage() {
  const { enrollmentId = '', milestoneId = '' } = useParams()
  const base = `/student/guidance/${encodeURIComponent(enrollmentId)}`
  const api = `/guidance/enrollments/${encodeURIComponent(enrollmentId)}/milestones/${encodeURIComponent(milestoneId)}`
  const detail = useBackendResource<StudentMilestone | null>({
    path: api,
    initial: null,
    isEmpty: (v) => v === null,
    errorMessage: 'تعذّر تحميل المرحلة.',
  })
  const { busy, act, messages } = useAction(detail.retry)
  // حالة النماذج فوق حالة التحميل: إعادة التحميل لا تمحو ما كتبه الطالب.
  const [rows, setRows] = useState<EvidenceRow[]>([emptyEvidence()])
  const [note, setNote] = useState('')

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title={detail.data?.progress.title ?? 'المرحلة'}
          subtitle={detail.data ? nextStepText(detail.data.progress) : undefined}
          actions={
            <div className="guidance-admin__actions">
              <Button variant="secondary" to={`${base}/inquiries?milestone=${encodeURIComponent(milestoneId)}`}>اسأل مرشدك عنها</Button>
              <Button variant="ghost" to={`${base}/milestones`}>مراحلي</Button>
            </div>
          }
        />
        {messages}
        <DashboardResourceState state={detail} emptyTitle="المرحلة غير موجودة" emptyDescription="عُد إلى مراحلك." onRetry={detail.retry}>
          {(d) => {
            if (!d) return null
            const { progress, content, actions } = d
            const latest = d.submissions[0]
            return (
              <>
                <Card className="guidance-editor__section">
                  <div className="guidance-editor__section-head">
                    <h2>المرحلة {ar(progress.position)}</h2>
                    <Badge tone={MILESTONE_TONE[progress.status]}>{GUIDANCE_MILESTONE_STATUS_LABELS[progress.status]}</Badge>
                  </div>
                  <p className="guidance-admin__muted">
                    {ar(progress.estimatedHours)} ساعة مقدّرة{progress.targetWeek ? ` · الأسبوع ${ar(progress.targetWeek)} في خطتك` : ''}
                    {progress.attemptsUsed > 0 ? ` · ${attemptsText(progress)}` : ''}
                  </p>
                  {!d.inPlan ? <p className="guidance-editor__readonly">خرجت هذه المرحلة من خطتك بتعديل لاحق — تسليماتك فيها محفوظة للقراءة.</p> : null}
                  {content ? (
                    <>
                      <MilestoneBrief content={content} full />
                      <RubricSummary content={content} />
                    </>
                  ) : (
                    <p className="guidance-editor__readonly">هذه المرحلة مقفلة — يُفتح محتواها بعد اجتياز ما قبلها في خطتك.</p>
                  )}
                  {actions.canStart ? (
                    <div>
                      <Button
                        variant="primary"
                        disabled={busy}
                        onClick={() =>
                          act(async () => {
                            await backendPost(`${api}/start`, {})
                            return 'بدأت المرحلة. سلّم دليلك حين يكتمل.'
                          })
                        }
                      >
                        ابدأ المرحلة
                      </Button>
                    </div>
                  ) : null}
                  {!actions.live && progress.status !== 'PASSED' ? (
                    <p className="guidance-editor__readonly">اشتراكك غير نشط الآن — مراحلك وتسليماتك وأدلتك محفوظة للقراءة.</p>
                  ) : null}
                </Card>

                {content ? <GuidanceContentAssets enrollmentId={enrollmentId} audience="student" /> : null}
                {d.submissions.length > 0 ? (
                  <Card className="guidance-editor__section">
                    <h2 style={{ margin: 0, fontSize: 17 }}>تسليماتي</h2>
                    {d.submissions.map((s) => (
                      <Attempt key={s.id} submission={s}>
                        {s === latest && actions.canAppeal && s.review ? (
                          <AppealForm reviewId={s.review.id} busy={busy} act={act} />
                        ) : null}
                      </Attempt>
                    ))}
                  </Card>
                ) : null}

                {content && actions.canSubmit ? (
                  <Card className="guidance-editor__section">
                    <h2 style={{ margin: 0, fontSize: 17 }}>{progress.status === 'CHANGES_REQUESTED' ? 'أعد التسليم' : 'سلّم المرحلة'}</h2>
                    <p className="guidance-admin__muted">
                      الأدلة المقبولة: {content.evidenceTypes.map((t) => EVIDENCE_LABEL[t]).join('، ')}. المحاولات المتبقية: {ar(actions.attemptsLeft)}.
                    </p>
                    <EvidenceForm
                      enrollmentId={enrollmentId}
                      rows={rows}
                      setRows={setRows}
                      allowed={content.evidenceTypes}
                      note={note}
                      setNote={setNote}
                      busy={busy}
                      submitLabel="سلّم المرحلة"
                      onSubmit={() =>
                        act(async () => {
                          await backendPost(`${api}/submissions`, { evidence: evidencePayload(rows), ...(note.trim() ? { note } : {}) })
                          setRows([emptyEvidence(content.evidenceTypes[0])])
                          setNote('')
                          return 'سُلّمت المرحلة. لا يُعدَّل التسليم بعد إرساله، ويراجعه مرشدك قريباً.'
                        })
                      }
                    />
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

const QUEUE_PREFIX: Record<QueueItem['kind'], string> = {
  BASELINE: 'التحدي الأساسي: ',
  MILESTONE: '',
  PROJECT_DESIGN: 'تصميم المشروع النهائي: ',
  PROJECT: 'المشروع النهائي: ',
}

/** كل نوع تسليم يُراجَع في صفحته: المرحلة، أو رحلة الطالب (التحدي الأساسي)، أو مشروعه. */
function queueLink(r: QueueItem): string {
  if (r.kind === 'MILESTONE') return `/mentor/guidance/reviews/${r.submissionId}`
  const student = `/mentor/guidance/students/${r.enrollmentId}`
  return r.kind === 'BASELINE' ? student : `${student}/project`
}

export function MentorGuidanceReviewsPage() {
  const queue = useBackendResource<QueueItem[]>({
    path: '/guidance/mentor/reviews',
    initial: [],
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل طابور المراجعة.',
  })
  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="مراجعات الإرشاد"
          subtitle="تسليمات طلابك التي تنتظر مراجعتك — الأقدم أولاً."
          actions={<Button variant="secondary" to="/mentor/guidance/students">طلابي</Button>}
        />
        <DashboardResourceState state={queue} emptyTitle="لا تسليم ينتظر مراجعتك" emptyDescription="تظهر هنا تسليمات طلابك فور إرسالها." onRetry={queue.retry}>
          {(rows) => (
            <Card className="guidance-editor__section">
              {rows.map((r) => (
                <div className="guidance-editor__row" key={r.submissionId}>
                  <div>
                    <strong>{r.student.fullName}</strong>
                    <p className="guidance-admin__muted">{r.trackTitle}</p>
                  </div>
                  <div>
                    <span>{QUEUE_PREFIX[r.kind]}{r.title}</span>
                    <p className="guidance-admin__muted">
                      {r.kind === 'BASELINE' ? '' : `المحاولة ${ar(r.attempt)} · `}سُلّم {riyadhDayLabel(r.submittedAt)}
                    </p>
                    {r.reviewDueAt ? <p className="guidance-admin__muted">المراجعة قبل {riyadhDayLabel(r.reviewDueAt)}{new Date(r.reviewDueAt).getTime() < Date.now() ? ' — تجاوز مهلة المراجعة' : ''}</p> : <p className="guidance-admin__muted">لم تُضبط مهلة المراجعة لهذا التسليم.</p>}
                  </div>
                  <div className="guidance-editor__row-actions">
                    {r.underReview ? <Badge tone="info">بدأت مراجعته</Badge> : null}
                    <Button
                      size="sm"
                      variant="primary"
                      to={queueLink(r)}
                    >
                      راجِع
                    </Button>
                  </div>
                </div>
              ))}
            </Card>
          )}
        </DashboardResourceState>
      </div>
    </Container>
  )
}

export function MentorGuidanceReviewPage() {
  const { submissionId = '' } = useParams()
  const api = `/guidance/mentor/submissions/${encodeURIComponent(submissionId)}`
  const found = useBackendResource<ReviewSubmission | null>({
    path: api,
    initial: null,
    isEmpty: (v) => v === null,
    errorMessage: 'تعذّر تحميل التسليم.',
  })
  const { busy, act, messages } = useAction(found.retry)
  // حالة التقييم فوق حالة التحميل: رفض الخادم لا يمحو ما كتبه المرشد.
  const [levels, setLevels] = useState<LevelChoice>({})
  const [decision, setDecision] = useState<'PASSED' | 'CHANGES_REQUESTED' | ''>('')
  const [feedback, setFeedback] = useState('')
  const [internal, setInternal] = useState('')
  const [due, setDue] = useState('')

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="مراجعة تسليم"
          subtitle={found.data ? `${found.data.student.fullName} — ${found.data.trackTitle} · ${found.data.content.title}` : undefined}
          actions={
            <div className="guidance-admin__actions">
              <Button variant="secondary" to="/mentor/guidance/reviews">طابور المراجعة</Button>
              {found.data ? <Button variant="ghost" to={`/mentor/guidance/students/${found.data.enrollmentId}`}>رحلة الطالب</Button> : null}
            </div>
          }
        />
        {messages}
        <DashboardResourceState state={found} emptyTitle="التسليم غير موجود" emptyDescription="عُد إلى طابور المراجعة." onRetry={found.retry}>
          {(f) => {
            if (!f) return null
            const submission = f.submissions.find((s) => s.id === f.submissionId)
            if (!submission) return null
            const earlier = f.submissions.filter((s) => s.attempt < submission.attempt)
            const criteria = f.content.rubric?.criteria ?? []
            const preview = scorePreview(criteria, levels)
            const blocked = passBlock(preview, f.content.rubric?.passingScore ?? null)
            const pending = submission.status === 'SUBMITTED'
            return (
              <>
                <Card className="guidance-editor__section">
                  <div className="guidance-editor__section-head">
                    <h2>{f.content.title}</h2>
                    <Badge tone={MILESTONE_TONE[f.progress.status]}>{GUIDANCE_MILESTONE_STATUS_LABELS[f.progress.status]}</Badge>
                  </div>
                  <p className="guidance-admin__muted">{attemptsText(f.progress)}</p>
                  <MilestoneBrief content={f.content} full={false} />
                </Card>

                <Card className="guidance-editor__section">
                  <h2 style={{ margin: 0, fontSize: 17 }}>التسليم</h2>
                  <Attempt submission={submission} />
                  {pending && f.progress.status === 'SUBMITTED' ? (
                    <div className="guidance-admin__actions">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={() =>
                          act(async () => {
                            await backendPost(`${api}/start-review`, {})
                            return 'يرى الطالب الآن أنك بدأت مراجعة تسليمه.'
                          })
                        }
                      >
                        بدأتُ المراجعة
                      </Button>
                      <span className="guidance-admin__muted">يطمئن الطالب أن تسليمه بين يديك.</span>
                    </div>
                  ) : null}
                  {earlier.length > 0 ? (
                    <details>
                      <summary>المحاولات السابقة ({ar(earlier.length)})</summary>
                      {earlier.map((s) => <Attempt key={s.id} submission={s} />)}
                    </details>
                  ) : null}
                </Card>

                {pending ? (
                  <Card className="guidance-editor__section">
                    <h2 style={{ margin: 0, fontSize: 17 }}>تقييمك</h2>
                    <RubricScoring criteria={criteria} passingScore={f.content.rubric?.passingScore ?? null} levels={levels} setLevels={setLevels} />
                    <SelectField id="rv-decision" label="القرار" value={decision} onChange={(e) => setDecision(e.target.value as typeof decision)}>
                      <option value="" disabled>اختر القرار</option>
                      <option value="PASSED" disabled={blocked !== null}>اجتاز — تُفتح المرحلة التالية</option>
                      <option value="CHANGES_REQUESTED">مطلوب تعديل</option>
                    </SelectField>
                    <TextAreaField
                      id="rv-feedback"
                      label="ملاحظتك للطالب"
                      hint={
                        decision === 'PASSED'
                          ? 'ما الذي أتقنه، وما يحمله معه إلى المرحلة التالية.'
                          : 'لطلب التعديل: المعيار غير المستوفى، والتغيير المطلوب، وكيف يتحقق منه.'
                      }
                      value={feedback}
                      onChange={(e) => setFeedback(e.target.value)}
                    />
                    {decision === 'CHANGES_REQUESTED' ? (
                      <InputField id="rv-due" label="موعد إعادة التسليم (اختياري)" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
                    ) : null}
                    <TextAreaField id="rv-internal" label="ملاحظات داخلية (لا يراها الطالب)" value={internal} onChange={(e) => setInternal(e.target.value)} />
                    <div>
                      <Button
                        variant="primary"
                        disabled={busy || decision === '' || (decision === 'PASSED' && blocked !== null)}
                        onClick={() =>
                          act(async () => {
                            const dueAt = decision === 'CHANGES_REQUESTED' ? dueAtIso(due) : undefined
                            const res = await backendPost<{ passed: boolean }>(`${api}/review`, {
                              decision,
                              scores: scorePayload(criteria, levels),
                              feedback,
                              ...(dueAt ? { dueAt } : {}),
                              ...(internal.trim() ? { internalNotes: internal } : {}),
                            })
                            return res.passed
                              ? 'سُجّل الاجتياز: فُتحت المرحلة التالية للطالب وسُجّلت أدلة المهارات.'
                              : 'أُرسل طلب التعديل للطالب بملاحظتك.'
                          })
                        }
                      >
                        احفظ المراجعة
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

/** تقدّم الطالب في صفحة رحلته عند المرشد — ومنها التدخل العلاجي بعد استنفاد المحاولات. */
export function MentorProgressPanel({ enrollmentId, canAct }: { enrollmentId: string; canAct: boolean }) {
  const overview = useBackendResource<ProgressOverview | null>({
    path: `/guidance/mentor/enrollments/${encodeURIComponent(enrollmentId)}/progress`,
    initial: null,
    isEmpty: (v) => v === null,
    errorMessage: 'تعذّر تحميل تقدّم الطالب.',
  })
  const { busy, act, messages } = useAction(overview.retry)
  const [reason, setReason] = useState('')
  const rows = overview.data?.milestones ?? []
  if (overview.status !== 'loading' && rows.length === 0) return null
  const stuck = rows.find(needsRemedial)
  const waiting = rows.some((r) => r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW')

  return (
    <Card className="guidance-editor__section">
      <div className="guidance-editor__section-head">
        <h2>تقدّم المراحل</h2>
        {overview.data ? (
          <Badge tone="brand">
            {ar(overview.data.passed)} من {ar(rows.length)}
          </Badge>
        ) : null}
      </div>
      {messages}
      {waiting ? (
        <div className="guidance-admin__actions">
          <span>تسليم ينتظر مراجعتك.</span>
          <Button size="sm" variant="primary" to="/mentor/guidance/reviews">طابور المراجعة</Button>
        </div>
      ) : null}
      {stuck && canAct ? (
        <div className="guidance-editor__nested">
          <strong>استنفد الطالب محاولات «{stuck.title}»</strong>
          <TextAreaField
            id="grant-reason"
            label="التدخل العلاجي قبل محاولة إضافية"
            hint="ما الذي تغيّر: جلسة، مادة مراجعة، تبسيط للمهمة… يراه الطالب ويُحفظ في السجل."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await backendPost(`/guidance/mentor/progress/${stuck.progressId}/grant-attempt`, { reason })
                  setReason('')
                  return 'مُنحت محاولة إضافية وأُبلغ الطالب.'
                })
              }
            >
              امنح محاولة إضافية
            </Button>
          </div>
        </div>
      ) : null}
      <DashboardResourceState state={overview} emptyTitle="لا مراحل بعد" emptyDescription="تظهر بعد اعتماد الخطة." onRetry={overview.retry}>
        {(o) =>
          o ? (
            <>
              <MilestoneList rows={o.milestones} />
              <SkillsTable skills={o.skills} />
            </>
          ) : null
        }
      </DashboardResourceState>
    </Card>
  )
}

// ─────────────────────────────── الأدمن ───────────────────────────────

type Resolution = { decision: 'UPHELD' | 'OVERTURNED' | ''; resolution: string }

export function AdminGuidanceAppealsPage() {
  const [status, setStatus] = useState<GuidanceAppealStatus | ''>('OPEN')
  const appeals = useBackendResource<AdminAppeal[]>({
    path: `/guidance/admin/appeals${status ? `?status=${status}` : ''}`,
    initial: [],
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل الاعتراضات.',
  })
  const { busy, act, messages } = useAction(appeals.retry)
  const [drafts, setDrafts] = useState<Record<string, Resolution>>({})
  const draft = (id: string): Resolution => drafts[id] ?? { decision: '', resolution: '' }
  const patch = (id: string, value: Partial<Resolution>) => setDrafts({ ...drafts, [id]: { ...draft(id), ...value } })

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="اعتراضات الإرشاد"
          subtitle="اعتراض الطالب على مراجعة طلبت تعديلاً — يبتّ فيه مالك المسار لا المرشد الذي راجع."
        />
        {messages}
        <div className="guidance-admin__grid">
          <SelectField id="ap-status" label="الحالة" value={status} onChange={(e) => setStatus(e.target.value as GuidanceAppealStatus | '')}>
            <option value="">كل الحالات</option>
            {GUIDANCE_APPEAL_STATUSES.map((s) => (
              <option key={s} value={s}>{GUIDANCE_APPEAL_STATUS_LABELS[s]}</option>
            ))}
          </SelectField>
        </div>
        <DashboardResourceState state={appeals} emptyTitle="لا اعتراضات" emptyDescription="تظهر هنا اعتراضات الطلاب على مراجعات مراحلهم." onRetry={appeals.retry}>
          {(rows) => (
            <>
              {rows.map((a) => {
                const d = draft(a.id)
                return (
                  <Card className="guidance-editor__section" key={a.id}>
                    <div className="guidance-editor__section-head">
                      <h2>
                        {a.student.fullName} — {a.milestoneTitle}
                      </h2>
                      <Badge tone={APPEAL_TONE[a.status]}>{GUIDANCE_APPEAL_STATUS_LABELS[a.status]}</Badge>
                    </div>
                    <p className="guidance-admin__muted">
                      {a.trackTitle} · راجعه {a.mentor.fullName} · قُدّم {riyadhDayLabel(a.createdAt)}
                    </p>
                    <section className="guidance-progress__section">
                      <h3>اعتراض الطالب</h3>
                      <p className="guidance-progress__text">{a.reason}</p>
                    </section>
                    <section className="guidance-progress__section">
                      <h3>الدليل المسلَّم</h3>
                      <EvidenceList submission={a} />
                    </section>
                    <section className="guidance-progress__section">
                      <h3>تقييم المرشد</h3>
                      {a.review.scorePercent !== null ? (
                        <p>
                          النتيجة: {ar(a.review.scorePercent)}٪{a.review.criticalMet === false ? ' — معيار حرج غير مستوفى' : ''}
                        </p>
                      ) : null}
                      <ScoreLines scores={a.review.scores} />
                      <p className="guidance-progress__text">{a.review.feedback}</p>
                    </section>
                    {a.status === 'OPEN' ? (
                      <fieldset className="guidance-editor__nested">
                        <legend style={{ fontWeight: 800 }}>البتّ في الاعتراض</legend>
                        <SelectField id={`ap-decision-${a.id}`} label="القرار" value={d.decision} onChange={(e) => patch(a.id, { decision: e.target.value as Resolution['decision'] })}>
                          <option value="" disabled>اختر القرار</option>
                          <option value="UPHELD">إبقاء التقييم — يعيد الطالب التسليم</option>
                          <option value="OVERTURNED">قبول الاعتراض — يُعدّ التسليم مجتازاً</option>
                        </SelectField>
                        <TextAreaField
                          id={`ap-resolution-${a.id}`}
                          label="شرح القرار"
                          hint="يراه الطالب والمرشد."
                          value={d.resolution}
                          onChange={(e) => patch(a.id, { resolution: e.target.value })}
                        />
                        <div>
                          <Button
                            variant="primary"
                            disabled={busy || d.decision === ''}
                            onClick={async () => {
                              if (d.decision === 'OVERTURNED' && !(await confirmDialog('قبول الاعتراض يُجيز المرحلة ويفتح التالية ويسجّل أدلة مهاراتها. متابعة؟'))) return
                              void act(async () => {
                                await backendPost(`/guidance/admin/appeals/${a.id}/resolve`, { decision: d.decision, resolution: d.resolution })
                                return d.decision === 'OVERTURNED' ? 'قُبل الاعتراض واجتاز الطالب المرحلة.' : 'أُبقي التقييم وأُبلغ الطالب.'
                              })
                            }}
                          >
                            احفظ القرار
                          </Button>
                        </div>
                      </fieldset>
                    ) : (
                      <section className="guidance-progress__section">
                        <h3>القرار</h3>
                        <p className="guidance-progress__text">{a.resolution}</p>
                      </section>
                    )}
                  </Card>
                )
              })}
            </>
          )}
        </DashboardResourceState>
      </div>
    </Container>
  )
}
