import { describe, expect, it } from 'vitest'
import {
  EMPTY_INTAKE,
  durationLabel,
  intakePayload,
  loginPath,
  progressPercent,
  skillStatusText,
  unansweredCount,
  unmeasuredIfCompleted,
  type AssessmentView,
} from './guidanceAssessment'

const view = (answers: Record<string, string>): AssessmentView => ({
  id: 'a', status: 'IN_PROGRESS', stage: 'SKILLS', goal: '', weeklyHours: 5, track: null,
  questions: [
    { id: 'q1', kind: 'KNOWLEDGE', stage: 'SKILLS', prompt: '', skillName: 'HTTP', options: [] },
    { id: 'q2', kind: 'SCENARIO', stage: 'SKILLS', prompt: '', skillName: 'HTTP', options: [] },
    { id: 'q3', kind: 'KNOWLEDGE', stage: 'SKILLS', prompt: '', skillName: 'SQL', options: [] },
  ],
  answers,
  progress: { answered: Object.keys(answers).length, total: 3 },
  resumeIndex: 0, recommendation: [], startedAt: '', updatedAt: '',
})

describe('نموذج البدء', () => {
  it('يطلب الخلفية والوقت قبل التحقق بالمخطط', () => {
    expect(intakePayload(EMPTY_INTAKE)).toEqual({ ok: false, error: 'اختر وصف خلفيتك' })
    expect(intakePayload({ ...EMPTY_INTAKE, background: 'STUDENT' })).toEqual({ ok: false, error: 'اختر الوقت المتاح أسبوعياً' })
  })

  it('هدف قصير يُرفض برسالة المخطط المشترك', () => {
    expect(intakePayload({ ...EMPTY_INTAKE, background: 'STUDENT', weeklyHours: 4, goal: 'قصير' })).toEqual({
      ok: false,
      error: 'صف هدفك بجملة واحدة على الأقل',
    })
  })

  it('«لا أعرف» يعني غياب trackSlug لا نصاً فارغاً', () => {
    const result = intakePayload({ ...EMPTY_INTAKE, background: 'STUDENT', weeklyHours: 4, goal: 'أريد وظيفة في تطوير الخوادم' })
    expect(result.ok && result.body.trackSlug).toBe(undefined)
    expect(result.ok && 'trackSlug' in result.body && result.body.trackSlug !== undefined).toBe(false)
  })
})

describe('التقدّم وما يبقى بلا قياس', () => {
  it('عدد غير المُجاب والنسبة', () => {
    const v = view({ q1: 'a' })
    expect(unansweredCount(v)).toBe(2)
    expect(progressPercent(v)).toBe(33)
  })

  it('المهارة تُقاس بإجابة واحدة من أسئلتها', () => {
    expect(unmeasuredIfCompleted(view({ q1: 'a' }))).toEqual(['SQL'])
    expect(unmeasuredIfCompleted(view({ q1: 'a', q3: 'b' }))).toEqual([])
  })
})

describe('نصوص التقرير', () => {
  it('المدة نطاق بالأرقام العربية، والمفرد مصاغ', () => {
    expect(durationLabel({ duration: { hours: 20, weeklyHours: 5, minWeeks: 4, maxWeeks: 6 } })).toBe('٤–٦ أسابيع')
    expect(durationLabel({ duration: { hours: 2, weeklyHours: 5, minWeeks: 1, maxWeeks: 1 } })).toBe('أسبوع واحد تقريباً')
  })

  it('غير المقاس لا يُعرض صفراً', () => {
    expect(
      skillStatusText({ skillId: 's', name: 'SQL', targetLevel: 3, status: 'UNMEASURED', estimatedLevel: null, knowledge: null, application: null, confidence: null, answered: 0 }),
    ).toBe('غير مقاس')
    expect(
      skillStatusText({ skillId: 's', name: 'SQL', targetLevel: 3, status: 'MEASURED', estimatedLevel: 2, knowledge: 50, application: null, confidence: 'LOW', answered: 1 }),
    ).toBe('٢ من ٥ — تنفيذ بمساعدة')
  })

  it('رابط الدخول يعيد إلى الصفحة', () => {
    expect(loginPath('/guidance/start')).toBe('/login?next=%2Fguidance%2Fstart')
  })
})
