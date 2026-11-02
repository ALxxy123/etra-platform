import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { QuizzesService } from './quizzes.service';

const MENTOR = { id: 'mentor-1', role: 'MENTOR' } as never;
const STUDENT = { id: 'student-1', role: 'STUDENT' } as never;
const OTHER_STUDENT = { id: 'student-2', role: 'STUDENT' } as never;

describe('QuizzesService.reviewAttempt', () => {
  const attempt = {
    id: 'attempt-1',
    quizId: 'quiz-1',
    studentId: 'student-1',
    attemptNo: 1,
    score: 50,
    passed: false,
    status: 'GRADED',
    startedAt: new Date(),
    submittedAt: new Date(),
    quiz: {
      id: 'quiz-1',
      courseId: 'course-1',
      title: 'اختبار',
      passingScore: 60,
      maxAttempts: 0,
      deletedAt: null,
    },
    student: { id: 'student-1', fullName: 'طالب' },
  };
  const questions = [
    {
      id: 'q1',
      text: 'سؤال',
      type: 'MCQ',
      points: 1,
      order: 0,
      options: [
        { id: 'a', text: 'أ', order: 0, isCorrect: true },
        { id: 'b', text: 'ب', order: 1, isCorrect: false },
      ],
    },
  ];

  function reviewService(overrides: Record<string, unknown> = {}) {
    const access = {
      ensureCanManageCourse: vi.fn().mockResolvedValue(undefined),
      ensureStudentCourseEnrollment: vi.fn().mockResolvedValue({}),
    };
    const service = new QuizzesService(
      {
        quizAttempt: {
          findUnique: vi.fn().mockResolvedValue(attempt),
        },
        quizQuestion: { findMany: vi.fn().mockResolvedValue(questions) },
        quizAnswer: {
          findMany: vi.fn().mockResolvedValue([
            { questionId: 'q1', selectedOptionId: 'b', isCorrect: false, pointsAwarded: 0 },
          ]),
        },
        ...overrides,
      } as never,
      access as never,
    );
    return { service, access };
  }

  it('يخفي محاولة طالبٍ آخر بـ«غير موجودة»', async () => {
    const { service } = reviewService();
    await expect(service.reviewAttempt('attempt-1', OTHER_STUDENT)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('يعرض للطالب خطأه والحلّ فور انتهاء المحاولة', async () => {
    const { service, access } = reviewService();
    const review = await service.reviewAttempt('attempt-1', STUDENT);
    expect(access.ensureStudentCourseEnrollment).toHaveBeenCalledWith('student-1', 'course-1');
    expect(review.student).toBeNull();
    expect(review.breakdown).toMatchObject({ correct: 0, wrong: 1, unanswered: 0 });
    expect(review.questions[0]).toMatchObject({ outcome: 'WRONG', selectedOptionId: 'b', correctOptionId: 'a' });
  });

  it('يعرض للمرشد المالك الحلّ واسم الطالب', async () => {
    const { service, access } = reviewService();
    const review = await service.reviewAttempt('attempt-1', MENTOR);
    expect(access.ensureCanManageCourse).toHaveBeenCalledWith(MENTOR, 'course-1');
    expect(review.student).toEqual({ id: 'student-1', fullName: 'طالب' });
    expect(review.questions[0]?.correctOptionId).toBe('a');
  });

  it('يرفض مرشداً لا يدير المعسكر', async () => {
    const { service, access } = reviewService();
    access.ensureCanManageCourse.mockRejectedValue(new ForbiddenException());
    await expect(service.reviewAttempt('attempt-1', MENTOR)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('لا يراجع محاولة لم تُسلَّم', async () => {
    const { service } = reviewService({
      quizAttempt: {
        findUnique: vi.fn().mockResolvedValue({ ...attempt, status: 'IN_PROGRESS' }),
        findMany: vi.fn(),
      },
    });
    await expect(service.reviewAttempt('attempt-1', STUDENT)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe('QuizzesService.listForCourseWithQuestions', () => {
  it('يرفض من لا يدير المعسكر قبل أن يقرأ أي حلّ', async () => {
    const findMany = vi.fn();
    const service = new QuizzesService(
      { quiz: { findMany } } as never,
      { ensureCanManageCourse: vi.fn().mockRejectedValue(new ForbiddenException()) } as never,
    );
    await expect(service.listForCourseWithQuestions('course-1', MENTOR)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(findMany).not.toHaveBeenCalled();
  });

  it('يعيد اختبارات المعسكر غير المحذوفة بأسئلتها وخياراتها', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const service = new QuizzesService(
      { quiz: { findMany } } as never,
      { ensureCanManageCourse: vi.fn().mockResolvedValue(undefined) } as never,
    );
    await service.listForCourseWithQuestions('course-1', MENTOR);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { courseId: 'course-1', deletedAt: null },
        include: expect.objectContaining({
          questions: expect.objectContaining({ include: { options: { orderBy: { order: 'asc' } } } }),
        }),
      }),
    );
  });
});

const attemptRow = (id: string, attemptNo: number, score: number) => ({
  id,
  studentId: 's1',
  attemptNo,
  score,
  passed: true,
  status: 'GRADED',
  startedAt: null,
  submittedAt: null,
  student: { id: 's1', fullName: 'سارة' },
});

const answer = (attemptId: string, questionId: string, selectedOptionId: string, isCorrect: boolean) => ({
  attemptId,
  questionId,
  selectedOptionId,
  isCorrect,
  pointsAwarded: isCorrect ? 1 : 0,
});

describe('QuizzesService.resultsForManager', () => {
  it('يجمع محاولات كل طالب بالصحيح والخاطئ ويُدرج من لم يبدأ', async () => {
    const service = new QuizzesService(
      {
        quiz: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'quiz-1',
            courseId: 'course-1',
            title: 'اختبار',
            passingScore: 50,
            maxAttempts: 0,
            timeLimitMin: null,
          }),
        },
        course: { findUnique: vi.fn().mockResolvedValue({ id: 'course-1', title: 'معسكر' }) },
        quizQuestion: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'q1',
              text: 'س١',
              type: 'MCQ',
              points: 1,
              order: 0,
              options: [
                { id: 'a', text: 'أ', order: 0, isCorrect: true },
                { id: 'b', text: 'ب', order: 1, isCorrect: false },
              ],
            },
            {
              id: 'q2',
              text: 'س٢',
              type: 'MCQ',
              points: 1,
              order: 1,
              options: [
                { id: 'c', text: 'ج', order: 0, isCorrect: true },
                { id: 'd', text: 'د', order: 1, isCorrect: false },
              ],
            },
          ]),
        },
        quizAttempt: {
          findMany: vi.fn().mockResolvedValue([attemptRow('t1', 1, 50), attemptRow('t2', 2, 100)]),
        },
        enrollment: {
          findMany: vi.fn().mockResolvedValue([
            { student: { id: 's1', fullName: 'سارة' } },
            { student: { id: 's2', fullName: 'خالد' } },
          ]),
        },
        quizAnswer: {
          findMany: vi.fn().mockResolvedValue([
            answer('t1', 'q1', 'a', true),
            answer('t1', 'q2', 'd', false),
            answer('t2', 'q1', 'a', true),
            answer('t2', 'q2', 'c', true),
          ]),
        },
      } as never,
      { ensureCanManageCourse: vi.fn().mockResolvedValue(undefined) } as never,
    );

    const results = await service.resultsForManager('quiz-1', MENTOR);

    expect(results.summary).toEqual({
      enrolled: 2,
      attempted: 1,
      passed: 1,
      notStarted: 1,
      averageBestScore: 100,
    });
    expect(results.notStarted).toEqual([{ id: 's2', fullName: 'خالد' }]);
    const [sara] = results.students;
    expect(sara?.best).toMatchObject({ id: 't2', correct: 2, wrong: 0 });
    expect(sara?.attempts[0]).toMatchObject({ id: 't1', correct: 1, wrong: 1, unanswered: 0 });
    // تحليل الأسئلة من المحاولة الأولى وحدها: س٢ أُخطئت فيها.
    expect(results.questions.find((row) => row.questionId === 'q2')).toMatchObject({
      correctRate: 0,
      commonWrongOption: { id: 'd', count: 1 },
    });
  });
});
