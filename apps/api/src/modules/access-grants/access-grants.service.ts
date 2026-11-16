import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ConflictException,
  Optional,
} from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { randomUUID } from "node:crypto";
import { Prisma, type AccessGrant } from "@prisma/client";
import { PrismaService } from "../../database/prisma/prisma.service";
import { BootcampRosterService } from "../courses/bootcamp-roster.service";
import { BootcampsService } from "../courses/bootcamps.service";
import { NotificationsService } from "../notifications/notifications.service";
import { isActiveEnrollment } from "../enrollments/enrollment-active";
import {
  assertScheduleFitsAccess,
  enrollmentAccessWindow,
  hasAccessExpired,
  needsAccessWindow,
} from "../enrollments/enrollment-access-policy";
import { LifecycleService } from "../lifecycle/lifecycle.service";
import { DiscordAccessService } from "../discord/discord-access.service";
import { lockCourseAccess } from "../enrollments/course-access-lock";
export interface GrantAccessInput {
  studentId: string;
  courseId: string;
  reason: string;
  note?: string;
}
const MAX_PAGE_SIZE = 200;
@Injectable()
export class AccessGrantsService {
  private readonly logger = new Logger(AccessGrantsService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly roster: BootcampRosterService,
    private readonly bootcamps: BootcampsService,
    private readonly notifications: NotificationsService,
    private readonly lifecycle: LifecycleService,
    // أدوار Discord تتبع المنحة وسحبها — لا تُنتظر ولا ترمي.
    @Optional() private readonly discord?: DiscordAccessService,
  ) {}

