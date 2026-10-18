import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../database/prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { abandonedCheckoutEmail, riyadhTime } from '../mail/mail.templates';
import { MessagingService } from '../notifications/messaging.service';
import { NotificationsService } from '../notifications/notifications.service';
import { paymentProductKind } from './payment-products';

/**
 * توقيت التذكير مربوط بعمر رابط الدفع لا بساعات ثابتة (1.40.0).
 *
 * كان التذكير يصل بعد ساعتين، والرابط ينتهي بعد ساعة، وحجز الكوبون يبقى
 * يوماً بعدها: فيعود العميل إلى رابطٍ منتهٍ، أو إلى شراءٍ جديد يرفض كوبونه
 * لأن عمليته القديمة ما زالت محجوزة. الآن يُرسل التذكير **ما دامت العملية
 * قابلة للإكمال**: بعد ربع ساعة من بدئها (قد يكون العميل ما زال في الصفحة)،
 * وقبل انتهاء رابطها بعشرين دقيقة على الأقل — أكثر من هامش إعادة الرابط نفسه
 * (`REUSE_MIN_REMAINING_MS`)، فمن يضغط «إكمال» يصل الرابط نفسه لا رابطاً جديداً.
 */
const MIN_AGE_MS = 15 * 60 * 1000;
const MIN_REMAINING_MS = 20 * 60 * 1000;
/** حدّ لكل دورة تشغيل — يمنع دفعة ضخمة تُغرق مزوّد البريد دفعة واحدة. */
const BATCH_SIZE = 50;

/**
 * استرجاع العمليات غير المكتملة.
 *
 * «السلة المتروكة» في إترا ليست جدولاً جديداً: كل ضغطة على «ادفع» تُنشئ
 * `Payment` بحالة `PENDING`، ودفعة بقيت معلّقة ساعتين تعني بالضبط أن العميل
 * بدأ الشراء ولم يكمله. البناء على ما هو مسجَّل أصلاً أدقّ من تتبّع سلة في
 * المتصفح — التي تضيع بمسح الكاش ولا تعرف عنها المنصّة شيئاً.
 */
@Injectable()
export class AbandonedCheckoutService {
  private readonly logger = new Logger(AbandonedCheckoutService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly messaging: MessagingService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
  ) {}

  @Cron(CronExpression.EVERY_5_MINUTES, { name: 'abandoned-checkout-reminders' })
  async remindAll(): Promise<number> {
    const now = Date.now();
    const candidates = await this.prisma.payment.findMany({
      where: {
        status: 'PENDING',
        createdAt: { lte: new Date(now - MIN_AGE_MS) },
        // The buyer's current open checkout, with a link that still accepts
        // payment long enough to be resumed. Superseded, stopped, closed or
        // flagged checkouts — and pre-1.40.0 links with no known expiry — are
        // never sent back to the customer.
        checkoutKey: { not: null },
        checkoutUrl: { not: null },
        checkoutExpiresAt: { gte: new Date(now + MIN_REMAINING_MS) },
        checkoutSupersededAt: null,
        linkDeactivatedAt: null,
        linkDeactivationError: null,
        checkoutClosedAt: null,
      },
      include: {
        user: { select: { id: true, email: true, fullName: true } },
        course: { select: { title: true, slug: true } },
      },
      orderBy: { createdAt: 'asc' },
      take: BATCH_SIZE,
    });

    let sent = 0;
    for (const payment of candidates) {
      const metadata = (payment.metadata ?? {}) as Record<string, unknown>;
      // مرة واحدة لكل عملية: التذكير المتكرّر يُقرأ إلحاحاً، ويكلّف اشتراك
      // البريد سمعته لدى مزوّدي البريد.
      if (metadata.abandonedReminderAt) continue;
      // منتجات المعالجات (الإرشاد) لها مسارها ومقعد محجوز بمهلة — رابط
      // «أكمل الشراء» هنا يقود للمعسكرات، فلا تذكير عام لها.
      if (paymentProductKind(payment)) continue;
      if (!payment.user?.email) continue;

      const description =
        payment.course?.title ??
        payment.description ??
        (payment.type === 'SUBSCRIPTION' ? 'اشتراك إترا' : 'عملية شراء');

      // Re-checked per payment: the batch may take time to send.
      const expiresAt = payment.checkoutExpiresAt;
      if (!expiresAt || expiresAt.getTime() - Date.now() < MIN_REMAINING_MS) continue;

      const ok = await this.mail.send(
        abandonedCheckoutEmail({
          to: payment.user.email,
          fullName: payment.user.fullName,
          description,
          amount: Number(payment.amount),
          currency: payment.currency,
          resumeUrl: this.resumeUrl(payment.course?.slug),
          expiresAt,
        }),
      );

      // القناة الخارجية إضافة لا بديل: متى كانت معطّلة يبقى البريد كافياً.
      await this.messaging.sendToUser(payment.userId, {
        text: `أهلاً ${payment.user.fullName}، عمليتك في إترا (${description}) لم تكتمل بعد — صفحة الدفع صالحة حتى ${riyadhTime(expiresAt)} بتوقيت الرياض.`,
        templateKey: this.config.get<string>('WHATSAPP_TEMPLATE_ABANDONED'),
        variables: [payment.user.fullName, description],
      });

      await this.notifications.create({
        userId: payment.userId,
        type: 'PAYMENT',
        title: 'عمليتك لم تكتمل',
        message: `ما زال بإمكانك إكمال شراء «${description}» حتى ${riyadhTime(expiresAt)} بتوقيت الرياض.`,
        data: { paymentId: payment.id },
      });

      // تُختم دائماً حتى لو فشل الإرسال: إعادة المحاولة كل ساعة على بريد
      // مرفوض تُحوّل عطلاً مؤقتاً إلى إزعاج دائم.
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: {
          metadata: { ...metadata, abandonedReminderAt: new Date().toISOString() },
        },
      });
      if (ok) sent += 1;
    }

    if (sent) this.logger.log(`ذُكِّر ${sent} عميلاً بعملية غير مكتملة`);
    return sent;
  }

  private resumeUrl(courseSlug?: string | null): string {
    const origin = (
      this.config.get<string>('WEB_ORIGIN') ?? 'https://etra.sa'
    )
      .split(',')[0]!
      .replace(/\/+$/, '');
    return courseSlug ? `${origin}/courses/${courseSlug}` : `${origin}/pricing`;
  }
}
