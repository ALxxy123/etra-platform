import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { AnnouncementDeliveryStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { activeEnrollmentWhere } from '../enrollments/enrollment-active';
import { MailService } from '../mail/mail.service';
import type { MentorMessageContent } from './dto/mentor-message.dto';
import { mentorMessageEmail } from './mentor-message.template';

/** سقف الرسائل لكل معسكر في ٢٤ ساعة — بريد المرشد يبقى مهمّاً لا ضجيجاً. */
export const MAX_MESSAGES_PER_COURSE_PER_DAY = 5;
/** أقصر فاصل بين رسالتين لمعسكر واحد — ضغطتان متتاليتان لا تصيران رسالتين. */
export const MIN_GAP_MS = 2 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export type MentorMessageState = 'SENDING' | 'SENT' | 'PARTIAL';

/**
 * مراسلة المرشد لمشتركي معسكره بالبريد.
 *
 * الحدود:
 * - **مرشد المعسكر وحده** (`course.mentorId`)، لا من أنشأه ولا مرشد آخر.
 * - **المشتركون النشطون وحدهم** — تعريف «النشط» الواحد (`activeEnrollmentWhere`):
 *   من استُرد ماله أو انتهى وصوله ليس من طلاب المعسكر.
 * - حساب نشط ببريد مؤكَّد، ويُعاد الفحص لحظة الإرسال في المُرسِل.
 * - الإرسال عبر صندوق صادر: الطلب يُنشئ الصفوف ويعود فوراً.
 */
@Injectable()
export class MentorMessagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  /** معسكرات المرشد مع عدد من تصلهم الرسالة الآن. */
  async bootcamps(mentorId: string) {
    const courses = await this.prisma.course.findMany({
      where: { kind: 'BOOTCAMP', deletedAt: null, mentorId },
      select: { id: true, title: true, status: true, startsAt: true, endsAt: true },
      orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
    });
    const audiences = await Promise.all(
      courses.map((course) => this.audienceCounts(course.id)),
    );
    return courses.map((course, index) => ({ ...course, ...audiences[index] }));
  }

  async audience(mentorId: string, courseId: string) {
    await this.ownedBootcamp(mentorId, courseId);
    return this.audienceCounts(courseId);
  }

  /** نسخة تجربة إلى بريد المرشد نفسه — يرى الرسالة كما سيراها طلابه. */
  async sendTest(mentorId: string, courseId: string, content: MentorMessageContent) {
    const course = await this.ownedBootcamp(mentorId, courseId);
    this.assertMailConfigured();
    const mentor = await this.mentor(mentorId);
    const accepted = await this.mail.send(
      mentorMessageEmail({
        to: mentor.email,
        recipientName: mentor.fullName,
        mentorName: mentor.fullName,
        courseId: course.id,
        courseTitle: course.title,
        subject: content.subject,
        body: content.body,
        test: true,
      }),
    );
    if (!accepted) {
      throw new ServiceUnavailableException('تعذّر إرسال نسخة التجربة — حاول بعد قليل');
    }
    return { sentTo: mentor.email };
  }

  async send(
    mentorId: string,
    courseId: string,
    content: MentorMessageContent,
    now = new Date(),
  ) {
    await this.ownedBootcamp(mentorId, courseId);
    this.assertMailConfigured();

    return this.prisma.$transaction(async (tx) => {
      // قفل المعسكر يسلسل إرسالين متزامنين فلا يتجاوزان السقف معاً.
      await tx.$queryRaw`SELECT id FROM courses WHERE id = ${courseId}::uuid FOR UPDATE`;
      await assertWithinLimits(tx, courseId, now);

      const recipients = await tx.enrollment.findMany({
        where: eligibleEnrollmentWhere(courseId, now),
        select: { studentId: true },
        distinct: ['studentId'],
      });
      if (!recipients.length) {
        throw new BadRequestException('لا يوجد في المعسكر طلاب نشطون ببريد مؤكَّد لتصلهم الرسالة');
      }

      const message = await tx.mentorBootcampMessage.create({
        data: {
          mentorId,
          courseId,
          subject: content.subject,
          body: content.body,
          recipientCount: recipients.length,
        },
      });
      await tx.mentorBootcampMessageDelivery.createMany({
        data: recipients.map((row) => ({ messageId: message.id, userId: row.studentId })),
        skipDuplicates: true,
      });
      return {
        id: message.id,
        recipientCount: recipients.length,
        createdAt: message.createdAt,
        state: 'SENDING' as MentorMessageState,
      };
    });
  }

  /** الرسائل المرسلة — للمرشد صاحبها وحده. */
  async history(mentorId: string, courseId?: string) {
    if (courseId) await this.ownedBootcamp(mentorId, courseId);
    const rows = await this.prisma.mentorBootcampMessage.findMany({
      where: { mentorId, ...(courseId ? { courseId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { course: { select: { id: true, title: true } } },
    });
    const pending = await this.pendingCounts(rows.map((row) => row.id));
    return rows.map((row) => ({
      id: row.id,
      course: row.course,
      subject: row.subject,
      body: row.body,
      recipientCount: row.recipientCount,
      sentCount: row.sentCount,
      failedCount: row.failedCount,
      skippedCount: row.skippedCount,
      pendingCount: pending.get(row.id) ?? 0,
      createdAt: row.createdAt,
      state: messageState(pending.get(row.id) ?? 0, row.failedCount),
    }));
  }

  private async audienceCounts(courseId: string) {
    const now = new Date();
    const [enrolled, reachable] = await Promise.all([
      this.prisma.enrollment.count({ where: { courseId, ...activeEnrollmentWhere(now) } }),
      this.prisma.enrollment.count({ where: eligibleEnrollmentWhere(courseId, now) }),
    ]);
    return { enrolledCount: enrolled, reachableCount: reachable };
  }

  private async pendingCounts(ids: string[]): Promise<Map<string, number>> {
    if (!ids.length) return new Map();
    const rows = await this.prisma.mentorBootcampMessageDelivery.groupBy({
      by: ['messageId'],
      where: { messageId: { in: ids }, status: { in: ['PENDING', 'SENDING'] } },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.messageId, row._count._all]));
  }

  private async ownedBootcamp(mentorId: string, courseId: string) {
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, kind: 'BOOTCAMP', deletedAt: null, mentorId },
      select: { id: true, title: true },
    });
    // ٤٠٤ لا ٤٠٣: لا يُكشف وجود معسكر لا يرشده.
    if (!course) throw new NotFoundException('المعسكر غير موجود أو غير مسند إليك');
    return course;
  }

  private async mentor(mentorId: string) {
    const mentor = await this.prisma.user.findUnique({
      where: { id: mentorId },
      select: { email: true, fullName: true },
    });
    if (!mentor) throw new NotFoundException('الحساب غير موجود');
    return mentor;
  }

  private assertMailConfigured() {
    if (!this.mail.isConfigured) {
      throw new ServiceUnavailableException('البريد غير مهيّأ في المنصة حالياً — تواصل مع الإدارة');
    }
  }
}

