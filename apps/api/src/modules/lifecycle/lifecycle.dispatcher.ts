import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { randomUUID } from 'node:crypto';
import type { LifecycleMessage, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { lifecycleEmail } from '../mail/lifecycle.templates';
import { isActiveEnrollment } from '../enrollments/enrollment-active';
import { GuidanceAvailabilityService } from '../guidance/core/guidance-availability.service';
import { GuidanceAccessService } from '../guidance/core/guidance-access.service';
import { isCurrentSessionReminder, sessionReminderMetadata } from '../guidance/sessions/session-reminder-validity';
import { lastLearningActivity } from './lifecycle.activity';
import {
  DAY,
  MAX_ATTEMPTS,
  MOTIVATION_DAILY_CAP,
  MOTIVATION_WEEKLY_CAP,
  STALE_AFTER_MS,
  isLifecycleKind,
  preferenceKeyFor,
  retryDelay,
} from './lifecycle.rules';
import { LifecycleService } from './lifecycle.service';

const BATCH = 25;
const LEASE_MINUTES = 5;
const INACTIVITY_KINDS = new Set(['no_start', 'inactive_5', 'inactive_10']);
const EXPIRY_REMINDERS = new Set(['expiry_14', 'expiry_7', 'expiry_1']);

type Data = Record<string, unknown>;

/**
 * معالج الصندوق: يحجز الرسالة، ويعيد فحص أهليتها **وقت الإرسال** لا وقت
 * الجدولة، ثم يرسلها.
 *
 * - الحجز بـ`FOR UPDATE SKIP LOCKED` وعقد إيجار: عاملان لا يأخذان الرسالة نفسها.
 * - `dispatchStartedAt` يُختم قبل استدعاء المزوّد. عقدٌ انتهى بعده يعني أن
 *   المزوّد ربما قبلها — فتصير `UNCERTAIN` للمراجعة، ولا تُعاد آلياً فتصل مرتين.
 * - قبول المزوّد يُسجَّل `ACCEPTED`، ولا يُسمّى «وصلت»: لا دليل تسليم لدينا.
 */
@Injectable()
export class LifecycleDispatcher {
  private readonly logger = new Logger(LifecycleDispatcher.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly lifecycle: LifecycleService,
    @Optional() private readonly guidance?: GuidanceAvailabilityService,
    @Optional() private readonly guidanceAccess?: GuidanceAccessService,
  ) {}

  @Cron('*/30 * * * * *', { name: 'lifecycle-outbox' })
  async process(): Promise<number> {
    const giftsOnly = this.lifecycle.mode === 'off';
    if ((giftsOnly && !this.mail.isConfigured) || this.running) return 0;
    this.running = true;
    let handled = 0;
    try {
      await this.recoverLeases(giftsOnly);
      for (; handled < BATCH; handled++) {
        const message = await this.claim(giftsOnly);
        if (!message) break;
        await this.dispatch(message);
      }
    } catch (error) {
      this.logger.error(`تعذّرت معالجة صندوق الرسائل: ${String(error)}`);
    } finally {
      this.running = false;
    }
    return handled;
  }

  private async recoverLeases(giftsOnly: boolean): Promise<void> {
    const now = new Date();
    const scope = giftsOnly ? { kind: 'seat_gift' } : {};
    await this.prisma.lifecycleMessage.updateMany({
      where: { ...scope, status: 'PROCESSING', leaseUntil: { lt: now }, dispatchStartedAt: { not: null } },
      data: {
        status: 'UNCERTAIN',
        lastError: 'انقطع العامل بعد بدء الإرسال — راجع سجل المزوّد قبل أي إعادة',
        leaseToken: null,
        leaseUntil: null,
      },
    });
    await this.prisma.lifecycleMessage.updateMany({
      where: { ...scope, status: 'PROCESSING', leaseUntil: { lt: now }, dispatchStartedAt: null },
      data: { status: 'SCHEDULED', leaseToken: null, leaseUntil: null },
    });
  }

  private async claim(giftsOnly: boolean): Promise<LifecycleMessage | null> {
    const token = randomUUID();
    const rows = await this.prisma.$queryRaw<LifecycleMessage[]>`
      UPDATE lifecycle_messages
         SET status = 'PROCESSING', "leaseToken" = ${token},
             "leaseUntil" = NOW() + (${LEASE_MINUTES} * INTERVAL '1 minute'), "updatedAt" = NOW()
       WHERE id = (
         SELECT id FROM lifecycle_messages
          WHERE status = 'SCHEDULED' AND "scheduledAt" <= NOW()
            AND (NOT ${giftsOnly} OR kind = 'seat_gift')
          ORDER BY "scheduledAt", id
          FOR UPDATE SKIP LOCKED
          LIMIT 1)
      RETURNING *`;
    return rows[0] ?? null;
  }

  async dispatch(message: LifecycleMessage): Promise<void> {
    const lease = { id: message.id, leaseToken: message.leaseToken, status: 'PROCESSING' as const };
    const finish = (data: Prisma.LifecycleMessageUpdateManyMutationInput) =>
      this.prisma.lifecycleMessage.updateMany({
        where: lease,
        data: { ...data, leaseToken: null, leaseUntil: null },
      });

    const reason = await this.exclusion(message);
    if (reason) {
      await finish({ status: 'CANCELLED', lastError: reason });
      return;
    }
    if (this.lifecycle.mode !== 'live' && message.kind !== 'seat_gift') {
      await finish({ status: 'DRY_RUN', lastError: null });
      return;
    }
    if (!this.mail.isConfigured) {
      await finish({ status: 'FAILED', lastError: 'لا مزوّد بريد مهيّأ على الخادم' });
      return;
    }

    let rendered: { subject: string; html: string; text: string; to: string };
    try {
      rendered = await this.render(message);
    } catch (error) {
      await finish({ status: 'FAILED', lastError: `تعذّر بناء الرسالة: ${String(error).slice(0, 200)}` });
      return;
    }

    const reserved = await this.reserve(message);
    if (reserved !== true) {
      await finish({ status: 'CANCELLED', lastError: reserved });
      return;
    }

    let accepted: boolean;
    try {
      accepted = await this.mail.send(rendered, { throwOnUncertain: true });
    } catch (error) {
      await finish({
        status: 'UNCERTAIN',
        lastError: `خطأ أثناء الإرسال — راجع سجل المزوّد: ${String(error).slice(0, 200)}`,
      });
      return;
    }
    const attempt = message.attempts + 1;
    await finish(
      accepted
        ? { status: 'ACCEPTED', acceptedAt: new Date(), lastError: null }
        : attempt >= MAX_ATTEMPTS
          ? { status: 'FAILED', lastError: 'رفض المزوّد الرسالة بعد استنفاد المحاولات' }
          : {
              status: 'SCHEDULED',
              scheduledAt: new Date(Date.now() + retryDelay(attempt)),
              dispatchStartedAt: null,
              lastError: `رفض المزوّد المحاولة ${attempt}`,
            },
    );
  }

  /**
   * سقف رسائل التحفيز يُحجز تحت قفل لكل مستخدم: عاملان يرسلان لنفس المستخدم
   * في اللحظة نفسها لا يتجاوزان السقف معاً. الرسائل قيد الإرسال أو الملتبسة
   * تُحسب — ربما وصلت. ثم يُختم `dispatchStartedAt` في المعاملة نفسها.
   *
   * @returns `true` أو سبب الإلغاء
   */
  private async reserve(message: LifecycleMessage): Promise<true | string> {
    return this.prisma.$transaction(async (tx) => {
      if (message.category === 'MOTIVATION') {
        // `$executeRaw` لا `$queryRaw`: الدالة تعيد `void` ولا يقرؤه مشغّل Prisma، فكان الاستعلام
        // يرمي ويُبقي كل رسالة متابعة عالقة في الصندوق بلا إرسال.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${message.userId}))`;
        const weekAgo = new Date(Date.now() - 7 * DAY);
        const recent = await tx.lifecycleMessage.findMany({
          where: {
            userId: message.userId,
            category: 'MOTIVATION',
            id: { not: message.id },
            OR: [
              { acceptedAt: { gte: weekAgo } },
              { status: { in: ['PROCESSING', 'UNCERTAIN'] }, dispatchStartedAt: { gte: weekAgo } },
            ],
          },
          select: { acceptedAt: true, dispatchStartedAt: true },
        });
        const dayAgo = Date.now() - DAY;
        const stamps = recent.map((row) => (row.acceptedAt ?? row.dispatchStartedAt)!.getTime());
        if (
          stamps.length >= MOTIVATION_WEEKLY_CAP ||
          stamps.filter((stamp) => stamp > dayAgo).length >= MOTIVATION_DAILY_CAP
        ) {
          return 'تجاوز سقف رسائل المتابعة للمستخدم';
        }
      }
      const claimed = await tx.lifecycleMessage.updateMany({
        where: { id: message.id, leaseToken: message.leaseToken, status: 'PROCESSING' },
        data: { dispatchStartedAt: new Date(), attempts: { increment: 1 } },
      });
      return claimed.count === 1 ? true : 'فُقد حجز الرسالة';
    });
  }

  /** يكمل البيانات بما يلزم وقت الإرسال (الاسم، الدرس التالي، التقدم الحالي). */
  private async render(message: LifecycleMessage) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: message.userId },
      select: { email: true, fullName: true },
    });
    const data: Data = { ...(message.data as Data), name: user.fullName };
    if (message.kind === 'seat_gift' && user.email.toLowerCase() !== data.recipientEmail) {
      throw new Error('تغيّر البريد المرتبط بالهدية');
    }

    if (message.enrollmentId && (INACTIVITY_KINDS.has(message.kind) || EXPIRY_REMINDERS.has(message.kind))) {
      const enrollment = await this.prisma.enrollment.findUnique({
        where: { id: message.enrollmentId },
        select: { id: true, courseId: true, progressPercent: true },
      });
      if (enrollment) {
        data.progressPercent = enrollment.progressPercent;
        const next = await this.prisma.lesson.findFirst({
          where: {
            deletedAt: null,
            module: { courseId: enrollment.courseId, deletedAt: null },
            progress: { none: { enrollmentId: enrollment.id, status: 'COMPLETED' } },
          },
          orderBy: [{ module: { order: 'asc' } }, { order: 'asc' }],
          select: { id: true, title: true },
        });
        if (next) {
          data.nextLessonTitle = next.title;
          data.nextLessonPath = `/student/courses/${enrollment.courseId}/lessons/${next.id}`;
        }
      }
    }

    const key = preferenceKeyFor(message.category);
    const unsubscribeUrl = key ? this.lifecycle.unsubscribeUrl(message.userId, key) : undefined;
    return { to: user.email, ...lifecycleEmail(message.kind, { ...data, unsubscribeUrl }) };
  }

  /**
   * هل ما زالت الرسالة صحيحة ومرغوبة الآن؟ `null` = أرسل، وإلا فالسبب
   * (يظهر للأدمن في السجل). البيانات المخزّنة لقطةٌ قد تكون تغيّرت: عاد
   * الطالب، سلّم المهمة، تغيّر الموعد، انتهى الوصول.
   */
  async exclusion(message: LifecycleMessage, now = new Date()): Promise<string | null> {
    if (!isLifecycleKind(message.kind)) return 'نوع رسالة غير معروف';
    if (now.getTime() - message.createdAt.getTime() > STALE_AFTER_MS) {
      return 'فات أوان الرسالة في الصندوق';
    }
    const data = message.data as Data;

    const user = await this.prisma.user.findUnique({
      where: { id: message.userId },
      select: { deletedAt: true, status: true, emailVerifiedAt: true },
    });
    if (!user || user.deletedAt || user.status !== 'ACTIVE') return 'الحساب غير نشط';
    if (!user.emailVerifiedAt) return 'البريد غير مؤكَّد';
    if (message.kind === 'seat_gift') {
      if (typeof data.grantId !== 'string') return 'الهدية بلا صلاحية وصول';
      const grant = await this.prisma.accessGrant.findUnique({ where: { id: data.grantId }, select: { revokedAt: true, studentId: true } });
      if (!grant || grant.revokedAt || grant.studentId !== message.userId) return 'لم تعد هدية المعسكر متاحة';
    }

    const key = preferenceKeyFor(message.category);
    if (key) {
      const preferences = await this.lifecycle.preferences(message.userId);
      if (!preferences[key]) return 'أوقف المستخدم هذا النوع من الرسائل';
    }
    const rule = await this.prisma.lifecycleRule.findUnique({ where: { kind: message.kind } });
    if (rule?.enabled === false) return 'القاعدة موقوفة من الإدارة';
    // مفتاح إيقاف الإرشاد عام: رسالة جُدولت قبل إطفائه لا تخرج بعده.
    if (message.kind.startsWith('guidance_') && !(await this.guidance?.isAvailable())) return 'إرشاد إترا غير متاح';
    if (message.kind.startsWith('guidance_') && this.guidanceAccess) {
      const actor = { id: message.userId, role: 'STUDENT' };
      if (!(await this.guidanceAccess.isVisible(actor))) return 'لم يعد وصول الإرشاد متاحاً';
      const reminder = sessionReminderMetadata(data.guidanceSessionReminder);
      const enrollmentId = typeof data.guidanceEnrollmentId === 'string' ? data.guidanceEnrollmentId : reminder?.enrollmentId;
      if (enrollmentId) {
        try { await this.guidanceAccess.assertEnrollment(actor, enrollmentId, true, now); }
        catch { return 'لم يعد اشتراك الإرشاد متاحاً'; }
      } else if (!['/guidance/intro', '/guidance/plans'].includes(String(data.path))) {
        return 'رسالة إرشاد قديمة بلا سياق وصول قابل للتحقق';
      }
    }
    if (message.kind === 'guidance_update' && 'guidanceSessionReminder' in data) {
      const reminder = sessionReminderMetadata(data.guidanceSessionReminder);
      if (!reminder || !(await isCurrentSessionReminder(this.prisma, reminder, message.userId, now))) {
        return 'تغيّرت جلسة الإرشاد أو لم تعد متاحة — أُلغي التذكير القديم';
      }
    }

    if (message.enrollmentId) {
      const reason = await this.enrollmentExclusion(message, data, now);
      if (reason) return reason;
    } else if (typeof data.courseId === 'string') {
      // رسالة عن معسكر بلا تسجيل محدد (تعويض، تحديث جلسة، مهمة معادة):
      // من انتهى وصوله لا يُدعى إلى ما لم يعد يستطيع فتحه.
      const enrollment = await this.prisma.enrollment.findUnique({
        where: { studentId_courseId: { studentId: message.userId, courseId: data.courseId } },
      });
      if (!isActiveEnrollment(enrollment, now)) return 'لا وصول نشط إلى المعسكر';
    }

    return (
      (await this.assignmentExclusion(message, data, now)) ??
      (await this.sessionExclusion(message, data, now)) ??
      (await this.eventExclusion(message, data))
    );
  }

  private async enrollmentExclusion(
    message: LifecycleMessage,
    data: Data,
    now: Date,
  ): Promise<string | null> {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: message.enrollmentId! },
    });
    if (!enrollment || enrollment.studentId !== message.userId || enrollment.deletedAt) {
      return 'التسجيل غير موجود';
    }
    if (enrollment.status === 'CANCELLED') return 'سُحب الوصول أو استُرد المبلغ';
    if ((enrollment.expiresAt?.toISOString() ?? undefined) !== (data.expiresAt ?? undefined)) {
      return 'تغيّر تاريخ نهاية الوصول';
    }
    const expired = !!enrollment.expiresAt && enrollment.expiresAt <= now;
    if (message.kind === 'expired') return expired ? null : 'لم ينتهِ الوصول';
    if (expired || enrollment.status === 'EXPIRED') return 'انتهى الوصول';
    if (EXPIRY_REMINDERS.has(message.kind)) return null;

    if (INACTIVITY_KINDS.has(message.kind)) {
      if (enrollment.progressPercent >= 100 || enrollment.status === 'COMPLETED') {
        return 'أكمل الطالب المعسكر';
      }
      const activity = (await lastLearningActivity(this.prisma, [enrollment])).get(enrollment.id);
      if ((activity?.toISOString() ?? undefined) !== (data.activityAt ?? undefined)) {
        return 'عاد الطالب إلى التعلّم';
      }
    }
    return null;
  }

  private async assignmentExclusion(message: LifecycleMessage, data: Data, now: Date): Promise<string | null> {
    if (typeof data.assignmentId !== 'string') return null;
    const assignment = await this.prisma.assignment.findUnique({
      where: { id: data.assignmentId },
      select: { deletedAt: true, dueAt: true },
    });
    if (!assignment || assignment.deletedAt) return 'حُذفت المهمة';
    const submission = await this.prisma.assignmentSubmission.findUnique({
      where: { assignmentId_studentId: { assignmentId: data.assignmentId, studentId: message.userId } },
      select: { status: true, submittedAt: true, reviewedAt: true },
    });
    if (message.kind === 'assignment_returned') {
      return submission?.status === 'RETURNED' &&
        submission.reviewedAt?.toISOString() === data.reviewedAt
        ? null
        : 'أعاد الطالب التسليم أو تغيّرت المراجعة';
    }
    if (assignment.dueAt?.toISOString() !== data.dueAt) return 'تغيّر موعد التسليم';
    if (submission?.submittedAt) return 'سلّم الطالب المهمة';
    if (message.kind === 'assignment_due' && (!assignment.dueAt || assignment.dueAt <= now)) {
      return 'مضى موعد التسليم — لا يُرسل تذكير قبل الموعد';
    }
    return null;
  }

  private async sessionExclusion(
    message: LifecycleMessage,
    data: Data,
    now: Date,
  ): Promise<string | null> {
    if (typeof data.sessionId !== 'string') return null;
    const session = await this.prisma.liveSession.findUnique({
      where: { id: data.sessionId },
      select: {
        deletedAt: true,
        status: true,
        startAt: true,
        recordingUrl: true,
        participants: { where: { studentId: message.userId }, select: { attended: true } },
      },
    });
    if (!session || session.deletedAt) return 'حُذفت الجلسة';
    const startAt = session.startAt.toISOString();
    switch (message.kind) {
      case 'session_reminder':
        if (session.status !== 'SCHEDULED') return 'لم تعد الجلسة مجدولة';
        if (startAt !== data.startAt || session.startAt <= now) return 'تغيّر موعد الجلسة';
        if (!session.participants.length) return 'ليس مشاركاً في الجلسة';
        return null;
      case 'session_replay':
        if (!session.recordingUrl) return 'سُحب التسجيل';
        if (session.participants.some((row) => row.attended)) return 'سُجِّل حضوره';
        return null;
      case 'session_updated':
        if (data.change === 'cancelled') {
          return session.status === 'CANCELLED' ? null : 'أُعيدت جدولة الجلسة بدل إلغائها';
        }
        // رسالة التغيير اللاحق تحمل الموعد الأحدث؛ هذه صارت قديمة.
        return session.status === 'SCHEDULED' && startAt === data.startAt
          ? null
          : 'تغيّرت الجلسة بعد هذا التحديث';
      default:
        return null;
    }
  }

  private async eventExclusion(message: LifecycleMessage, data: Data): Promise<string | null> {
    if (message.kind === 'payment_refunded' && typeof data.paymentId === 'string') {
      const payment = await this.prisma.payment.findUnique({
        where: { id: data.paymentId },
        select: { status: true },
      });
      return payment?.status === 'REFUNDED' ? null : 'لم تعد الدفعة مستردّة';
    }
    if (message.kind === 'support_update' && typeof data.ticketId === 'string') {
      const ticket = await this.prisma.supportTicket.findUnique({
        where: { id: data.ticketId },
        select: { userId: true },
      });
      return ticket?.userId === message.userId ? null : 'التذكرة غير متاحة';
    }
    return null;
  }
}
