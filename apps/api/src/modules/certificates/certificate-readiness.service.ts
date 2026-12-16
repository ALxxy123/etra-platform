import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';
import { isActiveEnrollment } from '../enrollments/enrollment-active';
import { CertificatesService } from './certificates.service';
import {
  evaluateReadiness,
  type Readiness,
  type SessionInput,
  type WorkInput,
} from './certificate-readiness';

/**
 * يحمّل ما تحتاجه `evaluateReadiness` لكل طلاب معسكر دفعةً واحدة.
 *
 * عدد الاستعلامات ثابت مهما كثر الطلاب: جدول معسكر بمئة طالب لا يصير
 * خمسمئة نداء. وتقرير الطالب الواحد يمرّ من المحمّل نفسه مقصوراً عليه، فلا
 * يرى الأدمن في الجدول حكماً وفي التفاصيل حكماً آخر.
 */
@Injectable()
export class CertificateReadinessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly certificates: CertificatesService,
  ) {}

  /** ملخّص سطر لكل مسجّل — يقرؤه جدول المسجّلين. */
  async forCourse(courseId: string, now: Date = new Date()) {
    const rows = await this.load(courseId, undefined, now);
    return rows.map(({ enrollmentId, readiness }) => ({
      enrollmentId,
      status: readiness.status,
      headline: readiness.headline,
      manualIssuable: readiness.manualIssuable,
      waitingOn: readiness.waitingOn,
      blockers: readiness.nextSteps.length,
      counts: readiness.counts,
    }));
  }

  /** تقرير طالب واحد بكل تفاصيله، مع حكم الحرّاس الحقيقية للمقارنة. */
  async forEnrollment(enrollmentId: string, now: Date = new Date()) {
    const head = await this.prisma.enrollment.findFirst({
      where: { id: enrollmentId, deletedAt: null },
      select: { courseId: true, studentId: true },
    });
    if (!head) throw new NotFoundException('التسجيل غير موجود');
    const [row] = await this.load(head.courseId, [enrollmentId], now);
    if (!row) throw new NotFoundException('التسجيل غير موجود');

    const [official, student, payments, quizzes, lessons] = await Promise.all([
      this.certificates.officialBlockers(enrollmentId),
      this.prisma.user.findUnique({
        where: { id: head.studentId },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          lastLoginAt: true,
        },
      }),
      this.prisma.payment.findMany({
        where: { userId: head.studentId, courseId: head.courseId },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: {
          id: true,
          status: true,
          amount: true,
          provider: true,
          paidAt: true,
          refundedAt: true,
          createdAt: true,
        },
      }),
      this.prisma.quiz.findMany({
        where: { courseId: head.courseId, deletedAt: null },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          title: true,
          passingScore: true,
          attempts: {
            where: { studentId: head.studentId, status: { not: 'IN_PROGRESS' } },
            select: { score: true, passed: true },
          },
        },
      }),
      this.prisma.lesson.findMany({
        where: {
          deletedAt: null,
          module: { courseId: head.courseId, deletedAt: null },
        },
        orderBy: [{ module: { order: 'asc' } }, { order: 'asc' }],
        select: {
          id: true,
          title: true,
          module: { select: { title: true } },
          progress: {
            where: { enrollmentId },
            select: { status: true },
          },
        },
      }),
    ]);

    const manualAgrees =
      (official.manual === null) === row.readiness.manualIssuable ||
      row.readiness.status === 'ISSUED' ||
      row.readiness.status === 'REVOKED';
    return {
      ...row,
      student,
      payments: payments.map((p) => ({ ...p, amount: Number(p.amount) })),
      quizzes: quizzes.map((quiz) => ({
        id: quiz.id,
        title: quiz.title,
        passingScore: quiz.passingScore,
        attempts: quiz.attempts.length,
        bestScore: quiz.attempts.reduce<number | null>(
          (best, a) =>
            a.score === null ? best : best === null ? a.score : Math.max(best, a.score),
          null,
        ),
        passed: quiz.attempts.some((a) => a.passed),
      })),
      lessons: lessons.map((lesson) => ({
        id: lesson.id,
        title: lesson.title,
        moduleTitle: lesson.module.title,
        status: lesson.progress[0]?.status ?? 'NOT_STARTED',
      })),
      official: { ...official, consistent: manualAgrees },
    };
  }

  /**
   * أثر تغيير تسليمٍ واحد على جاهزية شهادة الطالب: الحكم الآن، والحكم لو
   * طُبّق التغيير — من المقيّم نفسه (`evaluateReadiness`) لا من قواعد مكرّرة.
   *
   * يقرؤه مركز تسليمات المرشد قبل الحفظ (نافذة التأكيد) وبعده (السجلّ).
   * `null` حين لا تسجيل للطالب في الدورة (لا شهادة تتأثّر أصلاً).
   */
  async submissionImpact(
    params: {
      courseId: string;
      studentId: string;
      assignmentId: string;
      after: SubmissionOverride | null;
    },
    now: Date = new Date(),
  ): Promise<SubmissionImpact | null> {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: {
        courseId: params.courseId,
        studentId: params.studentId,
        deletedAt: null,
      },
      orderBy: { enrolledAt: 'desc' },
      select: { id: true },
    });
    if (!enrollment) return null;
    const [before] = await this.load(params.courseId, [enrollment.id], now, undefined, true);
    if (!before) return null;
    const after = params.after
      ? (
          await this.load(params.courseId, [enrollment.id], now, {
            assignmentId: params.assignmentId,
            studentId: params.studentId,
            submission: params.after,
          }, true)
        )[0] ?? before
      : before;
    return {
      enrollmentId: enrollment.id,
      certificate: before.certificate,
      before: impactSummary(before),
      after: impactSummary(after),
    };
  }

  private async load(
    courseId: string,
    enrollmentIds: string[] | undefined,
    now: Date,
    override?: {
      assignmentId: string;
      studentId: string;
      submission: SubmissionOverride;
    },
    /** حكم الأهلية وحدها: يُتجاهل وجود الشهادة لتظهر أسسها بعد التغيير. */
    ignoreCertificate = false,
  ): Promise<LoadedReadiness[]> {
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null },
      select: {
        id: true,
        title: true,
        kind: true,
        deliveryMode: true,
        endsAt: true,
        hasCertificate: true,
        isFree: true,
        price: true,
      },
    });
    if (!course) throw new NotFoundException('المعسكر غير موجود');

    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        courseId,
        deletedAt: null,
        ...(enrollmentIds ? { id: { in: enrollmentIds } } : {}),
      },
      orderBy: { enrolledAt: 'asc' },
      select: {
        id: true,
        studentId: true,
        status: true,
        enrolledAt: true,
        completedAt: true,
        expiresAt: true,
        progressPercent: true,
        activeGrantId: true,
        certificateManualPending: true,
        certificateNameConfirmedAt: true,
        certificateConfirmedName: true,
        certificate: {
          select: {
            id: true,
            status: true,
            certificateNumber: true,
            issuedAt: true,
          },
        },
        bootcampFeedback: { select: { createdAt: true } },
      },
    });
    if (!enrollments.length) return [];
    const studentIds = enrollments.map((e) => e.studentId);
    const grantIds = enrollments
      .map((e) => e.activeGrantId)
      .filter((id): id is string => !!id);

    const [paid, grants, sessions, lessonTotal, completed, assignments] =
      await Promise.all([
        this.prisma.payment.findMany({
          where: { courseId, userId: { in: studentIds }, status: 'PAID' },
          select: { userId: true },
        }),
        grantIds.length
          ? this.prisma.accessGrant.findMany({
              where: { id: { in: grantIds }, courseId, revokedAt: null },
              select: { id: true, studentId: true },
            })
          : Promise.resolve([]),
        this.prisma.liveSession.findMany({
          where: { courseId, deletedAt: null },
          select: {
            id: true,
            title: true,
            startAt: true,
            endAt: true,
            status: true,
            participants: {
              where: { studentId: { in: studentIds } },
              select: { studentId: true, attended: true },
            },
          },
        }),
        this.prisma.lesson.count({
          where: { deletedAt: null, module: { courseId, deletedAt: null } },
        }),
        this.prisma.lessonProgress.groupBy({
          by: ['enrollmentId'],
          where: {
            enrollmentId: { in: enrollments.map((e) => e.id) },
            status: 'COMPLETED',
            lesson: { deletedAt: null, module: { courseId, deletedAt: null } },
          },
          _count: { _all: true },
        }),
        this.prisma.assignment.findMany({
          where: { courseId, deletedAt: null },
          orderBy: [{ kind: 'asc' }, { createdAt: 'asc' }],
          select: {
            id: true,
            title: true,
            kind: true,
            isRequired: true,
            maxScore: true,
            dueAt: true,
            submissions: {
              where: { studentId: { in: studentIds } },
              select: {
                studentId: true,
                status: true,
                score: true,
                certificatePassed: true,
                reviewedById: true,
                submittedAt: true,
                reviewedAt: true,
                feedback: true,
              },
            },
          },
        }),
      ]);

    const paidIds = new Set(paid.map((p) => p.userId));
    const grantByStudent = new Set(
      grants.map((g) => `${g.id}:${g.studentId}`),
    );
    const completedBy = new Map(
      completed.map((row) => [row.enrollmentId, row._count._all]),
    );

    return enrollments.map((enrollment) => {
      const sessionInputs: SessionInput[] = sessions.map((session) => ({
        id: session.id,
        title: session.title,
        startAt: session.startAt,
        endAt: session.endAt,
        status: session.status,
        attended: session.participants.some(
          (p) => p.studentId === enrollment.studentId && p.attended,
        ),
      }));
      const work: WorkInput[] = assignments.map(({ submissions, ...rest }) => {
        const found = submissions.find((s) => s.studentId === enrollment.studentId);
        // المحاكاة تبدّل تسليم هذه المهمة لهذا الطالب وحده، وتبقي الباقي كما هو.
        const own =
          override &&
          override.assignmentId === rest.id &&
          override.studentId === enrollment.studentId
            ? {
                studentId: enrollment.studentId,
                status: 'SUBMITTED' as const,
                score: null,
                certificatePassed: null,
                reviewedById: null,
                submittedAt: null,
                reviewedAt: null,
                feedback: null,
                ...found,
                ...override.submission,
              }
            : found;
        return {
          ...rest,
          submission: own
            ? {
                status: own.status,
                score: own.score,
                certificatePassed: own.certificatePassed,
                reviewedById: own.reviewedById,
                submittedAt: own.submittedAt,
                reviewedAt: own.reviewedAt,
                feedback: own.feedback,
              }
            : null,
        };
      });
      const readiness = evaluateReadiness({
        now,
        course: {
          kind: course.kind,
          deliveryMode: course.deliveryMode,
          endsAt: course.endsAt,
          hasCertificate: course.hasCertificate,
          isFree: course.isFree,
          price: Number(course.price),
        },
        enrollment,
        paid: paidIds.has(enrollment.studentId),
        grantActive:
          !!enrollment.activeGrantId &&
          grantByStudent.has(`${enrollment.activeGrantId}:${enrollment.studentId}`),
        certificate: ignoreCertificate ? null : enrollment.certificate,
        sessions: sessionInputs,
        lessons: {
          total: lessonTotal,
          completed: completedBy.get(enrollment.id) ?? 0,
        },
        work,
        feedbackSubmitted: enrollment.bootcampFeedback !== null,
      });
      return {
        enrollmentId: enrollment.id,
        course: {
          id: course.id,
          title: course.title,
          deliveryMode: course.deliveryMode,
          endsAt: course.endsAt,
        },
        enrollment: {
          status: enrollment.status,
          hasAccess: isActiveEnrollment(enrollment, now),
          enrolledAt: enrollment.enrolledAt,
          completedAt: enrollment.completedAt,
          expiresAt: enrollment.expiresAt,
          progressPercent: enrollment.progressPercent,
          confirmedName: enrollment.certificateConfirmedName,
          manualPending: enrollment.certificateManualPending,
          feedbackAt: enrollment.bootcampFeedback?.createdAt ?? null,
        },
        certificate: enrollment.certificate,
        readiness,
      };
    });
  }
}

