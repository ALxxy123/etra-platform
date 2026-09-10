import type { Course, Prisma } from '@prisma/client';

export const COURSES_REPOSITORY = Symbol('COURSES_REPOSITORY');

export type CourseWithCategory = Prisma.CourseGetPayload<{
  include: { category: true };
}>;

export interface ICoursesRepository {
  findById(id: string): Promise<Course | null>;
  findBySlug(slug: string): Promise<Course | null>;
  create(data: Prisma.CourseCreateInput): Promise<Course>;
  update(id: string, data: Prisma.CourseUpdateInput): Promise<Course>;
  /**
   * تعديلٌ يغيّر مرشد الدورة، ومعه ينتقل إلى `mentorId` كل تسجيل كان يتبع
   * المرشد السابق أو بلا مرشد. الإسناد الفردي لمرشد ثالث يبقى كما هو.
   */
  updateWithMentorHandover(
    id: string,
    data: Prisma.CourseUpdateInput,
    mentorId: string | null,
  ): Promise<Course>;
  softDelete(id: string): Promise<Course>;
  list(params: {
    skip: number;
    take: number;
    where?: Prisma.CourseWhereInput;
    orderBy?: Prisma.CourseOrderByWithRelationInput;
  }): Promise<[CourseWithCategory[], number]>;
  findStructure(id: string): Promise<Course | null>;
}
