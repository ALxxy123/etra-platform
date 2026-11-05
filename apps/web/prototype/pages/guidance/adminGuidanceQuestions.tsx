import { Fragment, useMemo, useState } from 'react'
import { GUIDANCE_QUESTION_KINDS, type GuidanceQuestionKind } from '@etra/validators'
import { Badge } from '../../components/Badge/Badge'
import { Button } from '../../components/Button/Button'
import { Card } from '../../components/Card/Card'
import { Container } from '../../components/Container/Container'
import { InputField, SelectField, TextAreaField } from '../../components/InputField/InputField'
import { PageHeader } from '../../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../../components/ResourceState/ResourceState'
import { Table } from '../../components/Table/Table'
import { backendErrorMessage, backendPost, backendPut } from '../../lib/backendClient'
import type { GuidanceSkillRow } from '../../lib/guidanceCatalogAdmin'
import {
  KIND_LABEL,
  emptyOption,
  emptyQuestionForm,
  questionPayload,
  questionToForm,
  type AdminQuestion,
  type QuestionForm,
} from '../../lib/guidanceQuestionsAdmin'
import { useBackendResource } from '../../lib/useBackendResource'
import './admin-guidance.css'
import { promptDialog } from '../../components/ConfirmDialog/ConfirmDialog'

/**
 * بنك أسئلة التقييم. السؤال الذي عُرض في محاولة لا يُعدَّل — يُؤرشف ويُنشأ
 * بديله بمجموعة التكافؤ نفسها — فلا تتغيّر محاولة قائمة بأثر رجعي. الأسئلة
 * المتكافئة (نفس المجموعة) تمنح الطالب نسخة لم يرها عند الإعادة.
 */

const NO_QUESTIONS: AdminQuestion[] = []
const NO_SKILLS: GuidanceSkillRow[] = []

