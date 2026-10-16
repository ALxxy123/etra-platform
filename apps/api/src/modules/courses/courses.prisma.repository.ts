import { Injectable } from '@nestjs/common';
import type { Course, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  activeEnrollmentWhere,
  earliestActiveTimedExpiry,
} from '../enrollments/enrollment-active';
import type {
  CourseWithCategory,
  ICoursesRepository,
  MentorHandoverPreview,
  MentorHandoverResult,
} from './courses.repository';

/**
 * التسجيلات التي تتبع مرشد الدورة: من كان مع السابق أو بلا مرشد. الإسناد
 * الفردي لمرشد ثالث (`assignMentor` بدورة محدّدة) قرارٌ مستقلّ لا يُمسّ.
 */
export function handoverEnrollmentsWhere(
  courseId: string,
  fromMentorId: string | null,
): Prisma.EnrollmentWhereInput {
  return {
    courseId,
    OR: [{ mentorId: fromMentorId }, { mentorId: null }],
  };
}

/**
 * جلسات الدورة التي تنتقل مع المرشد: مجدولة ولم تنتهِ بعد. المكتملة والملغاة
 * والتي مضى وقتها تبقى لمن قدّمها — نسبتها إليه تاريخ، ونشر تسجيلها حقّه.
 */
export function futureCourseSessionsWhere(
  courseId: string,
  toMentorId: string,
  now: Date,
): Prisma.LiveSessionWhereInput {
  return {
    courseId,
    deletedAt: null,
    status: 'SCHEDULED',
    endAt: { gt: now },
    mentorId: { not: toMentorId },
  };
}

