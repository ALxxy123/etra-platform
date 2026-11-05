import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { GUIDANCE_PROJECT_STATUS_LABELS } from '@etra/validators'
import { Badge } from '../../components/Badge/Badge'
import { Button } from '../../components/Button/Button'
import { Card } from '../../components/Card/Card'
import { Container } from '../../components/Container/Container'
import { InputField, SelectField, TextAreaField } from '../../components/InputField/InputField'
import { PageHeader } from '../../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../../components/ResourceState/ResourceState'
import { backendPost, backendPut } from '../../lib/backendClient'
import { EVIDENCE_LABEL } from '../../lib/guidanceCatalogAdmin'
import { riyadhDayLabel, riyadhTimeLabel } from '../../lib/guidanceIntro'
import { emptyEvidence, evidencePayload, type EvidenceRow } from '../../lib/guidanceJourney'
import { dueAtIso, passBlock, scorePayload, scorePreview, type LevelChoice } from '../../lib/guidanceProgress'
import {
  PROJECT_TONE,
  briefDraft,
  briefPayload,
  cyclesText,
  pendingSubmission,
  projectNextStep,
  projectSteps,
  type BriefDraft,
  type MentorProject,
  type ProjectSubmission,
  type ProjectView,
  type StudentProject,
} from '../../lib/guidanceProject'
import { useBackendResource } from '../../lib/useBackendResource'
import { EvidenceChecks, EvidenceForm } from './GuidanceEvidence'
import { AppealForm, Attempt, RubricScoring, Section, Steps, useAction } from './GuidanceReviewParts'
import './admin-guidance.css'
import { confirmDialog } from '../../components/ConfirmDialog/ConfirmDialog'

/**
 * المشروع النهائي والدفاع (§20). المرشد يسند سيناريو المشروع ويراجعه بالـRubric، والطالب
 * يسلّم — بوابة تصميم قبل التنفيذ ودفاع بعده في الباقة التي تشملهما. خصم دورات إعادة
 * التسليم ومسار المشروع يقرّرهما الخادم.
 */

const ar = (n: number) => n.toLocaleString('ar-SA')
const stageLabel = (s: ProjectSubmission) => (s.kind === 'PROJECT_DESIGN' ? 'التصميم' : 'التنفيذ')
const passedLabel = (s: ProjectSubmission) => (s.kind === 'PROJECT_DESIGN' ? 'اعتُمد' : 'قُبل')

function ProjectBrief({ project }: { project: ProjectView }) {
  return (
    <>
      <Section title="السيناريو" text={project.brief} />
      <Section title="المخرجات المطلوبة" text={project.deliverables} />
      <section className="guidance-progress__section">
        <h3>كيف يُقيَّم</h3>
        <p className="guidance-admin__muted">
          {project.rubric.title} — حدّ النجاح {ar(project.rubric.passingScore)}٪، ولا يُقبل التنفيذ ومعيار حرج غير مستوفى.
          الأدلة المقبولة: {project.evidenceTypes.map((t) => EVIDENCE_LABEL[t]).join('، ')}.
        </p>
        <ul className="guidance-admin__list">
          {project.rubric.criteria.map((c) => (
            <li key={c.id}>
              {c.title} — {ar(c.weight)}٪{c.isCritical ? ' · حرج' : ''}
              {c.description ? `: ${c.description}` : ''}
            </li>
          ))}
        </ul>
      </section>
      {project.dueAt ? <p>الموعد المتفق عليه: {riyadhDayLabel(project.dueAt)}</p> : null}
    </>
  )
}

function ProjectState({ project }: { project: ProjectView }) {
  return (
    <>
      <div className="guidance-editor__section-head">
        <h2>{project.title}</h2>
        <Badge tone={PROJECT_TONE[project.status]}>{GUIDANCE_PROJECT_STATUS_LABELS[project.status]}</Badge>
      </div>
      <Steps label="خطوات المشروع" items={projectSteps(project)} />
    </>
  )
}

