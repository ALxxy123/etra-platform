import type { Category, Prisma } from '@prisma/client';

export const CATEGORIES_REPOSITORY = Symbol('CATEGORIES_REPOSITORY');

/** تصنيف مع عدد الدورات المنشورة فيه — يحتاجه الأدمن ليعرف أثر الحذف. */
export type CategoryWithUsage = Category & {
  _count: { courses: number };
};

/**
 * عقد تخزين التصنيفات. الخدمة لا تعرف Prisma، فتبقى قواعد الـslug والحذف
 * قابلة للاختبار بلا قاعدة بيانات — نفس نمط بقية وحدات هذا المشروع.
 */
export interface ICategoriesRepository {
  list(): Promise<CategoryWithUsage[]>;
  findById(id: string): Promise<Category | null>;
  findBySlug(slug: string): Promise<Category | null>;
  /** عدد الدورات الحيّة المرتبطة — يمنع حذف تصنيف قيد الاستعمال. */
  countCourses(id: string): Promise<number>;
  create(data: Prisma.CategoryCreateInput): Promise<Category>;
  update(id: string, data: Prisma.CategoryUpdateInput): Promise<Category>;
}
