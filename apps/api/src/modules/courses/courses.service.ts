import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Course } from '@prisma/client';
import { ROLES } from '@etra/constants';
import type { PaginatedResult } from '@etra/types';
import type { AuthUser } from '@etra/types';
import type { CreateCourseInput, UpdateCourseInput } from '@etra/validators';
import { CourseAccessService } from './course-access.service';
import {
  COURSES_REPOSITORY,
  type CourseWithCategory,
  type ICoursesRepository,
} from './courses.repository';

type PrivateCourseField = 'discordUrl' | 'createdById' | 'streampayProductId';

export type PublicCourseView<T extends Course = Course> = Omit<
  T,
  PrivateCourseField
>;

type PublicCatalogCourseView = PublicCourseView<CourseWithCategory>;

/** Removes fields that identify private access, ownership, or payment records. */
export function toPublicCourse<T extends Course>(
  course: T,
): PublicCourseView<T> {
  const {
    discordUrl: _discordUrl,
    createdById: _createdById,
    streampayProductId: _streampayProductId,
    ...publicCourse
  } = course;
  return publicCourse;
}

@Injectable()
export class CoursesService {
  constructor(
    @Inject(COURSES_REPOSITORY)
    private readonly courses: ICoursesRepository,
    private readonly access: CourseAccessService,
  ) {}

  async listPublic(params: {
    page: number;
    pageSize: number;
    categoryId?: string;
    level?: string;
    search?: string;
  }): Promise<PaginatedResult<PublicCatalogCourseView>> {
    const where: Prisma.CourseWhereInput = {
      status: 'PUBLISHED',
      // المعسكر `Course` بـ`kind = BOOTCAMP`، فبلا هذا الفلتر يتسرّب إلى
      // كتالوج الدورات في الرئيسية والمتجر والبحث. له مساراته الخاصة
      // (`/courses/bootcamps`) وصفحته الخاصة، ولا يُباع كدورة مسجّلة.
      kind: 'COURSE',
      ...(params.categoryId ? { categoryId: params.categoryId } : {}),
      ...(params.level ? { level: params.level as never } : {}),
      ...(params.search
        ? { title: { contains: params.search, mode: 'insensitive' } }
        : {}),
    };
    const result = await this.paginate(params.page, params.pageSize, where);
    return { ...result, items: result.items.map(toPublicCourse) };
  }

  async listAll(params: {
    page: number;
    pageSize: number;
    status?: string;
    user: AuthUser;
  }): Promise<PaginatedResult<Course>> {
    const where: Prisma.CourseWhereInput = {
      ...(params.status ? { status: params.status as never } : {}),
      ...(params.user.role === ROLES.MENTOR ? { createdById: params.user.id } : {}),
    };
    return this.paginate(params.page, params.pageSize, where);
  }

  async getBySlugOrThrow(slug: string): Promise<PublicCatalogCourseView> {
    const course = await this.courses.findPublicBySlug(slug);
    // المعسكر يُقدَّم من `/courses/bootcamps/:slug` بحالته ومقاعده وجلساته.
    // تقديمه هنا كدورة يعطي صفحة بلا موعد ولا مقاعد ولا زرّ تسجيل صحيح.
    if (!course || course.status !== 'PUBLISHED' || course.kind === 'BOOTCAMP') {
      throw new NotFoundException('الدورة غير موجودة');
    }
    return toPublicCourse(course);
  }

  async getStructureOrThrow(id: string, user: AuthUser): Promise<Course> {
    await this.access.ensureCanAccessCourse(user, id);
    const course = await this.courses.findStructure(id);
    if (!course) throw new NotFoundException('الدورة غير موجودة');
    return course;
  }

