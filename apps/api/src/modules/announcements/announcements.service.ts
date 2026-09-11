import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Announcement, Prisma, Role } from '@prisma/client';
import { ANNOUNCEMENT_AUDIENCE, ROLES } from '@etra/constants';
import type {
  CreateAnnouncementInput,
  PublishAnnouncementInput,
  UpdateAnnouncementInput,
} from '@etra/validators';
import { PrismaService } from '../../database/prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { LifecycleService } from '../lifecycle/lifecycle.service';
import { announcementEmail } from './announcement.template';

/** كم رسالة بريد تُرسل معاً — دفعة كبيرة تخنق المزوّد وتستهلك الذاكرة. */
const EMAIL_BATCH_SIZE = 20;

@Injectable()
export class AnnouncementsService {
  private readonly logger = new Logger(AnnouncementsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
    private readonly lifecycle: LifecycleService,
  ) {}

  // ─────────────────────────────── للمستخدمين ───────────────────────────────

  /** إعلانات سارية تخصّ دور المستخدم الحالي. */
  activeFor(role: string) {
    const now = new Date();
    return this.prisma.announcement.findMany({
      where: {
        isPublished: true,
        publishedAt: { lte: now },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        audience: { in: audiencesForRole(role) },
      },
      orderBy: { publishedAt: 'desc' },
      take: 20,
      select: {
        id: true,
        title: true,
        body: true,
        publishedAt: true,
        expiresAt: true,
      },
    });
  }

  // ────────────────────────────── إدارة الأدمن ──────────────────────────────

  listForAdmin() {
    return this.prisma.announcement.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { createdBy: { select: { fullName: true } } },
    });
  }

  async create(input: CreateAnnouncementInput, createdById?: string) {
    const announcement = await this.prisma.announcement.create({
      data: {
        title: input.title,
        body: input.body,
        audience: input.audience,
        expiresAt: input.expiresAt,
        createdById,
      },
    });

    if (!input.publish) return announcement;
    return this.publish(announcement.id, { sendEmail: input.sendEmail });
  }

  async update(id: string, input: UpdateAnnouncementInput) {
    await this.getOrThrow(id);
    return this.prisma.announcement.update({
      where: { id },
      data: input as Prisma.AnnouncementUpdateInput,
    });
  }

  async remove(id: string): Promise<{ deleted: true }> {
    await this.getOrThrow(id);
    await this.prisma.announcement.delete({ where: { id } });
    return { deleted: true };
  }

  /**
   * النشر يُنشئ إشعاراً داخل المنصة لكل مستخدم في الجمهور المستهدف، ويُرسل
   * البريد اختيارياً. لا يُعاد النشر مرتين: إشعارات مكرّرة على نفس الإعلان
   * تُزعج المستخدمين وتُفسد العدّادات.
   */
  async publish(
    id: string,
    input: PublishAnnouncementInput,
  ): Promise<Announcement> {
    const announcement = await this.getOrThrow(id);
    if (announcement.isPublished) {
      throw new BadRequestException('الإعلان منشور مسبقاً');
    }

    const recipients = await this.prisma.user.findMany({
      where: {
        deletedAt: null,
        status: 'ACTIVE',
        ...(announcement.audience === ANNOUNCEMENT_AUDIENCE.ALL
          ? {}
          : { role: roleForAudience(announcement.audience) }),
      },
      select: { id: true, email: true, fullName: true },
    });

    // createMany بدل الخدمة: البثّ قد يشمل آلاف المستخدمين، وإدراج صف صف
    // مع بثّ لحظي لكلٍّ منهم يخنق القاعدة والسوكِت معاً.
    if (recipients.length > 0) {
      await this.prisma.notification.createMany({
        data: recipients.map((user) => ({
          userId: user.id,
          type: 'SYSTEM' as const,
          title: announcement.title,
          message: announcement.body.slice(0, 500),
          data: { announcementId: announcement.id },
        })),
      });
    }

    const emailedCount = input.sendEmail
      ? await this.emailAll(recipients, announcement)
      : 0;

    this.logger.log(
      `نُشر الإعلان ${id} إلى ${recipients.length} مستخدماً (بريد: ${emailedCount})`,
    );

    return this.prisma.announcement.update({
      where: { id },
      data: {
        isPublished: true,
        publishedAt: new Date(),
        notifiedCount: recipients.length,
        emailedCount,
      },
    });
  }

  /**
   * @returns عدد الرسائل التي قبلها المزوّد فعلاً
   *
   * من أوقف «إعلانات المنصة بالبريد» من تفضيلاته لا يُراسَل — الإشعار داخل
   * المنصة يصله على أي حال. وكل رسالة تحمل رابط إيقاف موقّعاً باسم مستلمها.
   */
  private async emailAll(
    recipients: Array<{ id: string; email: string; fullName: string }>,
    announcement: Announcement,
  ): Promise<number> {
    if (!this.mail.isConfigured) {
      this.logger.warn(
        `طُلب بثّ بريدي للإعلان ${announcement.id} بلا مزوّد بريد مضبوط — أُرسل الإشعار داخل المنصة فقط`,
      );
      return 0;
    }

    const optedOut = await this.lifecycle.newsOptedOut(recipients.map((user) => user.id));
    const mailable = recipients.filter((user) => !optedOut.has(user.id));
    const webOrigin = this.config.get<string>('WEB_ORIGIN');
    let sent = 0;
    for (let i = 0; i < mailable.length; i += EMAIL_BATCH_SIZE) {
      const batch = mailable.slice(i, i + EMAIL_BATCH_SIZE);
      const results = await Promise.all(
        batch.map((user) =>
          this.mail
            .send(
              announcementEmail({
                to: user.email,
                title: announcement.title,
                body: announcement.body,
                webOrigin,
                unsubscribeUrl: this.lifecycle.unsubscribeUrl(user.id, 'news'),
              }),
            )
            // فشل رسالة واحدة لا يوقف البثّ كله
            .catch(() => false),
        ),
      );
      sent += results.filter(Boolean).length;
    }
    return sent;
  }

  private async getOrThrow(id: string): Promise<Announcement> {
    const announcement = await this.prisma.announcement.findUnique({
      where: { id },
    });
    if (!announcement) throw new NotFoundException('الإعلان غير موجود');
    return announcement;
  }
}

/** الجماهير التي تشمل هذا الدور — ALL يصل الجميع دائماً. */
function audiencesForRole(role: string) {
  const specific =
    role === ROLES.MENTOR
      ? ANNOUNCEMENT_AUDIENCE.MENTORS
      : role === ROLES.AMBASSADOR
        ? ANNOUNCEMENT_AUDIENCE.AMBASSADORS
        : ANNOUNCEMENT_AUDIENCE.STUDENTS;
  return [ANNOUNCEMENT_AUDIENCE.ALL, specific];
}

function roleForAudience(audience: string): Role {
  if (audience === ANNOUNCEMENT_AUDIENCE.MENTORS) return 'MENTOR';
  if (audience === ANNOUNCEMENT_AUDIENCE.AMBASSADORS) return 'AMBASSADOR';
  return 'STUDENT';
}
