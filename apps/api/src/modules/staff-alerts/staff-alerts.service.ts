import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { SubscriptionPlan } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import {
  newEnrollmentStaffEmail,
  newSubscriptionStaffEmail,
  type JoinMethod,
} from '../mail/staff-alerts.templates';
import { NotificationsService } from '../notifications/notifications.service';
import { activeEnrollmentWhere } from '../enrollments/enrollment-active';

/**
 * تنبيهات الفريق عند انضمام مشترك جديد: إشعارٌ داخل المنصة وبريدٌ لكل أدمن،
 * وللمرشد المسؤول عن المعسكر.
 *
 * ## لماذا وحدة مستقلّة عن محرّك رسائل الرحلة؟
 *
 * محرّك الرحلة (`modules/lifecycle`) يخاطب **المتعلّم**، ويُدار بمتغيّر
 * `LIFECYCLE_MODE` الذي يبدأ `off` ويُرفع تدريجياً بعد مراجعة لوحة القياس. وهذه
 * رسائل **تشغيلية للفريق**: ربطُها بذلك المفتاح يعني ألّا يصل تنبيه بيعٍ حتى
 * يُفتح محرّكٌ غرضه آخر. فهي تسير مسار بقية الرسائل التشغيلية في المنصة
 * (إيصال الدفع، قرار طلب الإرشاد): إرسال مباشر عبر `MailService`.
 *
 * ## قاعدتان تحكمان كل دالة هنا
 *
 * 1. **لا ترمي أبداً.** تُستدعى من داخل تسوية دفعة ومن مزامنة منحة — والمال
 *    أُخذ فعلاً. فشلُ تنبيهٍ لا يجوز أن يمنع منح الوصول ولا أن يُعلّم التسوية
 *    متعثّرة فتُعاد بلا داعٍ.
 * 2. **لا تكرّر.** التسوية تُعاد كل دقيقة عند التعثّر، ومزامنة المنحة كذلك.
 *    فمفتاح `Notification.dedupeKey` الفريد هو سجلّ «هل نُبِّه الفريق بهذا
 *    الحدث؟» — والإشعار داخل المنصة نفسه هو الأثر الدائم، والبريد نسخة منه.
 */
@Injectable()
export class StaffAlertsService {
  private readonly logger = new Logger(StaffAlertsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly mail: MailService,
    private readonly notifications: NotificationsService,
  ) {}

  /** مفتاح إيقاف واحد للتنبيهات كلها. الافتراض `on` — الغرض من الميزة وصولها. */
  get enabled(): boolean {
    return this.config.get<string>('STAFF_ALERTS') !== 'off';
  }

