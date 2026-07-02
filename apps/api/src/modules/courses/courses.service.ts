import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Course, Prisma } from '@prisma/client';
import type { PaginatedResult } from '@etra/types';
import type { CreateCourseInput, UpdateCourseInput } from '@etra/validators';
import {
  COURSES_REPOSITORY,
  type ICoursesRepository,
} from './courses.repository';

@Injectable()
export class CoursesService {
  constructor(
    @Inject(COURSES_REPOSITORY)
    private readonly courses: ICoursesRepository,
  ) {}

  async listPublic(params: {
    page: number;
    pageSize: number;
    categoryId?: string;
    level?: string;
    search?: string;
  }): Promise<PaginatedResult<Course>> {
    const where: Prisma.CourseWhereInput = {
      status: 'PUBLISHED',
      ...(params.categoryId ? { categoryId: params.categoryId } : {}),
      ...(params.level ? { level: params.level as never } : {}),
      ...(params.search
        ? { title: { contains: params.search, mode: 'insensitive' } }
        : {}),
    };
    return this.paginate(params.page, params.pageSize, where);
  }

  async listAll(params: {
    page: number;
    pageSize: number;
    status?: string;
  }): Promise<PaginatedResult<Course>> {
    const where: Prisma.CourseWhereInput = params.status
      ? { status: params.status as never }
      : {};
    return this.paginate(params.page, params.pageSize, where);
  }

  async getBySlugOrThrow(slug: string): Promise<Course> {
    const course = await this.courses.findBySlug(slug);
    if (!course) throw new NotFoundException('الدورة غير موجودة');
    return course;
  }

  async getStructureOrThrow(id: string): Promise<Course> {
    const course = await this.courses.findStructure(id);
    if (!course) throw new NotFoundException('الدورة غير موجودة');
    return course;
  }

  async create(input: CreateCourseInput, createdById: string): Promise<Course> {
    const existing = await this.courses.findBySlug(input.slug);
    if (existing) throw new ConflictException('الـ slug مستخدم مسبقاً');
    return this.courses.create({
      ...input,
      ...(input.categoryId
        ? { category: { connect: { id: input.categoryId } } }
        : {}),
      categoryId: undefined,
      createdBy: { connect: { id: createdById } },
      ...(input.status === 'PUBLISHED' ? { publishedAt: new Date() } : {}),
    } as Prisma.CourseCreateInput);
  }

  async update(id: string, input: UpdateCourseInput): Promise<Course> {
    await this.getByIdOrThrow(id);
    return this.courses.update(id, {
      ...input,
      ...(input.status === 'PUBLISHED' ? { publishedAt: new Date() } : {}),
    } as Prisma.CourseUpdateInput);
  }

  async remove(id: string): Promise<Course> {
    await this.getByIdOrThrow(id);
    return this.courses.softDelete(id);
  }

  private async getByIdOrThrow(id: string): Promise<Course> {
    const course = await this.courses.findById(id);
    if (!course) throw new NotFoundException('الدورة غير موجودة');
    return course;
  }

  private async paginate(
    page: number,
    pageSize: number,
    where: Prisma.CourseWhereInput,
  ): Promise<PaginatedResult<Course>> {
    const p = Math.max(1, page);
    const size = Math.min(100, Math.max(1, pageSize));
    const [items, total] = await this.courses.list({
      skip: (p - 1) * size,
      take: size,
      where,
    });
    return {
      items,
      total,
      page: p,
      pageSize: size,
      totalPages: Math.ceil(total / size),
    };
  }
}
