import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  GUIDANCE_CRITERION_LEVEL_LABELS,
  GUIDANCE_CRITERION_LEVELS,
  GUIDANCE_ENROLLMENT_STATUS_LABELS,
  GUIDANCE_PLAN_STATUS_LABELS,
  type GuidanceEvidenceType,
} from '@etra/validators'
import { Badge } from '../../components/Badge/Badge'
import { Button } from '../../components/Button/Button'
import { Card } from '../../components/Card/Card'
import { Container } from '../../components/Container/Container'
import { InputField, SelectField, TextAreaField } from '../../components/InputField/InputField'
import { PageHeader } from '../../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../../components/ResourceState/ResourceState'
import { BackendError, backendErrorMessage, backendPost, backendPut } from '../../lib/backendClient'
import type { BriefView } from '../../lib/guidanceAssessment'
import { EVIDENCE_LABEL } from '../../lib/guidanceCatalogAdmin'
import { riyadhDayLabel } from '../../lib/guidanceIntro'
import {
  draftFromPlan,
  draftLoad,
  emptyEvidence,
  evidencePayload,
  levelTitle,
  loadText,
  lockedInPlan,
  moveItem,
  needsCommit,
  planPayload,
  toggleItem,
  type DraftItem,
  type EvidenceRow,
  type LevelView,
  type MentorJourney,
  type PlanView,
  type StudentJourney,
  type SubmissionView,
} from '../../lib/guidanceJourney'
import { useBackendResource } from '../../lib/useBackendResource'
import { BriefSummary } from './BriefSummary'
import './admin-guidance.css'

/**
 * التحدي الأساسي والخطة (§15–§18). الطالب يسلّم دليله ويرى تقييمه وخطته قبل
 * اعتمادها — واعتماد الأولى يبدأ مدة باقته. المرشد المعيَّن يقيّم ويبني الخطة من
 * قالب المسار. الشروط يفرضها الخادم؛ هنا تُعرض قبل الحفظ.
 */

const ar = (n: number) => n.toLocaleString('ar-SA')
/** عنوان التحدي كما كُتب، بلا تكرار «التحدي الأساسي:» إن بدأ بها. */
const baselineHeading = (title: string) => (title.startsWith('التحدي الأساسي') ? title : `التحدي الأساسي: ${title}`)

function Steps({ items }: { items: { label: string; done: boolean }[] }) {
  return (
    <ol className="guidance-journey__steps" aria-label="مراحل البداية">
      {items.map((s, i) => (
        <li key={s.label} className={s.done ? 'is-done' : ''}>
          <span aria-hidden="true">{s.done ? '✓' : ar(i + 1)}</span>
          {s.label}
          <span className="visually-hidden">{s.done ? ' (مكتملة)' : ''}</span>
        </li>
      ))}
    </ol>
  )
}

function EvidenceList({ submission }: { submission: SubmissionView }) {
  return (
    <ul className="guidance-admin__list">
      {submission.evidence.map((e, i) => (
        <li key={i}>
          {EVIDENCE_LABEL[e.type]}:{' '}
          <bdi>
            <a href={e.url} target="_blank" rel="noreferrer noopener" dir="ltr">{e.url}</a>
          </bdi>
          {e.commitSha ? (
            <>
              {' · '}
              <code dir="ltr">commit {e.commitSha.slice(0, 10)}</code>
            </>
          ) : null}
          {e.note ? ` — ${e.note}` : null}
        </li>
      ))}
    </ul>
  )
}

function ReviewSummary({ submission, levels }: { submission: SubmissionView; levels: LevelView[] }) {
  const r = submission.review
  if (!r) return <p className="guidance-admin__muted">بانتظار مراجعة المرشد.</p>
  return (
    <div className="guidance-editor__nested">
      <strong>مستوى البداية: {levelTitle(levels, r.startLevelKey)}</strong>
      {r.scorePercent !== null ? (
        <span>
          نتيجة المعايير: {ar(r.scorePercent)}٪{r.criticalMet === false ? ' — معيار أساسي يحتاج عملاً' : ''}
        </span>
      ) : null}
      {r.scores.length > 0 ? (
        <span className="guidance-admin__muted">
          {r.scores.map((s) => `${s.title}: ${GUIDANCE_CRITERION_LEVEL_LABELS[s.level]}`).join(' · ')}
        </span>
      ) : null}
      <span>ملاحظة المرشد: {r.feedback}</span>
      {r.internalNotes ? <span className="guidance-admin__muted">داخلي: {r.internalNotes}</span> : null}
    </div>
  )
}

