import { useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  GUIDANCE_SKILL_LEVEL_MAX,
  GUIDANCE_SKILL_LEVEL_MIN,
  type GuidanceVersionContent,
} from '@etra/validators'
import { Badge } from '../../components/Badge/Badge'
import { Button } from '../../components/Button/Button'
import { Card } from '../../components/Card/Card'
import { Container } from '../../components/Container/Container'
import { InputField, SelectField, TextAreaField } from '../../components/InputField/InputField'
import { PageHeader } from '../../components/PageHeader/PageHeader'
import { useGuidanceConfirmation, useGuidanceNavigationGuard } from './GuidanceConfirmation'
import { DashboardResourceState } from '../../components/ResourceState/ResourceState'
import { BackendError, backendErrorMessage, backendPost, backendPut } from '../../lib/backendClient'
import {
  STATUS_LABEL,
  STATUS_TONE,
  challengeKeys,
  contentPayload,
  emptyChallenge,
  emptyMilestone,
  emptyRubric,
  moveItem,
  nextKey,
  removeLevelFromContent,
  removeRubricFromContent,
  removeSkillFromContent,
  rubricWeightTotal,
  unusedSkills,
  versionActions,
  type GuidanceSkillRow,
  type GuidanceVersionDetail,
  type VersionActionView,
} from '../../lib/guidanceCatalogAdmin'
import { useBackendResource } from '../../lib/useBackendResource'
import { EvidenceChecks } from './GuidanceEvidence'
import { AdminGuidanceQuestions } from './adminGuidanceQuestions'
import { GuidanceContentAssets } from './GuidanceContentAssets'
import './admin-guidance.css'
import { confirmDialog } from '../../components/ConfirmDialog/ConfirmDialog'

type Content = GuidanceVersionContent
type Milestone = Content['milestones'][number]
type Challenge = Milestone['challenges'][number]

const NO_SKILLS: GuidanceSkillRow[] = []
const LEVELS = Array.from(
  { length: GUIDANCE_SKILL_LEVEL_MAX - GUIDANCE_SKILL_LEVEL_MIN + 1 },
  (_, i) => GUIDANCE_SKILL_LEVEL_MIN + i,
)

/**
 * محرّر إصدار المسار. يحرّر «مستند المحتوى» كاملاً في الذاكرة ثم يحفظه دفعة
 * واحدة (`PUT /content`) — الخادم يستبدله في معاملة. خارج DRAFT
 * وCHANGES_REQUESTED يُعرض للقراءة فقط (الحقول معطّلة بـfieldset).
 */
export function AdminGuidanceVersionEditor({ mentor = false }: { mentor?: boolean } = {}) {
  const base = mentor ? '/guidance/mentor/content' : '/guidance/admin'
  const { versionId = '' } = useParams()
  const version = useBackendResource<GuidanceVersionDetail | null>({
    path: versionId ? `${base}/versions/${versionId}` : null,
    initial: null,
    isEmpty: (row) => row === null,
    errorMessage: 'تعذّر تحميل الإصدار.',
  })
  const skills = useBackendResource<GuidanceSkillRow[]>({
    path: `${base}/skills`,
    initial: NO_SKILLS,
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل المهارات.',
  })

  return (
    <Container>
      <DashboardResourceState
        state={version}
        emptyTitle="الإصدار غير موجود"
        emptyDescription="تحقّق من الرابط."
        onRetry={version.retry}
      >
        {(detail) =>
          detail ? (
            <Editor mentor={mentor} key={`${detail.id}:${detail.updatedAt}:${detail.status}`} detail={detail} skills={skills.data} onReload={version.retry} />
          ) : null
        }
      </DashboardResourceState>
    </Container>
  )
}

