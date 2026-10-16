import { BadRequestException, NotFoundException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QuizzesService } from './quizzes.service';
import { PrismaCoursesRepository } from '../courses/courses.prisma.repository';

const mentor = { id: 'mentor-1', role: 'MENTOR' } as never;

it('excludes legacy quiz links from another course in the course structure', async () => {
  const findFirst = vi.fn().mockResolvedValue(null);
  const repository = new PrismaCoursesRepository({
    course: { findFirst },
  } as never);
  await repository.findStructure('course-1');
  expect(
    findFirst.mock.calls[0]![0].include.modules.include.lessons.include.quizzes
      .where,
  ).toEqual({ deletedAt: null, courseId: 'course-1' });
});

describe('quiz lesson ownership', () => {
  function setup(lesson: { id: string } | null) {
    const prisma = {
      course: { findFirst: vi.fn().mockResolvedValue({ id: 'course-1' }) },
      lesson: { findFirst: vi.fn().mockResolvedValue(lesson) },
      quiz: {
        findFirst: vi
          .fn()
          .mockResolvedValue({ id: 'quiz-1', courseId: 'course-1' }),
        create: vi.fn().mockResolvedValue({ id: 'quiz-1' }),
        update: vi.fn().mockResolvedValue({ id: 'quiz-1' }),
      },
    };
    const access = {
      ensureCanManageCourse: vi.fn().mockResolvedValue(undefined),
    };
    return {
      prisma,
      access,
      service: new QuizzesService(prisma as never, access as never),
    };
  }

  it.each(['create', 'update'] as const)(
    'rejects %s with a lesson outside the active course structure',
    async (operation) => {
      const { service, prisma } = setup(null);
      const dto = {
        courseId: 'course-1',
        title: 'Quiz',
        lessonId: 'foreign-lesson',
      };
      const result =
        operation === 'create'
          ? service.create(dto as never, mentor)
          : service.update('quiz-1', dto as never, mentor);

      await expect(result).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.quiz[operation]).not.toHaveBeenCalled();
      expect(prisma.lesson.findFirst).toHaveBeenCalledWith({
        where: {
          id: 'foreign-lesson',
          deletedAt: null,
          module: {
            deletedAt: null,
            courseId: 'course-1',
            course: { deletedAt: null },
          },
        },
        select: { id: true },
      });
    },
  );

  it.each(['create', 'update'] as const)(
    'accepts %s with a lesson in the authorized course',
    async (operation) => {
      const { service, prisma, access } = setup({ id: 'lesson-1' });
      const dto = { courseId: 'course-1', title: 'Quiz', lessonId: 'lesson-1' };
      if (operation === 'create') await service.create(dto as never, mentor);
      else await service.update('quiz-1', dto as never, mentor);
      expect(access.ensureCanManageCourse).toHaveBeenCalledWith(
        mentor,
        'course-1',
      );
      expect(prisma.quiz[operation]).toHaveBeenCalledOnce();
    },
  );

  it('allows metadata updates without a lesson lookup', async () => {
    const { service, prisma } = setup(null);
    await service.update('quiz-1', { title: 'Renamed quiz' }, mentor);
    expect(prisma.lesson.findFirst).not.toHaveBeenCalled();
  });
});

