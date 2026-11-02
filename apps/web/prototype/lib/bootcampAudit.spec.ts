import { describe, expect, it } from 'vitest'
import { auditBootcamp, auditCounts, type AuditQuiz } from './bootcampAudit'

const option = (id: string, isCorrect: boolean, order = 0) => ({ id, text: id, isCorrect, order })

function quiz(overrides: Partial<AuditQuiz> = {}): AuditQuiz {
  return {
    id: 'q',
    title: 'اختبار',
    passingScore: 60,
    maxAttempts: 0,
    questions: [{ id: 'x', type: 'MCQ', text: 'س', points: 1, order: 0, options: [option('a', true), option('b', false, 1)] }],
    ...overrides,
  }
}

describe('auditBootcamp', () => {
  it('محتوى سليم بلا ملاحظات', () => {
    const issues = auditBootcamp({
      modules: [{ id: 'm', title: 'الأولى', lessons: [{ id: 'l', title: 'درس', type: 'VIDEO', bunnyVideoId: 'v1' }] }],
      assignments: [
        {
          id: 'a',
          courseId: 'c',
          title: 'مشروع',
          kind: 'PROJECT',
          maxScore: 100,
          description: 'ابنِ',
          rubric: 'المعايير',
          dueAt: '2026-11-10T00:00:00Z',
        },
      ],
      quizzes: [quiz()],
    })
    expect(issues).toEqual([])
  })

  it('يرصد العطب أولاً ثم النقص ثم ما للعلم', () => {
    const issues = auditBootcamp({
      modules: [
        { id: 'm1', title: 'فارغة', lessons: [] },
        {
          id: 'm2',
          title: 'الثانية',
          lessons: [
            { id: 'l', title: 'فيديو مفقود', type: 'VIDEO', bunnyVideoId: null, videoUrl: ' ' },
            { id: 'l2', title: 'بانتظار', type: 'VIDEO', videoUrl: 'https://x', _count: { videoUploads: 1 } },
          ],
        },
      ],
      assignments: [{ id: 'a', courseId: 'c', title: 'مشروع', kind: 'PROJECT', maxScore: 100 }],
      quizzes: [
        quiz({ id: 'empty', title: 'فارغ', questions: [] }),
        quiz({ id: 'zero', passingScore: 0 }),
        quiz({
          id: 'nocorrect',
          questions: [{ id: 'x', type: 'MCQ', text: 'س', points: 1, order: 0, options: [option('a', false), option('b', false)] }],
        }),
      ],
    })
    expect(issues.map((issue) => issue.severity)).toEqual([
      'error', // فيديو بلا مقطع
      'error', // اختبار بلا أسئلة
      'error', // سؤال بلا إجابة صحيحة
      'warning', // وحدة بلا دروس
      'warning', // مشروع بلا وصف
      'warning', // مشروع بلا معايير
      'warning', // درجة نجاح صفر
      'info', // مقطع بانتظار الموافقة
      'info', // بلا موعد
    ])
    expect(issues.find((issue) => issue.anchor === 'audit-quiz-empty')?.message).toContain('لا يظهر للطالب')
    expect(issues[0]).toMatchObject({ lessonId: 'l', message: expect.stringContaining('بلا مقطع') })
    expect(auditCounts(issues)).toEqual({ error: 3, warning: 4, info: 2 })
  })

  it('ينبّه حين لا واجبات ولا اختبارات', () => {
    expect(auditBootcamp({ modules: [], assignments: [], quizzes: [] })).toEqual([
      expect.objectContaining({ severity: 'info', where: 'المعسكر' }),
    ])
  })
})
