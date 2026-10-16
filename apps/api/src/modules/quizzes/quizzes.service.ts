import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, QuizAttempt } from '@prisma/client';
import type { AuthUser } from '@etra/types';
import { PrismaService } from '../../database/prisma/prisma.service';
import { CourseAccessService } from '../courses/course-access.service';
import type {
  CreateQuestionDto,
  CreateQuizDto,
  SubmitAttemptDto,
  UpdateQuestionDto,
  UpdateQuizDto,
} from './dto/quiz.dto';

// The browser starts its timer after the start response and submits on a 1s tick.
// Bound network/timer tolerance instead of allowing indefinitely late answers.
const SUBMISSION_TRANSPORT_ALLOWANCE_MS = 5_000;

@Injectable()
export class QuizzesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CourseAccessService,
  ) {}

  async create(dto: CreateQuizDto, user: AuthUser) {
    const course = await this.prisma.course.findFirst({
      where: { id: dto.courseId, deletedAt: null },
    });
    if (!course) throw new NotFoundException('المعسكر غير موجود');
    await this.access.ensureCanManageCourse(user, dto.courseId);
    if (dto.lessonId)
      await this.ensureLessonInCourse(dto.lessonId, dto.courseId);
    return this.prisma.quiz.create({ data: dto });
  }

  async update(quizId: string, dto: UpdateQuizDto, user: AuthUser) {
    const quiz = await this.ensureQuiz(quizId);
    await this.access.ensureCanManageCourse(user, quiz.courseId);
    if (dto.lessonId)
      await this.ensureLessonInCourse(dto.lessonId, quiz.courseId);
    return this.prisma.quiz.update({ where: { id: quizId }, data: dto });
  }

  async delete(quizId: string, user: AuthUser) {
    const quiz = await this.ensureQuiz(quizId);
    await this.access.ensureCanManageCourse(user, quiz.courseId);
    return this.prisma.quiz.update({
      where: { id: quizId },
      data: { deletedAt: new Date() },
    });
  }

  /** يعيد الاختبار بأسئلته وخياراته بدون كشف الإجابات الصحيحة */
  async getForStudent(quizId: string, user: AuthUser) {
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
    await this.access.ensureCanAccessCourse(user, quiz.courseId);
    return quiz;
  }

  async startAttempt(studentId: string, quizId: string): Promise<QuizAttempt> {
    const quiz = await this.prisma.quiz.findFirst({
      where: { id: quizId, deletedAt: null },
    });
    if (!quiz) throw new NotFoundException('الاختبار غير موجود');
    await this.access.ensureStudentCourseEnrollment(studentId, quiz.courseId);

    // العدّ والإنشاء تحت قفلٍ واحد: بدونه تعدّ طلباتٌ متوازية كلُّها «صفراً»
    // فتتجاوز `maxAttempts` جميعاً.
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`quiz-attempt:${quizId}:${studentId}`}))`;
      const prior = await tx.quizAttempt.count({
        where: { quizId, studentId },
      });
      if (quiz.maxAttempts > 0 && prior >= quiz.maxAttempts) {
        throw new ForbiddenException('استنفدت عدد المحاولات المسموح بها');
      }

      return tx.quizAttempt.create({
        data: {
          quizId,
          studentId,
          attemptNo: prior + 1,
          status: 'IN_PROGRESS',
        },
      });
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
    await this.access.ensureStudentCourseEnrollment(
      studentId,
      attempt.quiz.courseId,
    );
    if (attempt.status !== 'IN_PROGRESS') {
      throw new BadRequestException('تم تسليم هذه المحاولة مسبقاً');
    }

    // Capture submission time before loading/grading the question set.
    const submittedAt = new Date();
    if (
      attempt.quiz.timeLimitMin &&
      submittedAt.getTime() >
        attempt.startedAt.getTime() +
          attempt.quiz.timeLimitMin * 60_000 +
          SUBMISSION_TRANSPORT_ALLOWANCE_MS
    ) {
      // There is no EXPIRED attempt status. Close at zero so this attempt cannot
      // be reused; even a quiz with passingScore=0 must not pass on expiration.
      await this.markAttemptGraded(
        this.prisma,
        attemptId,
        0,
        false,
        submittedAt,
      );
      throw new BadRequestException('انتهى الوقت المسموح لهذه المحاولة');
    }

    const questions = await this.prisma.quizQuestion.findMany({
      where: { quizId: attempt.quizId },
      include: { options: true },
    });
    const totalPoints = questions.reduce((s, q) => s + q.points, 0) || 1;
    /*
     * الأسئلة تُفهرَس مرّة: البحث الخطّي داخل الحلقة كان O(أسئلة × إجابات).
     */
    const byId = new Map(questions.map((q) => [q.id, q]));
    let earned = 0;

    // التصحيح كلّه في الذاكرة، ثم **كتابة واحدة**. كتابة صفٍّ لكل إجابة كانت
    // تعني أربعين ذهاباً وإياباً للقاعدة في اختبار من أربعين سؤالاً — كلٌّ
    // بمعاملته الخاصة — في المسار الذي ينتظره الطالب على الشاشة.
    const rows: Prisma.QuizAnswerCreateManyInput[] = [];
    // ⚠️ السؤال يُصحَّح مرة واحدة — أول إجابة له هي المعتمدة. بلا هذا كان
    // إرسال كل خيارات سؤالٍ مكرّرة يضمن احتساب الصحيح منها مراراً: نجاحٌ في
    // أي اختبار بلا معرفة، ونتيجة فوق ١٠٠٪.
    const answered = new Set<string>();
    for (const ans of dto.answers) {
      const q = byId.get(ans.questionId);
      if (!q || answered.has(q.id)) continue;
      answered.add(q.id);

      if (
        ans.selectedOptionId &&
        !q.options.some((o) => o.id === ans.selectedOptionId)
      ) {
        throw new BadRequestException('الخيار المحدد لا ينتمي إلى السؤال');
      }

      let isCorrect: boolean | null = null;
      let points = 0;

      if (q.type === 'MCQ' || q.type === 'TRUE_FALSE') {
        const correct = q.options.find((o) => o.isCorrect);
        isCorrect = Boolean(correct && ans.selectedOptionId === correct.id);
        points = isCorrect ? q.points : 0;
      }
      // SHORT_ANSWER / ESSAY / MULTI_SELECT → تصحيح يدوي لاحقاً (isCorrect=null)

      earned += points;
      rows.push({
        attemptId,
        questionId: q.id,
        selectedOptionId: ans.selectedOptionId,
        textAnswer: ans.textAnswer,
        isCorrect,
        pointsAwarded: points,
      });
    }

    const score = Math.min(100, Math.round((earned / totalPoints) * 100));
    const passed = score >= attempt.quiz.passingScore;

    // المطالبة بالمحاولة **قبل** كتابة الإجابات، وبشرط حالتها: تسليمان
    // متزامنان كانا يجتازان فحص `IN_PROGRESS` أعلاه معاً فتُكتب إجاباتهما معاً.
    // الآن يفوز واحد، والثاني يُرفض قبل أن يلمس شيئاً.
    await this.prisma.$transaction(async (tx) => {
      await this.markAttemptGraded(tx, attemptId, score, passed, submittedAt);
      if (rows.length > 0) {
        await tx.quizAnswer.createMany({ data: rows });
      }
    });

    return { score, passed };
  }

  private async markAttemptGraded(
    client: Pick<Prisma.TransactionClient, 'quizAttempt'>,
    attemptId: string,
    score: number,
    passed: boolean,
    submittedAt: Date,
  ) {
    try {
      await client.quizAttempt.update({
        where: { id: attemptId, status: 'IN_PROGRESS' },
        data: { score, passed, status: 'GRADED', submittedAt },
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2025') {
        throw new BadRequestException('تم تسليم هذه المحاولة مسبقاً');
      }
      throw error;
    }
  }

  // ---- إدارة الأسئلة (مرشد/مدير) ----

  /** الاختبار كاملاً بالإجابات الصحيحة — للمرشد المالك أو المدير فقط. */
  async getForManagement(quizId: string, user: AuthUser) {
    const quiz = await this.ensureQuiz(quizId);
    await this.access.ensureCanManageCourse(user, quiz.courseId);
    return this.prisma.quiz.findFirst({
      where: { id: quizId },
      include: {
        questions: {
          orderBy: { order: 'asc' },
          include: { options: { orderBy: { order: 'asc' } } },
        },
      },
    });
  }

  /** اختبارات دورة واحدة مع عدد أسئلة كل اختبار — لقائمة منشئ الاختبارات. */
  async listForCourse(courseId: string, user: AuthUser) {
    await this.access.ensureCanManageCourse(user, courseId);
    return this.prisma.quiz.findMany({
      where: { courseId, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      include: {
        lesson: { select: { id: true, title: true } },
        _count: { select: { questions: true, attempts: true } },
      },
    });
  }

  async createQuestion(quizId: string, dto: CreateQuestionDto, user: AuthUser) {
    const quiz = await this.ensureQuiz(quizId);
    await this.access.ensureCanManageCourse(user, quiz.courseId);
    return this.prisma.quizQuestion.create({
      data: {
        quizId,
        type: dto.type,
        text: dto.text,
        points: dto.points,
        order: dto.order,
        options: {
          create: dto.options.map((option, index) => ({
            text: option.text,
            isCorrect: option.isCorrect,
            order: option.order || index,
          })),
        },
      },
      include: { options: { orderBy: { order: 'asc' } } },
    });
  }

  async updateQuestion(
    questionId: string,
    dto: UpdateQuestionDto,
    user: AuthUser,
  ) {
    const question = await this.ensureEditableQuestion(questionId, user);

    // الخيارات تُستبدل كاملة حين تُرسَل: مقارنة تفاضلية بالمعرّفات تُعقّد الواجهة
    // بلا مكسب، وسجل الإجابات محميّ أصلاً بمنع التعديل بعد أول محاولة.
    if (dto.options) {
      const type = dto.type ?? question.type;
      if (type === 'TRUE_FALSE' && dto.options.length !== 2) {
        throw new BadRequestException(
          'سؤال صح/خطأ يجب أن يحتوي على خيارين فقط',
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      if (dto.options) {
        await tx.quizQuestionOption.deleteMany({ where: { questionId } });
      }
      return tx.quizQuestion.update({
        where: { id: questionId },
        data: {
          ...(dto.type === undefined ? {} : { type: dto.type }),
          ...(dto.text === undefined ? {} : { text: dto.text }),
          ...(dto.points === undefined ? {} : { points: dto.points }),
          ...(dto.order === undefined ? {} : { order: dto.order }),
          ...(dto.options
            ? {
                options: {
                  create: dto.options.map((option, index) => ({
                    text: option.text,
                    isCorrect: option.isCorrect,
                    order: option.order || index,
                  })),
                },
              }
            : {}),
        },
        include: { options: { orderBy: { order: 'asc' } } },
      });
    });
  }

  async deleteQuestion(questionId: string, user: AuthUser) {
    await this.ensureEditableQuestion(questionId, user);
    return this.prisma.quizQuestion.delete({ where: { id: questionId } });
  }

  /**
   * السؤال قابل للتعديل ما دام لم يُجب عليه أحد. بعد أول إجابة يصير تعديله
   * تزويراً للنتائج المحفوظة (حذف خيار يُفرّغ `selectedOptionId` في إجابات
   * سابقة)، فنمنعه ونطلب إنشاء اختبار جديد.
   */
  private async ensureEditableQuestion(questionId: string, user: AuthUser) {
    const question = await this.prisma.quizQuestion.findUnique({
      where: { id: questionId },
      include: { quiz: { select: { courseId: true, deletedAt: true } } },
    });
    if (!question || question.quiz.deletedAt) {
      throw new NotFoundException('السؤال غير موجود');
    }
    await this.access.ensureCanManageCourse(user, question.quiz.courseId);

    const answered = await this.prisma.quizAnswer.count({
      where: { questionId },
    });
    if (answered > 0) {
      throw new BadRequestException(
        'لا يمكن تعديل سؤال أجاب عنه طلاب — أنشئ اختباراً جديداً بدلاً من ذلك',
      );
    }
    return question;
  }

  async listMyAttempts(studentId: string, quizId: string) {
    const quiz = await this.ensureQuiz(quizId);
    await this.access.ensureStudentCourseEnrollment(studentId, quiz.courseId);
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

  private async ensureLessonInCourse(lessonId: string, courseId: string) {
    const lesson = await this.prisma.lesson.findFirst({
      where: {
        id: lessonId,
        deletedAt: null,
        module: { deletedAt: null, courseId, course: { deletedAt: null } },
      },
      select: { id: true },
    });
    if (!lesson) throw new NotFoundException('الدرس غير موجود في المعسكر');
  }
}
