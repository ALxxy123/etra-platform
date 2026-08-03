import { Injectable } from '@nestjs/common';
import type { Course, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import type { ICoursesRepository } from './courses.repository';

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

  softDelete(id: string): Promise<Course> {
    return this.prisma.course.update({
      where: { id },
      data: { deletedAt: new Date(), status: 'ARCHIVED' },
    });
  }

  list(params: {
    skip: number;
    take: number;
    where?: Prisma.CourseWhereInput;
    orderBy?: Prisma.CourseOrderByWithRelationInput;
  }): Promise<[Course[], number]> {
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
