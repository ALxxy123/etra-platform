import { describe, expect, it } from 'vitest'
import {
  assignmentHref,
  quizStage,
  relativeDue,
  sortTodo,
  workCourses,
  workStage,
  workSummary,
  type EnrolledAssignment,
  type MyQuiz,
} from './studentWork'

const NOW = new Date('2026-11-02T09:00:00.000Z') // 12:00 بتوقيت الرياض

function assignment(overrides: Partial<EnrolledAssignment> = {}): EnrolledAssignment {
  return {
    id: 'a1',
    courseId: 'c1',
    title: 'واجب',
    maxScore: 100,
    kind: 'HOMEWORK',
    isRequired: false,
    dueAt: null,
    course: { id: 'c1', title: 'معسكر الذكاء' },
    submission: null,
    ...overrides,
  }
}

function quiz(overrides: Partial<MyQuiz> = {}): MyQuiz {
  return {
    id: 'q1',
    courseId: 'c1',
    title: 'اختبار',
    passingScore: 60,
    maxAttempts: 0,
    course: { id: 'c1', title: 'معسكر الذكاء' },
    questionCount: 10,
    attemptsUsed: 0,
    bestScore: null,
    passed: false,
    canAttempt: true,
    lastAttempt: null,
    ...overrides,
  }
}

const graded = (score: number, passed: boolean) => ({
  id: 't1',
  attemptNo: 1,
  score,
  passed,
  totalQuestions: 10,
  correct: score / 10,
  wrong: 10 - score / 10,
  unanswered: 0,
})

describe('workStage', () => {
  it('المعاد للتعديل ينتظر الطالب لا المرشد', () => {
    expect(workStage(null)).toBe('TODO')
    expect(workStage({ id: 's', assignmentId: 'a1', status: 'RETURNED' })).toBe('TODO')
    expect(workStage({ id: 's', assignmentId: 'a1', status: 'SUBMITTED' })).toBe('IN_REVIEW')
    expect(workStage({ id: 's', assignmentId: 'a1', status: 'REVIEWED' })).toBe('IN_REVIEW')
    expect(workStage({ id: 's', assignmentId: 'a1', status: 'GRADED' })).toBe('GRADED')
  })
})

describe('quizStage', () => {
  it('يميّز البداية والإعادة والنجاح والاستنفاد', () => {
    expect(quizStage(quiz())).toBe('NOT_STARTED')
    expect(quizStage(quiz({ attemptsUsed: 1, lastAttempt: graded(40, false) }))).toBe('RETRY')
    expect(quizStage(quiz({ passed: true, canAttempt: false }))).toBe('PASSED')
    expect(
      quizStage(quiz({ attemptsUsed: 2, maxAttempts: 2, canAttempt: false, lastAttempt: graded(40, false) })),
    ).toBe('EXHAUSTED')
  })
})

describe('relativeDue', () => {
  it('يحسب الأيام بتوقيت الرياض', () => {
    // 23:30 بتوقيت الرياض اليوم نفسه
    expect(relativeDue('2026-11-02T20:30:00.000Z', NOW)).toMatchObject({ label: 'الموعد اليوم', urgent: true })
    // 00:30 بتوقيت الرياض غداً — قبل منتصف الليل UTC لكنه غدٌ في الرياض
    expect(relativeDue('2026-11-02T21:30:00.000Z', NOW)?.label).toBe('الموعد غداً')
    expect(relativeDue('2026-11-07T09:00:00.000Z', NOW)).toMatchObject({ urgent: false, overdue: false })
  })

  it('يصف التأخّر', () => {
    expect(relativeDue('2026-11-02T06:00:00.000Z', NOW)).toMatchObject({ label: 'انتهى الموعد اليوم', overdue: true })
    expect(relativeDue('2026-10-31T09:00:00.000Z', NOW)).toMatchObject({ label: 'متأخر يومين', overdue: true })
  })

  it('بلا موعد لا وصف', () => {
    expect(relativeDue(null, NOW)).toBeNull()
    expect(relativeDue('ليس تاريخاً', NOW)).toBeNull()
  })
})

describe('sortTodo', () => {
  it('الأقرب موعداً أولاً، والمطلوب قبل الاختياري، وبلا موعد آخراً', () => {
    const rows = sortTodo([
      assignment({ id: 'none' }),
      assignment({ id: 'later', dueAt: '2026-11-10T09:00:00.000Z' }),
      assignment({ id: 'soon-optional', dueAt: '2026-11-03T09:00:00.000Z' }),
      assignment({ id: 'soon-required', dueAt: '2026-11-03T09:00:00.000Z', isRequired: true }),
    ])
    expect(rows.map((row) => row.id)).toEqual(['soon-required', 'soon-optional', 'later', 'none'])
  })
})

describe('workSummary', () => {
  it('يجمع المهام والاختبارات بالدوال نفسها التي تعرضها البطاقات', () => {
    const summary = workSummary(
      [
        assignment({ id: 'late', dueAt: '2026-11-01T09:00:00.000Z' }),
        assignment({ id: 'review', submission: { id: 's1', assignmentId: 'review', status: 'SUBMITTED' } }),
        assignment({ id: 'done', submission: { id: 's2', assignmentId: 'done', status: 'GRADED', score: 90 } }),
      ],
      [
        quiz({ id: 'new' }),
        quiz({ id: 'retry', bestScore: 40, attemptsUsed: 1, lastAttempt: graded(40, false) }),
        quiz({ id: 'pass', bestScore: 80, passed: true, attemptsUsed: 1, lastAttempt: graded(80, true) }),
      ],
      NOW,
    )
    expect(summary).toEqual({
      todo: 1,
      overdue: 1,
      inReview: 1,
      graded: 1,
      quizzesWaiting: 2,
      quizzesPassed: 1,
      averageQuizScore: 60,
    })
  })
})

describe('workCourses / assignmentHref', () => {
  it('يجمع المعسكرات بلا تكرار ويبني رابط المهمة داخل معسكرها', () => {
    expect(
      workCourses([assignment()], [quiz(), quiz({ id: 'q2', course: { id: 'c2', title: 'أمن' } })]),
    ).toEqual([
      { id: 'c2', title: 'أمن' },
      { id: 'c1', title: 'معسكر الذكاء' },
    ])
    expect(assignmentHref({ id: 'a1', courseId: 'c1' })).toBe('/student/bootcamps/c1#work-a1')
  })
})
