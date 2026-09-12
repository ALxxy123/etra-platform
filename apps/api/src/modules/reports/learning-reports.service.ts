import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { LearningReportQuery } from '@etra/validators';
import { PrismaService } from '../../database/prisma/prisma.service';

/**
 * تقارير رحلة التعلّم — ما بعد الشراء.
 *
 * `ReportsService` يقيس المال (إيراد، استرداد، اشتراكات، كوبونات). هذه الخدمة
 * تقيس ما يفعله الطالب بعد أن يدفع: هل بدأ؟ هل أكمل؟ هل حضر؟ وكم ينتظر
 * تسليمه مراجعةً من مرشده.
 *
 * **كل رقم هنا مقروء من جداول قائمة، لا من أحداث قياس خارجية.** الأعمدة التي
 * يقوم عليها التقرير كانت موجودة قبله: `lesson_progress.createdAt` (يُنشأ الصف
 * عند أول تقدّم فعلي لا عند التسجيل — راجع `EnrollmentsService.trackProgress`)،
 * و`enrollments.completedAt`، و`session_participants.attended`، و`submittedAt`
 * و`reviewedAt` في `assignment_submissions`. الناقص كان قارئاً لها.
 */

/** نافذة التفعيل: طالبٌ دفع ولم يفتح درساً خلال يومين غالباً لن يفتحه. */
const ACTIVATION_WINDOW_HOURS = 48;

/** النافذة الافتراضية عند غياب التواريخ — مطابقة لتقارير المال. */
const DEFAULT_RANGE_DAYS = 30;

const SECONDS_PER_HOUR = 3600;

type ActivationRow = { paid: number; started: number; activated: number };
type CohortRow = { enrolled: number; started: number; completed: number };
type ReviewRow = { reviewed: number; medianSeconds: number | null; p90Seconds: number | null };
type ActiveLearnersRow = { learners: number };
type CourseRow = {
  courseId: string;
  title: string;
  slug: string | null;
  enrolled: number;
  started: number;
  completed: number;
};

