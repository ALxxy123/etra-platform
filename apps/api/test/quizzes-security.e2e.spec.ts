import { randomUUID } from 'node:crypto';
import { NotFoundException, type INestApplication } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { QuizzesService } from '../src/modules/quizzes/quizzes.service';
import { CourseAccessService } from '../src/modules/courses/course-access.service';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import {
  applyTestEnv,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
} from './e2e-setup';

// Run only with the dedicated TEST_DATABASE_URL, like the other database suites.
const describeE2E = hasTestDatabase ? describe : describe.skip;

describeE2E('quiz security persistence (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let service: QuizzesService;
  let access: CourseAccessService;
  let studentId: string;
  let quizId: string;
  let questionId: string;
  let optionId: string;

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    access = new CourseAccessService(prisma);
    service = new QuizzesService(prisma, access);
    const student = await prisma.user.create({
      data: {
        email: 'quiz-security@etra.test',
        fullName: 'Quiz student',
        passwordHash: 'unused',
        role: 'STUDENT',
      },
    });
    studentId = student.id;
    const course = await prisma.course.create({
      data: {
        title: 'Quiz security',
        slug: 'quiz-security',
        status: 'PUBLISHED',
        isFree: true,
      },
    });
    await prisma.enrollment.create({
      data: { studentId, courseId: course.id, status: 'ACTIVE' },
    });
    const quiz = await prisma.quiz.create({
      data: {
        courseId: course.id,
        title: 'Quiz',
        questions: {
          create: {
            type: 'MCQ',
            text: 'Choose correctly',
            points: 1,
            options: {
              create: [
                { text: 'Correct', isCorrect: true },
                { text: 'Wrong', isCorrect: false },
              ],
            },
          },
        },
      },
      include: { questions: { include: { options: true } } },
    });
    quizId = quiz.id;
    questionId = quiz.questions[0]!.id;
    optionId = quiz.questions[0]!.options.find(
      (option) => option.isCorrect,
    )!.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  const answers = () => ({
    answers: [{ questionId, selectedOptionId: optionId }],
  });

  it('prevents an owning mentor from attaching quizzes to a foreign or deleted lesson', async () => {
    const mentor = await prisma.user.create({
      data: {
        email: 'quiz-mentor@etra.test',
        fullName: 'Quiz mentor',
        passwordHash: 'unused',
        role: 'MENTOR',
      },
    });
    const ownCourse = await prisma.course.create({
      data: {
        title: 'Own course',
        slug: 'quiz-own-course',
        mentorId: mentor.id,
      },
    });
    const otherCourse = await prisma.course.create({
      data: {
        title: 'Other course',
        slug: 'quiz-other-course',
        status: 'PUBLISHED',
        modules: {
          create: {
            title: 'Module',
            lessons: { create: { title: 'Foreign preview', isPreview: true } },
          },
        },
      },
      include: { modules: { include: { lessons: true } } },
    });
    const lessonId = otherCourse.modules[0]!.lessons[0]!.id;
    const user = { id: mentor.id, role: 'MENTOR' } as never;
    const ownQuiz = await service.create(
      { courseId: ownCourse.id, title: 'Own quiz' } as never,
      user,
    );
    await expect(
      service.create(
        { courseId: ownCourse.id, title: 'Injected quiz', lessonId } as never,
        user,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.update(ownQuiz.id, { lessonId }, user),
    ).rejects.toBeInstanceOf(NotFoundException);
    // After bringing it into the authorized course, a deleted ancestor still blocks attachment.
    await prisma.module.update({
      where: { id: otherCourse.modules[0]!.id },
      data: { courseId: ownCourse.id, deletedAt: new Date() },
    });
    await expect(
      service.update(ownQuiz.id, { lessonId }, user),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(
      (await prisma.quiz.findUniqueOrThrow({ where: { id: ownQuiz.id } }))
        .lessonId,
    ).toBeNull();
  });

  it('rolls back the grade when the answer batch hits an actual database foreign key failure', async () => {
    const attempt = await service.startAttempt(studentId, quizId);
    // Inject a constraint failure only inside the transaction's answer write.
    // All persistence still uses PostgreSQL; the failed write must undo its grade.
    const client = {
      quizAttempt: prisma.quizAttempt,
      quizQuestion: prisma.quizQuestion,
      quizAnswer: prisma.quizAnswer,
      $transaction: (work: (tx: unknown) => Promise<unknown>) =>
        prisma.$transaction((tx) =>
          work({
            quizAttempt: tx.quizAttempt,
            quizAnswer: {
              createMany: (args: Prisma.QuizAnswerCreateManyArgs) =>
                tx.quizAnswer.createMany({
                  ...args,
                  data: (Array.isArray(args.data)
                    ? args.data
                    : [args.data]
                  ).map((row) => ({ ...row, selectedOptionId: randomUUID() })),
                }),
            },
          }),
        ),
    };
    const failingService = new QuizzesService(client as never, access);
    await expect(
      failingService.submitAttempt(studentId, attempt.id, answers() as never),
    ).rejects.toMatchObject({ code: 'P2003' });
    expect(
      await prisma.quizAttempt.findUniqueOrThrow({ where: { id: attempt.id } }),
    ).toMatchObject({ status: 'IN_PROGRESS', score: null, submittedAt: null });
    expect(
      await prisma.quizAnswer.count({ where: { attemptId: attempt.id } }),
    ).toBe(0);
    await expect(
      service.submitAttempt(studentId, attempt.id, answers() as never),
    ).resolves.toEqual({ score: 100, passed: true });
  });

  it('allows only one simultaneous submission to persist its answers', async () => {
    const attempt = await service.startAttempt(studentId, quizId);
    const results = await Promise.allSettled([
      service.submitAttempt(studentId, attempt.id, answers() as never),
      service.submitAttempt(studentId, attempt.id, answers() as never),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === 'rejected'),
    ).toHaveLength(1);
    expect(
      await prisma.quizAnswer.count({ where: { attemptId: attempt.id } }),
    ).toBe(1);
  });
});
