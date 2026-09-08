import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../database/prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';

/** «قبل يوم» و«قبل ربع ساعة» — العتبتان اللتان يُرسَل عندهما التذكير. */
const DAY_BEFORE_MS = 24 * 60 * 60 * 1000;
const BEFORE_START_MS = 15 * 60 * 1000;

/** سقف لكل دورة يمنع دفعة ضخمة من إغراق مزوّد الإشعارات. */
const BATCH = 100;

type Reminder = 'DAY_BEFORE' | 'BEFORE_START';

/**
 * تذكير المشاركين بجلسات المعسكر.
 *
 * ⚠️ **عتبة لا نافذة.** الشرط هو «تبدأ خلال ٢٤ ساعة ولم تُذكَّر» لا «تبدأ بعد
 * ٢٤ ساعة ± خمس دقائق». الفرق أن النافذة تفقد الجلسة نهائياً لو تعطّل الخادم
 * أو تأخّرت دورة التشغيل عند مرورها، بينما العتبة تُصحّح نفسها: أول دورة
 * تعمل بعد العطل تلتقط ما فات.
 *
 * ووقت الإرسال يُختم على الجلسة قبل الإشعار لا بعده — الترتيب مقصود، فإعادة
 * محاولة فاشلة أهون من إغراق الطالب بتذكير كل خمس دقائق.
 */
@Injectable()
export class SessionRemindersService {
  private readonly logger = new Logger(SessionRemindersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  @Cron(CronExpression.EVERY_5_MINUTES, { name: 'session-reminders' })
  async dispatch(now: Date = new Date()): Promise<number> {
    return (
      (await this.send('DAY_BEFORE', now)) + (await this.send('BEFORE_START', now))
    );
  }

  private async send(reminder: Reminder, now: Date): Promise<number> {
    const isDayBefore = reminder === 'DAY_BEFORE';
    const field = isDayBefore ? 'remindedDayBeforeAt' : 'remindedBeforeStartAt';
    const horizon = new Date(
      now.getTime() + (isDayBefore ? DAY_BEFORE_MS : BEFORE_START_MS),
    );

    const sessions = await this.prisma.liveSession.findMany({
      where: {
        status: 'SCHEDULED',
        deletedAt: null,
        [field]: null,
        // لم تبدأ بعد: تذكير بجلسة فاتت إزعاج لا خدمة
        startAt: { gt: now, lte: horizon },
      },
      include: {
        participants: { select: { studentId: true } },
        course: { select: { title: true } },
      },
      orderBy: { startAt: 'asc' },
      take: BATCH,
    });

    let sent = 0;
    for (const session of sessions) {
      // الختم أولاً: فشل الإشعار بعده يعني تذكيراً ضائعاً، وفشله قبله يعني
      // تذكيراً متكرراً كل خمس دقائق — والأول أهون بكثير.
      await this.prisma.liveSession.update({
        where: { id: session.id },
        data: { [field]: now },
      });

      const label = session.course?.title
        ? `${session.title} — ${session.course.title}`
        : session.title;

      // كتابة واحدة لكل مشاركي الجلسة: الدورة تمرّ على مئة جلسة، وصفٌّ لكل
      // طالب في كلٍّ منها يعني عشرة آلاف `INSERT` في تكّة كرون واحدة.
      sent += await this.notifications.createForUsers(
        session.participants.map((participant) => participant.studentId),
        {
          type: 'SYSTEM',
          title: isDayBefore ? 'جلستك غداً' : 'جلستك تبدأ بعد قليل',
          message: isDayBefore
            ? `«${label}» تبدأ ${formatAr(session.startAt)}.`
            : `«${label}» تبدأ خلال ربع ساعة — رابط الدخول متاح الآن.`,
          data: { sessionId: session.id, courseId: session.courseId },
        },
      );
    }

    if (sent) {
      this.logger.log(
        `${sent} تذكير (${isDayBefore ? 'قبل يوم' : 'قبل ربع ساعة'})`,
      );
    }
    return sent;
  }
}

/** التوقيت المعروض بتوقيت الرياض دائماً — الجلسة موعد واحد لا يتغيّر بجهاز القارئ. */
function formatAr(date: Date): string {
  return new Intl.DateTimeFormat('ar-SA', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: 'Asia/Riyadh',
    calendar: 'gregory',
    numberingSystem: 'latn',
  }).format(date);
}
