import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { QuizzesService } from './quizzes.service';
import { createQuestionSchema, updateQuestionSchema } from './dto/quiz.dto';

const MENTOR = { id: 'mentor-1', role: 'MENTOR' } as never;

describe('QuizzesService.startAttempt', () => {
  it('rejects attempts from students not enrolled in the quiz course', async () => {
    const service = new QuizzesService(
      {
        quiz: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'quiz-1',
            courseId: 'course-1',
            maxAttempts: 0,
          }),
        },
        quizAttempt: {
          count: vi.fn(),
          create: vi.fn(),
        },
      } as never,
      {
        ensureStudentCourseEnrollment: vi
          .fn()
          .mockRejectedValue(new ForbiddenException('not enrolled')),
      } as never,
    );

    await expect(service.startAttempt('student-1', 'quiz-1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  /**
   * ⚠️ ثغرة مُصلَحة: العدّ ثم الإنشاء بلا قفل — عشرون طلباً متوازياً تعدّ كلها
   * «صفر محاولات» فتتجاوز `maxAttempts` جميعاً. العدّ والإنشاء صارا داخل
   * معاملة واحدة بقفلٍ على (الاختبار، الطالب).
   */
  it('يعدّ المحاولات وينشئها تحت قفلٍ في معاملة واحدة', async () => {
    const calls: string[] = [];
    const tx = {
      $executeRaw: vi.fn(async () => {
        calls.push('lock');
        return 1;
      }),
      quizAttempt: {
        count: vi.fn(async () => {
          calls.push('count');
          return 2;
        }),
        create: vi.fn(),
      },
    };
    const service = new QuizzesService(
      {
        quiz: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'quiz-1',
            courseId: 'course-1',
            maxAttempts: 2,
          }),
        },
        quizAttempt: { count: vi.fn(), create: vi.fn() },
        $transaction: vi.fn((work: (client: typeof tx) => unknown) => work(tx)),
      } as never,
      { ensureStudentCourseEnrollment: vi.fn().mockResolvedValue({}) } as never,
    );

    await expect(service.startAttempt('student-1', 'quiz-1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(calls).toEqual(['lock', 'count']);
    expect(tx.quizAttempt.create).not.toHaveBeenCalled();
  });
});

describe('createQuestionSchema', () => {
  const base = {
    text: 'ما الفرق بين let و const؟',
    options: [
      { text: 'الأول قابل لإعادة التعيين', isCorrect: true },
      { text: 'لا فرق', isCorrect: false },
    ],
  };

  it('accepts a well-formed MCQ and applies defaults', () => {
    const parsed = createQuestionSchema.parse(base);
    expect(parsed.type).toBe('MCQ');
    expect(parsed.points).toBe(1);
    expect(parsed.order).toBe(0);
  });

  it('rejects a question with no correct option', () => {
    const result = createQuestionSchema.safeParse({
      ...base,
      options: base.options.map((o) => ({ ...o, isCorrect: false })),
    });
    expect(result.success).toBe(false);
  });

  it('rejects a question with more than one correct option', () => {
    const result = createQuestionSchema.safeParse({
      ...base,
      options: base.options.map((o) => ({ ...o, isCorrect: true })),
    });
    expect(result.success).toBe(false);
  });

  it('rejects fewer than two options', () => {
    const result = createQuestionSchema.safeParse({
      ...base,
      options: [{ text: 'وحيد', isCorrect: true }],
    });
    expect(result.success).toBe(false);
  });

  it('rejects TRUE_FALSE with three options', () => {
    const result = createQuestionSchema.safeParse({
      ...base,
      type: 'TRUE_FALSE',
      options: [
        { text: 'صح', isCorrect: true },
        { text: 'خطأ', isCorrect: false },
        { text: 'ربما', isCorrect: false },
      ],
    });
    expect(result.success).toBe(false);
  });

  it('rejects question types the auto-grader cannot score', () => {
    // ESSAY/SHORT_ANSWER/MULTI_SELECT تُصحَّح يدوياً ولا واجهة لذلك بعد —
    // قبولها يعني صفراً صامتاً لإجابة صحيحة.
    for (const type of ['ESSAY', 'SHORT_ANSWER', 'MULTI_SELECT']) {
      expect(createQuestionSchema.safeParse({ ...base, type }).success).toBe(false);
    }
  });
});

describe('updateQuestionSchema', () => {
  it('allows a partial update that omits options entirely', () => {
    const result = updateQuestionSchema.safeParse({ points: 5 });
    expect(result.success).toBe(true);
  });

  it('still validates options when they are sent', () => {
    const result = updateQuestionSchema.safeParse({
      options: [
        { text: 'أ', isCorrect: true },
        { text: 'ب', isCorrect: true },
      ],
    });
    expect(result.success).toBe(false);
  });
});

