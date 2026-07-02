import type { Course, Prisma } from '@prisma/client';

export const COURSES_REPOSITORY = Symbol('COURSES_REPOSITORY');

export interface ICoursesRepository {
  findById(id: string): Promise<Course | null>;
  findBySlug(slug: string): Promise<Course | null>;
  create(data: Prisma.CourseCreateInput): Promise<Course>;
  update(id: string, data: Prisma.CourseUpdateInput): Promise<Course>;
  softDelete(id: string): Promise<Course>;
  list(params: {
    skip: number;
    take: number;
    where?: Prisma.CourseWhereInput;
    orderBy?: Prisma.CourseOrderByWithRelationInput;
  }): Promise<[Course[], number]>;
  findStructure(id: string): Promise<Course | null>;
}
