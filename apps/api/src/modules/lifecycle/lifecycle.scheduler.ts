import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ROLES } from '@etra/constants';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  loadMentorReviewScope,
  pendingForMentorWhere,
} from '../assignments/mentor-review-scope';
import { lastLearningActivity } from './lifecycle.activity';
import {
  DAY,
  HOUR,
  assignmentStage,
  expiryStage,
  inactivityStage,
  isDailyAlertTime,
  isWeeklyDigestTime,
  riyadhDayKey,
  riyadhWeekKey,
  sessionReminderDue,
} from './lifecycle.rules';
import { LifecycleService, compact, type LifecycleIntent } from './lifecycle.service';

const PAGE = 200;
/** مدة الاحتفاظ بسجل الرسالة — مذكورة في سياسة الخصوصية؛ تغييرها يغيّرها هناك. */
export const MESSAGE_RETENTION_DAYS = 180;
/** سقف زمني لدورة واحدة؛ ما لم يُفحص يُلتقط في الدورة التالية. */
const BUDGET_MS = 10 * 60_000;

type ScannedEnrollment = {
  id: string;
  studentId: string;
  courseId: string;
  mentorId: string | null;
  status: string;
  enrolledAt: Date;
  welcomePending?: boolean;
  accessStartsAt: Date | null;
  expiresAt: Date | null;
  progressPercent: number;
  course: { title: string; deliveryMode: string; startsAt: Date | null };
};

type CourseContext = {
  lessonCount: number;
  hadSessions: boolean;
  assignments: Array<{ id: string; title: string; dueAt: Date; isRequired: boolean }>;
  upcoming: Array<{ id: string; title: string; startAt: Date; participants: Set<string> }>;
  replays: Array<{ id: string; title: string; missed: Set<string> }>;
};

type DigestState = {
  students: Map<string, Array<{ title: string; progressPercent: number; expiresAt?: string }>>;
  mentors: Map<
    string,
    { students: Set<string>; inactive: Set<string> }
  >;
};

/**
 * اكتشاف الرسائل المستحقة من الحالة المخزّنة — لا من أحداث في الذاكرة.
 *
 * كل ما يلزم لقرار «هل يستحق هذا الطالب رسالة الآن؟» محفوظ في القاعدة:
 * التسجيل ونافذته، والتقدّم، والتسليمات، والحضور، والمواعيد. فالاكتشاف
 * يُعاد بأمان بعد أي عطل، ومفتاح منع التكرار يجعل التكرار بلا أثر.
 *
 * يعمل كل ربع ساعة؛ الرسائل هنا بدقة الساعات والأيام، ولا يلزمها أكثر.
 */
@Injectable()
export class LifecycleScheduler {
  private readonly logger = new Logger(LifecycleScheduler.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly lifecycle: LifecycleService,
  ) {}

  @Cron('41 */15 * * * *', { name: 'lifecycle-discovery' })
  async discover(now = new Date()): Promise<number> {
    if (this.lifecycle.mode === 'off' || this.running) return 0;
    this.running = true;
    try {
      const launchedAt = await this.lifecycle.launchedAt();
      // الأحداث (مراجعة، ردّ دعم، استرداد) لا تُكتشف قبل الإطلاق ولا بعد ٣ أيام.
      const since = new Date(Math.max(launchedAt.getTime(), now.getTime() - 3 * DAY));
      const digest: DigestState | null = isWeeklyDigestTime(now)
        ? { students: new Map(), mentors: new Map() }
        : null;
      let created = await this.scanEnrollments(now, since, digest);
      created += await this.scanEvents(since);
      if (digest) created += await this.enqueueDigests(now, digest);
      if (isDailyAlertTime(now)) created += await this.enqueueAdminAlert(now);
      if (created) this.logger.log(`جُدولت ${created} رسالة جديدة`);
      return created;
    } catch (error) {
      this.logger.error(`تعذّر اكتشاف رسائل الرحلة: ${String(error)}`);
      return 0;
    } finally {
      this.running = false;
    }
  }