@Injectable()
export class PrismaCoursesRepository implements ICoursesRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string): Promise<Course | null> {
    return this.prisma.course.findFirst({ where: { id, deletedAt: null } });
  }

  findBySlug(slug: string): Promise<Course | null> {
    return this.prisma.course.findFirst({ where: { slug, deletedAt: null } });
  }

  earliestActiveTimedEnrollmentExpiry(
    courseId: string,
    now: Date,
  ): Promise<Date | null> {
    return earliestActiveTimedExpiry(this.prisma, courseId, now);
  }

  create(data: Prisma.CourseCreateInput): Promise<Course> {
    return this.prisma.course.create({ data });
  }

  update(id: string, data: Prisma.CourseUpdateInput): Promise<Course> {
    return this.prisma.course.update({ where: { id }, data });
  }

  findPartnersForLinking(
    ids: string[],
  ): Promise<Array<{ id: string; archivedAt: Date | null }>> {
    if (!ids.length) return Promise.resolve([]);
    return this.prisma.partner.findMany({
      where: { id: { in: ids } },
      select: { id: true, archivedAt: true },
    });
  }

  async linkedPartnerIds(courseId: string): Promise<string[]> {
    const rows = await this.prisma.coursePartner.findMany({
      where: { courseId },
      select: { partnerId: true },
    });
    return rows.map((row) => row.partnerId);
  }

  /**
   * معاملة واحدة: لو نجح تغيير المرشد وفشل نقل التسجيلات أو الجلسات لبقي
   * الطلاب أو الجدول عند مرشدٍ لم يعد يملك الدورة. الملغاة تُنقل أيضاً —
   * إعادة الوصول تُحييها، فبقاؤها عند القديم يعيد العيب نفسه لاحقاً.
   */
  updateWithMentorHandover(
    id: string,
    data: Prisma.CourseUpdateInput,
    mentorId: string | null,
  ): Promise<MentorHandoverResult> {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const before = await tx.course.findUniqueOrThrow({
        where: { id },
        select: { mentorId: true },
      });
      const course = await tx.course.update({ where: { id }, data });
      const moved = { enrollments: 0, sessions: 0 };
      if (before.mentorId === mentorId) return { course, moved };

      moved.enrollments = (
        await tx.enrollment.updateMany({
          where: handoverEnrollmentsWhere(id, before.mentorId),
          data: { mentorId },
        })
      ).count;
      // `LiveSession.mentorId` إلزامي: إلغاء الإسناد لا يجد من يستلم الجدول،
      // فيبقى عند مرشده ويديره الأدمن.
      if (mentorId !== null) {
        moved.sessions = (
          await tx.liveSession.updateMany({
            where: futureCourseSessionsWhere(id, mentorId, now),
            data: { mentorId },
          })
        ).count;
      }
      return { course, moved };
    });
  }

  async previewMentorHandover(
    id: string,
    mentorId: string | null,
  ): Promise<MentorHandoverPreview | null> {
    const now = new Date();
    const course = await this.prisma.course.findFirst({
      where: { id, deletedAt: null },
      select: {
        mentorId: true,
        mentor: { select: { id: true, fullName: true } },
      },
    });
    if (!course) return null;

    const from = course.mentorId;
    const changes = from !== mentorId;
    const [to, moving, keptWithOtherMentor, futureMoving, pastStaying] =
      await Promise.all([
        mentorId
          ? this.prisma.user.findFirst({
              where: { id: mentorId, deletedAt: null },
              select: { id: true, fullName: true },
            })
          : null,
        changes
          ? this.prisma.enrollment.count({
              // العدد المعروض للنشطين وحدهم: الملغاة تنتقل معهم لكنها بلا
              // وصول، وذكرها في «سينتقلون» يضخّم الأثر في عين الأدمن.
              where: {
                AND: [
                  handoverEnrollmentsWhere(id, from),
                  activeEnrollmentWhere(now),
                ],
              },
            })
          : 0,
        this.prisma.enrollment.count({
          where: {
            courseId: id,
            ...activeEnrollmentWhere(now),
            AND: [
              { mentorId: { not: null } },
              ...(from ? [{ mentorId: { not: from } }] : []),
              ...(mentorId ? [{ mentorId: { not: mentorId } }] : []),
            ],
          },
        }),
        changes && mentorId
          ? this.prisma.liveSession.count({
              where: futureCourseSessionsWhere(id, mentorId, now),
            })
          : 0,
        this.prisma.liveSession.count({
          where: {
            courseId: id,
            deletedAt: null,
            status: { not: 'CANCELLED' },
            OR: [{ status: { not: 'SCHEDULED' } }, { endAt: { lte: now } }],
          },
        }),
      ]);

    return {
      changes,
      from: course.mentor,
      to,
      enrollments: { moving, keptWithOtherMentor },
      sessions: { futureMoving, pastStaying },
    };
  }

  /**
   * حذف ناعم يُحرّر الـslug.
   *
   * القيد `@unique` على `slug` يشمل الصفوف المحذوفة ناعماً، بينما `findBySlug`
   * يستثنيها. إبقاء الـslug كما هو يعني أن إعادة إنشاء دورة بنفس المعرّف تجتاز
   * فحص التكرار ثم ينفجر الإدراج بـP2002 (500). إعادة التسمية تُبقي السجل
   * للتاريخ وتُعيد المعرّف متاحاً.
   */
  async softDelete(id: string): Promise<Course> {
    const course = await this.prisma.course.findUniqueOrThrow({
      where: { id },
      select: { slug: true },
    });
    return this.prisma.course.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        status: 'ARCHIVED',
        slug: `${course.slug}-deleted-${Date.now().toString(36)}`,
      },
    });
  }

  list(params: {
    skip: number;
    take: number;
    where?: Prisma.CourseWhereInput;
    orderBy?: Prisma.CourseOrderByWithRelationInput;
  }): Promise<[CourseWithCategory[], number]> {
    const where: Prisma.CourseWhereInput = { deletedAt: null, ...params.where };
    return this.prisma.$transaction([
      this.prisma.course.findMany({
        where,
        skip: params.skip,
        take: params.take,
        orderBy: params.orderBy ?? { createdAt: 'desc' },
        include: { category: true },
      }),
      this.prisma.course.count({ where }),
    ]);
  }

  /** هيكل الدورة الكامل (وحدات + دروس + اختبارات) لمشغّل المحتوى */
  findStructure(id: string): Promise<Course | null> {
    return this.prisma.course.findFirst({
      where: { id, deletedAt: null },
      include: {
        category: true,
        modules: {
          where: { deletedAt: null },
          orderBy: { order: 'asc' },
          include: {
            lessons: {
              where: { deletedAt: null },
              orderBy: { order: 'asc' },
              include: {
                resources: { where: { deletedAt: null } },
                // عدّادٌ لا قائمة: الطالب يحتاج أن يعرف «قيد المراجعة» فقط،
                // ولا شأن له بمعرّفات مقاطع لم تُعتمد بعد.
                _count: {
                  select: { videoUploads: { where: { status: 'PENDING' } } },
                },
                // بيانات الاختبار التعريفية فقط — الأسئلة والإجابات تُطلب من
                // `GET /quizzes/:id` الذي يحجب `isCorrect`. لا تُضِف `questions`
                // هنا: هذا المسار متاح للطالب وسيكشف الإجابات الصحيحة.
                quizzes: {
                  where: { deletedAt: null, courseId: id },
                  orderBy: { createdAt: 'asc' },
                  select: {
                    id: true,
                    title: true,
                    description: true,
                    passingScore: true,
                    timeLimitMin: true,
                    maxAttempts: true,
                    _count: { select: { questions: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
  }
}
