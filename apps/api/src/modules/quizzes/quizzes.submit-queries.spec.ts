import { describe, expect, it, vi } from 'vitest';
import { QuizzesService } from './quizzes.service';

/**
 * عدد استعلامات تسليم المحاولة **لا يتبع عدد الأسئلة**.
 *
 * كان التسليم يكتب إجابةً إجابةً داخل حلقة (`quizAnswer.create` لكل سؤال):
 * اختبارٌ بأربعين سؤالاً = أربعون ذهاباً وإياباً للقاعدة، كلٌّ منها معاملته
 * الخاصة، في المسار الذي ينتظره الطالب. الاختبار يثبّت السقف حتى لا يعود
 * الشكل القديم في تعديل لاحق.
 */
const QUESTION_COUNT = 40;

function makeService(questionCount: number) {
  const questions = Array.from({ length: questionCount }, (_, index) => ({
    id: `q-${index}`,
    type: 'MCQ' as const,
    points: 1,
    options: [
      { id: `q-${index}-right`, isCorrect: true },
      { id: `q-${index}-wrong`, isCorrect: false },
    ],
  }));

  const quizAnswer = { create: vi.fn(), createMany: vi.fn() };
  const queries = {
    quizAttempt: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'attempt-1',
        quizId: 'quiz-1',
        studentId: 'student-1',
        status: 'IN_PROGRESS',
        quiz: { courseId: 'course-1', passingScore: 50 },
      }),
      update: vi.fn().mockResolvedValue({}),
    },
    quizQuestion: { findMany: vi.fn().mockResolvedValue(questions) },
    quizAnswer,
  };
  const prisma = {
    ...queries,
    $transaction: vi.fn((work: (client: typeof queries) => unknown) =>
      work(queries),
    ),
  };
  const access = {
    ensureStudentCourseEnrollment: vi.fn().mockResolvedValue(undefined),
  };

  return {
    service: new QuizzesService(prisma as never, access as never),
    prisma,
    quizAnswer,
    questions,
  };
}

describe('QuizzesService.submitAttempt — عدد الاستعلامات', () => {
  it('يكتب كل الإجابات بكتابة واحدة مهما بلغ عدد الأسئلة', async () => {
    const { service, quizAnswer, questions } = makeService(QUESTION_COUNT);

    await service.submitAttempt('student-1', 'attempt-1', {
      answers: questions.map((question) => ({
        questionId: question.id,
        selectedOptionId: `${question.id}-right`,
      })),
    } as never);

    expect(quizAnswer.create).not.toHaveBeenCalled();
    expect(quizAnswer.createMany).toHaveBeenCalledTimes(1);
    expect(quizAnswer.createMany.mock.calls[0]![0].data).toHaveLength(
      QUESTION_COUNT,
    );
  });

  it('لا يكتب شيئاً حين لا توجد إجابات', async () => {
    const { service, quizAnswer } = makeService(3);

    await service.submitAttempt('student-1', 'attempt-1', {
      answers: [],
    } as never);

    expect(quizAnswer.createMany).not.toHaveBeenCalled();
    expect(quizAnswer.create).not.toHaveBeenCalled();
  });

  it('يحفظ النتيجة نفسها التي كان يحفظها الشكل القديم', async () => {
    const { service, quizAnswer, questions, prisma } = makeService(4);

    // إجابتان صحيحتان من أربع ⇒ 50٪ ⇒ ناجح (عتبة النجاح 50).
    const result = await service.submitAttempt('student-1', 'attempt-1', {
      answers: [
        { questionId: questions[0]!.id, selectedOptionId: 'q-0-right' },
        { questionId: questions[1]!.id, selectedOptionId: 'q-1-right' },
        { questionId: questions[2]!.id, selectedOptionId: 'q-2-wrong' },
        { questionId: questions[3]!.id, selectedOptionId: 'q-3-wrong' },
      ],
    } as never);

    expect(result).toEqual({ score: 50, passed: true });
    expect(quizAnswer.createMany.mock.calls[0]![0].data).toEqual([
      {
        attemptId: 'attempt-1',
        questionId: 'q-0',
        selectedOptionId: 'q-0-right',
        textAnswer: undefined,
        isCorrect: true,
        pointsAwarded: 1,
      },
      {
        attemptId: 'attempt-1',
        questionId: 'q-1',
        selectedOptionId: 'q-1-right',
        textAnswer: undefined,
        isCorrect: true,
        pointsAwarded: 1,
      },
      {
        attemptId: 'attempt-1',
        questionId: 'q-2',
        selectedOptionId: 'q-2-wrong',
        textAnswer: undefined,
        isCorrect: false,
        pointsAwarded: 0,
      },
      {
        attemptId: 'attempt-1',
        questionId: 'q-3',
        selectedOptionId: 'q-3-wrong',
        textAnswer: undefined,
        isCorrect: false,
        pointsAwarded: 0,
      },
    ]);
    expect(prisma.quizAttempt.update).toHaveBeenCalledTimes(1);
  });

  it('يتجاهل إجابة لسؤال ليس في الاختبار كما كان يفعل', async () => {
    const { service, quizAnswer, questions } = makeService(2);

    await service.submitAttempt('student-1', 'attempt-1', {
      answers: [
        { questionId: questions[0]!.id, selectedOptionId: 'q-0-right' },
        { questionId: 'سؤال-من-اختبار-آخر', selectedOptionId: 'x' },
      ],
    } as never);

    expect(quizAnswer.createMany.mock.calls[0]![0].data).toHaveLength(1);
  });
});