  /**
   * عناوين إضافية تصلها التنبيهات بجانب حسابات الأدمن (صندوق تشغيل مشترك
   * مثلاً). بريد فقط: لا حساب لها فلا إشعار داخل المنصة.
   */
  private extraEmails(): string[] {
    return (this.config.get<string>('STAFF_ALERT_EMAILS') ?? '')
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(entry));
  }

  /**
   * مشترك جديد في معسكر أو دورة.
   *
   * @param input.sourceId مفتاح الحدث المصدر (معرّف المنحة مثلاً). يُترك فارغاً
   *   للشراء فتُقرأ الدفعة من القاعدة — فإعادة الشراء بعد استرداد حدثٌ جديد له
   *   دفعة جديدة، فينبّه من جديد، بينما إعادة محاولة التسوية نفسها لا تنبّه.
   */
  async enrollmentActivated(input: {
    enrollmentId: string;
    joinMethod: JoinMethod;
    sourceId?: string | null;
  }): Promise<void> {
    if (!this.enabled) return;
    try {
      const enrollment = await this.prisma.enrollment.findUnique({
        where: { id: input.enrollmentId },
        select: {
          id: true,
          studentId: true,
          courseId: true,
          enrolledAt: true,
          student: { select: { fullName: true, email: true, phone: true } },
          course: {
            select: {
              id: true,
              title: true,
              kind: true,
              seats: true,
              startsAt: true,
              mentor: {
                select: {
                  id: true,
                  fullName: true,
                  email: true,
                  status: true,
                  deletedAt: true,
                },
              },
            },
          },
        },
      });
      if (!enrollment) return;

      /*
       * المبلغ والكوبون يُقرآن من الدفعة لا من سعر الدورة المعروض اليوم: السعر
       * يتغيّر، وما دُفع لا يتغيّر. وأحدث دفعة مدفوعة لهذه الدورة من هذا الطالب
       * هي دفعة هذا التسجيل — والاسترداد يُلغي التسجيل فلا يبقى صفّان حيّان.
       */
      const payment =
        input.joinMethod === 'PURCHASE'
          ? await this.prisma.payment.findFirst({
              where: {
                userId: enrollment.studentId,
                courseId: enrollment.courseId,
                status: 'PAID',
              },
              orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }],
              select: {
                id: true,
                amount: true,
                currency: true,
                coupon: { select: { code: true } },
              },
            })
          : null;

      const sourceKey = input.sourceId?.trim() || payment?.id || 'direct';
      const dedupePrefix = `staff-alert:enrollment:${enrollment.id}:${sourceKey}`;
      if (await this.alreadyAlerted(dedupePrefix)) return;

      const isBootcamp = enrollment.course.kind === 'BOOTCAMP';
      const enrolledCount = await this.prisma.enrollment.count({
        where: { courseId: enrollment.courseId, ...activeEnrollmentWhere() },
      });
      const seatsLeft =
        enrollment.course.seats === null
          ? null
          : Math.max(0, enrollment.course.seats - enrolledCount);

      const mentor = this.liveMentor(enrollment.course.mentor);
      const admins = await this.admins();
      // المرشد الذي يحمل دور أدمن أيضاً يستلم رسالة واحدة — رسالة الأدمن، وهي
      // الأوسع. ورسالتان عن حدث واحد تُقرآن خللاً.
      const mentorIsAdmin = mentor !== null && admins.some((admin) => admin.id === mentor.id);

      const title = 'مشترك جديد';
      const message = `${enrollment.student.fullName} انضمّ إلى «${enrollment.course.title}»`;
      const data = {
        courseId: enrollment.courseId,
        studentId: enrollment.studentId,
        enrollmentId: enrollment.id,
        joinMethod: input.joinMethod,
      };

      const adminPath = isBootcamp
        ? `/admin/bootcamps/${enrollment.courseId}`
        : `/admin/users/students/${enrollment.studentId}`;
      const mentorPath = `/mentor/students/${enrollment.studentId}`;

      await this.notifyStaff(dedupePrefix, [
        ...admins.map((admin) => ({ userId: admin.id, path: adminPath })),
        ...(mentor && !mentorIsAdmin ? [{ userId: mentor.id, path: mentorPath }] : []),
      ], { title, message, data });

      const common = {
        studentName: enrollment.student.fullName,
        studentEmail: enrollment.student.email,
        studentPhone: enrollment.student.phone,
        courseTitle: enrollment.course.title,
        isBootcamp,
        mentorName: enrollment.course.mentor?.fullName ?? null,
        joinMethod: input.joinMethod,
        seatsLeft,
        enrolledCount,
        startsAt: enrollment.course.startsAt,
        occurredAt: enrollment.enrolledAt,
      };

      await this.deliver([
        ...admins.map((admin) => ({
          message: newEnrollmentStaffEmail({
            ...common,
            to: admin.email,
            audience: 'admin' as const,
            recipientName: admin.fullName,
            amount: payment ? Number(payment.amount) : null,
            currency: payment?.currency ?? null,
            couponCode: payment?.coupon?.code ?? null,
            actionPath: adminPath,
          }),
        })),
        ...this.extraEmails()
          .filter((email) => !admins.some((admin) => sameEmail(admin.email, email)))
          .map((email) => ({
            message: newEnrollmentStaffEmail({
              ...common,
              to: email,
              audience: 'admin' as const,
              recipientName: null,
              amount: payment ? Number(payment.amount) : null,
              currency: payment?.currency ?? null,
              couponCode: payment?.coupon?.code ?? null,
              actionPath: adminPath,
            }),
          })),
        ...(mentor && !mentorIsAdmin
          ? [
              {
                message: newEnrollmentStaffEmail({
                  ...common,
                  to: mentor.email,
                  audience: 'mentor' as const,
                  recipientName: mentor.fullName,
                  actionPath: mentorPath,
                }),
              },
            ]
          : []),
      ]);
    } catch (error) {
      this.logger.error(`تعذّر تنبيه الفريق بتسجيل ${input.enrollmentId}: ${String(error)}`);
    }
  }

  /** اشتراك جديد في باقات المنصة — لا معسكر له فلا مرشد ولا مقاعد. */
  async subscriptionActivated(subscriptionId: string): Promise<void> {
    if (!this.enabled) return;
    try {
      const subscription = await this.prisma.subscription.findUnique({
        where: { id: subscriptionId },
        select: {
          id: true,
          plan: true,
          status: true,
          amount: true,
          currency: true,
          currentPeriodEnd: true,
          startedAt: true,
          createdAt: true,
          ambassadorCode: true,
          user: { select: { id: true, fullName: true, email: true, phone: true } },
        },
      });
      // التنبيه عن اشتراك **فُعِّل**: المعلّق لم يُدفع بعد، والملغى خبرٌ آخر.
      if (!subscription || subscription.status !== 'ACTIVE') return;

      const dedupePrefix = `staff-alert:subscription:${subscription.id}`;
      if (await this.alreadyAlerted(dedupePrefix)) return;

      const planLabel = PLAN_LABEL[subscription.plan] ?? String(subscription.plan);
      const admins = await this.admins();
      const actionPath = '/admin/transactions';

      await this.notifyStaff(
        dedupePrefix,
        admins.map((admin) => ({ userId: admin.id, path: actionPath })),
        {
          title: 'اشتراك جديد في المنصة',
          message: `${subscription.user.fullName} فعّل اشتراك ${planLabel}`,
          data: { subscriptionId: subscription.id, userId: subscription.user.id },
          type: 'SUBSCRIPTION' as const,
        },
      );

      const common = {
        subscriberName: subscription.user.fullName,
        subscriberEmail: subscription.user.email,
        subscriberPhone: subscription.user.phone,
        planLabel,
        amount: Number(subscription.amount),
        currency: subscription.currency,
        periodEnd: subscription.currentPeriodEnd,
        ambassadorCode: subscription.ambassadorCode,
        occurredAt: subscription.startedAt ?? subscription.createdAt,
        actionPath,
      };

      await this.deliver([
        ...admins.map((admin) => ({
          message: newSubscriptionStaffEmail({
            ...common,
            to: admin.email,
            recipientName: admin.fullName,
          }),
        })),
        ...this.extraEmails()
          .filter((email) => !admins.some((admin) => sameEmail(admin.email, email)))
          .map((email) => ({
            message: newSubscriptionStaffEmail({ ...common, to: email, recipientName: null }),
          })),
      ]);
    } catch (error) {
      this.logger.error(`تعذّر تنبيه الفريق باشتراك ${subscriptionId}: ${String(error)}`);
    }
  }

  // ─────────────────────────────── الداخل ───────────────────────────────

  /**
   * هل نُبِّه الفريق بهذا الحدث من قبل؟ يُقرأ من مفاتيح الإشعارات نفسها: فهي
   * الأثر الذي يُكتب أولاً، وجودُه يعني أن الجولة السابقة وصلت إلى الإرسال.
   *
   * ⚠️ الحارس ليس ذرّياً، وهو كافٍ: مسارا الاستدعاء (تسوية الدفعة ومزامنة
   * المنحة) مُسلسَلان بقفلٍ لكل عملية، فلا جولتان متوازيتان لحدث واحد.
   */
  private async alreadyAlerted(dedupePrefix: string): Promise<boolean> {
    const existing = await this.prisma.notification.findFirst({
      where: { dedupeKey: { startsWith: `${dedupePrefix}:` } },
      select: { id: true },
    });
    return existing !== null;
  }

  private async admins(): Promise<Array<{ id: string; fullName: string; email: string }>> {
    return this.prisma.user.findMany({
      where: { role: 'ADMIN', deletedAt: null, status: { not: 'SUSPENDED' } },
      select: { id: true, fullName: true, email: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** المرشد المحذوف أو الموقوف لا يُراسَل عن معسكر لم يعد يديره. */
  private liveMentor(
    mentor: {
      id: string;
      fullName: string;
      email: string;
      status: string;
      deletedAt: Date | null;
    } | null,
  ): { id: string; fullName: string; email: string } | null {
    if (!mentor || mentor.deletedAt || mentor.status === 'SUSPENDED') return null;
    return { id: mentor.id, fullName: mentor.fullName, email: mentor.email };
  }

  /** إشعار المنصة لكل مستلم — وهو أيضاً أثر «نُبِّه الفريق» الذي يمنع التكرار. */
  private async notifyStaff(
    dedupePrefix: string,
    recipients: Array<{ userId: string; path: string }>,
    params: {
      title: string;
      message: string;
      data: Record<string, unknown>;
      type?: 'ENROLLMENT' | 'SUBSCRIPTION';
    },
  ): Promise<void> {
    for (const recipient of recipients) {
      await this.notifications
        .create({
          userId: recipient.userId,
          type: params.type ?? 'ENROLLMENT',
          title: params.title,
          message: params.message,
          data: { ...params.data, path: recipient.path },
          dedupeKey: `${dedupePrefix}:${recipient.userId}`,
        })
        .catch((error: unknown) =>
          this.logger.warn(`تعذّر إشعار ${recipient.userId}: ${String(error)}`),
        );
    }
  }

  /**
   * إرسال متسلسل مع ابتلاع الفشل لكل رسالة على حدة: تعثّرُ صندوقٍ واحد لا
   * يمنع بقية الفريق من العلم. والعدّ يُسجَّل ليُقرأ في السجلّ عند الشكوى.
   */
  private async deliver(items: Array<{ message: Parameters<MailService['send']>[0] }>): Promise<void> {
    if (!items.length) return;
    if (!this.mail.isConfigured) {
      this.logger.warn(
        `لا مزوّد بريد مهيّأ — وصل تنبيه الفريق داخل المنصة فقط (${items.length} رسالة لم تُرسل).`,
      );
      return;
    }
    let failed = 0;
    for (const item of items) {
      try {
        if (!(await this.mail.send(item.message))) failed += 1;
      } catch (error) {
        failed += 1;
        this.logger.warn(`تعذّر إرسال تنبيه إلى ${item.message.to}: ${String(error)}`);
      }
    }
    if (failed) {
      this.logger.warn(`${failed} من ${items.length} من تنبيهات الفريق لم تصل مزوّد البريد.`);
    }
  }
}

const PLAN_LABEL: Record<SubscriptionPlan, string> = {
  MONTHLY: 'الباقة الشهرية',
  YEARLY: 'الباقة السنوية',
};

function sameEmail(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}
