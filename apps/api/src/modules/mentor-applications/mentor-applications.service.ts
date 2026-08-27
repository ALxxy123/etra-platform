import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { MentorApplication } from '@prisma/client';
import { ROLES } from '@etra/constants';
import type {
  CreateMentorApplicationInput,
  ReviewMentorApplicationInput,
} from '@etra/validators';
import { PrismaService } from '../../database/prisma/prisma.service';
import { AuthService } from '../auth/auth.service';
import { MailService } from '../mail/mail.service';
import {
  mentorApplicationApprovedEmail,
  mentorApplicationRejectedEmail,
} from '../mail/mail.templates';
import { NotificationsService } from '../notifications/notifications.service';
import {
  MENTOR_APPLICATIONS_REPOSITORY,
  type IMentorApplicationsRepository,
  type MentorApplicationRow,
} from './mentor-applications.repository';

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
  ) {}

  /**
   * تقديم طلب من زائر بلا حساب.
   *
   * يُرفض في حالتين: طلب معلَّق بالبريد نفسه (فلا يزدحم طلبان لشخص على
   * الأدمن)، أو بريد يملك حساب مرشد/أدمن فعلاً (فهو داخل المنصة أصلاً
   * ويحتاج تسجيل دخول لا طلب انضمام).
   */
  async apply(input: CreateMentorApplicationInput): Promise<{ id: string }> {
    const email = input.email.toLowerCase();

    const pending = await this.applications.findPendingByEmail(email);
    if (pending) {
      throw new ConflictException(
        'لديك طلب قيد المراجعة بهذا البريد — سنوافيك بالنتيجة قريباً.',
      );
    }

    const existing = await this.prisma.user.findFirst({
      where: { email, deletedAt: null },
      select: { role: true },
    });
    if (existing && existing.role !== ROLES.STUDENT) {
      throw new ConflictException(
        'هذا البريد يملك حساباً في إترا — سجّل الدخول بدل تقديم طلب.',
      );
    }

    const created = await this.applications.create({ ...input, email });
    await this.notifyAdmins(created);
    return { id: created.id };
  }

  list(status?: string): Promise<MentorApplicationRow[]> {
    return this.applications.list(status);
  }

  async getOrThrow(id: string): Promise<MentorApplicationRow> {
    const application = await this.applications.findById(id);
    if (!application) throw new NotFoundException('الطلب غير موجود');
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
    const application = await this.getOrThrow(id);
    if (application.status !== 'PENDING') {
      throw new BadRequestException('بُتّ في هذا الطلب مسبقاً');
    }

    if (input.status === 'REJECTED') {
      const rejected = await this.applications.update(id, {
        status: 'REJECTED',
        reviewedAt: new Date(),
        reviewNote: input.reviewNote ?? null,
        reviewedBy: { connect: { id: adminId } },
      });
      await this.safeSend(() =>
        this.mail.send(
          mentorApplicationRejectedEmail({
            to: application.email,
            fullName: application.fullName,
            reviewNote: input.reviewNote,
          }),
        ),
      );
      return rejected;
    }

    const user = await this.upsertMentorAccount(application);
    const approved = await this.applications.update(id, {
      status: 'APPROVED',
      reviewedAt: new Date(),
      reviewNote: input.reviewNote ?? null,
      createdUserId: user.id,
      reviewedBy: { connect: { id: adminId } },
    });

    await this.deliverSetPasswordLink(application);
    return approved;
  }

  /** يُرقّي حساب طالب قائم أو يُنشئ حساب مرشد جديداً بلا كلمة مرور. */
  private async upsertMentorAccount(
    application: MentorApplicationRow,
  ): Promise<{ id: string }> {
    const existing = await this.prisma.user.findFirst({
      where: { email: application.email, deletedAt: null },
      select: { id: true },
    });

    if (existing) {
      return this.prisma.user.update({
        where: { id: existing.id },
        data: { role: ROLES.MENTOR, status: 'ACTIVE' },
        select: { id: true },
      });
    }

    return this.prisma.user.create({
      data: {
        email: application.email,
        fullName: application.fullName,
        phone: application.phone,
        role: ROLES.MENTOR,
        // نشط فوراً: البريد أثبتته المراجعة، ولا كلمة مرور حتى يعيّنها بالرابط.
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        wallet: { create: {} },
      },
      select: { id: true },
    });
  }

  /**
   * القبول لا يسقط لتعذّر البريد: الحساب أُنشئ فعلاً، وبإمكان المرشد طلب رابط
   * من «نسيت كلمة المرور». فيُسجَّل التعذّر ولا يُرمى.
   */
  private async deliverSetPasswordLink(
    application: MentorApplicationRow,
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
        `تعذّر إرسال بريد طلب الإرشاد: ${error instanceof Error ? error.message : 'خطأ غير معروف'}`,
      );
    }
  }

  /** الأدمن قد يكون أكثر من واحد — والإشعار داخل المنصة أضمن من البريد. */
  private async notifyAdmins(application: MentorApplication): Promise<void> {
    const admins = await this.prisma.user.findMany({
      where: { role: ROLES.ADMIN, deletedAt: null, status: 'ACTIVE' },
      select: { id: true },
    });
    await Promise.all(
      admins.map((admin) =>
        this.notifications.create({
          userId: admin.id,
          type: 'SYSTEM',
          title: 'طلب انضمام إرشاد جديد',
          message: `${application.fullName} — ${application.domain}`,
          data: { applicationId: application.id },
        }),
      ),
    );
  }
}
