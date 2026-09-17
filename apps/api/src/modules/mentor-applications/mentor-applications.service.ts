import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import type {
  MentorSearchDto,
  MentorTriageDto,
} from "./dto/mentor-application.dto";
import { validateMentorCv, type MentorCvFile } from "./mentor-cv";
import type { Prisma, MentorApplication } from "@prisma/client";
import { ROLES } from "@etra/constants";
import type {
  CreateMentorApplicationInput,
  ReviewMentorApplicationInput,
} from "@etra/validators";
import { PrismaService } from "../../database/prisma/prisma.service";
import { AuthService } from "../auth/auth.service";
import { MailService } from "../mail/mail.service";
import {
  mentorApplicationApprovedEmail,
  mentorApplicationRejectedEmail,
} from "../mail/mail.templates";
import { NotificationsService } from "../notifications/notifications.service";
import { SettingsService } from "../settings/settings.service";
import {
  MENTOR_APPLICATIONS_REPOSITORY,
  type IMentorApplicationsRepository,
  type MentorApplicationRow,
} from "./mentor-applications.repository";

@Injectable()
export class MentorApplicationsService {
  private readonly logger = new Logger(MentorApplicationsService.name);

  constructor(
    @Inject(MENTOR_APPLICATIONS_REPOSITORY)
    private readonly applications: IMentorApplicationsRepository,
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly auth: AuthService,
    private readonly mail: MailService,
    private readonly settings: SettingsService,
  ) {}

  /**
   * تقديم طلب من زائر بلا حساب.
   *
   * يُرفض في ثلاث حالات: البوّابة مغلقة من لوحة الأدمن، أو طلب معلَّق بالبريد
   * نفسه (فلا يزدحم طلبان لشخص على الأدمن)، أو بريد يملك حساب مرشد/أدمن فعلاً
   * (فهو داخل المنصة أصلاً ويحتاج تسجيل دخول لا طلب انضمام).
   */
  async apply(
    input: CreateMentorApplicationInput,
    file?: MentorCvFile,
  ): Promise<{ id: string }> {
    // الحارس هنا لا في الكنترولر عمداً: المساران `POST /mentor-applications`
    // و`/submit` كلاهما يمرّ بهذه الدالة، فشرطٌ واحد يغطّيهما ولا يتسلّل مسار
    // ثالث مستقبلاً من تحته. وإخفاء النموذج في الواجهة تحسينُ تجربة لا حراسة.
    if (!(await this.settings.get("registration.mentorOpen"))) {
      throw new ForbiddenException(
        "استقبال طلبات الانضمام كمرشد مغلق حالياً — تابعنا لإعلان فتحه مجدداً.",
      );
    }

    const email = input.email.toLowerCase();

    const cv = file ? await validateMentorCv(file) : null;
    const created = await this.prisma.$transaction(async (tx) => {
      // Serialize submissions for one email without rewriting existing requests.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${email}))`;
      const pending = await tx.mentorApplication.findFirst({
        where: { email, status: "PENDING" },
      });
      if (pending)
        throw new ConflictException(
          "لديك طلب قيد المراجعة بهذا البريد — سنوافيك بالنتيجة قريباً.",
        );
      const existing = await tx.user.findFirst({
        where: { email },
        select: { role: true, status: true, deletedAt: true },
      });
      if (
        existing &&
        (existing.role !== ROLES.STUDENT ||
          existing.deletedAt ||
          existing.status === "SUSPENDED")
      ) {
        throw new ConflictException(
          "لا يمكن تقديم طلب بهذا البريد؛ تواصل مع الدعم أو سجّل الدخول إلى حسابك.",
        );
      }
      return tx.mentorApplication.create({
        data: {
          ...input,
          email,
          ...(cv
            ? { cvFileName: cv.name, cv: { create: { data: cv.data } } }
            : {}),
        },
      });
    });
    await this.safeSend(() => this.notifyAdmins(created));
    return { id: created.id };
  }