function PlanItems({ plan }: { plan: PlanView }) {
  return (
    <ol className="guidance-journey__plan">
      {plan.items.map((i) => (
        <li key={i.milestoneId}>
          <strong>{i.title}</strong>
          <span className="guidance-admin__muted">
            {ar(i.estimatedHours)} ساعة{i.targetWeek ? ` · الأسبوع ${ar(i.targetWeek)}` : ''}
            {i.isRequired ? '' : ' · اختيارية'}
          </span>
          {i.note ? <span>{i.note}</span> : null}
        </li>
      ))}
    </ol>
  )
}

// ─────────────────────────────── الطالب ───────────────────────────────

export function StudentGuidancePlanPage() {
  const { enrollmentId = '' } = useParams()
  const journey = useBackendResource<StudentJourney | null>({
    path: `/guidance/enrollments/${encodeURIComponent(enrollmentId)}/journey`,
    initial: null,
    isEmpty: (v) => v === null,
    errorMessage: 'تعذّر تحميل خطتك.',
  })
  const [rows, setRows] = useState<EvidenceRow[]>([emptyEvidence()])
  const [note, setNote] = useState('')
  const [changes, setChanges] = useState('')
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [issues, setIssues] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)

  async function act(run: () => Promise<string>) {
    setBusy(true)
    setError(null)
    setIssues([])
    setNotice(null)
    try {
      setNotice(await run())
      // إعادة التحميل بعد النجاح وحده: الفشل يُبقي ما كتبه المستخدم ليصحّحه.
      journey.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر تنفيذ الطلب.'))
      if (err instanceof BackendError) setIssues(err.issues)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="خطتي في الإرشاد"
          subtitle={journey.data ? `${journey.data.trackTitle} — التحدي الأساسي ثم خطتك. تبدأ مدة باقتك عند اعتمادك الخطة.` : undefined}
          actions={
            <div className="guidance-admin__actions">
              <Button variant="secondary" to={`/student/guidance/${encodeURIComponent(enrollmentId)}`}>جلساتي</Button>
              <Button variant="ghost" to="/student/guidance">إرشادي</Button>
            </div>
          }
        />
        {error ? <p className="guidance-admin__alert" role="alert">{error}</p> : null}
        {issues.length > 0 ? <ul className="guidance-admin__list">{issues.map((i) => <li key={i}>{i}</li>)}</ul> : null}
        {notice && !error ? <p className="guidance-admin__notice" role="status">{notice}</p> : null}
        <DashboardResourceState state={journey} emptyTitle="الاشتراك غير موجود" emptyDescription="عُد إلى «إرشادي»." onRetry={journey.retry}>
          {(j) => {
            if (!j) return null
            const proposed = j.plans.find((p) => p.status === 'PROPOSED')
            const active = j.plans.find((p) => p.status === 'ACTIVE')
            const latest = j.submissions[0]
            const canSubmit = j.status === 'DIAGNOSIS' && j.baseline && !j.steps.baselineSubmitted
            return (
              <>
                <Card className="guidance-editor__section">
                  <Steps
                    items={[
                      { label: 'جلسة التشخيص', done: j.steps.diagnosisDone },
                      { label: 'التحدي الأساسي', done: j.steps.baselineAssessed },
                      { label: 'اعتماد الخطة', done: j.steps.planApproved },
                    ]}
                  />
                  {j.startsAt && j.endsAt ? (
                    <p>
                      بدأت مدة باقتك {riyadhDayLabel(j.startsAt)} وتنتهي {riyadhDayLabel(j.endsAt)}.
                    </p>
                  ) : (
                    <p className="guidance-admin__muted">
                      لم تبدأ مدة باقتك ({ar(j.durationWeeks)} أسبوع) بعد — تبدأ يوم تعتمد خطتك، فلا يضيع وقت الانتظار منها.
                    </p>
                  )}
                </Card>

                {j.baseline ? (
                  <Card className="guidance-editor__section">
                    <div className="guidance-editor__section-head">
                      <h2>{baselineHeading(j.baseline.title)}</h2>
                      {latest ? <Badge tone={latest.review ? 'success' : 'info'}>{latest.review ? 'قُيّم' : 'بانتظار المراجعة'}</Badge> : null}
                    </div>
                    <p>{j.baseline.prompt}</p>
                    <p className="guidance-admin__muted">
                      يقيس مستوى بدايتك ولا يُرسِب. الأدلة المقبولة: {j.baseline.evidenceTypes.map((t) => EVIDENCE_LABEL[t]).join('، ')}.
                    </p>
                    {latest ? (
                      <>
                        <EvidenceList submission={latest} />
                        <ReviewSummary submission={latest} levels={j.levels} />
                      </>
                    ) : canSubmit ? (
                      <EvidenceForm
                        rows={rows}
                        setRows={setRows}
                        allowed={j.baseline.evidenceTypes}
                        note={note}
                        setNote={setNote}
                        busy={busy}
                        onSubmit={() =>
                          act(async () => {
                            await backendPost(`/guidance/enrollments/${j.enrollmentId}/baseline`, {
                              evidence: evidencePayload(rows),
                              ...(note.trim() ? { note } : {}),
                            })
                            return 'سُلّم التحدي الأساسي. لا يُعدَّل التسليم بعد إرساله، ويراجعه مرشدك قريباً.'
                          })
                        }
                      />
                    ) : (
                      <p className="guidance-admin__muted">
                        {j.hasMentor ? 'يُسلَّم التحدي الأساسي في مرحلة التشخيص.' : 'يُفتح التسليم بعد تعيين مرشدك.'}
                      </p>
                    )}
                  </Card>
                ) : null}

                {proposed ? (
                  <Card className="guidance-editor__section">
                    <div className="guidance-editor__section-head">
                      <h2>خطتك المقترحة {proposed.version > 1 ? `(الإصدار ${ar(proposed.version)})` : ''}</h2>
                      <Badge tone="warning">{GUIDANCE_PLAN_STATUS_LABELS.PROPOSED}</Badge>
                    </div>
                    {proposed.reason ? <p><strong>سبب التعديل: </strong>{proposed.reason}</p> : null}
                    <p>{proposed.summary}</p>
                    <p className="guidance-admin__muted">مستوى البداية: {levelTitle(j.levels, proposed.startLevelKey)}</p>
                    <PlanItems plan={proposed} />
                    <p className={proposed.load.fits === false ? 'guidance-admin__alert' : 'guidance-admin__muted'}>
                      {loadText(proposed.load, j.durationWeeks)}
                    </p>
                    <div className="guidance-admin__actions">
                      <Button
                        variant="primary"
                        disabled={busy}
                        onClick={() => {
                          const first = !j.steps.planApproved
                          if (!window.confirm(first ? 'اعتماد الخطة يبدأ مدة باقتك الآن. متابعة؟' : 'اعتماد الإصدار الجديد يستبدل خطتك الحالية. متابعة؟')) return
                          void act(async () => {
                            await backendPost(`/guidance/plans/${proposed.id}/approve`, { expectedRevision: proposed.revision })
                            return first ? 'اعتمدت خطتك وبدأت مدة باقتك. بالتوفيق!' : 'اعتمدت الإصدار الجديد من خطتك.'
                          })
                        }}
                      >
                        اعتمد الخطة
                      </Button>
                      <Button variant="ghost" disabled={busy} onClick={() => setAsking((a) => !a)}>
                        {asking ? 'تراجع' : 'اطلب تعديلاً'}
                      </Button>
                    </div>
                    {asking ? (
                      <div className="guidance-admin__form">
                        <TextAreaField id="plan-changes" label="ما الذي تريد تغييره؟" value={changes} onChange={(e) => setChanges(e.target.value)} />
                        <div>
                          <Button
                            variant="secondary"
                            disabled={busy}
                            onClick={() =>
                              act(async () => {
                                await backendPost(`/guidance/plans/${proposed.id}/request-changes`, { expectedRevision: proposed.revision, note: changes })
                                setAsking(false)
                                setChanges('')
                                return 'أُرسل طلبك لمرشدك، ويعيد اقتراح الخطة بعد التعديل.'
                              })
                            }
                          >
                            أرسل طلب التعديل
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </Card>
                ) : j.steps.planInPreparation ? (
                  <Card className="guidance-editor__section">
                    <p role="status">يعدّ مرشدك خطتك الآن، وتصلك إشعاراً لتراجعها قبل اعتمادها.</p>
                  </Card>
                ) : null}

                {active ? (
                  <Card className="guidance-editor__section">
                    <div className="guidance-editor__section-head">
                      <h2>خطتي المعتمدة {active.version > 1 ? `(الإصدار ${ar(active.version)})` : ''}</h2>
                      <Badge tone="success">{GUIDANCE_PLAN_STATUS_LABELS.ACTIVE}</Badge>
                    </div>
                    <p>{active.summary}</p>
                    <PlanItems plan={active} />
                    <p className="guidance-admin__muted">{loadText(active.load, j.durationWeeks)}</p>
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

function EvidenceForm({
  rows,
  setRows,
  allowed,
  note,
  setNote,
  busy,
  onSubmit,
}: {
  rows: EvidenceRow[]
  setRows: (rows: EvidenceRow[]) => void
  allowed: GuidanceEvidenceType[]
  note: string
  setNote: (note: string) => void
  busy: boolean
  onSubmit: () => void
}) {
  const update = (index: number, patch: Partial<EvidenceRow>) => setRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)))
  return (
    <fieldset className="guidance-editor__nested">
      <legend style={{ fontWeight: 800 }}>تسليمك</legend>
      {rows.map((row, i) => (
        <div className="guidance-editor__row" key={i}>
          <SelectField id={`ev-type-${i}`} label="نوع الدليل" value={row.type} onChange={(e) => update(i, { type: e.target.value as GuidanceEvidenceType })}>
            {allowed.map((t) => <option key={t} value={t}>{EVIDENCE_LABEL[t]}</option>)}
          </SelectField>
          <InputField id={`ev-url-${i}`} label="الرابط (https)" dir="ltr" value={row.url} onChange={(e) => update(i, { url: e.target.value })} />
          {needsCommit(row.type) ? (
            <InputField
              id={`ev-sha-${i}`}
              label="معرّف commit"
              hint="يثبت النسخة التي تُقيَّم — رابط المستودع وحده يتغيّر"
              dir="ltr"
              value={row.commitSha}
              onChange={(e) => update(i, { commitSha: e.target.value })}
            />
          ) : null}
          {rows.length > 1 ? (
            <div className="guidance-editor__row-actions">
              <Button size="sm" variant="ghost" onClick={() => setRows(rows.filter((_, j) => j !== i))}>إزالة</Button>
            </div>
          ) : null}
        </div>
      ))}
      <div>
        <Button size="sm" variant="secondary" disabled={rows.length >= 10} onClick={() => setRows([...rows, emptyEvidence(allowed[0])])}>
          دليل آخر
        </Button>
      </div>
      <TextAreaField id="ev-note" label="ملاحظة للمرشد (اختيارية)" value={note} onChange={(e) => setNote(e.target.value)} />
      <p className="guidance-admin__muted">التسليم لا يُعدَّل بعد إرساله.</p>
      <div>
        <Button variant="primary" disabled={busy} onClick={onSubmit}>{busy ? 'جارٍ التسليم…' : 'سلّم التحدي'}</Button>
      </div>
    </fieldset>
  )
}

// ─────────────────────────────── المرشد ───────────────────────────────

export function MentorGuidanceJourneyPage() {
  const { enrollmentId = '' } = useParams()
  const journey = useBackendResource<MentorJourney | null>({
    path: `/guidance/mentor/enrollments/${encodeURIComponent(enrollmentId)}/journey`,
    initial: null,
    isEmpty: (v) => v === null,
    errorMessage: 'تعذّر تحميل رحلة الطالب.',
  })
  const [error, setError] = useState<string | null>(null)
  const [issues, setIssues] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function act(run: () => Promise<string>) {
    setBusy(true)
    setError(null)
    setIssues([])
    setNotice(null)
    try {
      setNotice(await run())
      // إعادة التحميل بعد النجاح وحده: الفشل يُبقي ما كتبه المستخدم ليصحّحه.
      journey.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر تنفيذ الطلب.'))
      if (err instanceof BackendError) setIssues(err.issues)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="رحلة الطالب"
          subtitle={journey.data ? `${journey.data.student.fullName} — ${journey.data.track.title} · ${journey.data.package.name}` : undefined}
          actions={<Button variant="secondary" to="/mentor/guidance/students">طلابي</Button>}
        />
        {error ? <p className="guidance-admin__alert" role="alert">{error}</p> : null}
        {issues.length > 0 ? (
          <div className="guidance-editor__issues"><ul>{issues.map((i) => <li key={i}>{i}</li>)}</ul></div>
        ) : null}
        {notice && !error ? <p className="guidance-admin__notice" role="status">{notice}</p> : null}
        <DashboardResourceState state={journey} emptyTitle="الاشتراك غير موجود" emptyDescription="عُد إلى طلابك." onRetry={journey.retry}>
          {(j) =>
            j ? (
              <>
                <Card className="guidance-editor__section">
                  <Steps
                    items={[
                      { label: 'جلسة التشخيص', done: j.diagnosisDone },
                      { label: 'التحدي الأساسي', done: j.submissions.some((s) => s.review) },
                      { label: 'اعتماد الخطة', done: j.plans.some((p) => p.status === 'ACTIVE') },
                    ]}
                  />
                  <p className="guidance-admin__muted">
                    الحالة: {GUIDANCE_ENROLLMENT_STATUS_LABELS[j.status]} · مدة الباقة {ar(j.durationWeeks)} أسبوع
                    {j.weeklyHours ? ` · وقت الطالب ${ar(j.weeklyHours)} ساعة أسبوعياً` : ''}
                  </p>
                  <BriefSummary brief={j.brief as BriefView | null} />
                </Card>
                <BaselinePanel journey={j} busy={busy} act={act} />
                <PlanPanel journey={j} busy={busy} act={act} />
              </>
            ) : null
          }
        </DashboardResourceState>
      </div>
    </Container>
  )
}

type Act = (run: () => Promise<string>) => Promise<void>

function BaselinePanel({ journey: j, busy, act }: { journey: MentorJourney; busy: boolean; act: Act }) {
  const pending = j.submissions.find((s) => s.status === 'SUBMITTED')
  const latest = j.submissions[0]
  const [startLevel, setStartLevel] = useState(j.levels[0]?.key ?? '')
  const [levels, setLevels] = useState<Record<string, number>>({})
  const [feedback, setFeedback] = useState('')
  const [internal, setInternal] = useState('')
  if (!j.baseline) return null
  const criteria = j.baseline.criteria
  return (
    <Card className="guidance-editor__section">
      <h2 style={{ margin: 0, fontSize: 17 }}>{baselineHeading(j.baseline.title)}</h2>
      {!latest ? <p className="guidance-admin__muted">لم يسلّم الطالب بعد.</p> : <EvidenceList submission={latest} />}
      {latest?.note ? <p className="guidance-admin__muted">ملاحظة الطالب: {latest.note}</p> : null}
      {latest?.review ? <ReviewSummary submission={latest} levels={j.levels} /> : null}
      {pending ? (
        <fieldset className="guidance-editor__nested">
          <legend style={{ fontWeight: 800 }}>التقييم — يقيس ولا يُرسِب</legend>
          {criteria.map((c) => (
            <SelectField
              key={c.id}
              id={`crit-${c.id}`}
              label={`${c.title} (${ar(c.weight)}٪${c.isCritical ? ' · حرج' : ''})`}
              value={levels[c.id] === undefined ? '' : String(levels[c.id])}
              onChange={(e) => setLevels({ ...levels, [c.id]: Number(e.target.value) })}
            >
              <option value="" disabled>اختر الدرجة</option>
              {GUIDANCE_CRITERION_LEVELS.map((l) => (
                <option key={l} value={l}>{ar(l)} — {GUIDANCE_CRITERION_LEVEL_LABELS[l]}</option>
              ))}
            </SelectField>
          ))}
          <SelectField id="start-level" label="مستوى البداية" value={startLevel} onChange={(e) => setStartLevel(e.target.value)}>
            {j.levels.map((l) => <option key={l.key} value={l.key}>{l.title}</option>)}
          </SelectField>
          <TextAreaField id="bl-feedback" label="ملاحظتك للطالب" value={feedback} onChange={(e) => setFeedback(e.target.value)} />
          <TextAreaField id="bl-internal" label="ملاحظات داخلية (لا يراها الطالب)" value={internal} onChange={(e) => setInternal(e.target.value)} />
          <div>
            <Button
              variant="primary"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await backendPost(`/guidance/mentor/submissions/${pending.id}/baseline-review`, {
                    startLevelKey: startLevel,
                    scores: criteria.filter((c) => levels[c.id] !== undefined).map((c) => ({ criterionId: c.id, level: levels[c.id] })),
                    feedback,
                    ...(internal.trim() ? { internalNotes: internal } : {}),
                  })
                  return 'حُفظ التقييم ووصل للطالب. يمكنك بناء الخطة الآن.'
                })
              }
            >
              احفظ التقييم
            </Button>
          </div>
        </fieldset>
      ) : null}
    </Card>
  )
}

function PlanPanel({ journey: j, busy, act }: { journey: MentorJourney; busy: boolean; act: Act }) {
  const open = j.plans.find((p) => p.status === 'DRAFT' || p.status === 'PROPOSED')
  const active = j.plans.find((p) => p.status === 'ACTIVE')
  const [reason, setReason] = useState('')
  const canStart = j.status === 'DIAGNOSIS' || j.status === 'ACTIVE'
  return (
    <Card className="guidance-editor__section">
      <h2 style={{ margin: 0, fontSize: 17 }}>الخطة</h2>
      {open?.status === 'DRAFT' ? (
        <PlanEditor key={`${open.id}:${open.revision}`} plan={open} journey={j} busy={busy} act={act} />
      ) : open?.status === 'PROPOSED' ? (
        <>
          <Badge tone="warning">بانتظار اعتماد الطالب</Badge>
          <p>{open.summary}</p>
          <PlanItems plan={open} />
        </>
      ) : canStart ? (
        <div className="guidance-admin__form">
          {active ? (
            <TextAreaField
              id="plan-reason"
              label="سبب تعديل الخطة (يراه الطالب)"
              hint="التعديل لا يمدّ مدة الباقة ولا يضيف التزامات غير مشمولة."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          ) : (
            <p className="guidance-admin__muted">
              تُبنى الخطة بعد جلسة التشخيص وتقييم التحدي الأساسي، من قالب إصدار المسار الذي اشترك عليه الطالب.
            </p>
          )}
          <div>
            <Button
              variant="primary"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await backendPost(`/guidance/mentor/enrollments/${j.enrollmentId}/plans`, active ? { reason } : {})
                  return active ? 'بدأت مسودة تعديل من الخطة المعتمدة.' : 'بدأت مسودة الخطة من قالب المسار.'
                })
              }
            >
              {active ? 'تعديل الخطة' : 'ابدأ الخطة'}
            </Button>
          </div>
        </div>
      ) : null}
      {active ? (
        <div className="guidance-editor__nested">
          <strong>الخطة المعتمدة (الإصدار {ar(active.version)})</strong>
          <PlanItems plan={active} />
        </div>
      ) : null}
    </Card>
  )
}

function PlanEditor({ plan, journey: j, busy, act }: { plan: PlanView; journey: MentorJourney; busy: boolean; act: Act }) {
  const [items, setItems] = useState<DraftItem[]>(() => draftFromPlan(plan))
  const [summary, setSummary] = useState(plan.summary)
  const [dirty, setDirty] = useState(false)
  useEffect(() => setDirty(false), [plan.revision])
  const start = j.levels.find((l) => l.key === plan.startLevelKey)?.position ?? 0
  const byId = new Map(j.template.map((m) => [m.id, m]))
  const chosen = new Set(items.map((i) => i.milestoneId))
  const load = draftLoad(items, j.template, j.weeklyHours, j.durationWeeks)
  const change = (next: DraftItem[]) => {
    setItems(next)
    setDirty(true)
  }

  return (
    <div className="guidance-admin__form">
      <Badge tone="gray">مسودة — الإصدار {ar(plan.version)}</Badge>
      {plan.reason ? <p><strong>سبب التعديل: </strong>{plan.reason}</p> : null}
      {plan.changeRequest ? <p className="guidance-admin__alert">طلب الطالب: {plan.changeRequest}</p> : null}
      <p className="guidance-admin__muted">مستوى البداية: {levelTitle(j.levels, plan.startLevelKey)} — الإلزامية في نطاقه لا تُحذف.</p>

      <fieldset className="guidance-editor__nested">
        <legend style={{ fontWeight: 800 }}>مراحل المسار</legend>
        {j.template.map((m) => {
          const locked = lockedInPlan(m, start)
          return (
            <label key={m.id} className="guidance-editor__checks">
              <input
                type="checkbox"
                checked={chosen.has(m.id)}
                disabled={locked}
                onChange={(e) => change(toggleItem(items, m.id, e.target.checked, j.template))}
              />
              {m.title} · {ar(m.estimatedHours)} ساعة{locked ? ' · إلزامية' : m.isRequired ? '' : ' · اختيارية'}
            </label>
          )
        })}
      </fieldset>

      <fieldset className="guidance-editor__nested">
        <legend style={{ fontWeight: 800 }}>ترتيب الخطة</legend>
        {items.map((item, index) => (
          <div className="guidance-editor__row" key={item.milestoneId}>
            <strong>
              {ar(index + 1)}. {byId.get(item.milestoneId)?.title}
            </strong>
            <InputField
              id={`pw-${item.milestoneId}`}
              label="الأسبوع المستهدف"
              type="number"
              min={1}
              max={52}
              value={item.targetWeek}
              onChange={(e) => change(items.map((x, i) => (i === index ? { ...x, targetWeek: e.target.value } : x)))}
            />
            <InputField
              id={`pn-${item.milestoneId}`}
              label="ملاحظة للطالب"
              value={item.note}
              onChange={(e) => change(items.map((x, i) => (i === index ? { ...x, note: e.target.value } : x)))}
            />
            <div className="guidance-editor__row-actions">
              <Button size="sm" variant="ghost" aria-label="أعلى" disabled={index === 0} onClick={() => change(moveItem(items, index, -1))}>↑</Button>
              <Button size="sm" variant="ghost" aria-label="أسفل" disabled={index === items.length - 1} onClick={() => change(moveItem(items, index, 1))}>↓</Button>
            </div>
          </div>
        ))}
      </fieldset>

      <TextAreaField
        id="plan-summary"
        label="ملخّص الخطة للطالب"
        hint="الهدف، والتركيز، وطريقة العمل — يقرؤه قبل الاعتماد."
        value={summary}
        onChange={(e) => {
          setSummary(e.target.value)
          setDirty(true)
        }}
      />
      <p className={load.fits === false ? 'guidance-admin__alert' : 'guidance-admin__muted'}>{loadText(load, j.durationWeeks)}</p>
      <div className="guidance-editor__save">
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() =>
            act(async () => {
              await backendPut(`/guidance/mentor/plans/${plan.id}`, planPayload(items, summary, plan.revision))
              return 'حُفظت المسودة.'
            })
          }
        >
          حفظ المسودة
        </Button>
        <Button
          variant="primary"
          disabled={busy || dirty}
          title={dirty ? 'احفظ المسودة أولاً' : undefined}
          onClick={() =>
            act(async () => {
              await backendPost(`/guidance/mentor/plans/${plan.id}/propose`, { expectedRevision: plan.revision })
              return 'اقتُرحت الخطة على الطالب، ويصله إشعار لمراجعتها.'
            })
          }
        >
          اقترحها على الطالب
        </Button>
        {dirty ? <span className="guidance-admin__muted">تعديلات غير محفوظة</span> : null}
      </div>
    </div>
  )
}