/**
 * ⚠️ ثغرة مُصلَحة: كان كل عنصر في `answers` يُصحَّح ويُجمع مستقلاً، فطالبٌ
 * يرسل **كل خيارات سؤال واحد مكرّرة** يضمن أن أحدها صحيح فيُحتسب مراراً —
 * ينجح في أي اختبار بلا معرفة، وتتجاوز نتيجته ١٠٠٪.
 */
describe('QuizzesService.submitAttempt — سلامة الدرجة', () => {
  it('لا يحتسب السؤال إلا مرة واحدة مهما تكرّر في الإجابات', async () => {
    const { service, quizAnswer, questions } = makeService(10);
    const spray = Array.from({ length: 50 }, () => [
      { questionId: questions[0]!.id, selectedOptionId: 'q-0-wrong' },
      { questionId: questions[0]!.id, selectedOptionId: 'q-0-right' },
    ]).flat();

    const result = await service.submitAttempt('student-1', 'attempt-1', {
      answers: spray,
    } as never);

    // أول إجابة للسؤال هي المعتمدة، وهي خاطئة ⇒ صفر من عشرة.
    expect(result).toEqual({ score: 0, passed: false });
    expect(quizAnswer.createMany.mock.calls[0]![0].data).toHaveLength(1);
  });

  it('يرفض تسليماً ثانياً وصل بالتزامن قبل أن يكتب أي إجابة', async () => {
    const { service, quizAnswer, prisma, questions } = makeService(2);
    // التسليم الأول سبق وحوّل المحاولة: شرط `IN_PROGRESS` في الكتابة لا يطابق.
    prisma.quizAttempt.update.mockRejectedValueOnce(
      Object.assign(new Error('not found'), { code: 'P2025' }),
    );

    await expect(
      service.submitAttempt('student-1', 'attempt-1', {
        answers: [
          { questionId: questions[0]!.id, selectedOptionId: 'q-0-right' },
        ],
      } as never),
    ).rejects.toThrow('تم تسليم هذه المحاولة مسبقاً');
    expect(quizAnswer.createMany).not.toHaveBeenCalled();
    expect(prisma.quizAttempt.update.mock.calls[0]![0].where).toEqual({
      id: 'attempt-1',
      status: 'IN_PROGRESS',
    });
  });
});
