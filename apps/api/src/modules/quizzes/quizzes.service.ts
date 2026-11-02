import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, QuizAttempt } from '@prisma/client';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  CourseAccessService,
  studentCourseEntitlementWhere,
} from '../courses/course-access.service';
import { activeEnrollmentWhere } from '../enrollments/enrollment-active';
import {
  attemptBreakdown,
  questionStats,
  reviewAttempt as reviewAttemptQuestions,
} from './quiz-insights';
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

  /**
   * اختبارات المعسكر كاملةً بأسئلتها وحلولها — لمعاينة الأدمن والمرشد قبل
   * النشر وبعده. نداء واحد بدل `/:id/manage` لكل اختبار.
   */
  async listForCourseWithQuestions(courseId: string, user: AuthUser) {
    await this.access.ensureCanManageCourse(user, courseId);
    return this.prisma.quiz.findMany({
      where: { courseId, deletedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: {
        lesson: { select: { id: true, title: true } },
        _count: { select: { attempts: true } },
        questions: {
          orderBy: { order: 'asc' },
          include: { options: { orderBy: { order: 'asc' } } },
        },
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

  /**
   * اختبارات كل معسكرات الطالب السارية مع حاله في كلٍّ منها — لصفحة «الواجبات
   * والاختبارات». الاختبار بلا أسئلة لا يظهر: المرشد يُخبَر في منشئه أنه لن
   * يظهر قبلها، وزرٌّ يقود إلى «لا أسئلة» لا يعني الطالب.
   */
  async listMine(studentId: string) {
    const enrollments = await this.prisma.enrollment.findMany({
      where: { studentId, ...studentCourseEntitlementWhere() },
      select: { courseId: true },
    });
    const courseIds = [...new Set(enrollments.map((row) => row.courseId))];
    if (!courseIds.length) return [];

    const quizzes = await this.prisma.quiz.findMany({
      where: {
        courseId: { in: courseIds },
        deletedAt: null,
        questions: { some: {} },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        courseId: true,
        title: true,
        description: true,
        passingScore: true,
        timeLimitMin: true,
        maxAttempts: true,
        course: { select: { id: true, title: true } },
        lesson: { select: { id: true, title: true } },
        _count: { select: { questions: true } },
      },
    });
    if (!quizzes.length) return [];

    const attempts = await this.prisma.quizAttempt.findMany({
      where: { studentId, quizId: { in: quizzes.map((quiz) => quiz.id) } },
      orderBy: { attemptNo: 'desc' },
      select: {
        id: true,
        quizId: true,
        attemptNo: true,
        score: true,
        passed: true,
        status: true,
        submittedAt: true,
      },
    });
    const latestGraded = new Map<string, (typeof attempts)[number]>();
    for (const attempt of attempts) {
      if (attempt.status === 'GRADED' && !latestGraded.has(attempt.quizId)) {
        latestGraded.set(attempt.quizId, attempt);
      }
    }
    const answers = latestGraded.size
      ? await this.prisma.quizAnswer.findMany({
          where: {
            attemptId: { in: [...latestGraded.values()].map((row) => row.id) },
          },
          select: {
            attemptId: true,
            questionId: true,
            selectedOptionId: true,
            isCorrect: true,
          },
        })
      : [];

    return quizzes.map(({ _count, ...quiz }) => {
      const mine = attempts.filter((row) => row.quizId === quiz.id);
      const graded = mine.filter((row) => row.status === 'GRADED');
      const last = latestGraded.get(quiz.id) ?? null;
      const best = graded.reduce<number | null>(
        (top, row) =>
          row.score !== null && (top === null || row.score > top) ? row.score : top,
        null,
      );
      return {
        ...quiz,
        questionCount: _count.questions,
        attemptsUsed: mine.length,
        bestScore: best,
        passed: graded.some((row) => row.passed),
        canAttempt: quiz.maxAttempts === 0 || mine.length < quiz.maxAttempts,
        lastAttempt: last
          ? {
              id: last.id,
              attemptNo: last.attemptNo,
              score: last.score,
              passed: last.passed,
              submittedAt: last.submittedAt,
              ...attemptBreakdown(
                answers.filter((row) => row.attemptId === last.id),
                _count.questions,
              ),
            }
          : null,
      };
    });
  }

  /**
   * مراجعة محاولة مسلَّمة سؤالاً سؤالاً. الطالب يراجع محاولاته وحده، والمرشد
   * المالك والأدمن يراجعان أيّ محاولة على اختبارات معسكرهم — بالحلّ دائماً.
   */
  async reviewAttempt(attemptId: string, user: AuthUser) {
    const attempt = await this.prisma.quizAttempt.findUnique({
      where: { id: attemptId },
      include: {
        quiz: true,
        student: { select: { id: true, fullName: true } },
      },
    });
    // محاولة غيرك «غير موجودة» لا «ممنوعة»: لا نؤكّد وجود معرّف لا يخصّك.
    if (
      !attempt ||
      attempt.quiz.deletedAt ||
      (user.role === ROLES.STUDENT && attempt.studentId !== user.id)
    ) {
      throw new NotFoundException('المحاولة غير موجودة');
    }
    const manager = user.role !== ROLES.STUDENT;
    if (manager) {
      await this.access.ensureCanManageCourse(user, attempt.quiz.courseId);
    } else {
      await this.access.ensureStudentCourseEnrollment(user.id, attempt.quiz.courseId);
    }
    if (attempt.status !== 'GRADED') {
      throw new BadRequestException('لم تُسلَّم هذه المحاولة بعد');
    }

    const [questions, answers] = await Promise.all([
      this.prisma.quizQuestion.findMany({
        where: { quizId: attempt.quizId },
        include: { options: true },
      }),
      this.prisma.quizAnswer.findMany({
        where: { attemptId },
        select: {
          questionId: true,
          selectedOptionId: true,
          isCorrect: true,
          pointsAwarded: true,
        },
      }),
    ]);

    return {
      attempt: {
        id: attempt.id,
        attemptNo: attempt.attemptNo,
        score: attempt.score,
        passed: attempt.passed,
        startedAt: attempt.startedAt,
        submittedAt: attempt.submittedAt,
      },
      quiz: {
        id: attempt.quiz.id,
        courseId: attempt.quiz.courseId,
        title: attempt.quiz.title,
        passingScore: attempt.quiz.passingScore,
        maxAttempts: attempt.quiz.maxAttempts,
      },
      student: manager ? attempt.student : null,
      breakdown: attemptBreakdown(answers, questions.length),
      questions: reviewAttemptQuestions(questions, answers),
    };
  }

  /**
   * نتائج اختبار للمرشد: كل طالب بمحاولاته وكم أصاب وكم أخطأ في كلٍّ منها،
   * ومن لم يبدأ من المشتركين، وتحليل الأسئلة.
   *
   * تحليل الأسئلة يقرأ **المحاولة الأولى** لكل طالب: المحاولات اللاحقة تقيس
   * ما تعلّمه من محاولته السابقة، فخلطها يُظهر السؤال الصعب سهلاً.
   */
  async resultsForManager(quizId: string, user: AuthUser) {
    const quiz = await this.ensureQuiz(quizId);
    await this.access.ensureCanManageCourse(user, quiz.courseId);

    const [course, questions, attempts, enrollments] = await Promise.all([
      this.prisma.course.findUnique({
        where: { id: quiz.courseId },
        select: { id: true, title: true },
      }),
      this.prisma.quizQuestion.findMany({
        where: { quizId },
        include: { options: true },
      }),
      this.prisma.quizAttempt.findMany({
        where: { quizId },
        orderBy: [{ attemptNo: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          studentId: true,
          attemptNo: true,
          score: true,
          passed: true,
          status: true,
          startedAt: true,
          submittedAt: true,
          student: { select: { id: true, fullName: true } },
        },
      }),
      this.prisma.enrollment.findMany({
        where: { courseId: quiz.courseId, ...activeEnrollmentWhere() },
        select: { student: { select: { id: true, fullName: true } } },
      }),
    ]);
    const answers = await this.prisma.quizAnswer.findMany({
      where: { attempt: { quizId } },
      select: {
        attemptId: true,
        questionId: true,
        selectedOptionId: true,
        isCorrect: true,
        pointsAwarded: true,
      },
    });
    const answersByAttempt = new Map<string, typeof answers>();
    for (const answer of answers) {
      const rows = answersByAttempt.get(answer.attemptId) ?? [];
      rows.push(answer);
      answersByAttempt.set(answer.attemptId, rows);
    }

    const byStudent = new Map<
      string,
      { student: (typeof attempts)[number]['student']; rows: typeof attempts }
    >();
    for (const attempt of attempts) {
      const group = byStudent.get(attempt.studentId) ?? {
        student: attempt.student,
        rows: [],
      };
      group.rows.push(attempt);
      byStudent.set(attempt.studentId, group);
    }

    const firstAttemptAnswers: typeof answers = [];
    const students = [...byStudent.values()].map(({ student, rows }) => {
      const detailed = rows.map((row) => ({
        id: row.id,
        attemptNo: row.attemptNo,
        status: row.status,
        score: row.score,
        passed: row.passed,
        startedAt: row.startedAt,
        submittedAt: row.submittedAt,
        ...attemptBreakdown(answersByAttempt.get(row.id) ?? [], questions.length),
      }));
      const graded = detailed.filter((row) => row.status === 'GRADED');
      if (graded[0]) firstAttemptAnswers.push(...(answersByAttempt.get(graded[0].id) ?? []));
      // الأفضل بالدرجة، والأحدث عند التعادل — هو ما يبني عليه المرشد قراره.
      const best = graded.reduce<(typeof graded)[number] | null>(
        (top, row) => (!top || (row.score ?? 0) >= (top.score ?? 0) ? row : top),
        null,
      );
      return {
        student,
        attemptsUsed: rows.length,
        passed: graded.some((row) => row.passed),
        best,
        latest: graded.at(-1) ?? null,
        attempts: detailed,
      };
    });
    students.sort(
      (a, b) =>
        (b.best?.score ?? -1) - (a.best?.score ?? -1) ||
        a.student.fullName.localeCompare(b.student.fullName, 'ar'),
    );

    const attempted = new Set(byStudent.keys());
    const notStarted = [
      ...new Map(
        enrollments
          .map((row) => row.student)
          .filter((student) => !attempted.has(student.id))
          .map((student) => [student.id, student]),
      ).values(),
    ].sort((a, b) => a.fullName.localeCompare(b.fullName, 'ar'));
    const bests = students
      .map((row) => row.best?.score)
      .filter((score): score is number => typeof score === 'number');

    return {
      quiz: {
        id: quiz.id,
        title: quiz.title,
        passingScore: quiz.passingScore,
        maxAttempts: quiz.maxAttempts,
        timeLimitMin: quiz.timeLimitMin,
        questionCount: questions.length,
      },
      course,
      summary: {
        enrolled: attempted.size + notStarted.length,
        attempted: students.filter((row) => row.best).length,
        passed: students.filter((row) => row.passed).length,
        notStarted: notStarted.length,
        averageBestScore: bests.length
          ? Math.round(bests.reduce((sum, score) => sum + score, 0) / bests.length)
          : null,
      },
      students,
      notStarted,
      questions: questionStats(questions, firstAttemptAnswers),
    };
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
