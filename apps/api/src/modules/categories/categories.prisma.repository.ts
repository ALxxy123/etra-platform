import { Injectable } from '@nestjs/common';
import type { Category, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import type {
  CategoryWithUsage,
  ICategoriesRepository,
} from './categories.repository';

@Injectable()
export class PrismaCategoriesRepository implements ICategoriesRepository {
  constructor(private readonly prisma: PrismaService) {}

  list(): Promise<CategoryWithUsage[]> {
    return this.prisma.category.findMany({
      where: { deletedAt: null },
      orderBy: [{ order: 'asc' }, { name: 'asc' }],
      // العدّ على الدورات الحيّة وحدها: تصنيف كل دوراته محذوفة يجب أن يبدو
      // فارغاً للأدمن، وإلا امتنع عن حذفه بلا سبب.
      include: { _count: { select: { courses: { where: { deletedAt: null } } } } },
    });
  }

  findById(id: string): Promise<Category | null> {
    return this.prisma.category.findFirst({ where: { id, deletedAt: null } });
  }

  findBySlug(slug: string): Promise<Category | null> {
    return this.prisma.category.findFirst({ where: { slug, deletedAt: null } });
  }

  countCourses(id: string): Promise<number> {
    return this.prisma.course.count({
      where: { categoryId: id, deletedAt: null },
    });
  }

  create(data: Prisma.CategoryCreateInput): Promise<Category> {
    return this.prisma.category.create({ data });
  }

  update(id: string, data: Prisma.CategoryUpdateInput): Promise<Category> {
    return this.prisma.category.update({ where: { id }, data });
  }
}