@Injectable()
export class LearningReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /** لوحة واحدة لرحلة التعلّم كاملة مع تفصيل لكل معسكر. */
  async learning(query: LearningReportQuery) {
    const { from, to } = resolveRange(query);

    const [
      activation,
      cohort,
      activeLearners,
      lessonsCompleted,
      certificatesIssued,
      sessionsHeld,
      seatsEligible,
      seatsAttended,
      review,
      pendingReviews,
      oldestPending,
      courses,
    ] = await Promise.all([
      this.activation(from, to),
      this.cohort(from, to),
      this.activeLearners(from, to),
      this.prisma.lessonProgress.count({
        where: { completedAt: { gte: from, lt: to } },
      }),
      this.prisma.certificate.count({
        where: { issuedAt: { gte: from, lt: to } },
      }),
      this.prisma.liveSession.count({ where: heldSessions(from, to) }),
      this.prisma.sessionParticipant.count({
        where: { session: heldSessions(from, to) },
      }),
      this.prisma.sessionParticipant.count({
        where: { attended: true, session: heldSessions(from, to) },
      }),
      this.reviewLatency(from, to),
      this.prisma.assignmentSubmission.count({ where: AWAITING_REVIEW }),
      this.prisma.assignmentSubmission.findFirst({
        where: AWAITING_REVIEW,
        orderBy: { submittedAt: 'asc' },
        select: { submittedAt: true },
      }),
      this.courses(from, to, query.limit),
    ]);

    return {
      range: { from, to },
      activation: {
        windowHours: ACTIVATION_WINDOW_HOURS,
        paidLearners: activation.paid,
        startedAnyTime: activation.started,
        activatedInWindow: activation.activated,
        activationRatePct: ratePct(activation.activated, activation.paid),
      },
      completion: {
        enrolled: cohort.enrolled,
        started: cohort.started,
        completed: cohort.completed,
        /** من بدأ فعلاً — لا من سُجّل: تسجيلٌ لم يُفتح ليس تسرّباً تعليمياً. */
        completionRatePct: ratePct(cohort.completed, cohort.started),
        certificatesIssued,
      },
      engagement: {
        activeLearners,
        lessonsCompleted,
      },
      attendance: {
        sessionsHeld,
        seatsEligible,
        seatsAttended,
        attendanceRatePct: ratePct(seatsAttended, seatsEligible),
      },
      review: {
        reviewed: review.reviewed,
        medianHours: toHours(review.medianSeconds),
        p90Hours: toHours(review.p90Seconds),
        pending: pendingReviews,
        oldestPendingHours: oldestPending?.submittedAt
          ? round2((to.getTime() - oldestPending.submittedAt.getTime()) / 3_600_000)
          : null,
      },
      courses,
    };
  }

  /**
   * التفعيل: من دفع مقابل معسكر، وفتح أول درس خلال النافذة.
   *
   * الربط على (المستخدم، المعسكر) لا على مفتاح أجنبي — لأن `payments` لا تحمل
   * `enrollmentId`. و`LEFT JOIN LATERAL` يُبقي الدافعين الذين لم يبدؤوا داخل
   * المقام؛ لو كان `JOIN` عادياً لسقطوا من الحساب وارتفعت النسبة كذباً.
   */
  private async activation(from: Date, to: Date): Promise<ActivationRow> {
    const rows = await this.prisma.$queryRaw<ActivationRow[]>`
      SELECT
        count(*)::int AS "paid",
        count(*) FILTER (WHERE fp.first_at IS NOT NULL)::int AS "started",
        count(*) FILTER (
          WHERE fp.first_at IS NOT NULL
            AND fp.first_at <= p."paidAt" + ${`${ACTIVATION_WINDOW_HOURS} hours`}::interval
        )::int AS "activated"
      FROM payments p
      JOIN enrollments e
        ON e."studentId" = p."userId"
       AND e."courseId" = p."courseId"
       AND e."deletedAt" IS NULL
      LEFT JOIN LATERAL (
        SELECT min(lp."createdAt") AS first_at
        FROM lesson_progress lp
        WHERE lp."enrollmentId" = e.id
      ) fp ON true
      WHERE p.status = 'PAID'
        AND p."courseId" IS NOT NULL
        AND p."paidAt" >= ${from}
        AND p."paidAt" < ${to}
    `;
    return rows[0] ?? { paid: 0, started: 0, activated: 0 };
  }

  /** دفعة التسجيلات التي بدأت في المدى، وأين وصلت (ولو أكملت بعده). */
  private async cohort(from: Date, to: Date): Promise<CohortRow> {
    const rows = await this.prisma.$queryRaw<CohortRow[]>`
      SELECT
        count(*)::int AS "enrolled",
        count(*) FILTER (WHERE fp.first_at IS NOT NULL)::int AS "started",
        count(*) FILTER (WHERE e."completedAt" IS NOT NULL)::int AS "completed"
      FROM enrollments e
      LEFT JOIN LATERAL (
        SELECT min(lp."createdAt") AS first_at
        FROM lesson_progress lp
        WHERE lp."enrollmentId" = e.id
      ) fp ON true
      WHERE e."deletedAt" IS NULL
        AND e."enrolledAt" >= ${from}
        AND e."enrolledAt" < ${to}
    `;
    return rows[0] ?? { enrolled: 0, started: 0, completed: 0 };
  }

  /**
   * طلاب لهم نشاط تعلّم في المدى. `updatedAt` لا `createdAt`: من يعاود درساً
   * بدأه الشهر الماضي نشطٌ اليوم، وعدّه بتاريخ الإنشاء يخفيه.
   */
  private async activeLearners(from: Date, to: Date): Promise<number> {
    const rows = await this.prisma.$queryRaw<ActiveLearnersRow[]>`
      SELECT count(DISTINCT lp."studentId")::int AS "learners"
      FROM lesson_progress lp
      WHERE lp."updatedAt" >= ${from} AND lp."updatedAt" < ${to}
    `;
    return rows[0]?.learners ?? 0;
  }

  /**
   * زمن انتظار المراجعة. الوسيط والمئين التسعون لا المتوسط: تسليمٌ واحد نُسي
   * شهراً يرفع المتوسط وحده فيبدو الفريق أبطأ مما هو، والوسيط يصف الحالة
   * الغالبة بينما يكشف p90 الذيل الذي يشتكي منه الطلاب.
   */
  private async reviewLatency(from: Date, to: Date): Promise<ReviewRow> {
    const rows = await this.prisma.$queryRaw<ReviewRow[]>`
      SELECT
        count(*)::int AS "reviewed",
        percentile_cont(0.5) WITHIN GROUP (
          ORDER BY extract(epoch FROM (s."reviewedAt" - s."submittedAt"))
        ) AS "medianSeconds",
        percentile_cont(0.9) WITHIN GROUP (
          ORDER BY extract(epoch FROM (s."reviewedAt" - s."submittedAt"))
        ) AS "p90Seconds"
      FROM assignment_submissions s
      WHERE s."submittedAt" IS NOT NULL
        AND s."reviewedAt" IS NOT NULL
        AND s."reviewedAt" >= ${from}
        AND s."reviewedAt" < ${to}
    `;
    return rows[0] ?? { reviewed: 0, medianSeconds: null, p90Seconds: null };
  }

  /** تفصيل لكل معسكر، مرتّباً بعدد المسجّلين — أين يقع التسرّب فعلاً. */
  private async courses(from: Date, to: Date, limit: number): Promise<
    Array<CourseRow & { completionRatePct: number }>
  > {
    const rows = await this.prisma.$queryRaw<CourseRow[]>`
      SELECT
        c.id AS "courseId",
        c.title AS "title",
        c.slug AS "slug",
        count(e.id)::int AS "enrolled",
        count(e.id) FILTER (WHERE fp.first_at IS NOT NULL)::int AS "started",
        count(e.id) FILTER (WHERE e."completedAt" IS NOT NULL)::int AS "completed"
      FROM enrollments e
      JOIN courses c ON c.id = e."courseId"
      LEFT JOIN LATERAL (
        SELECT min(lp."createdAt") AS first_at
        FROM lesson_progress lp
        WHERE lp."enrollmentId" = e.id
      ) fp ON true
      WHERE e."deletedAt" IS NULL
        AND e."enrolledAt" >= ${from}
        AND e."enrolledAt" < ${to}
      GROUP BY c.id, c.title, c.slug
      ORDER BY count(e.id) DESC, c.title ASC
      LIMIT ${limit}
    `;
    return rows.map((row) => ({
      ...row,
      completionRatePct: ratePct(row.completed, row.started),
    }));
  }
}

