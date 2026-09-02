import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Category } from '@prisma/client';
import type {
  CreateCourseCategoryInput,
  UpdateCourseCategoryInput,
} from '@etra/validators';
import {
  CATEGORIES_REPOSITORY,
  type CategoryWithUsage,
  type ICategoriesRepository,
} from './categories.repository';

@Injectable()
export class CategoriesService {
  constructor(
    @Inject(CATEGORIES_REPOSITORY)
    private readonly categories: ICategoriesRepository,
  ) {}

  list(): Promise<CategoryWithUsage[]> {
    return this.categories.list();
  }

  async create(input: CreateCourseCategoryInput): Promise<Category> {
    await this.ensureSlugFree(input.slug);
    return this.guardSlug(() =>
      this.categories.create(input as Prisma.CategoryCreateInput),
    );
  }

  async update(
    id: string,
    input: UpdateCourseCategoryInput,
  ): Promise<Category> {
    await this.getOrThrow(id);
    if (input.slug) await this.ensureSlugFree(input.slug, id);
    return this.guardSlug(() =>
      this.categories.update(id, input as Prisma.CategoryUpdateInput),
    );
  }

  /**
   * حذف ناعم يحرّر الـslug بإعادة تسميته — عرف مثبَّت في هذا المشروع بعد
   * عطل ٥٠٠ عند إعادة استعمال slug محذوف: القيد فريد على كل الصفوف لا على
   * الحيّة وحدها.
   *
   * ويُرفض الحذف ما دامت دورة حيّة تشير إليه: `categoryId` علاقة اختيارية،
   * فالحذف لا يرتدّ من قاعدة البيانات بل يترك دورات بمجال معلَّق.
   */
  async remove(id: string): Promise<Category> {
    const category = await this.getOrThrow(id);
    const inUse = await this.categories.countCourses(id);
    if (inUse > 0) {
      throw new BadRequestException(
        `لا يمكن حذف التصنيف: ${inUse} معسكراً مرتبطاً به. انقلها إلى تصنيف آخر أولاً.`,
      );
    }
    return this.categories.update(id, {
      deletedAt: new Date(),
      slug: `${category.slug}-deleted-${Date.now().toString(36)}`,
    });
  }

  async getOrThrow(id: string): Promise<Category> {
    const category = await this.categories.findById(id);
    if (!category) throw new NotFoundException('التصنيف غير موجود');
    return category;
  }

  private async ensureSlugFree(slug: string, exceptId?: string): Promise<void> {
    const clash = await this.categories.findBySlug(slug);
    if (clash && clash.id !== exceptId) {
      throw new ConflictException('الـ slug مستخدم مسبقاً');
    }
  }

  /**
   * شبكة أمان لسباق التفرّد: «افحص ثم أدرج» ليس ذرّياً، وطلبان متزامنان
   * بنفس الـslug قد يجتازان الفحص معاً. القيد يوقف الثاني ونحوّله إلى 409.
   */
  private async guardSlug<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('الـ slug مستخدم مسبقاً');
      }
      throw error;
    }
  }
}
