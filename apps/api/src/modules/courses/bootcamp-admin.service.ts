import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { BootcampAdminAction, Prisma } from '@prisma/client';
import type { AuthUser } from '@etra/types';
import { PrismaService } from '../../database/prisma/prisma.service';
import { EnrollmentsService } from '../enrollments/enrollments.service';
import { activeEnrollmentWhere } from '../enrollments/enrollment-active';
import { MailService } from '../mail/mail.service';
import { NotificationsService } from '../notifications/notifications.service';

/**
 * أفعال الأدمن على معسكر: القفل وسحب الوصول والمراسلة.
 *
 * مفصولة عن `BootcampsService` عمداً — تلك يستدعيها مسار الدفع
 * (`ensurePurchasable` و`ensureRefundable`)، وحشو الكتابة الإدارية فيها يوسّع
 * سطح خطأٍ يمرّ عليه المال. هذه تُستدعى من لوحة الأدمن وحدها.
 *
 * كل فعل هنا يُكتب في `BootcampAdminAudit` بسببٍ إلزامي.
 */
@Injectable()
export class BootcampAdminService {
  private readonly logger = new Logger(BootcampAdminService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly enrollments: EnrollmentsService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
  ) {}

  /**
   * إقفال التسجيل الآن.
   *
   * لا عمود ولا حالة جديدة: `enrollmentClosesAt = now` هو بالضبط ما يقرؤه
   * `evaluateBootcamp` فيعيد `closedReason: 'ENROLLMENT_CLOSED'`، فينتشر القفل
   * من نفسه إلى صفحة المتجر وإلى `ensurePurchasable` في مسار الدفع. حالةٌ
   * ثانية تعني مصدرَي حقيقة يتناقضان يوماً ما.
   */
  async closeEnrollment(actor: AuthUser, courseId: string, reason: string) {
    const bootcamp = await this.getBootcampOrThrow(courseId);
    const now = new Date();
    if (bootcamp.enrollmentClosesAt && bootcamp.enrollmentClosesAt <= now) {
      throw new ConflictException('التسجيل مقفل أصلاً');
    }

    await this.prisma.course.update({
      where: { id: courseId },
      data: { enrollmentClosesAt: now },
    });
    await this.record(actor, courseId, 'ENROLLMENT_CLOSED', reason, {
      // القيمة السابقة تُحفظ ليعرف من يعيد الفتح ما الذي ألغاه القفل.
      previousEnrollmentClosesAt:
        bootcamp.enrollmentClosesAt?.toISOString() ?? null,
    });
    return { enrollmentClosesAt: now };
  }

  /**
   * إعادة فتح التسجيل: `enrollmentClosesAt = null` أي «لا موعد إغلاق».
   * تبقى المقاعد و«قريباً» تُغلقان بمعزل عن هذا — القفل هنا زمني وحده.
   */
  async reopenEnrollment(actor: AuthUser, courseId: string, reason: string) {
    const bootcamp = await this.getBootcampOrThrow(courseId);
    if (
      !bootcamp.enrollmentClosesAt ||
      bootcamp.enrollmentClosesAt > new Date()
    ) {
      throw new ConflictException('التسجيل مفتوح أصلاً');
    }

    await this.prisma.course.update({
      where: { id: courseId },
      data: { enrollmentClosesAt: null },
    });
    await this.record(actor, courseId, 'ENROLLMENT_REOPENED', reason, {
      previousEnrollmentClosesAt: bootcamp.enrollmentClosesAt.toISOString(),
    });
    return { enrollmentClosesAt: null };
  }

  /**
   * سحب وصول طالب بعينه. **لا يستردّ مالاً**: الاسترداد قرارٌ منفصل من شاشته،
   * وخلطهما هنا يعني أن أدمناً أراد منع مخالفٍ فأعاد له ثمن معسكرٍ حضره.
   */
  async revokeAccess(
    actor: AuthUser,
    courseId: string,
    enrollmentId: string,
    reason: string,
  ) {
    const bootcamp = await this.getBootcampOrThrow(courseId);
    const enrollment = await this.getEnrollmentOrThrow(courseId, enrollmentId);
    if (enrollment.status === 'CANCELLED') {
      throw new ConflictException('وصول هذا الطالب مسحوب أصلاً');
    }

    await this.enrollments.revokeAccess(
      enrollment.studentId,
      courseId,
      'سحب إداري',
    );
    await this.record(
      actor,
      courseId,
      'ACCESS_REVOKED',
      reason,
      { enrollmentId },
      enrollment.studentId,
    );

    /*
     * يُبلَّغ الطالب بالسبب نفسه الذي كتبه الأدمن. إخفاؤه يترك صاحبه يكتشف
     * المنع عند أول جلسة ولا يعرف بمن يتّصل.
     */
    await this.notify(
      enrollment.studentId,
      'سُحب وصولك عن المعسكر',
      `لم يعد وصولك إلى «${bootcamp.title}» متاحاً. السبب: ${reason}`,
      { courseId },
    );

    return { enrollmentId, status: 'CANCELLED' as const };
  }