/** ما يُبدَّل في تسليمٍ عند المحاكاة — الحقول التي يقرؤها المقيّم. */
export type SubmissionOverride = Partial<NonNullable<WorkInput['submission']>>;

export interface SubmissionImpactSummary {
  status: Readiness['status'];
  headline: string;
  projectsPassed: number;
  projectsTotal: number;
  requiredDone: number;
  requiredTotal: number;
}

export interface SubmissionImpact {
  enrollmentId: string;
  certificate: LoadedReadiness['certificate'];
  before: SubmissionImpactSummary;
  after: SubmissionImpactSummary;
}

function impactSummary(row: LoadedReadiness): SubmissionImpactSummary {
  return {
    status: row.readiness.status,
    headline: row.readiness.headline,
    projectsPassed: row.readiness.counts.projectsPassed,
    projectsTotal: row.readiness.counts.projectsTotal,
    requiredDone: row.readiness.counts.requiredDone,
    requiredTotal: row.readiness.counts.requiredTotal,
  };
}

interface LoadedReadiness {
  enrollmentId: string;
  course: {
    id: string;
    title: string;
    deliveryMode: string;
    endsAt: Date | null;
  };
  enrollment: {
    status: string;
    hasAccess: boolean;
    enrolledAt: Date;
    completedAt: Date | null;
    expiresAt: Date | null;
    progressPercent: number;
    confirmedName: string | null;
    manualPending: boolean;
    feedbackAt: Date | null;
  };
  certificate: {
    id: string;
    status: string;
    certificateNumber: string;
    issuedAt: Date;
  } | null;
  readiness: Readiness;
}
