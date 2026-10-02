import {
  guidanceQuestionSchema,
  type GuidanceQuestionInput,
  type GuidanceQuestionKind,
} from '@etra/validators'

/**
 * نموذج بنك أسئلة التقييم في لوحة الأدمن. نموذج واحد للأنواع الثلاثة، ويُبنى
 * منه الحمولة بمخطط الخادم نفسه (`guidanceQuestionSchema`) فلا يقبل النموذج ما
 * سيرفضه الخادم.
 */

export type AdminQuestion = {
  id: string
  kind: GuidanceQuestionKind
  skillId: string | null
  difficulty: number | null
  variantGroup: string
  prompt: string
  options: { key: string; text: string; correct?: boolean; score?: number; trackWeights?: Record<string, number> }[]
  archivedAt: string | null
  createdAt: string
  /** عُرض في محاولة — لا يُعدَّل، يُؤرشف ويُنشأ بديله. */
  used: boolean
}

export type OptionForm = { key: string; text: string; correct: boolean; score: string; weights: string }

export type QuestionForm = {
  kind: GuidanceQuestionKind
  skillId: string
  difficulty: string
  variantGroup: string
  prompt: string
  options: OptionForm[]
}

export const KIND_LABEL: Record<GuidanceQuestionKind, string> = {
  KNOWLEDGE: 'معرفة',
  SCENARIO: 'سيناريو قرار',
  EXPLORATION: 'استكشاف («لا أعرف»)',
}

const optionKeyAt = (i: number) => String.fromCharCode(97 + i)

export function emptyOption(index: number): OptionForm {
  return { key: optionKeyAt(index), text: '', correct: index === 0, score: index === 0 ? '1' : '0', weights: '' }
}

export function emptyQuestionForm(kind: GuidanceQuestionKind = 'KNOWLEDGE'): QuestionForm {
  return { kind, skillId: '', difficulty: '2', variantGroup: '', prompt: '', options: [emptyOption(0), emptyOption(1)] }
}

/** «backend:2, data:1» ⇔ { backend: 2, data: 1 } — أوزان مسارات بالـslug. */
export function parseWeights(raw: string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const part of raw.split(/[,،]/)) {
    const [slug, weight] = part.split(':').map((s) => s.trim())
    if (slug && weight !== undefined && weight !== '' && !Number.isNaN(Number(weight))) out[slug] = Number(weight)
  }
  return out
}

export function formatWeights(weights: Record<string, number> | undefined): string {
  return Object.entries(weights ?? {})
    .map(([slug, weight]) => `${slug}:${weight}`)
    .join(', ')
}

export function questionToForm(q: AdminQuestion): QuestionForm {
  return {
    kind: q.kind,
    skillId: q.skillId ?? '',
    difficulty: String(q.difficulty ?? 2),
    variantGroup: q.variantGroup,
    prompt: q.prompt,
    options: q.options.map((o) => ({
      key: o.key,
      text: o.text,
      correct: Boolean(o.correct),
      score: String(o.score ?? 0),
      weights: formatWeights(o.trackWeights),
    })),
  }
}

/** الحمولة أو أول رسالة خطأ — بمخطط الخادم. */
export function questionPayload(form: QuestionForm): { ok: true; body: GuidanceQuestionInput } | { ok: false; error: string } {
  const options = form.options.map((o, i) => {
    const key = o.key || optionKeyAt(i)
    if (form.kind === 'KNOWLEDGE') return { key, text: o.text, correct: o.correct }
    if (form.kind === 'SCENARIO') return { key, text: o.text, score: Number(o.score) }
    return { key, text: o.text, trackWeights: parseWeights(o.weights) }
  })
  const candidate =
    form.kind === 'EXPLORATION'
      ? { kind: form.kind, variantGroup: form.variantGroup.trim(), prompt: form.prompt, options }
      : {
          kind: form.kind,
          skillId: form.skillId,
          difficulty: Number(form.difficulty),
          variantGroup: form.variantGroup.trim(),
          prompt: form.prompt,
          options,
        }
  if (form.kind !== 'EXPLORATION' && !form.skillId) return { ok: false, error: 'اختر المهارة' }
  const parsed = guidanceQuestionSchema.safeParse(candidate)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة' }
  return { ok: true, body: parsed.data }
}
