import { describe, expect, it } from 'vitest'
import {
  emptyQuestionForm,
  formatWeights,
  parseWeights,
  questionPayload,
  questionToForm,
  type QuestionForm,
} from './guidanceQuestionsAdmin'

const SKILL = '00000000-0000-4000-8000-000000000001'

function knowledge(): QuestionForm {
  const form = emptyQuestionForm('KNOWLEDGE')
  return {
    ...form,
    skillId: SKILL,
    variantGroup: 'http-create',
    prompt: 'ما رمز الاستجابة بعد إنشاء مورد؟',
    options: [
      { ...form.options[0]!, text: '201', correct: true },
      { ...form.options[1]!, text: '200', correct: false },
    ],
  }
}

describe('حمولة سؤال البنك', () => {
  it('سؤال معرفة صالح', () => {
    const result = questionPayload(knowledge())
    expect(result.ok && result.body).toMatchObject({ kind: 'KNOWLEDGE', skillId: SKILL, difficulty: 2 })
  })

  it('بلا مهارة ⇒ رسالة واضحة قبل المخطط', () => {
    expect(questionPayload({ ...knowledge(), skillId: '' })).toEqual({ ok: false, error: 'اختر المهارة' })
  })

  it('معرفة بخيارين صحيحين ⇒ رسالة المخطط المشترك', () => {
    const form = knowledge()
    form.options[1]!.correct = true
    expect(questionPayload(form)).toEqual({ ok: false, error: 'سؤال المعرفة له خيار صحيح واحد بالضبط' })
  })

  it('سيناريو بلا خيار بدرجة كاملة يُرفض', () => {
    const form: QuestionForm = { ...knowledge(), kind: 'SCENARIO' }
    form.options = form.options.map((o) => ({ ...o, score: '0.5' }))
    expect(questionPayload(form)).toEqual({ ok: false, error: 'سيناريو القرار يحتاج خياراً بدرجة كاملة (١)' })
  })

  it('الاستكشاف بلا مهارة ولا صعوبة، بأوزان مسارات', () => {
    const form: QuestionForm = {
      ...emptyQuestionForm('EXPLORATION'),
      variantGroup: 'explore-day',
      prompt: 'أي مهمة تستمتع بها أكثر؟',
      options: [
        { key: 'a', text: 'بناء خدمات', correct: false, score: '0', weights: 'backend:3' },
        { key: 'b', text: 'تحليل أرقام', correct: false, score: '0', weights: 'data:3، backend:1' },
      ],
    }
    const result = questionPayload(form)
    expect(result.ok && result.body).toEqual({
      kind: 'EXPLORATION',
      variantGroup: 'explore-day',
      prompt: 'أي مهمة تستمتع بها أكثر؟',
      options: [
        { key: 'a', text: 'بناء خدمات', trackWeights: { backend: 3 } },
        { key: 'b', text: 'تحليل أرقام', trackWeights: { data: 3, backend: 1 } },
      ],
    })
  })
})

describe('أوزان المسارات', () => {
  it('تقبل الفاصلة العربية وتتجاهل الأجزاء المعطوبة', () => {
    expect(parseWeights('backend:2، data:1, bad, x:')).toEqual({ backend: 2, data: 1 })
  })

  it('ذهاب وإياب', () => {
    expect(parseWeights(formatWeights({ backend: 2, data: 0.5 }))).toEqual({ backend: 2, data: 0.5 })
  })
})

describe('من سؤال محفوظ إلى نموذج', () => {
  it('يحفظ الصحة والدرجات والأوزان', () => {
    const form = questionToForm({
      id: 'q', kind: 'SCENARIO', skillId: SKILL, difficulty: 3, variantGroup: 'g', prompt: 'p',
      options: [{ key: 'a', text: 'أ', score: 1 }, { key: 'b', text: 'ب', score: 0.3 }],
      archivedAt: null, createdAt: '', used: false,
    })
    expect(form.difficulty).toBe('3')
    expect(form.options.map((o) => o.score)).toEqual(['1', '0.3'])
  })
})