  async create(input: CreateCourseInput, createdById: string): Promise<Course> {
    const existing = await this.courses.findBySlug(input.slug);
    if (existing) throw new ConflictException('الـ slug مستخدم مسبقاً');
    const { mentorId, categoryId, ...rest } = input;
    return this.guardSlug(() =>
      this.courses.create({
        ...rest,
        ...relationFor('category', categoryId),
        ...relationFor('mentor', mentorId),
        createdBy: { connect: { id: createdById } },
        ...(input.status === 'PUBLISHED' ? { publishedAt: new Date() } : {}),
      } as Prisma.CourseCreateInput),
    );
  }

  async update(
    id: string,
    input: UpdateCourseInput,
    user: AuthUser,
  ): Promise<Course> {
    await this.access.ensureCanManageCourse(user, id);
    // تعديل الـslug لم يكن يُفحص إطلاقاً، فنقله إلى معرّف دورة أخرى كان يرتدّ
    // خطأ خادم بدل رسالة مفهومة.
    if (input.slug) {
      const clash = await this.courses.findBySlug(input.slug);
      if (clash && clash.id !== id) {
        throw new ConflictException('الـ slug مستخدم مسبقاً');
      }
    }
    const { mentorId, categoryId, ...rest } = stripCommerceFields(input, user);
    return this.guardSlug(() =>
      this.courses.update(id, {
        ...rest,
        // العلاقة تُمرَّر كـconnect/disconnect لا كمفتاح قياسي: الأخير يمرّ
        // بلا اعتراض من `as` ثم يرتدّ من Prisma وقت التنفيذ.
        ...relationFor('category', categoryId),
        ...(mentorId === undefined ? {} : relationFor('mentor', mentorId)),
        ...(rest.status === 'PUBLISHED' ? { publishedAt: new Date() } : {}),
      } as Prisma.CourseUpdateInput),
    );
  }

  /** يرمي إن لم يكن للمستخدم صلاحية إدارة الدورة — للمسارات التي تقرأ فقط. */
  async assertManageable(id: string, user: AuthUser): Promise<void> {
    await this.access.ensureCanManageCourse(user, id);
  }

  async remove(id: string, user: AuthUser): Promise<Course> {
    await this.access.ensureCanManageCourse(user, id);
    return this.courses.softDelete(id);
  }

  /**
   * شبكة أمان لسباق التفرّد: «افحص ثم أدرج» ليس ذرّياً، وطلبان متزامنان بنفس
   * الـslug قد يجتازان الفحص معاً. القيد يوقف الثاني ونحوّله إلى 409 لا 500.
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

  private async paginate(
    page: number,
    pageSize: number,
    where: Prisma.CourseWhereInput,
  ): Promise<PaginatedResult<CourseWithCategory>> {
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

/**
 * حقول **تجارية أو تحكّمية** يملكها الأدمن وحده.
 *
 * المرشد المسنَد يدير محتوى معسكره، ولو تُرك له تعديل السعر أو النشر أو
 * المقاعد أو رابط الدخول لاستطاع تسعير منتج المنصّة ونشره وفتح الوصول —
 * وهي قرارات ليست له. تُحذف صامتةً لا برفض الطلب كلّه: الواجهة لا تعرضها له
 * أصلاً، فوصولها يعني حقلاً منسياً في نموذج لا محاولة تجاوز.
 */
const ADMIN_ONLY_FIELDS = [
  'price',
  'compareAtPrice',
  'isFree',
  'status',
  'seats',
  'mentorId',
  'discordUrl',
  'enrollmentClosesAt',
] as const;

export function stripCommerceFields<T extends Record<string, unknown>>(
  input: T,
  user: AuthUser,
): T {
  if (user.role === ROLES.ADMIN) return input;
  const out = { ...input };
  for (const field of ADMIN_ONLY_FIELDS) delete out[field];
  return out;
}

/** `null` يفكّ الارتباط، و`undefined` يتركه كما هو. */
function relationFor(
  name: 'mentor' | 'category',
  id: string | null | undefined,
): Record<string, unknown> {
  if (id === undefined) return {};
  return { [name]: id === null ? { disconnect: true } : { connect: { id } } };
}