  /** إعادة وصول سُحب — بتقدّم الطالب وحضوره السابقين كما كانا. */
  async restoreAccess(
    actor: AuthUser,
    courseId: string,
    enrollmentId: string,
    reason: string,
  ) {
    const bootcamp = await this.getBootcampOrThrow(courseId);
    const enrollment = await this.getEnrollmentOrThrow(courseId, enrollmentId);

    await this.enrollments.restoreAccess(enrollment.studentId, courseId);
    await this.record(
      actor,
      courseId,
      'ACCESS_RESTORED',
      reason,
      { enrollmentId },
      enrollment.studentId,
    );
    await this.notify(
      enrollment.studentId,
      'عاد وصولك إلى المعسكر',
      `أصبح وصولك إلى «${bootcamp.title}» متاحاً من جديد.`,
      { courseId },
    );

    return { enrollmentId, status: 'ACTIVE' as const };
  }

  /**
   * مراسلة مسجّلي المعسكر: إشعارٌ داخل المنصة لكلٍّ، وبريدٌ على أثره.
   *
   * الإشعار أولاً والبريد بعده: البريد قد لا يكون مهيّأً أصلاً
   * (`MailService.isConfigured`)، وإسقاطُ الرسالة كلها لأجله يعني ألّا يصل
   * شيءٌ حين كان يكفي أن يصل نصفه. ولذلك يُبتلع خطأ البريد ويُسجَّل عدد ما فشل.
   */
  async announce(
    actor: AuthUser,
    courseId: string,
    input: { subject: string; body: string },
  ) {
    const bootcamp = await this.getBootcampOrThrow(courseId);
    // من انتهت مدة وصوله لا يُراسَل عن معسكر لم يعد يستطيع دخوله.
    const recipients = await this.prisma.enrollment.findMany({
      where: { courseId, ...activeEnrollmentWhere() },
      select: { student: { select: { id: true, email: true, fullName: true } } },
    });
    if (!recipients.length) {
      throw new ConflictException('لا مسجّلين في هذا المعسكر');
    }

    let mailed = 0;
    for (const { student } of recipients) {
      await this.notify(student.id, input.subject, input.body, {
        courseId,
        kind: 'BOOTCAMP_ANNOUNCEMENT',
      });
      try {
        const sent = await this.mail.send({
          to: student.email,
          subject: `${bootcamp.title} — ${input.subject}`,
          text: input.body,
          html: announcementHtml(bootcamp.title, input.subject, input.body),
        });
        if (sent) mailed += 1;
      } catch (error) {
        this.logger.warn(
          `تعذّر إرسال إعلان المعسكر إلى ${student.id}: ${String(error)}`,
        );
      }
    }

    await this.record(actor, courseId, 'ANNOUNCEMENT_SENT', input.subject, {
      recipients: recipients.length,
      mailed,
    });

    return { recipients: recipients.length, mailed };
  }

  /** سجلّ أفعال هذا المعسكر — الأحدث أولاً. */
  async auditTrail(courseId: string) {
    return this.prisma.bootcampAdminAudit.findMany({
      where: { courseId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        action: true,
        reason: true,
        metadata: true,
        createdAt: true,
        actor: { select: { id: true, fullName: true } },
        student: { select: { id: true, fullName: true } },
      },
    });
  }

  // ───────────────────────────── داخلي ─────────────────────────────

  private async getBootcampOrThrow(courseId: string) {
    const bootcamp = await this.prisma.course.findFirst({
      where: { id: courseId, kind: 'BOOTCAMP', deletedAt: null },
      select: { id: true, title: true, enrollmentClosesAt: true },
    });
    if (!bootcamp) throw new NotFoundException('المعسكر غير موجود');
    return bootcamp;
  }

  /**
   * التسجيل يُقرأ بمعرّفه **ومعرّف معسكره** معاً: بدون الثاني يستطيع نداءٌ
   * على معسكر أن يسحب وصولاً عن معسكر آخر بتمرير معرّف تسجيلٍ غريب.
   */
  private async getEnrollmentOrThrow(courseId: string, enrollmentId: string) {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { id: enrollmentId, courseId, deletedAt: null },
      select: { id: true, studentId: true, status: true },
    });
    if (!enrollment) throw new NotFoundException('التسجيل غير موجود');
    return enrollment;
  }

  private record(
    actor: AuthUser,
    courseId: string,
    action: BootcampAdminAction,
    reason: string,
    metadata?: Prisma.InputJsonValue,
    studentId?: string,
  ) {
    return this.prisma.bootcampAdminAudit.create({
      data: { courseId, actorId: actor.id, action, reason, metadata, studentId },
    });
  }

  /** الإشعار خدمةٌ مساعدة: فشلُه لا يُبطل الفعل الذي تمّ في القاعدة. */
  private async notify(
    userId: string,
    title: string,
    message: string,
    data: Prisma.InputJsonValue,
  ) {
    try {
      await this.notifications.create({
        userId,
        type: 'COURSE_UPDATE',
        title,
        message,
        data,
      });
    } catch (error) {
      this.logger.warn(`تعذّر إشعار ${userId}: ${String(error)}`);
    }
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function announcementHtml(
  bootcampTitle: string,
  subject: string,
  body: string,
): string {
  // نصّ الأدمن يُهرَّب: عنوانٌ فيه `<` يكسر الرسالة، وفيه وسمٌ يحقنها.
  const paragraphs = body
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br />')}</p>`)
    .join('');
  return `<div dir="rtl" style="font-family:system-ui,sans-serif;line-height:1.8">
  <h2>${escapeHtml(subject)}</h2>
  ${paragraphs}
  <hr />
  <p style="color:#666;font-size:14px">وصلتك هذه الرسالة لأنك مسجَّل في «${escapeHtml(bootcampTitle)}» على منصّة إترا.</p>
</div>`;
}