describe('QuizzesService question management', () => {
  function serviceWith(prisma: unknown, access: unknown) {
    return new QuizzesService(prisma as never, access as never);
  }

  const question = {
    id: 'q-1',
    type: 'MCQ',
    quiz: { courseId: 'course-1', deletedAt: null },
  };

  it('refuses to edit a question students have already answered', async () => {
    const service = serviceWith(
      {
        quizQuestion: { findUnique: vi.fn().mockResolvedValue(question) },
        quizAnswer: { count: vi.fn().mockResolvedValue(3) },
      },
      { ensureCanManageCourse: vi.fn().mockResolvedValue(undefined) },
    );

    await expect(
      service.updateQuestion('q-1', { text: 'نص جديد' } as never, MENTOR),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses to delete a question students have already answered', async () => {
    const service = serviceWith(
      {
        quizQuestion: {
          findUnique: vi.fn().mockResolvedValue(question),
          delete: vi.fn(),
        },
        quizAnswer: { count: vi.fn().mockResolvedValue(1) },
      },
      { ensureCanManageCourse: vi.fn().mockResolvedValue(undefined) },
    );

    await expect(service.deleteQuestion('q-1', MENTOR)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('deletes an unanswered question', async () => {
    const del = vi.fn().mockResolvedValue({ id: 'q-1' });
    const service = serviceWith(
      {
        quizQuestion: {
          findUnique: vi.fn().mockResolvedValue(question),
          delete: del,
        },
        quizAnswer: { count: vi.fn().mockResolvedValue(0) },
      },
      { ensureCanManageCourse: vi.fn().mockResolvedValue(undefined) },
    );

    await expect(service.deleteQuestion('q-1', MENTOR)).resolves.toEqual({
      id: 'q-1',
    });
    expect(del).toHaveBeenCalledWith({ where: { id: 'q-1' } });
  });

  it('blocks a mentor who does not own the course', async () => {
    const service = serviceWith(
      {
        quizQuestion: { findUnique: vi.fn().mockResolvedValue(question) },
        quizAnswer: { count: vi.fn() },
      },
      {
        ensureCanManageCourse: vi
          .fn()
          .mockRejectedValue(new ForbiddenException('not owner')),
      },
    );

    await expect(service.deleteQuestion('q-1', MENTOR)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('404s when the parent quiz is soft-deleted', async () => {
    const service = serviceWith(
      {
        quizQuestion: {
          findUnique: vi.fn().mockResolvedValue({
            ...question,
            quiz: { courseId: 'course-1', deletedAt: new Date() },
          }),
        },
        quizAnswer: { count: vi.fn() },
      },
      { ensureCanManageCourse: vi.fn() },
    );

    await expect(service.deleteQuestion('q-1', MENTOR)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('rejects switching an answered-free question to TRUE_FALSE with 3 options', async () => {
    const service = serviceWith(
      {
        quizQuestion: { findUnique: vi.fn().mockResolvedValue(question) },
        quizAnswer: { count: vi.fn().mockResolvedValue(0) },
      },
      { ensureCanManageCourse: vi.fn().mockResolvedValue(undefined) },
    );

    await expect(
      service.updateQuestion(
        'q-1',
        {
          type: 'TRUE_FALSE',
          options: [
            { text: 'صح', isCorrect: true, order: 0 },
            { text: 'خطأ', isCorrect: false, order: 1 },
            { text: 'ثالث', isCorrect: false, order: 2 },
          ],
        } as never,
        MENTOR,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('enforces the stored TRUE_FALSE type when the update omits type', async () => {
    // الفحص في الـschema يتخطّى صح/خطأ حين لا يُرسَل النوع — الخدمة تسدّ الثغرة
    // بالرجوع إلى النوع المخزَّن.
    const service = serviceWith(
      {
        quizQuestion: {
          findUnique: vi
            .fn()
            .mockResolvedValue({ ...question, type: 'TRUE_FALSE' }),
        },
        quizAnswer: { count: vi.fn().mockResolvedValue(0) },
      },
      { ensureCanManageCourse: vi.fn().mockResolvedValue(undefined) },
    );

    await expect(
      service.updateQuestion(
        'q-1',
        {
          options: [
            { text: 'صح', isCorrect: true, order: 0 },
            { text: 'خطأ', isCorrect: false, order: 1 },
            { text: 'ثالث', isCorrect: false, order: 2 },
          ],
        } as never,
        MENTOR,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