  /**
   * الاحتفاظ: سجل الرسالة يلزم لمنع التكرار وتشخيص الفشل، لا أكثر. بعد
   * ١٨٠ يوماً يُحذف (كما تنصّ سياسة الخصوصية). مفاتيح منع التكرار كلها
   * مربوطة بمواعيد أقرب بكثير، فحذفها لا يعيد إرسال شيء. تدقيق قرارات
   * الإدارة (`lifecycle_audits`) يبقى.
   */
  @Cron('0 30 3 * * *', { name: 'lifecycle-retention' })
  async purgeOldMessages(now = new Date()): Promise<number> {
    try {
      const { count } = await this.prisma.lifecycleMessage.deleteMany({
        where: {
          createdAt: { lt: new Date(now.getTime() - MESSAGE_RETENTION_DAYS * DAY) },
          status: { notIn: ['SCHEDULED', 'PROCESSING'] },
        },
      });
      if (count) this.logger.log(`حُذف ${count} سجل رسالة تجاوز مدة الاحتفاظ`);
      return count;
    } catch (error) {
      this.logger.error(`تعذّر حذف سجلات الرسائل القديمة: ${String(error)}`);
      return 0;
    }
  }

  // ───────────────────────── التسجيلات النشطة ─────────────────────────

  private async scanEnrollments(now: Date, since: Date, digest: DigestState | null) {
    const started = Date.now();
    const courses = new Map<string, CourseContext>();
    let cursor: string | undefined;
    let created = 0;

    for (;;) {
      const page: ScannedEnrollment[] = await this.prisma.enrollment.findMany({
        where: {
          deletedAt: null,
          status: { in: ['ACTIVE', 'COMPLETED'] },
          // المنتهي حديثاً يبقى في المسح لرسالة الانتهاء وحدها.
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date(now.getTime() - 3 * DAY) } }],
          course: { deletedAt: null, status: 'PUBLISHED' },
        },
        orderBy: { id: 'asc' },
        take: PAGE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        select: {
          id: true,
          studentId: true,
          courseId: true,
          mentorId: true,
          status: true,
          enrolledAt: true,
          welcomePending: true,
          accessStartsAt: true,
          expiresAt: true,
          progressPercent: true,
          course: { select: { title: true, deliveryMode: true, startsAt: true } },
        },
      });
      if (!page.length) break;

      await this.loadCourses(
        [...new Set(page.map((row) => row.courseId))].filter((id) => !courses.has(id)),
        now,
        since,
        courses,
      );
      const activity = await lastLearningActivity(this.prisma, page);
      const submitted = await this.submittedPairs(page, courses);

      const intents: LifecycleIntent[] = [];
      for (const enrollment of page) {
        intents.push(
          ...enrollmentIntents(
            enrollment,
            courses.get(enrollment.courseId)!,
            activity.get(enrollment.id) ?? null,
            submitted,
            now,
            digest,
          ),
        );
      }
      created += await this.lifecycle.enqueueMany(intents);
      // Clear only after the durable outbox write succeeds. A crash between
      // these writes is harmless: createMany uses the original unique key.
      const welcomed = intents
        .filter((intent) => intent.kind === 'welcome')
        .map((intent) => intent.enrollmentId!);
      if (welcomed.length) {
        await this.prisma.enrollment.updateMany({
          where: { id: { in: welcomed }, welcomePending: true },
          data: { welcomePending: false },
        });
      }

      if (page.length < PAGE) break;
      if (Date.now() - started > BUDGET_MS) {
        this.logger.warn('تجاوز مسح التسجيلات سقفه الزمني — يُستكمل في الدورة التالية');
        break;
      }
      cursor = page[page.length - 1]!.id;
    }
    return created;
  }

  /** سياق المعسكر مرة واحدة لكل دورة: الدروس، المهام القريبة، الجلسات. */
  private async loadCourses(
    ids: string[],
    now: Date,
    since: Date,
    into: Map<string, CourseContext>,
  ): Promise<void> {
    if (!ids.length) return;
    const [modules, assignments, upcoming, replays, pastSessions] = await Promise.all([
      this.prisma.module.findMany({
        where: { courseId: { in: ids }, deletedAt: null },
        select: { courseId: true, _count: { select: { lessons: { where: { deletedAt: null } } } } },
      }),
      this.prisma.assignment.findMany({
        where: {
          courseId: { in: ids },
          deletedAt: null,
          dueAt: { gt: new Date(now.getTime() - 3 * DAY), lte: new Date(now.getTime() + 2 * DAY) },
        },
        select: { id: true, courseId: true, title: true, dueAt: true, isRequired: true },
      }),
      this.prisma.liveSession.findMany({
        where: {
          courseId: { in: ids },
          deletedAt: null,
          status: 'SCHEDULED',
          startAt: { gt: new Date(now.getTime() + HOUR), lte: new Date(now.getTime() + DAY) },
        },
        select: {
          id: true,
          courseId: true,
          title: true,
          startAt: true,
          participants: { select: { studentId: true } },
        },
      }),
      this.prisma.liveSession.findMany({
        where: {
          courseId: { in: ids },
          deletedAt: null,
          status: 'COMPLETED',
          recordingUrl: { not: null },
          updatedAt: { gte: since },
        },
        select: {
          id: true,
          courseId: true,
          title: true,
          participants: { where: { attended: false }, select: { studentId: true } },
        },
      }),
      this.prisma.liveSession.groupBy({
        by: ['courseId'],
        where: { courseId: { in: ids }, deletedAt: null, status: 'COMPLETED' },
        _count: { _all: true },
      }),
    ]);

    for (const id of ids) {
      into.set(id, {
        lessonCount: modules
          .filter((row) => row.courseId === id)
          .reduce((sum, row) => sum + row._count.lessons, 0),
        hadSessions: pastSessions.some((row) => row.courseId === id && row._count._all > 0),
        assignments: assignments
          .filter((row) => row.courseId === id && row.dueAt)
          .map((row) => ({ id: row.id, title: row.title, dueAt: row.dueAt!, isRequired: row.isRequired })),
        upcoming: upcoming
          .filter((row) => row.courseId === id)
          .map((row) => ({
            id: row.id,
            title: row.title,
            startAt: row.startAt,
            participants: new Set(row.participants.map((p) => p.studentId)),
          })),
        replays: replays
          .filter((row) => row.courseId === id)
          .map((row) => ({
            id: row.id,
            title: row.title,
            missed: new Set(row.participants.map((p) => p.studentId)),
          })),
      });
    }
  }

  /** أزواج «مهمة:طالب» المسلَّمة — لا يُذكَّر أحد بمهمة سلّمها. */
  private async submittedPairs(page: ScannedEnrollment[], courses: Map<string, CourseContext>) {
    const assignmentIds = [
      ...new Set(page.flatMap((row) => courses.get(row.courseId)!.assignments.map((a) => a.id))),
    ];
    if (!assignmentIds.length) return new Set<string>();
    const rows = await this.prisma.assignmentSubmission.findMany({
      where: {
        assignmentId: { in: assignmentIds },
        studentId: { in: [...new Set(page.map((row) => row.studentId))] },
        submittedAt: { not: null },
      },
      select: { assignmentId: true, studentId: true },
    });
    return new Set(rows.map((row) => `${row.assignmentId}:${row.studentId}`));
  }

  // ───────────────────────────── الأحداث ─────────────────────────────

  private async scanEvents(since: Date): Promise<number> {
    const [returned, replies, refunds] = await Promise.all([
      this.prisma.assignmentSubmission.findMany({
        where: { status: 'RETURNED', reviewedAt: { gte: since } },
        select: {
          id: true,
          studentId: true,
          reviewedAt: true,
          assignment: {
            select: { id: true, title: true, courseId: true, course: { select: { title: true } } },
          },
        },
        take: 1000,
      }),
      this.prisma.supportMessage.findMany({
        where: { isStaff: true, createdAt: { gte: since } },
        select: {
          ticketId: true,
          authorId: true,
          createdAt: true,
          ticket: { select: { userId: true, subject: true, user: { select: { role: true } } } },
        },
        take: 1000,
      }),
      this.prisma.payment.findMany({
        // `accessRevokedAt` = اكتملت تسوية الاسترداد، كما يشترطه إشعار المنصة.
        where: { status: 'REFUNDED', refundedAt: { gte: since }, accessRevokedAt: { not: null } },
        select: { id: true, userId: true, amount: true, currency: true, description: true },
        take: 1000,
      }),
    ]);

    const intents: LifecycleIntent[] = [
      ...returned.map((row) => ({
        userId: row.studentId,
        kind: 'assignment_returned' as const,
        dedupeKey: `assignment_returned:${row.id}:${row.reviewedAt!.toISOString()}`,
        data: {
          submissionId: row.id,
          reviewedAt: row.reviewedAt!.toISOString(),
          assignmentId: row.assignment.id,
          assignmentTitle: row.assignment.title,
          courseId: row.assignment.courseId,
          courseTitle: row.assignment.course.title,
        },
      })),
      ...replies
        // ردّ الأدمن على تذكرته هو ليس «ردّاً من الدعم».
        .filter((row) => row.authorId !== row.ticket.userId)
        .map((row) => ({
          userId: row.ticket.userId,
          kind: 'support_update' as const,
          // ردود اليوم الواحد على التذكرة نفسها برسالة واحدة.
          dedupeKey: `support_update:${row.ticketId}:${riyadhDayKey(row.createdAt)}`,
          data: {
            ticketId: row.ticketId,
            ticketSubject: row.ticket.subject,
            supportPath: row.ticket.user.role === ROLES.STUDENT ? '/student/support' : '/',
          },
        })),
      ...refunds.map((row) => ({
        userId: row.userId,
        kind: 'payment_refunded' as const,
        dedupeKey: `payment_refunded:${row.id}`,
        data: compact({
          paymentId: row.id,
          amount: Number(row.amount),
          currency: row.currency,
          description: row.description ?? undefined,
        }),
      })),
    ];
    return this.lifecycle.enqueueMany(intents);
  }

  // ─────────────────────────── الملخصات والتنبيهات ───────────────────────────

  private async enqueueDigests(now: Date, digest: DigestState): Promise<number> {
    const week = riyadhWeekKey(now);
    const intents: LifecycleIntent[] = [...digest.students].map(([studentId, camps]) => ({
      userId: studentId,
      kind: 'weekly_digest' as const,
      dedupeKey: `weekly_digest:${studentId}:${week}`,
      data: { camps: camps.slice(0, 6) },
    }));

    for (const [mentorId, stats] of digest.mentors) {
      const pendingReviews = await this.prisma.assignmentSubmission.count({
        // النطاق نفسه الذي يبني مركز التسليمات وعدّاد اللوحة.
        where: pendingForMentorWhere(
          await loadMentorReviewScope(this.prisma, mentorId),
        ),
      });
      if (!pendingReviews && !stats.inactive.size) continue;
      intents.push({
        userId: mentorId,
        kind: 'mentor_digest',
        dedupeKey: `mentor_digest:${mentorId}:${week}`,
        data: {
          pendingReviews,
          inactiveStudents: stats.inactive.size,
          activeStudents: stats.students.size,
        },
      });
    }
    return this.lifecycle.enqueueMany(intents);
  }

  private async enqueueAdminAlert(now: Date): Promise<number> {
    const dayAgo = new Date(now.getTime() - DAY);
    const [failed, uncertain, grantsPending] = await Promise.all([
      this.prisma.lifecycleMessage.count({ where: { status: 'FAILED', updatedAt: { gte: dayAgo } } }),
      this.prisma.lifecycleMessage.count({ where: { status: 'UNCERTAIN', updatedAt: { gte: dayAgo } } }),
      this.prisma.accessGrant.count({
        where: { syncPending: true, createdAt: { lt: new Date(now.getTime() - HOUR) } },
      }),
    ]);
    if (!failed && !uncertain && !grantsPending) return 0;
    const admins = await this.prisma.user.findMany({
      where: { role: ROLES.ADMIN, deletedAt: null, status: 'ACTIVE' },
      select: { id: true },
    });
    const day = riyadhDayKey(now);
    return this.lifecycle.enqueueMany(
      admins.map((admin) => ({
        userId: admin.id,
        kind: 'admin_alert' as const,
        dedupeKey: `admin_alert:${admin.id}:${day}`,
        data: { failed, uncertain, grantsPending },
      })),
    );
  }
}

