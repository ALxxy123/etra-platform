import { describe, expect, it } from 'vitest'
import {
  assignmentState,
  assignmentTiming,
  canResubmit,
  certificatePath,
  continueLessonId,
  lessonOutline,
  mergeCourseWork,
  missedSessions,
  orderedReplays,
  replaySessions,
  safeExternalUrl,
  type CourseAssignment,
  type StudentSubmission,
} from './bootcampLearning'

const assignment = (overrides: Partial<CourseAssignment> = {}): CourseAssignment => ({
  id: 'a1',
  courseId: 'c1',
  title: 'المهمة الأولى',
  kind: 'HOMEWORK',
  isRequired: false,
  description: null,
  requirements: null,
  deliverables: null,
  rubric: null,
  dueAt: null,
  maxScore: 100,
  ...overrides,
})

describe('bootcamp learner work', () => {
  it('merges each course assignment with its own student submission', () => {
    const submissions: StudentSubmission[] = [
      { id: 's1', assignmentId: 'a1', status: 'RETURNED', content: 'محاولة', fileUrl: null, score: 55, feedback: 'أكمل المتطلبات' },
    ]
    expect(mergeCourseWork([assignment(), assignment({ id: 'a2' })], submissions)).toEqual([
      expect.objectContaining({ id: 'a1', submission: submissions[0] }),
      expect.objectContaining({ id: 'a2', submission: null }),
    ])
  })

  it('describes unsubmitted, submitted, returned, reviewed and graded work', () => {
    expect(assignmentState(null).label).toBe('لم يُسلَّم')
    expect(assignmentState({ id: '1', assignmentId: 'a', status: 'PENDING' }).label).toBe('لم يُسلَّم')
    expect(assignmentState({ id: '1', assignmentId: 'a', status: 'SUBMITTED' }).label).toBe('قيد المراجعة')
    expect(assignmentState({ id: '1', assignmentId: 'a', status: 'RETURNED' }).label).toBe('مطلوب تعديل')
    expect(assignmentState({ id: '1', assignmentId: 'a', status: 'REVIEWED' }).label).toBe('تمت المراجعة')
    expect(assignmentState({ id: '1', assignmentId: 'a', status: 'GRADED' }).label).toBe('مُقيَّم')
  })

  it('distinguishes overdue work from a late submission', () => {
    const dueAt = '2026-09-10T10:00:00.000Z'
    expect(assignmentTiming(dueAt, null, new Date('2026-09-11T00:00:00Z'))).toBe('OVERDUE')
    expect(assignmentTiming(dueAt, { id: 's', assignmentId: 'a', status: 'SUBMITTED', submittedAt: '2026-09-10T11:00:00Z' }, new Date('2026-09-11T00:00:00Z'))).toBe('LATE')
  })

  it('continues at an in-progress lesson, then the first unfinished lesson', () => {
    const lessons = ['l1', 'l2', 'l3']
    expect(continueLessonId(lessons, [{ lessonId: 'l2', status: 'IN_PROGRESS' }])).toBe('l2')
    expect(continueLessonId(lessons, [{ lessonId: 'l1', status: 'COMPLETED' }])).toBe('l2')
  })
})

describe('تعويض الجلسات', () => {
  const NOW = new Date('2026-09-10T12:00:00Z')
  const ended = { startAt: '2026-09-08T16:00:00Z', endAt: '2026-09-08T18:00:00Z' }

  it('يعدّ المنتهية بلا حضور مسجّل فقط — لا القادمة ولا الملغاة', () => {
    const rows = missedSessions([
      { id: 'attended', title: '', ...ended, attended: true },
      { id: 'absent', title: '', ...ended, attended: false },
      { id: 'no-row', title: '', ...ended, attended: null },
      { id: 'future', title: '', startAt: '2026-09-12T16:00:00Z', attended: false },
      { id: 'cancelled', title: '', ...ended, status: 'CANCELLED', attended: false },
    ], NOW)
    expect(rows.map((row) => row.id)).toEqual(['absent', 'no-row'])
  })

  it('يقدّم تسجيلات ما لم يُحضَر على غيرها', () => {
    const rows = orderedReplays([
      { id: 'seen', title: '', ...ended, attended: true, recordingUrl: 'https://v.example/1' },
      { id: 'missed', title: '', ...ended, attended: false, recordingUrl: 'https://v.example/2' },
      { id: 'no-video', title: '', ...ended, attended: false, recordingUrl: null },
    ], NOW)
    expect(rows.map((row) => row.id)).toEqual(['missed', 'seen'])
  })
})

describe('التسليم والشهادة', () => {
  const graded: StudentSubmission = { id: 's', assignmentId: 'a1', status: 'GRADED' }

  it('يُغلق التسليم بعد التقييم النهائي وحده', () => {
    expect(canResubmit(null)).toBe(true)
    expect(canResubmit({ ...graded, status: 'RETURNED' })).toBe(true)
    expect(canResubmit({ ...graded, status: 'SUBMITTED' })).toBe(true)
    expect(canResubmit(graded)).toBe(false)
  })

  it('يطابق شرط الخادم: المعاد للتعديل لا يُحتسب مسلَّماً', () => {
    const work = mergeCourseWork(
      [
        assignment({ id: 'a1', isRequired: true }),
        assignment({ id: 'a2', isRequired: true }),
        assignment({ id: 'a3', isRequired: false }),
      ],
      [graded, { id: 's2', assignmentId: 'a2', status: 'RETURNED' }],
    )
    expect(certificatePath(12, 40.4, work)).toEqual({
      content: { percent: 40 },
      required: { done: 1, total: 2, nextId: 'a2' },
    })
  })

  it('لا يعرض شرطاً غير موجود', () => {
    expect(certificatePath(0, 0, [])).toBeNull()
    expect(certificatePath(0, 0, mergeCourseWork([assignment({ isRequired: true })], []))).toEqual({
      content: null,
      required: { done: 0, total: 1, nextId: 'a1' },
    })
  })
})

describe('موقع الطالب من المحتوى', () => {
  it('يعطي الدرس التالي بوحدته وعدد المنجز', () => {
    const outline = lessonOutline(
      [
        { title: 'الأساسيات', lessons: [{ id: 'l1', title: 'مقدمة' }, { id: 'l2', title: 'المتغيرات' }] },
        { title: 'التطبيق', lessons: [{ id: 'l3', title: 'مشروع صغير' }] },
      ],
      [{ lessonId: 'l1', status: 'COMPLETED' }, { lessonId: 'l2', status: 'COMPLETED' }],
    )
    expect(outline).toEqual({
      total: 3,
      completed: 2,
      next: { lessonId: 'l3', title: 'مشروع صغير', moduleTitle: 'التطبيق' },
    })
    expect(lessonOutline([], []).next).toBeNull()
  })
})

describe('bootcamp replay links', () => {
  it('keeps only sessions with a safe published recording URL', () => {
    const rows = replaySessions([
      { id: '1', title: 'آمن', recordingUrl: 'https://video.example/replay' },
      { id: '2', title: 'خطر', recordingUrl: 'javascript:alert(1)' },
      { id: '3', title: 'بلا تسجيل', recordingUrl: null },
    ])
    expect(rows.map((row) => row.id)).toEqual(['1'])
    expect(safeExternalUrl('http://example.com')).toBe('http://example.com/')
    expect(safeExternalUrl('file:///etc/passwd')).toBe(null)
  })
})
