import { describe, expect, it, vi } from 'vitest';
import { PrismaCoursesRepository } from './courses.prisma.repository';

describe('PrismaCoursesRepository public course payload', () => {
  it('loads the category and mentor relations for a public course detail', async () => {
    const course = {
      id: 'course-1',
      slug: 'product-foundations',
      category: { id: 'category-1', name: 'المنتجات' },
      mentor: { id: 'user-1', fullName: 'سارة', avatarUrl: null },
    };
    const prisma = {
      course: { findFirst: vi.fn().mockResolvedValue(course) },
    };
    const repository = new PrismaCoursesRepository(prisma as never);

    const result = await repository.findPublicBySlug('product-foundations');

    expect(result?.category).toEqual({ id: 'category-1', name: 'المنتجات' });
    // المرشد باسمه وصورته فقط — لا صفّ المستخدم كاملاً بهاتفه وبريده.
    expect(result?.mentor).toEqual({
      id: 'user-1',
      fullName: 'سارة',
      avatarUrl: null,
    });
    expect(prisma.course.findFirst).toHaveBeenCalledWith({
      where: { slug: 'product-foundations', deletedAt: null },
      include: {
        category: true,
        mentor: { select: { id: true, fullName: true, avatarUrl: true } },
      },
    });
  });
});
