import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { Course } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  evaluateBootcamp,
  type BootcampAvailability,
} from './bootcamp-status';
import { toPublicCourse, type PublicCourseView } from './courses.service';

type BootcampCourseView = PublicCourseView &
  Partial<Pick<Course, 'discordUrl' | 'createdById' | 'streampayProductId'>>;

/** معسكر بحالته المحسوبة كما تُعرض في القائمة والصفحة العامة. */
export interface BootcampView extends BootcampAvailability {
  course: BootcampCourseView;
  seatsTaken: number;
  /** نبذة المرشد تصل معه لعرضها في الصفحة العامة — تُكتب من لوحة الأدمن. */
  mentor: {
    id: string;
    fullName: string;
    avatarUrl: string | null;
    bio: string | null;
    /**
     * هل نشر الأدمن ملفّه في صفحة «مرشدو إترا»؟ ارتباطه بالمعسكر لا يكفي:
     * صفحة المرشدين لا تسرد إلا من نُشر صراحةً.
     */
    publishedOnLanding: boolean;
  } | null;
  /** لا يُكشف إلا لمن اشترى — انظر `revealJoinLink`. */
  discordUrl?: string | null;
}

const MENTOR_SELECT = {
  select: {
    id: true,
    fullName: true,
    avatarUrl: true,
    bio: true,
    mentorPublishedAt: true,
  },
} as const;

/** صفّ المرشد كما تُرجعه Prisma بـ`MENTOR_SELECT` — قبل ترجمته للعرض. */
type MentorRow = {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  bio: string | null;
  mentorPublishedAt: Date | null;
};

function toMentorView(mentor: MentorRow | null): BootcampView['mentor'] {
  if (!mentor) return null;
  const { mentorPublishedAt, ...rest } = mentor;
  return { ...rest, publishedOnLanding: mentorPublishedAt !== null };
}

