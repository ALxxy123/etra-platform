import { Injectable } from '@nestjs/common';
import type { Course, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import type {
  CourseWithCategory,
  ICoursesRepository,
} from './courses.repository';

@Injectable()
export class PrismaCoursesRepository implements ICoursesRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string): Promise<Course | null> {
    return this.prisma.course.findFirst({ where: { id, deletedAt: null } });
  }

  findBySlug(slug: string): Promise<Course | null> {
    return this.prisma.course.findFirst({ where: { slug, deletedAt: null } });
  }

  create(data: Prisma.CourseCreateInput): Promise<Course> {
    return this.prisma.course.create({ data });
  }

  update(id: string, data: Prisma.CourseUpdateInput): Promise<Course> {
    return this.prisma.course.update({ where: { id }, data });
  }

  /**
   * معاملة واحدة: لو نجح تغيير المرشد وفشل نقل التسجيلات لبقي الطلاب عند
   * مرشدٍ لم يعد يملك الدورة. الملغاة تُنقل أيضاً — «طلابي» يقرأ كل تسجيل،
   * وبقاؤها عند القديم هو العيب نفسه.
   */
  updateWithMentorHandover(
    id: string,
    data: Prisma.CourseUpdateInput,
    mentorId: string | null,
  ): Promise<Course> {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.course.findUniqueOrThrow({
        where: { id },
        select: { mentorId: true },
      });
      const course = await tx.course.update({ where: { id }, data });
      if (before.mentorId !== mentorId) {
        await tx.enrollment.updateMany({
          where: {
            courseId: id,
            OR: [{ mentorId: before.mentorId }, { mentorId: null }],
          },
          data: { mentorId },
        });
      }
      return course;
    });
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
                  where: { deletedAt: null },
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
