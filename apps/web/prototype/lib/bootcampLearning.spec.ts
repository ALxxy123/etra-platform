import { describe, expect, it } from 'vitest'
import {
  DUE_SOON_MS,
  assignmentState,
  assignmentTiming,
  bootcampAgenda,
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
  type LearnerCourseWork,
  type LessonOutline,
  type StudentSubmission,
} from './bootcampLearning'
import type { BootcampSession } from './bootcampSession'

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

/*
 * «خطوتك التالية»: المراجعة طلبت أن تجيب صفحة المعسكر مباشرة عن ثلاثة أسئلة —
 * ما خطوتي التالية؟ متى جلستي؟ ما المتأخّر؟ — بدل أن يمسح الطالب الصفحة.
 */
describe('bootcampAgenda — ترتيب الخطوة التالية', () => {
  const NOW = new Date('2026-09-10T10:00:00.000Z')
  const hours = (n: number) => new Date(NOW.getTime() + n * 3_600_000).toISOString()

  const session = (overrides: Partial<BootcampSession> = {}): BootcampSession => ({
    id: 'sess',
    title: 'الجلسة',
    startAt: hours(48),
    endAt: hours(50),
    status: 'SCHEDULED',
    attended: false,
    ...overrides,
  })
  const work = (overrides: Partial<LearnerCourseWork> = {}): LearnerCourseWork => ({
    ...assignment(),
    kind: 'HOMEWORK',
    isRequired: false,
    submission: null,
    ...overrides,
  })
  const noLessons: LessonOutline = { total: 0, completed: 0, next: null }
  const lessonsLeft: LessonOutline = {
    total: 4,
    completed: 1,
    next: { lessonId: 'l2', title: 'الدرس الثاني', moduleTitle: 'الوحدة الأولى' },
  }

  const agenda = (input: {
    sessions?: BootcampSession[]
    work?: LearnerCourseWork[]
    outline?: LessonOutline
  }) =>
    bootcampAgenda({
      sessions: input.sessions ?? [],
      work: input.work ?? [],
      outline: input.outline ?? noLessons,
      now: NOW,
    })

  it('بثٌّ جارٍ يسبق كل شيء — حتى الواجب المتأخّر', () => {
    const live = session({ id: 'live', startAt: hours(-0.5), endAt: hours(1) })
    const result = agenda({
      sessions: [live],
      work: [work({ dueAt: hours(-24) })],
    })
    expect(result.step).toEqual({ kind: 'JOIN', session: live, live: true })
  })

  it('جلسة يُفتح دخولها خلال ربع ساعة ⇒ ادخل (غير مباشرة بعد)', () => {
    const soon = session({ id: 'soon', startAt: hours(0.1), endAt: hours(2) })
    expect(agenda({ sessions: [soon] }).step).toMatchObject({ kind: 'JOIN', live: false })
  })

  it('المتأخّر: المطلوب للشهادة أولاً ثم الأقدم موعداً', () => {
    const optionalOld = work({ id: 'old', dueAt: hours(-72) })
    const requiredNew = work({ id: 'req', isRequired: true, dueAt: hours(-2) })
    const result = agenda({ work: [optionalOld, requiredNew] })
    expect(result.step).toEqual({ kind: 'OVERDUE', work: requiredNew })
    expect(result.overdue.map((row) => row.id)).toEqual(['req', 'old'])
  })

  it('المُسلَّم لا يُعدّ متأخّراً وإن فات موعده', () => {
    const submitted = work({
      dueAt: hours(-5),
      submission: { id: 's', assignmentId: 'a1', status: 'SUBMITTED', submittedAt: hours(-6) },
    })
    expect(agenda({ work: [submitted] }).overdue).toEqual([])
  })

  it('المُعاد للتعديل يسبق المستحقّ قريباً', () => {
    const returned = work({
      id: 'ret',
      dueAt: hours(96),
      submission: { id: 's', assignmentId: 'ret', status: 'RETURNED' },
    })
    const dueSoon = work({ id: 'soon', dueAt: hours(10) })
    expect(agenda({ work: [dueSoon, returned] }).step).toMatchObject({
      kind: 'REVISE',
      work: { id: 'ret' },
    })
  })

  it('المستحقّ خلال ٧٢ ساعة وحده «قريباً»، الأقرب أولاً', () => {
    const later = work({ id: 'later', dueAt: hours(60) })
    const sooner = work({ id: 'sooner', dueAt: hours(5) })
    const far = work({ id: 'far', dueAt: new Date(NOW.getTime() + DUE_SOON_MS + 3_600_000).toISOString() })
    const result = agenda({ work: [later, far, sooner] })
    expect(result.dueSoon.map((row) => row.id)).toEqual(['sooner', 'later'])
    expect(result.step).toMatchObject({ kind: 'DUE_SOON', work: { id: 'sooner' } })
  })

  it('التعويض: جلسة فاتت وتسجيلها جاهز — لا التي لم يُرفع تسجيلها', () => {
    const noReplay = session({ id: 'past-1', startAt: hours(-50), endAt: hours(-48) })
    const replay = session({
      id: 'past-2',
      startAt: hours(-26),
      endAt: hours(-24),
      recordingUrl: 'https://video.example/replay',
    })
    const result = agenda({ sessions: [noReplay, replay] })
    expect(result.step).toEqual({ kind: 'CATCH_UP', session: replay })
    expect(result.missed.map((row) => row.id)).toEqual(['past-1', 'past-2'])
  })

  it('لا عاجل ⇒ الدرس التالي قبل انتظار الجلسة', () => {
    const upcoming = session({ id: 'next' })
    const result = agenda({ sessions: [upcoming], outline: lessonsLeft })
    expect(result.step).toMatchObject({ kind: 'LESSON', lesson: { lessonId: 'l2' } })
    expect(result.upcoming?.id).toBe('next')
  })

  it('لا دروس باقية ⇒ انتظر جلستك القادمة', () => {
    const upcoming = session({ id: 'next' })
    expect(agenda({ sessions: [upcoming] }).step).toEqual({
      kind: 'WAIT_SESSION',
      session: upcoming,
    })
  })

  it('لا شيء بانتظاره ⇒ على المسار', () => {
    expect(
      agenda({ outline: { total: 2, completed: 2, next: null } }).step,
    ).toEqual({ kind: 'DONE' })
  })

  it.each([null, hours(240)])('المشروع المطلوب المتبقي يظهر ولو موعده %s', (dueAt) => {
    const project = work({ kind: 'PROJECT', isRequired: true, dueAt })
    expect(agenda({ work: [project] }).step).toEqual({ kind: 'WORK', work: project })
  })

  it('يرتب المهام المتبقية: المطلوبة ثم الأقرب موعداً', () => {
    const required = work({ id: 'required', isRequired: true, dueAt: hours(240) })
    const optional = work({ id: 'optional', dueAt: hours(100) })
    expect(agenda({ work: [optional, required, work({ isRequired: true, dueAt: null })] }).step)
      .toEqual({ kind: 'WORK', work: required })
  })

  it('الاختياري المتبقي لا يعطي رسالة سلّمت ما عليك', () => {
    const optional = work({ dueAt: null })
    expect(agenda({ work: [optional] }).step).toEqual({ kind: 'WORK', work: optional })
  })

  it.each(['SUBMITTED', 'REVIEWED', 'GRADED'])('لا يطلب إعادة مهمة حالتها %s', (status) => {
    expect(agenda({ work: [work({ submission: { id: 's', assignmentId: 'a1', status } })] }).step)
      .toEqual({ kind: 'DONE' })
  })
})