export function AdminGuidanceQuestions({ scope, embedded = false }: { scope?: { versionId: string; skills: { id: string; name: string }[]; editable: boolean }; embedded?: boolean } = {}) {
  const editable = scope?.editable ?? true
  const base = scope ? `/guidance/content-versions/${scope.versionId}/questions` : '/guidance/admin/questions'
  const kinds = scope ? GUIDANCE_QUESTION_KINDS.filter((kind) => kind !== 'EXPLORATION') : GUIDANCE_QUESTION_KINDS
  const [skillFilter, setSkillFilter] = useState('')
  const [kindFilter, setKindFilter] = useState<GuidanceQuestionKind | ''>('')
  const [form, setForm] = useState<QuestionForm | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const query = new URLSearchParams()
  if (skillFilter) query.set('skillId', skillFilter)
  if (kindFilter) query.set('kind', kindFilter)
  const questions = useBackendResource<AdminQuestion[]>({
    path: `${base}${query.toString() ? `?${query}` : ''}`,
    initial: NO_QUESTIONS,
    select: (raw) => (raw as AdminQuestion[]).filter((question) => (!skillFilter || question.skillId === skillFilter) && (!kindFilter || question.kind === kindFilter)),
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل بنك الأسئلة.',
  })
  const skills = useBackendResource<GuidanceSkillRow[]>({
    path: scope ? null : '/guidance/admin/skills',
    initial: NO_SKILLS,
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل المهارات.',
  })
  const skillRows = scope?.skills ?? skills.data
  const skillName = useMemo(() => new Map(skillRows.map((s) => [s.id, s.name])), [skillRows])

  function set(patch: Partial<QuestionForm>) {
    setForm((current) => (current ? { ...current, ...patch } : current))
  }
  function setOption(index: number, patch: Partial<QuestionForm['options'][number]>) {
    setForm((current) =>
      current ? { ...current, options: current.options.map((o, i) => (i === index ? { ...o, ...patch } : o)) } : current,
    )
  }

  async function save() {
    if (!form || !editable) return
    const payload = questionPayload(form)
    if (!payload.ok) {
      setError(payload.error)
      return
    }
    setBusy(true)
    setError(null)
    try {
      if (editingId) await backendPut(`${base}/${editingId}`, payload.body)
      else await backendPost(base, payload.body)
      setForm(null)
      setEditingId(null)
      questions.retry()
      setNotice('حُفظ السؤال.')
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر حفظ السؤال.'))
    } finally {
      setBusy(false)
    }
  }

  async function archive(row: AdminQuestion) {
    const reason = (await promptDialog('سبب الأرشفة؟ (المحاولات القائمة تحتفظ بنسختها)'))
    if (!reason?.trim()) return
    setBusy(true)
    setError(null)
    try {
      await backendPost(`${base}/${row.id}/archive`, { reason })
      questions.retry()
      setNotice('أُرشف السؤال.')
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّرت الأرشفة.'))
    } finally {
      setBusy(false)
    }
  }

  const Wrapper = embedded ? Fragment : Container
  return (
    <Wrapper>
      <div className="guidance-admin">
        <PageHeader
          title={scope ? 'أسئلة تقييم هذا الإصدار' : 'بنك أسئلة التقييم العام'}
          subtitle={scope ? 'أسئلة مستقلة لمهارات الإصدار المحفوظة. يتولى الأدمن الاعتماد والنشر؛ الإجابات خاصة بالفريق ولا تظهر للطلاب.' : 'أسئلة معرفة وسيناريوهات قرار لكل مهارة، وأسئلة استكشاف لمن لا يعرف مساره. الإجابات والدرجات لا تصل إلى الطلاب.'}
          actions={
            <Button
              variant="primary"
              disabled={!editable}
              onClick={() => {
                setEditingId(null)
                setForm(form ? null : emptyQuestionForm())
                setError(null)
              }}
            >
              {form ? 'إلغاء' : 'سؤال جديد +'}
            </Button>
          }
        />

        <div className="guidance-admin__grid">
          <SelectField id="filter-skill" label="المهارة" value={skillFilter} onChange={(e) => setSkillFilter(e.target.value)}>
            <option value="">كل المهارات</option>
            {skillRows.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </SelectField>
          <SelectField id="filter-kind" label="النوع" value={kindFilter} onChange={(e) => setKindFilter(e.target.value as GuidanceQuestionKind | '')}>
            <option value="">كل الأنواع</option>
            {kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </SelectField>
        </div>

        {error ? <p className="guidance-admin__alert" role="alert">{error}</p> : null}
        {notice && !error ? <p className="guidance-admin__notice" role="status">{notice}</p> : null}

        {form && editable ? (
          <Card className="guidance-admin__form">
            <div className="guidance-admin__grid">
              <SelectField
                id="q-kind"
                label="النوع"
                value={form.kind}
                disabled={Boolean(editingId)}
                onChange={(e) => setForm({ ...emptyQuestionForm(e.target.value as GuidanceQuestionKind), prompt: form.prompt, variantGroup: form.variantGroup })}
              >
                {kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </SelectField>
              {form.kind !== 'EXPLORATION' ? (
                <>
                  <SelectField id="q-skill" label="المهارة" value={form.skillId} onChange={(e) => set({ skillId: e.target.value })}>
                    <option value="">اختر…</option>
                    {skillRows.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </SelectField>
                  <SelectField id="q-difficulty" label="المستوى الذي يثبته (١–٥)" value={form.difficulty} onChange={(e) => set({ difficulty: e.target.value })}>
                    {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                  </SelectField>
                </>
              ) : null}
              <InputField
                id="q-group"
                label="مجموعة التكافؤ (إنجليزي)"
                hint="الأسئلة المتكافئة تتشارك المجموعة فيُعطى المعيد نسخة لم يرها."
                dir="ltr"
                value={form.variantGroup}
                onChange={(e) => set({ variantGroup: e.target.value })}
              />
            </div>
            <TextAreaField id="q-prompt" label="نص السؤال" value={form.prompt} onChange={(e) => set({ prompt: e.target.value })} />
            {form.options.map((option, index) => (
              <div className="guidance-editor__row" key={index}>
                <InputField id={`q-opt-${index}`} label={`الخيار ${index + 1}`} value={option.text} onChange={(e) => setOption(index, { text: e.target.value })} />
                {form.kind === 'KNOWLEDGE' ? (
                  <label className="guidance-editor__checks">
                    <input
                      type="radio"
                      name="q-correct"
                      checked={option.correct}
                      onChange={() => setForm({ ...form, options: form.options.map((o, i) => ({ ...o, correct: i === index })) })}
                    />
                    الإجابة الصحيحة
                  </label>
                ) : form.kind === 'SCENARIO' ? (
                  <InputField id={`q-score-${index}`} label="الدرجة (٠–١)" type="number" min={0} max={1} step={0.1} value={option.score} onChange={(e) => setOption(index, { score: e.target.value })} />
                ) : (
                  <InputField id={`q-weights-${index}`} label="أوزان المسارات (slug:وزن، …)" dir="ltr" value={option.weights} onChange={(e) => setOption(index, { weights: e.target.value })} />
                )}
                <div className="guidance-editor__row-actions">
                  <Button size="sm" variant="ghost" disabled={form.options.length <= 2} onClick={() => set({ options: form.options.filter((_, i) => i !== index) })}>حذف</Button>
                </div>
              </div>
            ))}
            <div className="guidance-admin__actions">
              <Button size="sm" variant="ghost" disabled={form.options.length >= 6} onClick={() => set({ options: [...form.options, { ...emptyOption(form.options.length), correct: false, score: '0' }] })}>
                خيار +
              </Button>
              <Button variant="primary" disabled={busy} onClick={save}>{busy ? 'جارٍ الحفظ…' : editingId ? 'حفظ التعديل' : 'إضافة السؤال'}</Button>
            </div>
          </Card>
        ) : null}

        <DashboardResourceState
          state={questions}
          emptyTitle="لا أسئلة بهذا التصفية"
          emptyDescription="أضف أسئلة معرفة وسيناريو لكل مهارة في المسارات المنشورة."
          onRetry={questions.retry}
        >
          {(rows) => (
            <div className="guidance-admin__table-scroll">
              <Table
                rowKey={(r) => r.id}
                rows={rows}
                columns={[
                  { key: 'prompt', header: 'السؤال', render: (r) => <span>{r.prompt}</span> },
                  { key: 'kind', header: 'النوع', render: (r) => <Badge tone={r.kind === 'SCENARIO' ? 'brand' : r.kind === 'EXPLORATION' ? 'info' : 'gray'}>{KIND_LABEL[r.kind]}</Badge> },
                  { key: 'skill', header: 'المهارة', render: (r) => (r.skillId ? (skillName.get(r.skillId) ?? '—') : '—') },
                  { key: 'difficulty', header: 'المستوى', render: (r) => r.difficulty ?? '—' },
                  { key: 'group', header: 'المجموعة', render: (r) => <span dir="ltr">{r.variantGroup}</span> },
                  { key: 'used', header: 'الاستعمال', render: (r) => (r.used ? <Badge tone="warning">مستعمل</Badge> : <Badge tone="success">لم يُعرض بعد</Badge>) },
                  {
                    key: 'actions',
                    header: '',
                    render: (r) => (
                      <div className="guidance-admin__actions">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={r.used || !editable}
                          title={r.used ? 'عُرض في محاولة — أرشفه وأنشئ بديلاً' : undefined}
                          onClick={() => {
                            setEditingId(r.id)
                            setForm(questionToForm(r))
                            setError(null)
                          }}
                        >
                          تعديل
                        </Button>
                        <Button size="sm" variant="danger" disabled={busy || !editable} onClick={() => archive(r)}>أرشفة</Button>
                      </div>
                    ),
                  },
                ]}
              />
            </div>
          )}
        </DashboardResourceState>
      </div>
    </Wrapper>
  )
}