/**
 * قرارات تسجيل واحد في لحظة واحدة — دالة نقية بلا قاعدة، فتُختبر مباشرة.
 * كل رسالة مرتبطة بالتسجيل تحمل `expiresAt` الحالي: إن تغيّر قبل الإرسال
 * أُلغيت بدل أن تذكر تاريخاً قديماً.
 */
export function enrollmentIntents(
  enrollment: ScannedEnrollment,
  course: CourseContext,
  lastActivity: Date | null,
  submitted: Set<string>,
  now: Date,
  digest: DigestState | null,
): LifecycleIntent[] {
  const intents: LifecycleIntent[] = [];
  const { id, studentId, courseId, expiresAt } = enrollment;
  const base = compact({
    courseId,
    courseTitle: enrollment.course.title,
    expiresAt: expiresAt?.toISOString(),
  });
  const push = (kind: LifecycleIntent['kind'], dedupeKey: string, extra: Record<string, unknown> = {}) =>
    intents.push({ userId: studentId, enrollmentId: id, kind, dedupeKey, data: { ...base, ...extra } });

  if (expiresAt) {
    const stage = expiryStage(now, expiresAt);
    if (stage) push(stage, `${stage}:${id}:${expiresAt.toISOString()}`);
    if (expiresAt <= now) return intents;
  }

  // Recover a lost activation email from persisted enrollment state, including
  // live camps whose access starts in the future. The original unique key
  // makes discovery and the immediate activation hook safe to repeat.
  if (enrollment.welcomePending) {
    push('welcome', `welcome:${id}:${expiresAt?.toISOString() ?? 'legacy'}`, compact({
      accessStartsAt: enrollment.accessStartsAt?.toISOString(),
      deliveryMode: enrollment.course.deliveryMode,
    }));
  }

  const live = enrollment.course.deliveryMode !== 'RECORDED';
  const availableAt = new Date(
    Math.max(
      (enrollment.accessStartsAt ?? enrollment.enrolledAt).getTime(),
      live && enrollment.course.startsAt ? enrollment.course.startsAt.getTime() : 0,
    ),
  );
  if (availableAt > now) return intents;

  // لا يوصف بالتوقف من لم تُتح له فرصة تعلّم: معسكر بلا دروس ولا جلسات منعقدة.
  const learnable = course.lessonCount > 0 || course.hadSessions;
  const incomplete = enrollment.status === 'ACTIVE' && enrollment.progressPercent < 100;
  // تذكيرات نهاية الوصول تتولّى الأسبوعين الأخيرين؛ لا رسالتان في يوم واحد.
  const nearExpiry = !!expiresAt && expiresAt.getTime() - now.getTime() <= 14 * DAY;

  if (learnable && incomplete && !nearExpiry) {
    const stage = inactivityStage(now, availableAt, lastActivity);
    if (stage) {
      push(
        stage,
        `${stage}:${id}:${(lastActivity ?? availableAt).toISOString()}`,
        compact({ activityAt: lastActivity?.toISOString() }),
      );
    }
  }

  for (const assignment of course.assignments) {
    if (assignment.dueAt < availableAt || submitted.has(`${assignment.id}:${studentId}`)) continue;
    const stage = assignmentStage(now, assignment.dueAt, assignment.isRequired);
    if (!stage) continue;
    push(stage, `${stage}:${assignment.id}:${studentId}:${assignment.dueAt.toISOString()}`, {
      assignmentId: assignment.id,
      assignmentTitle: assignment.title,
      dueAt: assignment.dueAt.toISOString(),
    });
  }

  for (const session of course.upcoming) {
    if (!session.participants.has(studentId) || !sessionReminderDue(now, session.startAt)) continue;
    push('session_reminder', `session_reminder:${session.id}:${studentId}:${session.startAt.toISOString()}`, {
      sessionId: session.id,
      sessionTitle: session.title,
      startAt: session.startAt.toISOString(),
    });
  }

  for (const replay of course.replays) {
    if (!replay.missed.has(studentId)) continue;
    push('session_replay', `session_replay:${replay.id}:${studentId}`, {
      sessionId: replay.id,
      sessionTitle: replay.title,
    });
  }

  if (digest && learnable) {
    if (incomplete) {
      const camps = digest.students.get(studentId) ?? [];
      camps.push(
        compact({
          title: enrollment.course.title,
          progressPercent: enrollment.progressPercent,
          expiresAt: expiresAt?.toISOString(),
        }) as { title: string; progressPercent: number; expiresAt?: string },
      );
      digest.students.set(studentId, camps);
    }
    if (enrollment.mentorId) {
      const stats = digest.mentors.get(enrollment.mentorId) ?? {
        students: new Set<string>(),
        inactive: new Set<string>(),
      };
      stats.students.add(studentId);
      const idleSince = lastActivity ?? availableAt;
      if (incomplete && now.getTime() - idleSince.getTime() >= 7 * DAY) stats.inactive.add(studentId);
      digest.mentors.set(enrollment.mentorId, stats);
    }
  }
  return intents;
}
