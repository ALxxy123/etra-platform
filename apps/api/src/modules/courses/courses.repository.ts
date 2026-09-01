import type { Course, Prisma } from '@prisma/client';

export const COURSES_REPOSITORY = Symbol('COURSES_REPOSITORY');

export type CourseWithCategory = Prisma.CourseGetPayload<{
  include: { category: true };
}>;

/**
 * الدورة المفردة في الصفحة العامة — تحمل مرشدها.
 *
 * القائمة لا تحمله: صفّ مستخدم إضافي لكل بطاقة في كل صفحة متجر ثمنٌ لا
 * تدفعه شبكةُ الزائر مقابل اسمٍ لا تعرضه البطاقة.
 */
export type PublicCourseDetail = Prisma.CourseGetPayload<{
  include: {
    category: true;
    mentor: { select: { id: true; fullName: true; avatarUrl: true } };
  };
}>;

export interface ICoursesRepository {
  findById(id: string): Promise<Course | null>;
  findBySlug(slug: string): Promise<Course | null>;
  findPublicBySlug(slug: string): Promise<PublicCourseDetail | null>;
  create(data: Prisma.CourseCreateInput): Promise<Course>;
  update(id: string, data: Prisma.CourseUpdateInput): Promise<Course>;
  softDelete(id: string): Promise<Course>;
  list(params: {
    skip: number;
    take: number;
    where?: Prisma.CourseWhereInput;
    orderBy?: Prisma.CourseOrderByWithRelationInput;
  }): Promise<[CourseWithCategory[], number]>;
  findStructure(id: string): Promise<Course | null>;
}