/** جلسة «انعقدت»: ليست ملغاة ولا محذوفة وبدايتها داخل المدى. */
function heldSessions(from: Date, to: Date) {
  return {
    deletedAt: null,
    status: { not: 'CANCELLED' as const },
    startAt: { gte: from, lt: to },
  };
}

/**
 * تسليمٌ ينتظر مرشداً: سُلّم ولم يُراجَع بعد. لا مدى زمني هنا عمداً — المتأخّر
 * منذ شهرين هو أهم ما في الرقم، وقصره على المدى المعروض كان يُخفيه.
 */
const AWAITING_REVIEW: Prisma.AssignmentSubmissionWhereInput = {
  submittedAt: { not: null },
  reviewedAt: null,
  status: { in: ['PENDING', 'SUBMITTED'] },
};

function resolveRange(query: LearningReportQuery): { from: Date; to: Date } {
  const to = query.to ?? new Date();
  const from =
    query.from ?? new Date(to.getTime() - DEFAULT_RANGE_DAYS * 86_400_000);
  return { from, to };
}

/** مقامٌ صفر لا نسبة له — صفر أصدق من قسمة على لا شيء. */
function ratePct(part: number, whole: number): number {
  return whole > 0 ? round2((part / whole) * 100) : 0;
}

function toHours(seconds: number | null): number | null {
  return seconds === null ? null : round2(seconds / SECONDS_PER_HOUR);
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