@Injectable()
export class BootcampsService {
  private readonly logger = new Logger(BootcampsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /** المعسكرات المنشورة — أقربها بداية أولاً، وغير المجدولة في الآخر. */
  async listPublished(): Promise<BootcampView[]> {
    const bootcamps = await this.prisma.course.findMany({
      where: { kind: 'BOOTCAMP', status: 'PUBLISHED', deletedAt: null },
      include: { mentor: MENTOR_SELECT },
      orderBy: [{ startsAt: 'asc' }, { createdAt: 'desc' }],
    });

    const counts = await this.seatsTakenFor(bootcamps.map((b) => b.id));
    return bootcamps.map((b) => this.toView(b, counts.get(b.id) ?? 0, false));
  }

  async getBySlug(slug: string, viewerId?: string): Promise<BootcampView> {
    const bootcamp = await this.prisma.course.findFirst({
      where: { slug, kind: 'BOOTCAMP', status: 'PUBLISHED', deletedAt: null },
      include: { mentor: MENTOR_SELECT },
    });
    if (!bootcamp) throw new NotFoundException('المعسكر غير موجود');

    const [counts, enrolled] = await Promise.all([
      this.seatsTakenFor([bootcamp.id]),
      viewerId ? this.isEnrolled(viewerId, bootcamp.id) : Promise.resolve(false),
    ]);

    return this.toView(bootcamp, counts.get(bootcamp.id) ?? 0, enrolled);
  }

  /**
   * يمنع بيع مقعد غير موجود — **قبل إنشاء الدفعة فقط**.
   *
   * لا يُنادى عند التسوية عمداً: هناك يكون المال قد أُخذ فعلاً، ورمي استثناء
   * يعني عميلاً دفع ولم يحصل على شيء. حالة التسوية يعالجها
   * `noteOversellAtSettlement` أدناه بالتسجيل والإشعار لا بالمنع.
   */
  async ensurePurchasable(courseId: string): Promise<void> {
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null },
      select: {
        kind: true,
        seats: true,
        startsAt: true,
        endsAt: true,
        enrollmentClosesAt: true,
        deliveryMode: true,
        comingSoon: true,
      },
    });
    if (!course) throw new NotFoundException('المعسكر غير موجود');
    if (course.kind !== 'BOOTCAMP') return;

    const taken = (await this.seatsTakenFor([courseId])).get(courseId) ?? 0;
    const availability = evaluateBootcamp(course, taken);
    if (availability.enrollmentOpen) return;

    throw new BadRequestException(
      availability.closedReason === 'COMING_SOON'
        ? 'لم يُفتح التسجيل في هذا المعسكر بعد'
        : availability.closedReason === 'SOLD_OUT'
          ? 'اكتملت مقاعد هذا المعسكر'
          : 'أُغلق التسجيل في هذا المعسكر',
    );
  }

  /**
   * تجاوز السعة عند التسوية: يُسجَّل ويُشعَر به الأدمن، **ولا يُرمى أبداً**.
   *
   * بين الضغط على «ادفع» والعودة من البوابة تمرّ دقائق قد يُباع فيها آخر مقعد
   * لغيره. والقرار أن يُمنح الوصول على أي حال: المال أُخذ، ومقعد زائد في معسكر
   * أونلاين مشكلة إدارية صغيرة، أمّا أخذ المال بلا وصول فكارثة ثقة.
   *
   * ولأن النتيجة إشعار لا منع، **فلا حاجة لقفل ولا معاملة**: تسويتان متزامنتان
   * تُشعران معاً، وهو مقبول. هذا هو سبب صحّة النسخة البسيطة.
   */
  async noteOversellAtSettlement(
    courseId: string,
    studentId: string,
  ): Promise<void> {
    try {
      const course = await this.prisma.course.findFirst({
        where: { id: courseId, deletedAt: null },
        select: {
          kind: true,
          title: true,
          seats: true,
          startsAt: true,
          endsAt: true,
          enrollmentClosesAt: true,
          deliveryMode: true,
          comingSoon: true,
        },
      });
      if (!course || course.kind !== 'BOOTCAMP') return;

      const taken = (await this.seatsTakenFor([courseId])).get(courseId) ?? 0;
      const availability = evaluateBootcamp(course, taken);
      if (availability.enrollmentOpen) return;

      const reason =
        availability.closedReason === 'COMING_SOON'
          ? 'أُعيد إلى «قريباً»'
          : availability.closedReason === 'SOLD_OUT'
            ? 'اكتملت المقاعد'
            : 'أُغلق التسجيل';
      await this.notifications.notifyAdmins({
        type: 'SYSTEM',
        title: 'تسجيل يتجاوز سعة معسكر',
        message:
          `اكتملت تسوية دفعة لمعسكر «${course.title}» بعد أن ${reason}. ` +
          'مُنح المتعلّم وصوله لأن الدفعة تمّت — راجع السعة.',
        data: { courseId, studentId, seatsTaken: taken },
      });
    } catch (error) {
      // لا يُفشل التسوية بحال: الإشعار مساعِد لا شرط لمنح الوصول.
      this.logger.error(`تعذّر فحص سعة المعسكر ${courseId}: ${String(error)}`);
    }
  }

  /**
   * الاسترداد قبل بدء المعسكر فقط: المقعد حُجز وحُرم منه غيره، والجلسة
   * المباشرة لا تُستعاد بعد حضورها. الدورات المسجّلة لا يمسّها هذا القيد.
   */
  async ensureRefundable(courseId: string | null): Promise<void> {
    if (await this.hasStarted(courseId)) {
      throw new BadRequestException(
        'لا يُستردّ مبلغ معسكر بدأ فعلاً — الاسترداد متاح قبل موعد الانطلاق.',
      );
    }
  }

  /**
   * هل انطلق المعسكر؟ سؤالٌ مفصول عن الرمي لأن لوحة الأدمن تحتاج الجواب
   * **لتعرضه** قبل القرار وتسجّله في دفتر التدقيق، لا لتُمنع به. دالة ترمي
   * وحدها تُجبر مناديها على `try/catch` ليقرأ حقيقة بسيطة.
   *
   * `false` لدفعة بلا دورة أو لدورة محذوفة: لا معسكر ثمّة كي ينطلق.
   */
  async hasStarted(courseId: string | null): Promise<boolean> {
    if (!courseId) return false;
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null },
      select: { kind: true, startsAt: true, endsAt: true, enrollmentClosesAt: true, seats: true },
    });
    if (!course || course.kind !== 'BOOTCAMP') return false;

    return !evaluateBootcamp(course, 0).refundable;
  }

  /** رابط الدخول لا يُكشف إلا لمن اشترى: رابط عام يعني حضوراً بلا دفع. */
  async revealJoinLink(courseId: string, studentId: string): Promise<string | null> {
    const [course, enrolled] = await Promise.all([
      this.prisma.course.findFirst({
        where: { id: courseId, deletedAt: null },
        select: { discordUrl: true },
      }),
      this.isEnrolled(studentId, courseId),
    ]);
    return enrolled ? (course?.discordUrl ?? null) : null;
  }


  // ─────────────────────────── لوحات الأدوار ───────────────────────────

  /** معسكرات الطالب المشتراة — تُعرض في لوحته بجانب دوراته. */
  async listMine(studentId: string): Promise<BootcampView[]> {
    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        studentId,
        deletedAt: null,
        status: { in: ['ACTIVE', 'COMPLETED'] },
        course: { kind: 'BOOTCAMP', deletedAt: null },
      },
      select: { courseId: true },
    });
    if (!enrollments.length) return [];

    const ids = enrollments.map((e) => e.courseId);
    const [bootcamps, counts] = await Promise.all([
      this.prisma.course.findMany({
        where: { id: { in: ids } },
        include: { mentor: MENTOR_SELECT },
        orderBy: { startsAt: 'asc' },
      }),
      this.seatsTakenFor(ids),
    ]);
    return bootcamps.map((b) => this.toView(b, counts.get(b.id) ?? 0, true));
  }

  /**
   * صفحة المعسكر للطالب المشترك: الجلسات بمواعيدها وتسجيلاتها ورابط الدخول.
   *
   * التسجيل يُعرض لكل من اشترى بلا شرط حضور — من فاتته الجلسة يتابعها، وهذا
   * أصل الوعد الذي بيع له.
   */
  async enrolledDetail(courseId: string, studentId: string) {
    if (!(await this.isEnrolled(studentId, courseId))) {
      throw new ForbiddenException('لم تشترك في هذا المعسكر');
    }
    const bootcamp = await this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null },
      include: { mentor: MENTOR_SELECT },
    });
    if (!bootcamp) throw new NotFoundException('المعسكر غير موجود');

    const sessions = await this.prisma.liveSession.findMany({
      where: { courseId, deletedAt: null },
      orderBy: { startAt: 'asc' },
      select: {
        id: true,
        title: true,
        description: true,
        startAt: true,
        endAt: true,
        status: true,
        summary: true,
        recordingUrl: true,
        meetingUrl: true,
      },
    });

    const taken = (await this.seatsTakenFor([courseId])).get(courseId) ?? 0;
    return {
      ...this.toView(bootcamp, taken, true),
      sessions,
      // رابط الجلسة إن وُجد، وإلا رابط المعسكر العام
      joinUrl: bootcamp.discordUrl,
    };
  }

  /** معسكرات المرشد المسنَد إليه — لا معسكرات غيره. */
  async listForMentor(mentorId: string): Promise<BootcampView[]> {
    const bootcamps = await this.prisma.course.findMany({
      where: {
        kind: 'BOOTCAMP',
        deletedAt: null,
        OR: [{ mentorId }, { createdById: mentorId }],
      },
      include: { mentor: MENTOR_SELECT },
      orderBy: { startsAt: 'asc' },
    });
    const counts = await this.seatsTakenFor(bootcamps.map((b) => b.id));
    return bootcamps.map((b) => this.toView(b, counts.get(b.id) ?? 0, true));
  }

  /** كل المعسكرات للأدمن — المسودّات والمؤرشفة معها. */
  async listForAdmin(): Promise<BootcampView[]> {
    const bootcamps = await this.prisma.course.findMany({
      where: { kind: 'BOOTCAMP', deletedAt: null },
      include: { mentor: MENTOR_SELECT },
      orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
    });
    const counts = await this.seatsTakenFor(bootcamps.map((b) => b.id));
    return bootcamps.map((b) => this.toView(b, counts.get(b.id) ?? 0, true));
  }

  /** المسجّلون في معسكر بحضورهم — يقرؤها الأدمن قبل إصدار الشهادات. */
  async participants(courseId: string) {
    const [course, enrollments, sessions] = await Promise.all([
      this.prisma.course.findUnique({
        where: { id: courseId },
        select: { isFree: true, price: true },
      }),
      this.prisma.enrollment.findMany({
        where: {
          courseId,
          deletedAt: null,
          status: { in: ['ACTIVE', 'COMPLETED'] },
        },
        select: {
          id: true,
          student: { select: { id: true, fullName: true, email: true } },
        },
      }),
      this.prisma.liveSession.findMany({
        where: { courseId, deletedAt: null, status: 'COMPLETED' },
        select: { participants: { select: { studentId: true, attended: true } } },
      }),
    ]);

    /*
     * المعسكر المجاني: كل مسجّل دفع صفراً وهو بالتعريف مدفوع.
     * المعسكر المدفوع: نبحث عن دفعة `PAID` للطالب على هذا المعسكر بالذات.
     * غياب الدفعة لا يعني بالضرورة احتيالاً — قد يكون اشترك قبل أن يُضاف السعر
     * أو عبر إضافة يدوية — لكن الأدمن يرى المعلومة ويقرّر.
     */
    const courseIsFree = !course || course.isFree || Number(course.price) === 0;
    let paidStudentIds = new Set<string>();
    if (!courseIsFree && enrollments.length > 0) {
      const studentIds = enrollments.map((e) => e.student.id);
      const payments = await this.prisma.payment.findMany({
        where: {
          courseId,
          userId: { in: studentIds },
          status: 'PAID',
        },
        select: { userId: true },
      });
      paidStudentIds = new Set(payments.map((p) => p.userId));
    }

    const total = sessions.length;
    const attendedBy = new Map<string, number>();
    for (const session of sessions) {
      for (const p of session.participants) {
        if (p.attended) {
          attendedBy.set(p.studentId, (attendedBy.get(p.studentId) ?? 0) + 1);
        }
      }
    }

    return enrollments.map((enrollment) => {
      const attended = attendedBy.get(enrollment.student.id) ?? 0;
      return {
        enrollmentId: enrollment.id,
        student: enrollment.student,
        attended,
        totalSessions: total,
        // النسبة تُحسب هنا لا في الواجهة: قرار الشهادة يُبنى عليها.
        attendanceRate: total ? Math.round((attended / total) * 100) : 0,
        /*
         * هل دفع هذا الطالب ثمن المعسكر؟ للمجاني دائماً true.
         * للمدفوع: true فقط إن وُجدت دفعة PAID باسمه على هذا المعسكر.
         * يعرضها الأدمن قبل قرار إصدار الشهادة.
         */
        hasPaid: courseIsFree || paidStudentIds.has(enrollment.student.id),
      };
    });
  }

  private async isEnrolled(studentId: string, courseId: string): Promise<boolean> {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: {
        studentId,
        courseId,
        deletedAt: null,
        status: { in: ['ACTIVE', 'COMPLETED'] },
      },
      select: { id: true },
    });
    return Boolean(enrollment);
  }

  /**
   * المقاعد المشغولة = التسجيلات الحيّة. تُحسب بتجميعة واحدة لكل القائمة
   * بدل استعلام لكل معسكر (N+1 على صفحة المتجر).
   */
  private async seatsTakenFor(courseIds: string[]): Promise<Map<string, number>> {
    if (!courseIds.length) return new Map();
    const rows = await this.prisma.enrollment.groupBy({
      by: ['courseId'],
      where: {
        courseId: { in: courseIds },
        deletedAt: null,
        status: { in: ['ACTIVE', 'COMPLETED'] },
      },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.courseId, row._count._all]));
  }

  private toView(
    course: Course & { mentor: MentorRow | null },
    seatsTaken: number,
    canSeePrivate: boolean,
  ): BootcampView {
    const { mentor, ...courseWithoutMentor } = course;
    return {
      ...evaluateBootcamp(course, seatsTaken),
      course: canSeePrivate
        ? courseWithoutMentor
        : toPublicCourse(courseWithoutMentor),
      seatsTaken,
      mentor: toMentorView(mentor),
      ...(canSeePrivate ? { discordUrl: course.discordUrl } : {}),
    };
  }
}