function DefenseNotes({ project }: { project: ProjectView }) {
  if (!project.defense) return null
  return <Section title={`ملاحظات الدفاع — ${riyadhDayLabel(project.defense.at)}`} text={project.defense.notes} />
}

// ─────────────────────────────── الطالب ───────────────────────────────

export function StudentGuidanceProjectPage() {
  const { enrollmentId = '' } = useParams()
  const base = `/student/guidance/${encodeURIComponent(enrollmentId)}`
  const api = `/guidance/enrollments/${encodeURIComponent(enrollmentId)}/project`
  const view = useBackendResource<StudentProject | null>({
    path: api,
    initial: null,
    isEmpty: (v) => v === null,
    errorMessage: 'تعذّر تحميل مشروعك.',
  })
  const { busy, act, messages } = useAction(view.retry)
  // حالة النموذج فوق حالة التحميل: إعادة التحميل لا تمحو ما كتبه الطالب.
  const [rows, setRows] = useState<EvidenceRow[]>([emptyEvidence()])
  const [note, setNote] = useState('')

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="مشروعي النهائي"
          subtitle={view.data ? `${view.data.trackTitle} — ${projectNextStep(view.data)}` : undefined}
          actions={
            <div className="guidance-admin__actions">
              <Button variant="secondary" to={`${base}/milestones`}>مراحلي</Button>
              <Button variant="ghost" to="/student/guidance">إرشادي</Button>
            </div>
          }
        />
        {messages}
        <DashboardResourceState state={view} emptyTitle="الاشتراك غير موجود" emptyDescription="عُد إلى «إرشادي»." onRetry={view.retry}>
          {(v) => {
            if (!v) return null
            const { project, actions } = v
            if (!project) {
              return (
                <Card className="guidance-editor__section">
                  <p role="status">يسند مرشدك مشروعك النهائي بعد اعتماد خطتك — بسيناريو يخصّك ومعايير تقييم معلنة.</p>
                  <div>
                    <Button variant="secondary" to={`${base}/milestones`}>مراحلي</Button>
                  </div>
                </Card>
              )
            }
            const stage = actions.canSubmitDesign ? 'design' : actions.canSubmitBuild ? 'build' : null
            const latestBuild = project.submissions.find((s) => s.kind === 'PROJECT')
            return (
              <>
                <Card className="guidance-editor__section">
                  <ProjectState project={project} />
                  <ProjectBrief project={project} />
                  <DefenseNotes project={project} />
                  {project.status !== 'PASSED' && project.status !== 'DEFENSE' ? (
                    <p className="guidance-admin__muted">التسليم الأول بلا مقابل. {cyclesText(v.cycles)}</p>
                  ) : null}
                  {project.status === 'DEFENSE' ? (
                    <div className="guidance-editor__nested">
                      <strong>بقي الدفاع عن مشروعك</strong>
                      <span>نقاش من ١٠ إلى ٢٠ دقيقة في إحدى جلساتك: لماذا اخترت هذا التصميم، وأين نقاط الفشل، وماذا يتغيّر عند زيادة الحمل.</span>
                      <div>
                        <Button variant="primary" to={base}>احجز جلسة مع مرشدي</Button>
                      </div>
                    </div>
                  ) : null}
                  {!actions.live && project.status !== 'PASSED' ? (
                    <p className="guidance-editor__readonly">اشتراكك غير نشط الآن — مشروعك وتسليماتك محفوظة للقراءة.</p>
                  ) : null}
                </Card>

                {project.submissions.length > 0 ? (
                  <Card className="guidance-editor__section">
                    <h2 style={{ margin: 0, fontSize: 17 }}>تسليماتي</h2>
                    {project.submissions.map((s) => (
                      <Attempt key={s.id} submission={s} label={stageLabel(s)} passedLabel={passedLabel(s)}>
                        {s === latestBuild && actions.canAppeal && s.review ? <AppealForm reviewId={s.review.id} busy={busy} act={act} /> : null}
                      </Attempt>
                    ))}
                  </Card>
                ) : null}

                {actions.noCycles ? (
                  <Card className="guidance-editor__section">
                    <p className="guidance-admin__alert" role="status">
                      استُنفدت دورات إعادة التسليم في باقتك. تواصل مع مرشدك — يحدّد معك الخطوة التالية.
                    </p>
                  </Card>
                ) : null}

                {stage ? (
                  <Card className="guidance-editor__section">
                    <h2 style={{ margin: 0, fontSize: 17 }}>
                      {stage === 'design' ? 'سلّم تصميم المشروع' : project.status === 'CHANGES_REQUESTED' ? 'أعد تسليم المشروع' : 'سلّم المشروع'}
                    </h2>
                    <p className="guidance-admin__muted">
                      {stage === 'design'
                        ? 'وثيقة تصميم تشرح المكوّنات والبيانات والقرارات — يعتمدها مرشدك قبل أن تبدأ التنفيذ.'
                        : actions.nextUsesCycle
                          ? `إعادة التسليم تستهلك دورة من باقتك. ${cyclesText(v.cycles)}`
                          : 'تسليمك الأول بلا مقابل.'}
                    </p>
                    <EvidenceForm
                      enrollmentId={enrollmentId}
                      rows={rows}
                      setRows={setRows}
                      allowed={project.evidenceTypes}
                      note={note}
                      setNote={setNote}
                      busy={busy}
                      submitLabel={stage === 'design' ? 'سلّم التصميم' : 'سلّم المشروع'}
                      onSubmit={async () => {
                        if (stage === 'build' && actions.nextUsesCycle && !(await confirmDialog('إعادة التسليم تستهلك دورة من باقتك ولا تُستردّ. متابعة؟'))) return
                        void act(async () => {
                          await backendPost(`${api}/${stage === 'design' ? 'design' : 'submissions'}`, {
                            evidence: evidencePayload(rows),
                            ...(note.trim() ? { note } : {}),
                          })
                          setRows([emptyEvidence(project.evidenceTypes[0])])
                          setNote('')
                          return stage === 'design' ? 'سُلّم التصميم. يراجعه مرشدك قبل التنفيذ.' : 'سُلّم المشروع. لا يُعدَّل التسليم بعد إرساله، ويراجعه مرشدك قريباً.'
                        })
                      }}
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

// ─────────────────────────────── المرشد والأدمن ───────────────────────────────

export function MentorGuidanceProjectPage() {
  return <StaffProjectPage role="MENTOR" />
}

/** الأدمن يقرأ المشروع، ومنح دورة إعادة تسليم إضافية له وحده (رصيد مدفوع). */
export function AdminGuidanceProjectPage() {
  return <StaffProjectPage role="ADMIN" />
}

type Decision = 'PASSED' | 'CHANGES_REQUESTED' | ''

function StaffProjectPage({ role }: { role: 'MENTOR' | 'ADMIN' }) {
  const { enrollmentId = '' } = useParams()
  const mentor = role === 'MENTOR'
  const api = `/guidance/mentor/enrollments/${encodeURIComponent(enrollmentId)}/project`
  const view = useBackendResource<MentorProject | null>({
    path: api,
    initial: null,
    isEmpty: (v) => v === null,
    errorMessage: 'تعذّر تحميل مشروع الطالب.',
  })
  const { busy, act, messages } = useAction(view.retry)
  // كل النماذج فوق حالة التحميل: رفض الخادم لا يمحو ما كتبه المرشد.
  const [draft, setDraft] = useState<BriefDraft | null>(null)
  const [levels, setLevels] = useState<LevelChoice>({})
  const [decision, setDecision] = useState<Decision>('')
  const [feedback, setFeedback] = useState('')
  const [internal, setInternal] = useState('')
  const [due, setDue] = useState('')
  const [sessionId, setSessionId] = useState('')
  const [outcome, setOutcome] = useState<'PASSED' | 'REPEAT' | ''>('')
  const [defenseNotes, setDefenseNotes] = useState('')
  const [grantReason, setGrantReason] = useState('')

  const resetReview = () => {
    setLevels({})
    setDecision('')
    setFeedback('')
    setInternal('')
    setDue('')
  }

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="المشروع النهائي"
          subtitle={view.data ? `${view.data.student.fullName} — ${view.data.trackTitle}` : undefined}
          actions={
            mentor ? (
              <div className="guidance-admin__actions">
                <Button variant="secondary" to={`/mentor/guidance/students/${encodeURIComponent(enrollmentId)}`}>رحلة الطالب</Button>
                <Button variant="ghost" to="/mentor/guidance/reviews">طابور المراجعة</Button>
              </div>
            ) : (
              <Button variant="secondary" to="/admin/guidance/packages">الباقات والاشتراكات</Button>
            )
          }
        />
        {messages}
        <DashboardResourceState state={view} emptyTitle="الاشتراك غير موجود" emptyDescription="عُد إلى طلابك." onRetry={view.retry}>
          {(v) => {
            if (!v) return null
            const { project } = v
            const form = draft ?? briefDraft(project, v.rubrics)
            const patch = (value: Partial<BriefDraft>) => setDraft({ ...form, ...value })
            const pending = pendingSubmission(project)
            const history = (project?.submissions ?? []).filter((s) => !(mentor && s.id === pending?.id))
            const design = pending?.kind === 'PROJECT_DESIGN'
            const criteria = pending && !design && project ? project.rubric.criteria : []
            const blocked = pending && !design && project ? passBlock(scorePreview(criteria, levels), project.rubric.passingScore) : null
            return (
              <>
                {mentor && v.canAssign ? (
                  <Card className="guidance-editor__section">
                    <h2 style={{ margin: 0, fontSize: 17 }}>{project ? 'تعديل وصف المشروع' : 'إسناد المشروع النهائي'}</h2>
                    <p className="guidance-admin__muted">
                      {v.gates.requiresDefense
                        ? 'باقة الطالب تشمل بوابة تصميم قبل التنفيذ ودفاعاً بعده.'
                        : 'باقة الطالب: تسليم ومراجعة ختامية بلا بوابة تصميم ولا دفاع.'}{' '}
                      سيناريو يخصّ هذا الطالب، والمعايير من Rubric إصدار مساره. يُعدَّل الوصف حتى أول تسليم.
                    </p>
                    <InputField id="pj-title" label="عنوان المشروع" value={form.title} onChange={(e) => patch({ title: e.target.value })} />
                    <TextAreaField
                      id="pj-brief"
                      label="السيناريو"
                      hint="سياق العمل والعميل والقيود — يختلف من طالب لآخر والمهارات المقيسة واحدة."
                      value={form.brief}
                      onChange={(e) => patch({ brief: e.target.value })}
                    />
                    <TextAreaField id="pj-deliverables" label="المخرجات المطلوبة" value={form.deliverables} onChange={(e) => patch({ deliverables: e.target.value })} />
                    <div className="guidance-admin__grid">
                      <SelectField id="pj-rubric" label="Rubric التقييم" value={form.rubricId} onChange={(e) => patch({ rubricId: e.target.value })}>
                        {v.rubrics.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.title} — حدّ النجاح {ar(r.passingScore)}٪
                          </option>
                        ))}
                      </SelectField>
                      <InputField id="pj-due" label="موعد التسليم (اختياري)" type="date" value={form.due} onChange={(e) => patch({ due: e.target.value })} />
                    </div>
                    <fieldset className="guidance-editor__nested">
                      <legend style={{ fontWeight: 800 }}>الأدلة المقبولة</legend>
                      <EvidenceChecks id="pj" value={form.evidenceTypes} onChange={(evidenceTypes) => patch({ evidenceTypes })} />
                    </fieldset>
                    <div>
                      <Button
                        variant="primary"
                        disabled={busy}
                        onClick={() =>
                          act(async () => {
                            const res = await backendPut<{ created: boolean }>(api, briefPayload(form))
                            return res.created ? 'أُسند المشروع ووصل الطالب إشعار به.' : 'حُفظ وصف المشروع.'
                          })
                        }
                      >
                        {project ? 'احفظ الوصف' : 'أسنِد المشروع'}
                      </Button>
                    </div>
                  </Card>
                ) : null}

                {!project ? (
                  !v.canAssign || !mentor ? (
                    <Card className="guidance-editor__section">
                      <p role="status">
                        {v.enrollmentStatus === 'ACTIVE' ? 'لم يُسنَد مشروع نهائي لهذا الطالب بعد.' : 'يُسنَد المشروع النهائي بعد اعتماد خطة الطالب.'}
                      </p>
                    </Card>
                  ) : null
                ) : (
                  <>
                    <Card className="guidance-editor__section">
                      <ProjectState project={project} />
                      <ProjectBrief project={project} />
                      <DefenseNotes project={project} />
                      <p className="guidance-admin__muted">{cyclesText(v.cycles)}</p>
                    </Card>

                    {pending && mentor ? (
                      <Card className="guidance-editor__section">
                        <h2 style={{ margin: 0, fontSize: 17 }}>{design ? 'مراجعة التصميم' : 'مراجعة التنفيذ'}</h2>
                        <Attempt submission={pending} label={stageLabel(pending)} passedLabel={passedLabel(pending)} />
                        {design ? (
                          <p className="guidance-admin__muted">بوابة التصميم قرار وملاحظة: هل يصلح أساساً للتنفيذ؟ الدرجات لمراجعة التنفيذ.</p>
                        ) : (
                          <RubricScoring criteria={criteria} passingScore={project.rubric.passingScore} levels={levels} setLevels={setLevels} />
                        )}
                        <SelectField id="rv-decision" label="القرار" value={decision} onChange={(e) => setDecision(e.target.value as Decision)}>
                          <option value="" disabled>اختر القرار</option>
                          <option value="PASSED" disabled={blocked !== null}>
                            {design ? 'اعتماد التصميم — يبدأ التنفيذ' : project.requiresDefense ? 'قبول التنفيذ — يبقى الدفاع' : 'قبول المشروع'}
                          </option>
                          <option value="CHANGES_REQUESTED">مطلوب تعديل</option>
                        </SelectField>
                        <TextAreaField
                          id="rv-feedback"
                          label="ملاحظتك للطالب"
                          hint={
                            decision === 'CHANGES_REQUESTED' && !design
                              ? 'المعيار غير المستوفى والتغيير المطلوب وكيف يتحقق منه — إعادة التسليم تستهلك دورة من باقته.'
                              : 'ما تحقق، وما يُبنى عليه في الخطوة التالية.'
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
                                await backendPost(`/guidance/mentor/project-submissions/${pending.id}/review`, {
                                  decision,
                                  scores: design ? [] : scorePayload(criteria, levels),
                                  feedback,
                                  ...(dueAt ? { dueAt } : {}),
                                  ...(internal.trim() ? { internalNotes: internal } : {}),
                                })
                                resetReview()
                                return decision === 'PASSED' ? 'حُفظت المراجعة وأُبلغ الطالب بالخطوة التالية.' : 'أُرسل طلب التعديل للطالب بملاحظتك.'
                              })
                            }
                          >
                            احفظ المراجعة
                          </Button>
                        </div>
                      </Card>
                    ) : null}

                    {project.status === 'DEFENSE' && mentor ? (
                      <Card className="guidance-editor__section">
                        <h2 style={{ margin: 0, fontSize: 17 }}>الدفاع</h2>
                        <p className="guidance-admin__muted">
                          نقاش ١٠–٢٠ دقيقة في إحدى جلسات الباقة: سبب اختيار التصميم وقاعدة البيانات والمصادقة، ونقاط الفشل، وما يتغيّر عند زيادة الحمل.
                        </p>
                        {v.completedSessions.length === 0 ? (
                          <p className="guidance-editor__readonly">لا جلسة مكتملة مع الطالب بعد — يحجز جلسة للدفاع، وتُسجَّل نتيجته هنا بعد اكتمالها.</p>
                        ) : (
                          <>
                            <SelectField id="df-session" label="جلسة الدفاع" value={sessionId} onChange={(e) => setSessionId(e.target.value)}>
                              <option value="" disabled>اختر الجلسة المكتملة</option>
                              {v.completedSessions.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {riyadhDayLabel(s.startAt)} — {riyadhTimeLabel(s.startAt)}
                                </option>
                              ))}
                            </SelectField>
                            <SelectField id="df-outcome" label="النتيجة" value={outcome} onChange={(e) => setOutcome(e.target.value as typeof outcome)}>
                              <option value="" disabled>اختر النتيجة</option>
                              <option value="PASSED">اجتاز الدفاع — يكتمل المشروع</option>
                              <option value="REPEAT">يُعاد الدفاع</option>
                            </SelectField>
                            <TextAreaField
                              id="df-notes"
                              label="دليل الفهم ونتيجة المناقشة"
                              hint="يراه الطالب ويدخل تقريره."
                              value={defenseNotes}
                              onChange={(e) => setDefenseNotes(e.target.value)}
                            />
                            <div>
                              <Button
                                variant="primary"
                                disabled={busy || sessionId === '' || outcome === ''}
                                onClick={() =>
                                  act(async () => {
                                    const res = await backendPost<{ passed: boolean }>(`/guidance/mentor/projects/${project.id}/defense`, {
                                      sessionId,
                                      outcome,
                                      notes: defenseNotes,
                                    })
                                    setOutcome('')
                                    setDefenseNotes('')
                                    return res.passed ? 'سُجّل اجتياز الدفاع واكتمل مشروع الطالب.' : 'سُجّلت إعادة الدفاع وأُبلغ الطالب بملاحظتك.'
                                  })
                                }
                              >
                                سجّل نتيجة الدفاع
                              </Button>
                            </div>
                          </>
                        )}
                      </Card>
                    ) : null}

                    {!mentor && project.status !== 'PASSED' && project.status !== 'DEFENSE' ? (
                      <Card className="guidance-editor__section">
                        <h2 style={{ margin: 0, fontSize: 17 }}>دورة إعادة تسليم إضافية</h2>
                        <p className="guidance-admin__muted">رصيد مدفوع يتغيّر: يُسجَّل في الدفتر وسجل التدقيق بسببه، ويُبلَّغ الطالب.</p>
                        <TextAreaField id="gc-reason" label="السبب" value={grantReason} onChange={(e) => setGrantReason(e.target.value)} />
                        <div>
                          <Button
                            variant="secondary"
                            disabled={busy}
                            onClick={async () => {
                              if (!(await confirmDialog('تُضاف دورة إعادة تسليم إلى رصيد الطالب. متابعة؟'))) return
                              void act(async () => {
                                await backendPost(`/guidance/admin/projects/${project.id}/grant-cycle`, { reason: grantReason })
                                setGrantReason('')
                                return 'أُضيفت الدورة إلى رصيد الطالب وأُبلغ بها.'
                              })
                            }}
                          >
                            امنح دورة إضافية
                          </Button>
                        </div>
                      </Card>
                    ) : null}

                    {history.length > 0 ? (
                      <Card className="guidance-editor__section">
                        <h2 style={{ margin: 0, fontSize: 17 }}>سجلّ التسليمات</h2>
                        {history.map((s) => <Attempt key={s.id} submission={s} label={stageLabel(s)} passedLabel={passedLabel(s)} />)}
                      </Card>
                    ) : null}
                  </>
                )}
              </>
            )
          }}
        </DashboardResourceState>
      </div>
    </Container>
  )
}