function Editor({
  detail,
  skills,
  onReload,
  mentor,
}: {
  detail: GuidanceVersionDetail
  skills: GuidanceSkillRow[]
  onReload: () => void
  mentor: boolean
}) {
  const base = mentor ? '/guidance/mentor/content' : '/guidance/admin'
  const [content, setContent] = useState<Content>(detail.content)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [issues, setIssues] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [reason, setReason] = useState('')

  const { confirm, dialog } = useGuidanceConfirmation()
  useGuidanceNavigationGuard(dirty || busy, confirm)

  const skillName = useMemo(() => new Map(skills.map((s) => [s.id, s.name])), [skills])
  const versionSkills = content.skills.map((s) => ({ id: s.skillId, name: skillName.get(s.skillId) ?? s.skillId }))
  const editable = detail.editable

  function update(next: Content | ((current: Content) => Content)) {
    setContent((current) => (typeof next === 'function' ? next(current) : next))
    setDirty(true)
    setNotice(null)
  }

  function patchMilestone(index: number, patch: Partial<Milestone>) {
    update((c) => ({ ...c, milestones: c.milestones.map((m, i) => (i === index ? { ...m, ...patch } : m)) }))
  }

  function patchChallenge(mIndex: number, cIndex: number, patch: Partial<Challenge>) {
    update((c) => ({
      ...c,
      milestones: c.milestones.map((m, i) =>
        i === mIndex ? { ...m, challenges: m.challenges.map((ch, j) => (j === cIndex ? { ...ch, ...patch } : ch)) } : m,
      ),
    }))
  }

  function fail(err: unknown, fallback: string) {
    setError(backendErrorMessage(err, fallback))
    setIssues(err instanceof BackendError ? err.issues : [])
  }

  async function save() {
    setBusy(true)
    setError(null)
    setIssues([])
    try {
      await backendPut(`${base}/versions/${detail.id}/content`, contentPayload(content))
      setDirty(false)
      setNotice('حُفظ الإصدار.')
      onReload()
    } catch (err) {
      fail(err, 'تعذّر حفظ الإصدار.')
    } finally {
      setBusy(false)
    }
  }

  async function transition(view: VersionActionView) {
    if (dirty) {
      setError('احفظ التعديلات أولاً — الإجراء يُطبَّق على المحفوظ.')
      return
    }
    if (view.needsReason && !reason.trim()) {
      setError('اكتب السبب في الحقل أعلاه قبل هذا الإجراء.')
      return
    }
    if (view.action === 'PUBLISH' && !await confirm({ title: 'نشر إصدار المحتوى', message: 'سيحل هذا الإصدار محل الإصدار المنشور الحالي. لا يفتح نشر المحتوى البيع أو الوصول العام تلقائيًا.', confirmLabel: 'انشر الإصدار' })) {
      return
    }
    setBusy(true)
    setError(null)
    setIssues([])
    try {
      await backendPost(`${base}/versions/${detail.id}/${mentor ? 'submit' : 'transition'}`, {
        action: view.action,
        reason: reason.trim() || undefined,
      })
      setReason('')
      onReload()
    } catch (err) {
      fail(err, 'تعذّر تنفيذ الإجراء.')
    } finally {
      setBusy(false)
    }
  }

  const actions = versionActions(detail.status).filter((action) => !mentor || action.action === 'SUBMIT')
  const shownIssues = issues.length > 0 ? issues : dirty ? [] : detail.reviewIssues

  return (
    <div className="guidance-editor">
      {dialog}
      <PageHeader
        title={`الإصدار ${detail.version}`}
        subtitle="حرّر المحتوى كاملاً ثم احفظ. الإرسال للمراجعة والاعتماد والنشر تُطبَّق على المحفوظ."
        actions={
          <Button variant="ghost" to={mentor ? '/mentor/guidance/content' : `/admin/guidance/tracks/${detail.trackId}`}>
            صفحة المسار
          </Button>
        }
      />

      <Card className="guidance-editor__section">
        <div className="guidance-editor__status">
          <Badge tone={STATUS_TONE[detail.status]}>{STATUS_LABEL[detail.status]}</Badge>
          {dirty ? <Badge tone="warning">تعديلات غير محفوظة</Badge> : null}
        </div>
        {detail.reviewNote && detail.status === 'CHANGES_REQUESTED' ? (
          <p className="guidance-editor__readonly">
            <strong>ملاحظة المراجعة: </strong>
            {detail.reviewNote}
          </p>
        ) : null}
        {actions.length > 0 ? (
          <>
            {actions.some((a) => a.needsReason) ? (
              <TextAreaField
                id="transition-reason"
                label="السبب (لطلب التعديل أو الإيقاف)"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            ) : null}
            <div className="guidance-admin__actions">
              {actions.map((view) => (
                <Button key={view.action} variant={view.variant} disabled={busy} onClick={() => transition(view)}>
                  {view.label}
                </Button>
              ))}
            </div>
          </>
        ) : null}
        {error ? <p className="guidance-admin__alert" role="alert">{error}</p> : null}
        {notice ? <p className="guidance-admin__notice" role="status">{notice}</p> : null}
        {detail.status !== 'PUBLISHED' && detail.status !== 'DEPRECATED' ? (
          <div className={`guidance-editor__issues ${shownIssues.length === 0 ? 'guidance-editor__issues--ok' : ''}`}>
            <h3>{shownIssues.length === 0 ? (dirty ? 'احفظ لإعادة الفحص' : 'المحتوى مكتمل للمراجعة') : 'ما ينقص قبل المراجعة'}</h3>
            {shownIssues.length > 0 ? (
              <ul>
                {shownIssues.map((issue) => <li key={issue}>{issue}</li>)}
              </ul>
            ) : null}
          </div>
        ) : null}
        {!editable ? (
          <p className="guidance-editor__readonly">
            هذا الإصدار للقراءة فقط في حالته الحالية. للتعديل على منشور، أنشئ إصداراً جديداً من صفحة المسار.
          </p>
        ) : null}
      </Card>

      <GuidanceContentAssets versionId={detail.id} audience={mentor ? 'mentor' : 'admin'} editable={editable && !dirty && !busy} milestones={detail.content.milestones} />
      <Card className="guidance-editor__section">
        <AdminGuidanceQuestions embedded scope={{ versionId: detail.id, skills: detail.content.skills.map((skill) => ({ id: skill.skillId, name: skillName.get(skill.skillId) ?? skill.skillId })), editable: editable && !dirty && !busy }} />
      </Card>
      {dirty ? <p className="guidance-admin__muted">احفظ المحتوى قبل رفع ملف مرتبط بمرحلة.</p> : null}
      <fieldset disabled={!editable || busy}>
        <Card className="guidance-editor__section">
          <TextAreaField
            id="change-note"
            label="ملاحظة الإصدار (ما الذي تغيّر؟)"
            value={content.changeNote ?? ''}
            onChange={(e) => update((c) => ({ ...c, changeNote: e.target.value }))}
          />
          <TextAreaField
            id="requirements"
            label="متطلبات البدء — سطر لكل متطلب (تظهر في التقرير المجاني قبل الشراء)"
            hint="الجهاز، الأدوات، المعرفة السابقة. مثال: حاسوب بذاكرة ٨ جيجابايت."
            value={content.requirements.join('\n')}
            onChange={(e) => update((c) => ({ ...c, requirements: e.target.value.split('\n') }))}
          />
        </Card>

        {/* ─── المستويات ─── */}
        <Card className="guidance-editor__section">
          <div className="guidance-editor__section-head">
            <h2>المستويات</h2>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                update((c) => ({
                  ...c,
                  levels: [...c.levels, { key: nextKey('L', c.levels.map((l) => l.key)), title: '' }],
                }))
              }
            >
              مستوى +
            </Button>
          </div>
          {content.levels.length === 0 ? <p className="guidance-admin__muted">لا مستويات بعد.</p> : null}
          {content.levels.map((level, index) => (
            <div className="guidance-editor__row" key={level.key}>
              <InputField id={`level-${level.key}-key`} label="المفتاح" value={level.key} disabled />
              <InputField
                id={`level-${level.key}-title`}
                label="العنوان"
                value={level.title}
                onChange={(e) =>
                  update((c) => ({ ...c, levels: c.levels.map((l, i) => (i === index ? { ...l, title: e.target.value } : l)) }))
                }
              />
              <InputField
                id={`level-${level.key}-desc`}
                label="الوصف"
                value={level.description ?? ''}
                onChange={(e) =>
                  update((c) => ({ ...c, levels: c.levels.map((l, i) => (i === index ? { ...l, description: e.target.value } : l)) }))
                }
              />
              <div className="guidance-editor__row-actions">
                <Button size="sm" variant="ghost" aria-label="تحريك لأعلى" onClick={() => update((c) => ({ ...c, levels: moveItem(c.levels, index, index - 1) }))}>↑</Button>
                <Button size="sm" variant="danger" onClick={() => update((c) => removeLevelFromContent(c, level.key))}>حذف</Button>
              </div>
            </div>
          ))}
        </Card>

        {/* ─── المهارات والمتطلبات ─── */}
        <Card className="guidance-editor__section">
          <div className="guidance-editor__section-head">
            <h2>المهارات والمستوى المستهدف</h2>
            <SelectField
              id="add-skill"
              label="أضف مهارة"
              value=""
              onChange={(e) => {
                const skillId = e.target.value
                if (!skillId) return
                update((c) => ({ ...c, skills: [...c.skills, { skillId, targetLevel: 3 }] }))
              }}
            >
              <option value="">اختر…</option>
              {unusedSkills(skills, content).map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </SelectField>
          </div>
          {content.skills.map((skill, index) => (
            <div className="guidance-editor__row" key={skill.skillId}>
              <strong>{skillName.get(skill.skillId) ?? 'مهارة غير معروفة'}</strong>
              <SelectField
                id={`skill-${skill.skillId}-level`}
                label="المستوى"
                value={skill.levelKey ?? ''}
                onChange={(e) =>
                  update((c) => ({ ...c, skills: c.skills.map((s, i) => (i === index ? { ...s, levelKey: e.target.value } : s)) }))
                }
              >
                <option value="">—</option>
                {content.levels.map((l) => <option key={l.key} value={l.key}>{l.title || l.key}</option>)}
              </SelectField>
              <SelectField
                id={`skill-${skill.skillId}-target`}
                label="المستهدف (١–٥)"
                value={String(skill.targetLevel)}
                onChange={(e) =>
                  update((c) => ({ ...c, skills: c.skills.map((s, i) => (i === index ? { ...s, targetLevel: Number(e.target.value) } : s)) }))
                }
              >
                {LEVELS.map((n) => <option key={n} value={n}>{n}</option>)}
              </SelectField>
              <div className="guidance-editor__row-actions">
                <Button size="sm" variant="danger" onClick={() => update((c) => removeSkillFromContent(c, skill.skillId))}>إزالة</Button>
              </div>
            </div>
          ))}

          <h3 style={{ margin: '8px 0 0', fontSize: 15 }}>المتطلبات السابقة</h3>
          {content.prerequisites.map((p, index) => (
            <div className="guidance-editor__row" key={`${p.skillId}-${p.requiresSkillId}-${index}`}>
              <SelectField
                id={`prereq-${index}-skill`}
                label="المهارة"
                value={p.skillId}
                onChange={(e) =>
                  update((c) => ({ ...c, prerequisites: c.prerequisites.map((x, i) => (i === index ? { ...x, skillId: e.target.value } : x)) }))
                }
              >
                {versionSkills.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </SelectField>
              <SelectField
                id={`prereq-${index}-requires`}
                label="تتطلب أولاً"
                value={p.requiresSkillId}
                onChange={(e) =>
                  update((c) => ({ ...c, prerequisites: c.prerequisites.map((x, i) => (i === index ? { ...x, requiresSkillId: e.target.value } : x)) }))
                }
              >
                {versionSkills.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </SelectField>
              <div className="guidance-editor__row-actions">
                <Button size="sm" variant="danger" onClick={() => update((c) => ({ ...c, prerequisites: c.prerequisites.filter((_, i) => i !== index) }))}>حذف</Button>
              </div>
            </div>
          ))}
          <div>
            <Button
              size="sm"
              variant="secondary"
              disabled={versionSkills.length < 2}
              onClick={() =>
                update((c) => ({
                  ...c,
                  prerequisites: [...c.prerequisites, { skillId: versionSkills[1]!.id, requiresSkillId: versionSkills[0]!.id }],
                }))
              }
            >
              متطلب سابق +
            </Button>
          </div>
        </Card>

        {/* ─── الـRubrics ─── */}
        <Card className="guidance-editor__section">
          <div className="guidance-editor__section-head">
            <h2>معايير التقييم (Rubrics)</h2>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => update((c) => ({ ...c, rubrics: [...c.rubrics, emptyRubric(nextKey('r', c.rubrics.map((r) => r.key)))] }))}
            >
              Rubric +
            </Button>
          </div>
          {content.rubrics.map((rubric, rIndex) => {
            const total = rubricWeightTotal(rubric)
            const setRubric = (patch: Partial<typeof rubric>) =>
              update((c) => ({ ...c, rubrics: c.rubrics.map((r, i) => (i === rIndex ? { ...r, ...patch } : r)) }))
            return (
              <div className="guidance-editor__nested" key={rubric.key}>
                <div className="guidance-editor__row">
                  <InputField id={`rubric-${rubric.key}-key`} label="المفتاح" value={rubric.key} disabled />
                  <InputField id={`rubric-${rubric.key}-title`} label="العنوان" value={rubric.title} onChange={(e) => setRubric({ title: e.target.value })} />
                  <InputField
                    id={`rubric-${rubric.key}-pass`}
                    label="حدّ النجاح /١٠٠"
                    type="number"
                    min={1}
                    max={100}
                    value={rubric.passingScore}
                    onChange={(e) => setRubric({ passingScore: Number(e.target.value) })}
                  />
                  <div className="guidance-editor__row-actions">
                    <span className={`guidance-editor__weight ${total === 100 ? 'guidance-editor__weight--ok' : 'guidance-editor__weight--bad'}`}>
                      مجموع الأوزان {total}٪
                    </span>
                    <Button size="sm" variant="danger" onClick={() => update((c) => removeRubricFromContent(c, rubric.key))}>حذف</Button>
                  </div>
                </div>
                {rubric.criteria.map((criterion, cIndex) => {
                  const setCriterion = (patch: Partial<typeof criterion>) =>
                    setRubric({ criteria: rubric.criteria.map((x, i) => (i === cIndex ? { ...x, ...patch } : x)) })
                  return (
                    <div className="guidance-editor__row" key={cIndex}>
                      <InputField id={`crit-${rubric.key}-${cIndex}-title`} label="المعيار" value={criterion.title} onChange={(e) => setCriterion({ title: e.target.value })} />
                      <InputField
                        id={`crit-${rubric.key}-${cIndex}-weight`}
                        label="الوزن ٪"
                        type="number"
                        min={1}
                        max={100}
                        value={criterion.weight}
                        onChange={(e) => setCriterion({ weight: Number(e.target.value) })}
                      />
                      <InputField id={`crit-${rubric.key}-${cIndex}-desc`} label="الوصف" value={criterion.description ?? ''} onChange={(e) => setCriterion({ description: e.target.value })} />
                      <div className="guidance-editor__row-actions">
                        <label className="guidance-editor__checks">
                          <input type="checkbox" checked={criterion.isCritical} onChange={(e) => setCriterion({ isCritical: e.target.checked })} />
                          حرج
                        </label>
                        <Button size="sm" variant="ghost" disabled={rubric.criteria.length === 1} onClick={() => setRubric({ criteria: rubric.criteria.filter((_, i) => i !== cIndex) })}>حذف</Button>
                      </div>
                    </div>
                  )
                })}
                <div>
                  <Button size="sm" variant="ghost" onClick={() => setRubric({ criteria: [...rubric.criteria, { title: '', weight: 10, isCritical: false }] })}>
                    معيار +
                  </Button>
                </div>
              </div>
            )
          })}
        </Card>

        {/* ─── المراحل ─── */}
        <Card className="guidance-editor__section">
          <div className="guidance-editor__section-head">
            <h2>المراحل</h2>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => update((c) => ({ ...c, milestones: [...c.milestones, emptyMilestone(nextKey('m', c.milestones.map((m) => m.key)))] }))}
            >
              مرحلة +
            </Button>
          </div>
          {content.milestones.map((m, index) => (
            <details className="guidance-editor__nested guidance-editor__milestone" key={m.key} open={!m.title}>
              <summary>
                {index + 1}. {m.title || 'مرحلة بلا عنوان'} {m.isRequired ? '' : '(اختيارية)'}
              </summary>
              <div className="guidance-editor__row">
                <InputField id={`m-${m.key}-title`} label="العنوان" value={m.title} onChange={(e) => patchMilestone(index, { title: e.target.value })} />
                <SelectField id={`m-${m.key}-level`} label="المستوى" value={m.levelKey ?? ''} onChange={(e) => patchMilestone(index, { levelKey: e.target.value })}>
                  <option value="">—</option>
                  {content.levels.map((l) => <option key={l.key} value={l.key}>{l.title || l.key}</option>)}
                </SelectField>
                <SelectField id={`m-${m.key}-rubric`} label="Rubric التقييم" value={m.rubricKey ?? ''} onChange={(e) => patchMilestone(index, { rubricKey: e.target.value })}>
                  <option value="">—</option>
                  {content.rubrics.map((r) => <option key={r.key} value={r.key}>{r.title || r.key}</option>)}
                </SelectField>
                <InputField
                  id={`m-${m.key}-hours`}
                  label="الساعات التقديرية"
                  type="number"
                  min={1}
                  value={m.estimatedHours}
                  onChange={(e) => patchMilestone(index, { estimatedHours: Number(e.target.value) })}
                />
                <label className="guidance-editor__checks">
                  <input type="checkbox" checked={m.isRequired} onChange={(e) => patchMilestone(index, { isRequired: e.target.checked })} />
                  إلزامية
                </label>
              </div>
              <TextAreaField id={`m-${m.key}-problem`} label="المشكلة" value={m.problem} onChange={(e) => patchMilestone(index, { problem: e.target.value })} />
              <TextAreaField id={`m-${m.key}-output`} label="المخرج المتوقع" value={m.expectedOutput} onChange={(e) => patchMilestone(index, { expectedOutput: e.target.value })} />
              <TextAreaField id={`m-${m.key}-concept`} label="المفهوم" value={m.concept ?? ''} onChange={(e) => patchMilestone(index, { concept: e.target.value })} />
              <TextAreaField id={`m-${m.key}-demo`} label="العرض العملي" value={m.demo ?? ''} onChange={(e) => patchMilestone(index, { demo: e.target.value })} />
              <TextAreaField id={`m-${m.key}-practice`} label="الممارسة الموجّهة" value={m.practice ?? ''} onChange={(e) => patchMilestone(index, { practice: e.target.value })} />
              <TextAreaField id={`m-${m.key}-accept`} label="شرط القبول" value={m.acceptanceCriteria} onChange={(e) => patchMilestone(index, { acceptanceCriteria: e.target.value })} />
              <TextAreaField
                id={`m-${m.key}-insight`}
                label="خبرة المرشد (سياق ← قرار ← سبب ← نتيجة) — لا تظهر للزائر"
                value={m.mentorInsight ?? ''}
                onChange={(e) => patchMilestone(index, { mentorInsight: e.target.value })}
              />
              <div>
                <p className="guidance-admin__muted">أنواع الدليل المقبولة</p>
                <EvidenceChecks id={`m-${m.key}`} value={m.evidenceTypes} onChange={(evidenceTypes) => patchMilestone(index, { evidenceTypes })} />
              </div>
              <div>
                <p className="guidance-admin__muted">المهارات التي تطوّرها</p>
                <div className="guidance-editor__checks">
                  {versionSkills.map((s) => (
                    <label key={s.id}>
                      <input
                        type="checkbox"
                        checked={m.skillIds.includes(s.id)}
                        onChange={(e) =>
                          patchMilestone(index, {
                            skillIds: e.target.checked ? [...m.skillIds, s.id] : m.skillIds.filter((id) => id !== s.id),
                          })
                        }
                      />
                      {s.name}
                    </label>
                  ))}
                  {versionSkills.length === 0 ? <span className="guidance-admin__muted">أضف مهارات للإصدار أولاً.</span> : null}
                </div>
              </div>

              <div className="guidance-editor__nested">
                <div className="guidance-editor__section-head">
                  <h3 style={{ margin: 0, fontSize: 15 }}>الموارد</h3>
                  <Button size="sm" variant="ghost" onClick={() => patchMilestone(index, { resources: [...m.resources, { title: '', url: '' }] })}>مورد +</Button>
                </div>
                {m.resources.map((res, rIndex) => (
                  <div className="guidance-editor__row" key={rIndex}>
                    <InputField id={`m-${m.key}-res-${rIndex}-t`} label="العنوان" value={res.title} onChange={(e) => patchMilestone(index, { resources: m.resources.map((x, i) => (i === rIndex ? { ...x, title: e.target.value } : x)) })} />
                    <InputField id={`m-${m.key}-res-${rIndex}-u`} label="الرابط" dir="ltr" value={res.url} onChange={(e) => patchMilestone(index, { resources: m.resources.map((x, i) => (i === rIndex ? { ...x, url: e.target.value } : x)) })} />
                    <div className="guidance-editor__row-actions">
                      <Button size="sm" variant="ghost" onClick={() => patchMilestone(index, { resources: m.resources.filter((_, i) => i !== rIndex) })}>حذف</Button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="guidance-editor__nested">
                <div className="guidance-editor__section-head">
                  <h3 style={{ margin: 0, fontSize: 15 }}>التحديات</h3>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => patchMilestone(index, { challenges: [...m.challenges, emptyChallenge(nextKey('c', challengeKeys(content)))] })}
                  >
                    تحدٍّ +
                  </Button>
                </div>
                {m.challenges.map((ch, cIndex) => (
                  <div className="guidance-editor__nested" key={ch.key}>
                    <div className="guidance-editor__row">
                      <InputField id={`c-${ch.key}-title`} label="العنوان" value={ch.title} onChange={(e) => patchChallenge(index, cIndex, { title: e.target.value })} />
                      <SelectField id={`c-${ch.key}-rubric`} label="Rubric" value={ch.rubricKey ?? ''} onChange={(e) => patchChallenge(index, cIndex, { rubricKey: e.target.value })}>
                        <option value="">—</option>
                        {content.rubrics.map((r) => <option key={r.key} value={r.key}>{r.title || r.key}</option>)}
                      </SelectField>
                      <label className="guidance-editor__checks">
                        <input type="checkbox" checked={ch.isBaseline} onChange={(e) => patchChallenge(index, cIndex, { isBaseline: e.target.checked })} />
                        تحدٍّ أساسي (Baseline)
                      </label>
                      <div className="guidance-editor__row-actions">
                        <Button size="sm" variant="danger" onClick={() => patchMilestone(index, { challenges: m.challenges.filter((_, i) => i !== cIndex) })}>حذف</Button>
                      </div>
                    </div>
                    <TextAreaField id={`c-${ch.key}-prompt`} label="نص التحدي" value={ch.prompt} onChange={(e) => patchChallenge(index, cIndex, { prompt: e.target.value })} />
                    <EvidenceChecks id={`c-${ch.key}`} value={ch.evidenceTypes} onChange={(evidenceTypes) => patchChallenge(index, cIndex, { evidenceTypes })} />
                  </div>
                ))}
              </div>

              <div className="guidance-editor__row-actions">
                <Button size="sm" variant="ghost" onClick={() => update((c) => ({ ...c, milestones: moveItem(c.milestones, index, index - 1) }))}>تحريك لأعلى</Button>
                <Button size="sm" variant="ghost" onClick={() => update((c) => ({ ...c, milestones: moveItem(c.milestones, index, index + 1) }))}>تحريك لأسفل</Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={async () => {
                    if ((await confirmDialog(`حذف المرحلة «${m.title || m.key}» وتحدياتها؟`))) {
                      update((c) => ({ ...c, milestones: c.milestones.filter((_, i) => i !== index) }))
                    }
                  }}
                >
                  حذف المرحلة
                </Button>
              </div>
            </details>
          ))}
        </Card>
      </fieldset>

      {editable ? (
        <div className="guidance-editor__save">
          <Button variant="primary" disabled={busy || !dirty} onClick={save}>
            {busy ? 'جارٍ الحفظ…' : 'حفظ الإصدار'}
          </Button>
          <span className="guidance-admin__muted">
            {dirty ? 'لديك تعديلات غير محفوظة.' : 'كل التعديلات محفوظة.'}
          </span>
        </div>
      ) : null}
    </div>
  )
}