  async search(query: MentorSearchDto) {
    const where: Prisma.MentorApplicationWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.domain ? { domain: query.domain } : {}),
      yearsOfExperience: { gte: query.minExperience },
      ...(query.shortlisted
        ? { shortlisted: query.shortlisted === "true" }
        : {}),
      ...(query.q
        ? {
            OR: ["fullName", "email", "phone", "city", "topics"].map((key) => ({
              [key]: { contains: query.q, mode: "insensitive" },
            })),
          }
        : {}),
    };
    const orderBy: Prisma.MentorApplicationOrderByWithRelationInput[] =
      query.sort === "experience"
        ? [{ yearsOfExperience: "desc" }, { id: "desc" }]
        : query.sort === "rating"
          ? [{ rating: "desc" }, { id: "desc" }]
          : [
              { createdAt: query.sort === "oldest" ? "asc" : "desc" },
              { id: "desc" },
            ];
    return this.prisma.$transaction(
      async (tx) => {
        const items = await tx.mentorApplication.findMany({
          where,
          orderBy,
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
          include: { reviewedBy: { select: { id: true, fullName: true } } },
        });
        const total = await tx.mentorApplication.count({ where });
        return {
          items,
          total,
          page: query.page,
          totalPages: Math.ceil(total / query.pageSize),
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  async triage(id: string, input: MentorTriageDto, adminId: string) {
    await this.getOrThrow(id);
    return this.applications.update(id, {
      ...input,
      triagedById: adminId,
      triagedAt: new Date(),
    });
  }

  async cv(id: string) {
    const cv = await this.prisma.mentorApplicationCv.findUnique({
      where: { applicationId: id },
    });
    if (!cv) throw new NotFoundException("لا توجد سيرة ذاتية لهذا الطلب");
    return Buffer.from(cv.data);
  }

  list(status?: string): Promise<MentorApplicationRow[]> {
    return this.applications.list(status);
  }

  async getOrThrow(id: string): Promise<MentorApplicationRow> {
    const application = await this.applications.findById(id);
    if (!application) throw new NotFoundException("الطلب غير موجود");
    return application;
  }

  /**
   * قرار الأدمن.
   *
   * عند القبول يُنشأ حساب المرشد **بلا كلمة مرور** ويُرسل له رابط تعيينها عبر
   * مسار الاستعادة القائم — فيدخل ولا يسجّل، وهو ما يميّز المرشد عن الطالب.
   * ولو كان له حساب طالب بالبريد نفسه يُرقّى دوره بدل إنشاء حساب ثانٍ.
   */
  async review(
    id: string,
    input: ReviewMentorApplicationInput,
    adminId: string,
  ): Promise<MentorApplication> {
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "mentor_applications" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const application = await tx.mentorApplication.findUnique({
        where: { id },
      });
      if (!application) throw new NotFoundException("الطلب غير موجود");
      if (application.status !== "PENDING")
        throw new BadRequestException("بُتّ في هذا الطلب مسبقاً");
      let createdUserId: string | undefined;
      if (input.status === "APPROVED") {
        const existing = await tx.user.findFirst({
          where: { email: application.email },
          select: { id: true },
        });
        if (existing) {
          // A decision must never downgrade an admin or reactivate a suspended account.
          const changed = await tx.user.updateMany({
            where: {
              id: existing.id,
              role: ROLES.STUDENT,
              status: "ACTIVE",
              deletedAt: null,
            },
            data: { role: ROLES.MENTOR },
          });
          if (changed.count !== 1)
            throw new ConflictException(
              "تغيّرت حالة الحساب؛ لا يمكن ترقيته من هذا الطلب.",
            );
          createdUserId = existing.id;
        } else {
          const user = await tx.user.create({
            data: {
              email: application.email,
              fullName: application.fullName,
              phone: application.phone,
              role: ROLES.MENTOR,
              status: "ACTIVE",
              emailVerifiedAt: new Date(),
              wallet: { create: {} },
            },
            select: { id: true },
          });
          createdUserId = user.id;
        }
      }
      const reviewed = await tx.mentorApplication.update({
        where: { id },
        data: {
          status: input.status,
          reviewedAt: new Date(),
          reviewNote: input.reviewNote ?? null,
          reviewedById: adminId,
          ...(createdUserId ? { createdUserId } : {}),
        },
      });
      return { application, reviewed };
    });
    if (input.status === "APPROVED") {
      await this.deliverSetPasswordLink(result.application);
    } else {
      await this.safeSend(() =>
        this.mail.send(
          mentorApplicationRejectedEmail({
            to: result.application.email,
            fullName: result.application.fullName,
            reviewNote: input.reviewNote,
          }),
        ),
      );
    }
    return result.reviewed;
  }

  /**
   * القبول لا يسقط لتعذّر البريد: الحساب أُنشئ فعلاً، وبإمكان المرشد طلب رابط
   * من «نسيت كلمة المرور». فيُسجَّل التعذّر ولا يُرمى.
   */
  private async deliverSetPasswordLink(
    application: MentorApplication,
  ): Promise<void> {
    await this.safeSend(async () => {
      // `deliver: false` — الرسالة القياسية تقول «طلب أحدهم إعادة تعيين»، وهي
      // مربكة لمرشد قُبل للتوّ. نُصدر الرمز هنا ونرسل ترحيباً بسياقه.
      const issued = await this.auth.requestPasswordReset(
        application.email,
        false,
      );
      if (!issued) return false;
      return this.mail.send(
        mentorApplicationApprovedEmail({
          to: application.email,
          fullName: application.fullName,
          setPasswordUrl: this.auth.passwordResetUrl(issued.token),
        }),
      );
    });
  }

  private async safeSend(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
    } catch (error) {
      this.logger.warn(
        `تعذّر إرسال بريد طلب الإرشاد: ${error instanceof Error ? error.message : "خطأ غير معروف"}`,
      );
    }
  }

  /** الأدمن قد يكون أكثر من واحد — والإشعار داخل المنصة أضمن من البريد. */
  private async notifyAdmins(application: MentorApplication): Promise<void> {
    const admins = await this.prisma.user.findMany({
      where: { role: ROLES.ADMIN, deletedAt: null, status: "ACTIVE" },
      select: { id: true },
    });
    await this.notifications.createForUsers(
      admins.map((admin) => admin.id),
      {
        type: "SYSTEM",
        title: "طلب انضمام إرشاد جديد",
        message: `${application.fullName} — ${application.domain}`,
        data: { applicationId: application.id, path: "/admin/mentor-requests" },
      },
    );
  }
}