/** المستلم المؤهَّل: تسجيل نشط وحساب نشط ببريد مؤكَّد. */
export function eligibleEnrollmentWhere(
  courseId: string,
  now = new Date(),
): Prisma.EnrollmentWhereInput {
  return {
    courseId,
    ...activeEnrollmentWhere(now),
    student: { deletedAt: null, status: 'ACTIVE', emailVerifiedAt: { not: null } },
  };
}

async function assertWithinLimits(
  tx: Prisma.TransactionClient,
  courseId: string,
  now: Date,
) {
  const recent = await tx.mentorBootcampMessage.findMany({
    where: { courseId, createdAt: { gt: new Date(now.getTime() - DAY_MS) } },
    select: { createdAt: true },
    orderBy: { createdAt: 'desc' },
  });
  const last = recent[0];
  if (last && now.getTime() - last.createdAt.getTime() < MIN_GAP_MS) {
    throw new HttpException(
      'أُرسلت رسالة لهذا المعسكر قبل لحظات — انتظر دقيقتين قبل رسالة جديدة',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
  if (recent.length >= MAX_MESSAGES_PER_COURSE_PER_DAY) {
    throw new HttpException(
      `بلغت حد ${MAX_MESSAGES_PER_COURSE_PER_DAY} رسائل لهذا المعسكر خلال ٢٤ ساعة`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

export function messageState(pending: number, failed: number): MentorMessageState {
  if (pending > 0) return 'SENDING';
  return failed > 0 ? 'PARTIAL' : 'SENT';
}

/** يُستدعى داخل معاملة بعد تغيير حالات المستلمين. */
export async function refreshMentorMessageCounters(
  tx: Prisma.TransactionClient,
  messageId: string,
) {
  const counts = await tx.mentorBootcampMessageDelivery.groupBy({
    by: ['status'],
    where: { messageId },
    _count: { _all: true },
  });
  const count = (status: AnnouncementDeliveryStatus) =>
    counts.find((row) => row.status === status)?._count._all ?? 0;
  await tx.mentorBootcampMessage.updateMany({
    where: { id: messageId },
    data: {
      sentCount: count('SENT'),
      failedCount: count('FAILED'),
      skippedCount: count('SKIPPED'),
    },
  });
}