describe('quiz submission boundaries', () => {
  afterEach(() => vi.useRealTimers());

  function setup(
    options: {
      elapsedMs?: number;
      timeLimitMin?: number | null;
      passingScore?: number;
    } = {},
  ) {
    const now = new Date('2026-10-16T12:00:00Z');
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const attempt = {
      id: 'attempt-1',
      quizId: 'quiz-1',
      studentId: 'student-1',
      status: 'IN_PROGRESS',
      startedAt: new Date(now.getTime() - (options.elapsedMs ?? 0)),
      quiz: {
        courseId: 'course-1',
        passingScore: options.passingScore ?? 60,
        timeLimitMin: options.timeLimitMin ?? null,
      },
    };
    const questions = [
      {
        id: 'question-1',
        type: 'MCQ',
        points: 1,
        options: [
          { id: 'right', isCorrect: true },
          { id: 'wrong', isCorrect: false },
        ],
      },
    ];
    const tx = {
      quizAttempt: { update: vi.fn().mockResolvedValue({}) },
      quizAnswer: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const prisma = {
      quizAttempt: {
        findUnique: vi.fn().mockResolvedValue(attempt),
        update: vi.fn().mockResolvedValue({}),
      },
      quizQuestion: { findMany: vi.fn().mockResolvedValue(questions) },
      quizAnswer: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
      $transaction: vi.fn(
        async (work: (client: typeof tx) => Promise<unknown>) => work(tx),
      ),
    };
    const service = new QuizzesService(
      prisma as never,
      {
        ensureStudentCourseEnrollment: vi.fn().mockResolvedValue(undefined),
      } as never,
    );
    const submit = (selectedOptionId: string | undefined = 'right') =>
      service.submitAttempt('student-1', 'attempt-1', {
        answers: [{ questionId: 'question-1', selectedOptionId }],
      } as never);
    return { service, submit, prisma, tx, attempt };
  }

  it.each(['missing-option', 'other-question-option'])(
    'rejects an option outside the submitted question: %s',
    async (option) => {
      const { submit, prisma, tx } = setup();
      await expect(submit(option)).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.quizAttempt.update).not.toHaveBeenCalled();
      expect(tx.quizAnswer.createMany).not.toHaveBeenCalled();
    },
  );

  it('keeps an unanswered question valid for browser auto submission', async () => {
    const { service, tx } = setup();
    await expect(
      service.submitAttempt('student-1', 'attempt-1', {
        answers: [{ questionId: 'question-1' }],
      } as never),
    ).resolves.toEqual({ score: 0, passed: false });
    expect(tx.quizAnswer.createMany).toHaveBeenCalledOnce();
  });

  it.each([60_000, 65_000])(
    'accepts auto submission at deadline plus bounded transport allowance (%i ms)',
    async (elapsedMs) => {
      const { submit } = setup({ timeLimitMin: 1, elapsedMs });
      await expect(submit()).resolves.toEqual({ score: 100, passed: true });
    },
  );

  it('closes an expired attempt at zero without accepting late answers, even for a zero pass threshold', async () => {
    const { submit, prisma, tx } = setup({
      timeLimitMin: 1,
      elapsedMs: 65_001,
      passingScore: 0,
    });
    await expect(submit()).rejects.toThrow('انتهى الوقت المسموح لهذه المحاولة');
    expect(prisma.quizAttempt.update).toHaveBeenCalledWith({
      where: { id: 'attempt-1', status: 'IN_PROGRESS' },
      data: {
        score: 0,
        passed: false,
        status: 'GRADED',
        submittedAt: new Date(),
      },
    });
    expect(prisma.quizQuestion.findMany).not.toHaveBeenCalled();
    expect(tx.quizAnswer.createMany).not.toHaveBeenCalled();
  });

  it('leaves untimed attempts unrestricted', async () => {
    const { submit } = setup({ elapsedMs: 86_400_000 });
    await expect(submit()).resolves.toEqual({ score: 100, passed: true });
  });

  it('writes the conditional grade and answer batch on the transaction client', async () => {
    const { submit, prisma, tx } = setup();
    await submit();
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(tx.quizAttempt.update).toHaveBeenCalledWith({
      where: { id: 'attempt-1', status: 'IN_PROGRESS' },
      data: {
        score: 100,
        passed: true,
        status: 'GRADED',
        submittedAt: new Date(),
      },
    });
    expect(tx.quizAnswer.createMany).toHaveBeenCalledOnce();
    expect(prisma.quizAttempt.update).not.toHaveBeenCalled();
    expect(prisma.quizAnswer.createMany).not.toHaveBeenCalled();
  });

  it('propagates answer persistence failures out of the transaction for rollback', async () => {
    const { submit, prisma, tx } = setup();
    const failure = Object.assign(new Error('constraint failed'), {
      code: 'P2003',
    });
    tx.quizAnswer.createMany.mockRejectedValueOnce(failure);
    await expect(submit()).rejects.toBe(failure);
    await expect(prisma.$transaction.mock.results[0]!.value).rejects.toBe(
      failure,
    );
    expect(prisma.quizAttempt.update).not.toHaveBeenCalled();
  });

  it('rejects a racing submission before writing answers', async () => {
    const { submit, tx } = setup();
    tx.quizAttempt.update.mockRejectedValueOnce(
      Object.assign(new Error('stale status'), { code: 'P2025' }),
    );
    await expect(submit()).rejects.toThrow('تم تسليم هذه المحاولة مسبقاً');
    expect(tx.quizAnswer.createMany).not.toHaveBeenCalled();
  });
});
