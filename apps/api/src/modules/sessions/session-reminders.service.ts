import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../database/prisma/prisma.service';
import { activeEnrollmentWhere } from '../enrollments/enrollment-active';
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

  @Cron('47 */5 * * * *', { name: 'session-reminders' })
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

    const allowed = await this.activeCourseStudents(sessions, now);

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
      const recipients = session.participants
        .map((participant) => participant.studentId)
        .filter(
          (studentId) =>
            session.courseId == null ||
            allowed.has(`${session.courseId}:${studentId}`),
        );
      sent += await this.notifications.createForUsers(
        recipients,
        {
          type: 'SYSTEM',
          title: isDayBefore ? 'جلستك غداً' : 'جلستك تبدأ بعد قليل',
          message: isDayBefore
            ? `«${label}» تبدأ ${formatAr(session.startAt)}.`
            : `«${label}» تبدأ خلال ربع ساعة — رابط الدخول متاح الآن.`,
          data: { sessionId: session.id, courseId: session.courseId },
          browserPushDueAt: now,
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

  /**
   * أزواج «دورة:طالب» ذات التسجيل النشط، باستعلام واحد للدفعة كلّها.
   *
   * صفّ المشاركة في جلسة الدورة يبقى بعد سحب الوصول لمن حضر (أو حين تفشل
   * مزامنة السجلّ بصمت)، فلا يكفي وحده لتذكير أحد بجلسة لم يعد يحقّ له دخولها.
   */
  private async activeCourseStudents(
    sessions: Array<{
      courseId: string | null;
      participants: Array<{ studentId: string }>;
    }>,
    now: Date,
  ): Promise<Set<string>> {
    const courseIds = new Set<string>();
    const studentIds = new Set<string>();
    for (const session of sessions) {
      if (session.courseId == null) continue;
      courseIds.add(session.courseId);
      session.participants.forEach((p) => studentIds.add(p.studentId));
    }
    if (courseIds.size === 0 || studentIds.size === 0) return new Set();

    const rows = await this.prisma.enrollment.findMany({
      where: {
        courseId: { in: [...courseIds] },
        studentId: { in: [...studentIds] },
        ...activeEnrollmentWhere(now),
      },
      select: { courseId: true, studentId: true },
    });
    return new Set(rows.map((row) => `${row.courseId}:${row.studentId}`));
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