  async grant(input: GrantAccessInput, actorId: string): Promise<AccessGrant> {
    if (input.studentId === actorId)
      throw new BadRequestException("لا يجوز منح مقعد لنفسك");
    let grant: AccessGrant;
    try {
      grant = await this.prisma.$transaction(
        (tx) => this.grantInTransaction(tx, input, actorId),
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (["P2002", "P2034"].includes((error as { code?: string }).code ?? ""))
        throw new ConflictException(
          "تغيّر تسجيل الطالب أثناء العملية. حدّث الصفحة وحاول مجدداً.",
        );
      throw error;
    }
    await this.sync(grant);
    return grant;
  }

  /** Used by paid-seat redemption so the enrollment and invite commit together. */
  async grantInTransaction(
    tx: Prisma.TransactionClient, input: GrantAccessInput, actorId: string | null,
    paidSeatPrice?: Prisma.Decimal,
  ): Promise<AccessGrant> {
    // قفل وصول المعسكر (F-03): لا تتشابك المنحة مع تسوية أو استرداد.
    await lockCourseAccess(tx, input.studentId, input.courseId);
    const student = await tx.user.findFirst({
      where: { id: input.studentId, deletedAt: null },
    });
    if (!student) throw new NotFoundException("الطالب غير موجود");
    const course = await tx.course.findFirst({
      where: { id: input.courseId, deletedAt: null, status: "PUBLISHED" },
    });
    if (!course)
      throw new NotFoundException("المعسكر غير موجود أو غير منشور");
    const existing = await tx.enrollment.findUnique({
      where: {
        studentId_courseId: {
          studentId: input.studentId,
          courseId: course.id,
        },
      },
    });
    if (isActiveEnrollment(existing))
      throw new BadRequestException("الطالب مسجّل في هذا المعسكر بالفعل");
    // المنحة تفتح وصولاً ولا تمدّد مدة انتهت — التمديد قرار منتج مستقل.
    if (hasAccessExpired(existing))
      throw new BadRequestException(
        "انتهت مدة وصول الطالب إلى هذا المعسكر — المنحة لا تمدّد المدة",
      );
    assertScheduleFitsAccess(course);
    // نافذة جديدة لمن لا نافذة له (لا تسجيل، أو تسجيل قديم مُلغى)؛
    // والنافذة المحفوظة تبقى كما هي.
    const window = needsAccessWindow(existing) ? enrollmentAccessWindow(course) : undefined;
    if (paidSeatPrice && window && window.expiresAt <= new Date())
      throw new ConflictException("انتهت مدة الوصول إلى هذا المعسكر.");
    const id = randomUUID();
    const enrollment = await tx.enrollment.upsert({
      where: {
        studentId_courseId: {
          studentId: input.studentId,
          courseId: course.id,
        },
      },
      create: {
        studentId: input.studentId,
        courseId: course.id,
        mentorId: course.mentorId,
        activeGrantId: id,
        ...window,
        welcomePending: this.lifecycle.mode === "live" || this.lifecycle.mode === "dry-run",
      },
      update: {
        status: "ACTIVE",
        deletedAt: null,
        mentorId: course.mentorId ?? existing?.mentorId,
        activeGrantId: id,
        // لا يُكتب إلا فوق تسجيل قرأناه هنا ويحتاج نافذة؛ صفٌّ ظهر في
        // سباق بعد القراءة يحمل نافذته من مسار تفعيله.
        ...(existing ? window : {}),
        welcomePending: this.lifecycle.mode === "live" || this.lifecycle.mode === "dry-run",
      },
    });
    return tx.accessGrant.create({
      data: {
        id,
        studentId: input.studentId,
        courseId: course.id,
        grantedById: actorId,
        reason: input.reason,
        note: input.note,
        listPriceSnapshot: paidSeatPrice ?? course.price,
        enrollmentId: enrollment.id,
        syncPending: true,
      },
    });
  }

  syncGrantedSeat(grant: AccessGrant) {
    return this.sync(grant);
  }
  async revoke(grantId: string, actorId: string | null): Promise<AccessGrant> {
    const grant = await this.prisma.$transaction(async (tx) => {
      // قفل وصول المعسكر أولاً ثم صفّ المنحة — ترتيب الأقفال نفسه في كل المسارات.
      const target = await tx.accessGrant.findUnique({
        where: { id: grantId },
        select: { studentId: true, courseId: true },
      });
      if (target) await lockCourseAccess(tx, target.studentId, target.courseId);
      await tx.$queryRaw`SELECT id FROM access_grants WHERE id = ${grantId}::uuid FOR UPDATE`;
      const current = await tx.accessGrant.findUnique({
        where: { id: grantId },
      });
      if (!current) throw new NotFoundException("المنحة غير موجودة");
      if (current.revokedAt) return current;
      // Payment settlement preserves grant identity: both sources may coexist.
      // Removing one source must not cancel access funded by the other. Keep a
      // disciplinary CANCELLED status intact by omitting status when covered.
      const payment = await tx.payment.findFirst({
        where: {
          userId: current.studentId,
          courseId: current.courseId,
          type: "ONE_TIME",
          status: "PAID",
        },
        select: { id: true },
      });
      const course = payment ? null : await tx.course.findUnique({
        where: { id: current.courseId },
        select: { isFree: true, price: true, deletedAt: true },
      });
      const covered = !!payment || !!(
        course && !course.deletedAt && course.isFree && Number(course.price) === 0
      );
      // Ownership still protects any newer grant.
      await tx.enrollment.updateMany({
        where: {
          id: current.enrollmentId ?? undefined,
          studentId: current.studentId,
          courseId: current.courseId,
          activeGrantId: current.id,
        },
        data: { ...(covered ? {} : { status: "CANCELLED" as const }), activeGrantId: null },
      });
      return tx.accessGrant.update({
        where: { id: grantId },
        data: {
          revokedAt: new Date(),
          revokedById: actorId,
          syncPending: true,
          syncVersion: { increment: 1 },
        },
      });
    });
    await this.sync(grant);
    return grant;
  }

  private async sync(grant: AccessGrant): Promise<void> {
    this.discord?.entitlementChanged(grant.studentId);
    try {
      const enrollment = await this.prisma.enrollment.findUnique({
        where: {
          studentId_courseId: {
            studentId: grant.studentId,
            courseId: grant.courseId,
          },
        },
      });
      if (isActiveEnrollment(enrollment))
        await this.roster.addStudentToCourseSessions(
          grant.courseId,
          grant.studentId,
        );
      else
        await this.roster.removeStudentFromCourseSessions(
          grant.courseId,
          grant.studentId,
        );
      if (
        !grant.revokedAt &&
        enrollment?.activeGrantId === grant.id &&
        isActiveEnrollment(enrollment)
      ) {
        await this.bootcamps.noteOversellAtSettlement(
          grant.courseId,
          grant.studentId,
        );
        await this.notifications.create({
          userId: grant.studentId,
          type: "ENROLLMENT",
          title: "فُتح لك معسكر",
          message: "تم منحك مقعداً. يمكنك فتح المعسكر من لوحة الطالب.",
          data: { courseId: grant.courseId },
          dedupeKey: `access-grant:${grant.id}`,
        });
        await this.lifecycle.enrollmentActivated(enrollment.id);
      }
      const latest = await this.prisma.enrollment.findUnique({
        where: {
          studentId_courseId: {
            studentId: grant.studentId,
            courseId: grant.courseId,
          },
        },
      });
      // A purchase or revocation may race external roster calls. Reconcile again if ownership changed.
      if (
        isActiveEnrollment(latest) !== isActiveEnrollment(enrollment) ||
        latest?.activeGrantId !== enrollment?.activeGrantId
      )
        return;
      await this.prisma.accessGrant.updateMany({
        where: { id: grant.id, syncVersion: grant.syncVersion },
        data: { syncPending: false },
      });
    } catch (error) {
      this.logger.error(
        `Grant ${grant.id} awaits synchronization: ${String(error)}`,
      );
    }
  }

  @Cron("7 * * * * *", { name: "access-grant-reconciliation" })
  async retryPending(): Promise<void> {
    const grants = await this.prisma.accessGrant.findMany({
      where: { syncPending: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: 50,
    });
    for (const grant of grants) await this.sync(grant);
  }

  /**
   * دفتر المنح مع **مجموع القيمة التقديرية** — جواب سؤال المالية «كم مقعد
   * وهبناه وكم يساوي؟». المجموع على الدفتر كلّه لا على الصفحة المعروضة: مجموعٌ
   * يتغيّر بتقليب الصفحات لا يُبنى عليه قرار.
   */
  async list(options: { page?: number; pageSize?: number } = {}) {
    const page = Math.max(1, options.page ?? 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, options.pageSize ?? 50),
    );

    const [items, total, sum] = await Promise.all([
      this.prisma.accessGrant.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          student: { select: { id: true, fullName: true, email: true } },
          course: { select: { id: true, title: true } },
          grantedBy: { select: { id: true, fullName: true } },
        },
      }),
      this.prisma.accessGrant.count(),
      this.prisma.accessGrant.aggregate({
        _sum: { listPriceSnapshot: true },
      }),
    ]);

    return {
      items,
      total,
      page,
      pageSize,
      totalValue: Number(sum._sum.listPriceSnapshot ?? 0),
    };
  }
}
