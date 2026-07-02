import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { QuizAttempt } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import type { CreateQuizDto, SubmitAttemptDto, UpdateQuizDto } from './dto/quiz.dto';

@Injectable()
export class QuizzesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateQuizDto) {
    const course = await this.prisma.course.findFirst({
      where: { id: dto.courseId, deletedAt: null },
    });
    if (!course) throw new NotFoundException('الدورة غير موجودة');
    return this.prisma.quiz.create({ data: dto });
  }

  async update(quizId: string, dto: UpdateQuizDto) {
    await this.ensureQuiz(quizId);
    return this.prisma.quiz.update({ where: { id: quizId }, data: dto });
  }

  async delete(quizId: string) {
    await this.ensureQuiz(quizId);
    return this.prisma.quiz.update({
      where: { id: quizId },
      data: { deletedAt: new Date() },
    });
  }

  /** يعيد الاختبار بأسئلته وخياراته بدون كشف الإجابات الصحيحة */
  async getForStudent(quizId: string) {
    const quiz = await this.prisma.quiz.findFirst({
      where: { id: quizId, deletedAt: null },
      include: {
        questions: {
          orderBy: { order: 'asc' },
          include: {
            options: {
              orderBy: { order: 'asc' },
              select: { id: true, text: true, order: true },
            },
          },
        },
      },
    });
    if (!quiz) throw new NotFoundException('الاختبار غير موجود');
    return quiz;
  }

  async startAttempt(studentId: string, quizId: string): Promise<QuizAttempt> {
    const quiz = await this.prisma.quiz.findFirst({
      where: { id: quizId, deletedAt: null },
    });
    if (!quiz) throw new NotFoundException('الاختبار غير موجود');

    const prior = await this.prisma.quizAttempt.count({
      where: { quizId, studentId },
    });
    if (quiz.maxAttempts > 0 && prior >= quiz.maxAttempts) {
      throw new ForbiddenException('استنفدت عدد المحاولات المسموح بها');
    }

    return this.prisma.quizAttempt.create({
      data: {
        quizId,
        studentId,
        attemptNo: prior + 1,
        status: 'IN_PROGRESS',
      },
    });
  }

  /** يصحّح المحاولة تلقائياً (MCQ/TRUE_FALSE) ويحسب النتيجة */
  async submitAttempt(
    studentId: string,
    attemptId: string,
    dto: SubmitAttemptDto,
  ): Promise<{ score: number; passed: boolean }> {
    const attempt = await this.prisma.quizAttempt.findUnique({
      where: { id: attemptId },
      include: { quiz: true },
    });
    if (!attempt || attempt.studentId !== studentId) {
      throw new NotFoundException('المحاولة غير موجودة');
    }
    if (attempt.status !== 'IN_PROGRESS') {
      throw new BadRequestException('تم تسليم هذه المحاولة مسبقاً');
    }

    const questions = await this.prisma.quizQuestion.findMany({
      where: { quizId: attempt.quizId },
      include: { options: true },
    });
    const totalPoints = questions.reduce((s, q) => s + q.points, 0) || 1;
    let earned = 0;

    for (const ans of dto.answers) {
      const q = questions.find((x) => x.id === ans.questionId);
      if (!q) continue;

      let isCorrect: boolean | null = null;
      let points = 0;

      if (q.type === 'MCQ' || q.type === 'TRUE_FALSE') {
        const correct = q.options.find((o) => o.isCorrect);
        isCorrect = Boolean(
          correct && ans.selectedOptionId === correct.id,
        );
        points = isCorrect ? q.points : 0;
      }
      // SHORT_ANSWER / ESSAY / MULTI_SELECT → تصحيح يدوي لاحقاً (isCorrect=null)

      earned += points;
      await this.prisma.quizAnswer.create({
        data: {
          attemptId,
          questionId: q.id,
          selectedOptionId: ans.selectedOptionId,
          textAnswer: ans.textAnswer,
          isCorrect,
          pointsAwarded: points,
        },
      });
    }

    const score = Math.round((earned / totalPoints) * 100);
    const passed = score >= attempt.quiz.passingScore;

    await this.prisma.quizAttempt.update({
      where: { id: attemptId },
      data: { score, passed, status: 'GRADED', submittedAt: new Date() },
    });

    return { score, passed };
  }

  listMyAttempts(studentId: string, quizId: string) {
    return this.prisma.quizAttempt.findMany({
      where: { studentId, quizId },
      orderBy: { attemptNo: 'desc' },
    });
  }

  private async ensureQuiz(quizId: string) {
    const quiz = await this.prisma.quiz.findFirst({
      where: { id: quizId, deletedAt: null },
    });
    if (!quiz) throw new NotFoundException('الاختبار غير موجود');
    return quiz;
  }
}
