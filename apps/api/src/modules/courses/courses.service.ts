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
  type PublicCourseDetail,
} from './courses.repository';

type PrivateCourseField = 'discordUrl' | 'createdById' | 'streampayProductId';

export type PublicCourseView<T extends Course = Course> = Omit<
  T,
  PrivateCourseField
>;

type PublicCatalogCourseView = PublicCourseView<CourseWithCategory>;
type PublicCourseDetailView = PublicCourseView<PublicCourseDetail>;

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

/**
 * مرشّحات كتالوج المتجر ومفاتيح ترتيبه — **مصدر واحد**.
 *
 * كانت هذه النطاقات مكتوبة في `storePublicPages.tsx` وحدها وتُطبَّق على
 * الصفحة المحمّلة. نقلها إلى هنا يجعل الحدود واحدة على الطرفين: تغيير
 * «أقل من ٢٠٠» في مكان واحد لا في اثنين يتباعدان.
 */
export const CATALOG_PRICE_BANDS = {
  // المجاني قد يكون `isFree` أو سعراً صفراً — الحقلان يتفارقان في البيانات
  // القديمة، ومرشّح «مجاني» الذي يقرأ أحدهما يُخفي نصف المجاني.
  free: { OR: [{ isFree: true }, { price: 0 }] },
  under200: { isFree: false, price: { gt: 0, lt: 200 } },
  '200to280': { isFree: false, price: { gte: 200, lte: 280 } },
  over280: { isFree: false, price: { gt: 280 } },
} as const satisfies Record<string, Prisma.CourseWhereInput>;

export type CatalogPriceBand = keyof typeof CATALOG_PRICE_BANDS;

/**
 * نطاقات المدّة بالدقائق. و`gt: 0` في كلّها متعمَّد: المدّة صفراً تعني «غير
 * محدّدة»، وإدراجها في «قصيرة» ادّعاءُ مدّةٍ لا تعرفها القاعدة.
 */
export const CATALOG_DURATION_BANDS = {
  short: { durationMinutes: { gt: 0, lte: 600 } },
  medium: { durationMinutes: { gt: 600, lte: 2100 } },
  long: { durationMinutes: { gt: 2100 } },
} as const satisfies Record<string, Prisma.CourseWhereInput>;

export type CatalogDurationBand = keyof typeof CATALOG_DURATION_BANDS;

/**
 * مفاتيح الترتيب.
 *
 * `durationMinutes` عمود `Int @default(0)` لا يقبل العدم، والصفر فيه يعني
 * «مدّة غير محدّدة» لا «صفر ساعة» — وهو ما تُخفيه الواجهة أصلاً. فترتيب
 * «الأقصر أولاً» يصدّر المنتجات غير المحدّدة المدّة. من أراد قائمةً بمدد
 * معروفة فليضمّ مرشّح المدّة (`CATALOG_DURATION_BANDS` تستبعد الصفر
 * صراحةً) — وهذا أوضح من استبعاد صامت يُخفي منتجات منشورة عن المتجر.
 */
export const CATALOG_SORTS = {
  priceAsc: { price: 'asc' },
  priceDesc: { price: 'desc' },
  durationAsc: { durationMinutes: 'asc' },
  durationDesc: { durationMinutes: 'desc' },
  newest: { createdAt: 'desc' },
} as const satisfies Record<string, Prisma.CourseOrderByWithRelationInput>;

export type CatalogSort = keyof typeof CATALOG_SORTS;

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
    /**
     * نوع المنتج المطلوب.
     *
     * الافتراض `COURSE`: المعسكر `Course` بـ`kind = BOOTCAMP`، فبلا فلتر
     * يتسرّب إلى كتالوج الدورات في الرئيسية والبحث — وله صفحته الخاصة
     * بجلساتها ومقاعدها، ولا يُباع كدورة مسجّلة.
     *
     * و`all` للمتجر وحده: المتجر يعرض **كل ما يُباع** ويحمل مرشّح «دورات /
     * معسكرات» في شريطه الجانبي. وكان الفلتر الثابت هنا يفرّغه من
     * المعسكرات، فخيار «معسكرات» لا يطابق شيئاً أبداً — ومتجرٌ كلّ منتجاته
     * معسكرات يظهر خالياً تماماً.
     */
    kind?: 'COURSE' | 'BOOTCAMP' | 'all';
    /** نطاق سعر من مرشّح المتجر — راجع `CATALOG_PRICE_BANDS`. */
    priceBand?: CatalogPriceBand;
    /** نطاق مدّة من مرشّح المتجر — راجع `CATALOG_DURATION_BANDS`. */
    durationBand?: CatalogDurationBand;
    /** ترتيب النتائج — راجع `CATALOG_SORTS`. */
    sort?: CatalogSort;
  }): Promise<PaginatedResult<PublicCatalogCourseView>> {
    const where: Prisma.CourseWhereInput = {
      status: 'PUBLISHED',
      ...(params.kind === 'all' ? {} : { kind: params.kind ?? 'COURSE' }),
      ...(params.categoryId ? { categoryId: params.categoryId } : {}),
      ...(params.level ? { level: params.level as never } : {}),
      ...(params.search
        ? { title: { contains: params.search, mode: 'insensitive' } }
        : {}),
      /*
       * التصفية والترتيب على الخادم لا في المتصفّح.
       *
       * كانا يُطبَّقان على الصفحة المحمّلة وحدها، فـ«الأرخص أولاً» تعني أرخص
       * ما في الصفحة الأولى لا أرخص ما في المتجر، و«مجاني» تُخفي كل منتج
       * مجاني لم يقع ضمن أوّل ٢٤. الترقيم يجعل ذلك خطأً صامتاً لا تجميلاً.
       */
      ...(params.priceBand ? CATALOG_PRICE_BANDS[params.priceBand] : {}),
      ...(params.durationBand
        ? CATALOG_DURATION_BANDS[params.durationBand]
        : {}),
    };
    const result = await this.paginate(
      params.page,
      params.pageSize,
      where,
      params.sort ? CATALOG_SORTS[params.sort] : undefined,
    );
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

  async getBySlugOrThrow(slug: string): Promise<PublicCourseDetailView> {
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
    orderBy?: Prisma.CourseOrderByWithRelationInput,
  ): Promise<PaginatedResult<CourseWithCategory>> {
    const p = Math.max(1, page);
    const size = Math.min(100, Math.max(1, pageSize));
    const [items, total] = await this.courses.list({
      skip: (p - 1) * size,
      take: size,
      where,
      orderBy,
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
  // قرارا بيع وعرض لا محتوى: مرشد يقلب معسكراً مباعاً إلى «قريباً» يوقف
  // مبيعاته، ومرشد يقلبه «مسجّلاً» يلغي وعد الجلسات المباشرة لمن اشترى.
  'deliveryMode',
  'comingSoon',
  // عرض تسويقي للمنصّة لا محتوى تعليمي: ما يَعِد به الزائر في صفحة المعسكر
  // («شهادة إتمام»، «تسجيلات الجلسات») وعدٌ تديره المنصّة لا المرشد.
  'features',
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
