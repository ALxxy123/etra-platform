import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Course } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  evaluateBootcamp,
  type BootcampAvailability,
} from './bootcamp-status';

/** معسكر بحالته المحسوبة كما تُعرض في القائمة والصفحة العامة. */
export interface BootcampView extends BootcampAvailability {
  course: Course;
  seatsTaken: number;
  mentor: { id: string; fullName: string; avatarUrl: string | null } | null;
  /** لا يُكشف إلا لمن اشترى — انظر `revealJoinLink`. */
  discordUrl: string | null;
}

const MENTOR_SELECT = {
  select: { id: true, fullName: true, avatarUrl: true },
} as const;

@Injectable()
export class BootcampsService {
  constructor(private readonly prisma: PrismaService) {}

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
   * يمنع بيع مقعد غير موجود.
   *
   * ⚠️ يُستدعى قبل إنشاء الدفعة **وعند تسويتها**: بين الضغط على «ادفع»
   * والعودة من البوابة تمرّ دقائق قد يُباع فيها آخر مقعد لغيره. الفحص مرة
   * واحدة عند البدء يترك بابين مفتوحين لبيع المقعد نفسه مرّتين.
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
      },
    });
    if (!course) throw new NotFoundException('المعسكر غير موجود');
    if (course.kind !== 'BOOTCAMP') return;

    const taken = (await this.seatsTakenFor([courseId])).get(courseId) ?? 0;
    const availability = evaluateBootcamp(course, taken);
    if (availability.enrollmentOpen) return;

    throw new BadRequestException(
      availability.closedReason === 'SOLD_OUT'
        ? 'اكتملت مقاعد هذا المعسكر'
        : 'أُغلق التسجيل في هذا المعسكر',
    );
  }

  /**
   * الاسترداد قبل بدء المعسكر فقط: المقعد حُجز وحُرم منه غيره، والجلسة
   * المباشرة لا تُستعاد بعد حضورها. الدورات المسجّلة لا يمسّها هذا القيد.
   */
  async ensureRefundable(courseId: string | null): Promise<void> {
    if (!courseId) return;
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null },
      select: { kind: true, startsAt: true, endsAt: true, enrollmentClosesAt: true, seats: true },
    });
    if (!course || course.kind !== 'BOOTCAMP') return;

    if (!evaluateBootcamp(course, 0).refundable) {
      throw new BadRequestException(
        'لا يُستردّ مبلغ معسكر بدأ فعلاً — الاسترداد متاح قبل موعد الانطلاق.',
      );
    }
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
    course: Course & { mentor: BootcampView['mentor'] },
    seatsTaken: number,
    enrolled: boolean,
  ): BootcampView {
    const { mentor, ...rest } = course;
    return {
      ...evaluateBootcamp(course, seatsTaken),
      course: rest as Course,
      seatsTaken,
      mentor,
      discordUrl: enrolled ? course.discordUrl : null,
    };
  }
}
