import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Course, PartnershipType } from '@prisma/client';
import { ROLES } from '@etra/constants';
import type { PaginatedResult } from '@etra/types';
import type { AuthUser } from '@etra/types';
import { PrismaService } from '../../database/prisma/prisma.service';
import type { CreateCourseInput, UpdateCourseInput } from '@etra/validators';
import {
  assertScheduleFitsAccess,
  assertWithinActiveAccess,
} from '../enrollments/enrollment-access-policy';
import { activeEnrollmentWhere } from '../enrollments/enrollment-active';
import { NotificationsService } from '../notifications/notifications.service';
import { CourseAccessService } from './course-access.service';
import {
  COURSES_REPOSITORY,
  type CourseWithCategory,
  type ICoursesRepository,
  type MentorHandoverPreview,
} from './courses.repository';

type PrivateCourseField = 'discordUrl' | 'createdById' | 'streampayProductId';

/**
 * المعسكر المنشور لا يعد بجدول أطول من مدة الوصول. يُقاس من بداية المعسكر:
 * من يشتري قبلها تبدأ نافذته عندها، فهي أضيق نافذة ممكنة.
 */
function assertPublishableSchedule(course: {
  deliveryMode?: string | null;
  startsAt?: Date | null;
  endsAt?: Date | null;
}): void {
  assertScheduleFitsAccess(course, course.startsAt ?? undefined);
}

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
  private readonly logger = new Logger(CoursesService.name);

  constructor(
    @Inject(COURSES_REPOSITORY)
    private readonly courses: ICoursesRepository,
    private readonly access: CourseAccessService,
    private readonly prisma?: PrismaService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  async listPublic(params: {
    page: number;
    pageSize: number;
    categoryId?: string;
    level?: string;
    search?: string;
    /** نطاق سعر من مرشّح المتجر — راجع `CATALOG_PRICE_BANDS`. */
    priceBand?: CatalogPriceBand;
    /** نطاق مدّة من مرشّح المتجر — راجع `CATALOG_DURATION_BANDS`. */
    durationBand?: CatalogDurationBand;
    /** ترتيب النتائج — راجع `CATALOG_SORTS`. */
    sort?: CatalogSort;
  }): Promise<PaginatedResult<PublicCatalogCourseView>> {
    const where: Prisma.CourseWhereInput = {
      status: 'PUBLISHED',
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
    /*
     * ⚠️ الفلترة هنا **يجب أن توائم `ensureCanManageCourse`** (في
     * `course-access.service.ts`) الذي يقبل `createdById` **أو** `mentorId`.
     * كانت بـ`createdById` وحده، فالمعسكر الذي ينشئه الأدمن ويُسنده لمرشد
     * لا يظهر له إطلاقاً في «إدارة المحتوى» رغم أنه يملك إدارته فعلاً —
     * فيرى «لا توجد معسكرات مسندة إليك» ولا يجد أين يضيف الدروس، بينما
     * يراه في «الجلسات» التي تستعمل `/courses/bootcamps/mentor/list`.
     * أي قائمة يُشتقّ منها إذنٌ لاحق تُفلتر بشرط الإذن نفسه لا بجزء منه.
     */
    const where: Prisma.CourseWhereInput = {
      ...(params.status ? { status: params.status as never } : {}),
      ...(params.user.role === ROLES.MENTOR
        ? {
            OR: [
              { createdById: params.user.id },
              { mentorId: params.user.id },
            ],
          }
        : {}),
    };
    return this.paginate(params.page, params.pageSize, where);
  }

  /*
   * `getBySlugOrThrow` حُذفت مع مسارها العام: كانت تخدم صفحة الدورة وترفض
   * المعسكرات صراحةً، فبعد أن صار كل صفّ معسكراً ما عادت تُرجع شيئاً أبداً.
   * صفحة المنتج العامة الوحيدة اليوم هي `BootcampsService.getBySlug`.
   */

  async getStructureOrThrow(id: string, user: AuthUser): Promise<Course> {
    await this.access.ensureCanAccessCourse(user, id);
    const course = await this.courses.findStructure(id);
    if (!course) throw new NotFoundException('المعسكر غير موجود');
    return course;
  }

  async create(input: CreateCourseInput, user: AuthUser): Promise<Course> {
    const existing = await this.courses.findBySlug(input.slug);
    if (existing) throw new ConflictException('الـ slug مستخدم مسبقاً');
    /*
     * الحقول التجارية تُحرَس على الإنشاء كما تُحرَس على التعديل.
     *
     * كانت `update` وحدها تناديها، و`POST /courses` مفتوح للمرشد — فالمرشد
     * الذي لا يملك تعديل سعر معسكر قائم كان يملك **إنشاء** معسكر بسعره
     * ونشره وإسناد نفسه إليه ووضع رابط دخوله. حارسٌ على أحد البابين ليس
     * حارساً.
     */
    const stripped = stripCommerceFields(input, user);
    if (stripped.status === 'PUBLISHED') assertPublishableSchedule(stripped);
    const { mentorId, categoryId, partners, ...rest } = stripped;
    const partnerLinks = await this.partnerLinks(partners, null);
    return this.guardSlug(() =>
      this.courses.create({
        ...rest,
        ...(partnerLinks ? { partners: { create: partnerLinks } } : {}),
        // على الإنشاء لا وجود لارتباط يُفكّ: `null` يعني «بلا مرشد/تصنيف»،
        // فيُسقَط المفتاح. تمريره كـ`disconnect` كان يرتدّ 500 من Prisma.
        ...connectFor('category', categoryId),
        ...connectFor('mentor', mentorId),
        createdBy: { connect: { id: user.id } },
        ...(stripped.status === 'PUBLISHED' ? { publishedAt: new Date() } : {}),
      } as Prisma.CourseCreateInput),
    );
  }

  /** مدة تدريب مقترحة للأدمن، لا تغيّر المدة المعتمدة تلقائياً. */
  async durationEstimate(id: string) {
    if (!this.prisma) throw new BadRequestException('خدمة حساب المدة غير مهيأة');
    const course = await this.courses.findById(id);
    if (!course) throw new NotFoundException('المعسكر غير موجود');
    if (course.deliveryMode === 'RECORDED') {
      const rows = await this.prisma.lesson.findMany({
        where: { deletedAt: null, module: { courseId: id, deletedAt: null } },
        select: { durationSeconds: true },
      });
      const minutes = Math.ceil(rows.reduce((sum, row) => sum + Math.max(0, row.durationSeconds), 0) / 60);
      return { courseId: id, mode: course.deliveryMode, estimatedMinutes: minutes, estimatedHours: Number((minutes / 60).toFixed(2)), lessonCount: rows.length, sessionCount: 0, approvedMinutes: course.durationMinutes, discrepancyMinutes: course.durationMinutes - minutes };
    }
    const sessions = await this.prisma.liveSession.findMany({
      where: { courseId: id, deletedAt: null, status: { not: 'CANCELLED' } },
      select: { startAt: true, endAt: true }, orderBy: { startAt: 'asc' },
    });
    const intervals = sessions.filter((s) => s.startAt && s.endAt).map((s) => [s.startAt!.getTime(), s.endAt!.getTime()] as [number, number]).filter(([start, end]) => end > start);
    let merged = 0;
    let current: [number, number] | undefined;
    for (const interval of intervals) {
      if (!current) { current = interval; continue; }
      if (interval[0] <= current[1]) current[1] = Math.max(current[1], interval[1]);
      else { merged += current[1] - current[0]; current = interval; }
    }
    if (current) merged += current[1] - current[0];
    const minutes = Math.ceil(merged / 60000);
    return { courseId: id, mode: course.deliveryMode, estimatedMinutes: minutes, estimatedHours: Number((minutes / 60).toFixed(2)), lessonCount: 0, sessionCount: sessions.length, approvedMinutes: course.durationMinutes, discrepancyMinutes: course.durationMinutes - minutes };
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
    const stripped = stripCommerceFields(input, user);
    await this.guardScheduleChange(id, stripped);
    const { mentorId, categoryId, partners, ...rest } = stripped;
    const partnerLinks = await this.partnerLinks(partners, id);
    const data = {
      ...rest,
      // استبدال كامل داخل تعديل الدورة نفسه — كتابة Prisma المتداخلة معاملة
      // واحدة، فلا تبقى الدورة بلا شركائها لو فشل الإدراج.
      ...(partnerLinks
        ? { partners: { deleteMany: {}, create: partnerLinks } }
        : {}),
      // العلاقة تُمرَّر كـconnect/disconnect لا كمفتاح قياسي: الأخير يمرّ
      // بلا اعتراض من `as` ثم يرتدّ من Prisma وقت التنفيذ.
      ...relationFor('category', categoryId),
      ...(mentorId === undefined ? {} : relationFor('mentor', mentorId)),
      ...(rest.status === 'PUBLISHED' ? { publishedAt: new Date() } : {}),
    } as Prisma.CourseUpdateInput;
    if (mentorId === undefined) {
      return this.guardSlug(() => this.courses.update(id, data));
    }
    // `Enrollment.mentorId` و`LiveSession.mentorId` نسختان من مرشد الدورة
    // لحظة الإنشاء، فتغيير المرشد وحده كان يُبقي الطلاب في «طلابي» والجدول
    // في يد القديم، ويردّ على الجديد ٤٠٣ حين يدير جلسات معسكره.
    const { course, moved } = await this.guardSlug(() =>
      this.courses.updateWithMentorHandover(id, data, mentorId),
    );
    if (moved.enrollments || moved.sessions) {
      this.logger.log(
        `نقل مرشد الدورة ${id} إلى ${mentorId ?? 'بلا مرشد'}: ` +
          `${moved.enrollments} تسجيل و${moved.sessions} جلسة قادمة (بواسطة ${user.id})`,
      );
    }
    return course;
  }

  /** أثر تغيير المرشد قبل الحفظ — للأدمن وحده (يحرسه الدور على المسار). */
  async previewMentorHandover(
    id: string,
    mentorId: string | null,
  ): Promise<MentorHandoverPreview> {
    const preview = await this.courses.previewMentorHandover(id, mentorId);
    if (!preview) throw new NotFoundException('الدورة غير موجودة');
    if (mentorId && !preview.to) throw new NotFoundException('المرشد غير موجود');
    return preview;
  }

  /** يرمي إن لم يكن للمستخدم صلاحية إدارة الدورة — للمسارات التي تقرأ فقط. */
  async assertManageable(id: string, user: AuthUser): Promise<void> {
    await this.access.ensureCanManageCourse(user, id);
  }

  /**
   * ⚠️ الحذف الناعم يُسقط وصول كل مشترٍ، فهو قرار تجاري كالنشر والسعر: المرشد
   * يحذف مسودته وحدها، وما عداها للأدمن. قبلها كان المرشد المسنَد — الذي لا
   * يملك تغيير حالة المعسكر — يلغيه كله على من دفع.
   */
  async remove(id: string, user: AuthUser): Promise<Course> {
    const course = await this.access.ensureCanManageCourse(user, id);
    if (user.role !== ROLES.ADMIN && course.status !== 'DRAFT') {
      throw new ForbiddenException(
        'حذف معسكر منشور أو مؤرشف قرار إداري — تواصل مع الإدارة',
      );
    }
    // المشتركون يُقرؤون قبل الحذف: بعده يبقى التسجيل لكن المعسكر يختفي من
    // كل مسار يجلبه بـ`deletedAt: null`.
    const affected = await this.activeStudentIds(id);
    const removed = await this.courses.softDelete(id);
    await this.notifyRemoval(id, removed.title, affected);
    return removed;
  }

  private async activeStudentIds(courseId: string): Promise<string[]> {
    if (!this.prisma) return [];
    const rows = await this.prisma.enrollment.findMany({
      where: { courseId, ...activeEnrollmentWhere() },
      select: { studentId: true },
    });
    return rows.map((row) => row.studentId);
  }

  /**
   * حذف المعسكر كان صامتاً: يختفي من «معسكراتي» بلا كلمة، فيظنّ من دفع أن
   * حسابه تعطّل. الإشعار يخبره بما جرى وأين يسأل. لا يرمي: الحذف تمّ، وفشل
   * الإشعار لا يجوز أن يُعيده للأدمن خطأً يدفعه لإعادة المحاولة.
   */
  private async notifyRemoval(
    courseId: string,
    title: string,
    studentIds: string[],
  ): Promise<void> {
    if (!this.notifications || studentIds.length === 0) return;
    try {
      await this.notifications.createForUsers(studentIds, {
        type: 'COURSE_UPDATE',
        title: 'أُزيل معسكر مشترك فيه',
        message: `أزالت إدارة إترا معسكر "${title}" من المنصة. تواصل مع الدعم لأي استفسار عن اشتراكك أو الاسترداد.`,
        data: { courseId, reason: 'COURSE_REMOVED' },
      });
    } catch (error) {
      this.logger.error(
        `تعذّر إشعار مشتركي المعسكر المحذوف ${courseId}: ${String(error)}`,
      );
    }
  }

  /**
   * تعديلٌ يمسّ الجدول أو النشر يُفحص مقابل مدة الوصول قبل الحفظ:
   * - المعسكر المنشور لا يمتدّ بعد شهرين تقويميين من بدايته؛
   * - ونهاية المعسكر المباشر لا تتأخّر بعد أقرب انتهاء وصول لمشترك حالي —
   *   تأجيل المعسكر لا يمدّد نوافذ من اشترى، فالتأجيل المتعارض يُرفض هنا
   *   ويُعالَج بقرار صريح لا بحلّ صامت.
   * تعديل العنوان أو الوصف وحده لا يقرأ التسجيلات.
   */
  private async guardScheduleChange(
    id: string,
    input: Partial<Pick<Course, 'status' | 'deliveryMode' | 'startsAt' | 'endsAt'>>,
  ): Promise<void> {
    const touchesSchedule =
      input.status !== undefined ||
      input.deliveryMode !== undefined ||
      input.startsAt !== undefined ||
      input.endsAt !== undefined;
    if (!touchesSchedule) return;
    const current = await this.courses.findById(id);
    if (!current) throw new NotFoundException('المعسكر غير موجود');
    const merged = {
      status: input.status ?? current.status,
      deliveryMode: input.deliveryMode ?? current.deliveryMode,
      startsAt: input.startsAt === undefined ? current.startsAt : input.startsAt,
      endsAt: input.endsAt === undefined ? current.endsAt : input.endsAt,
    };
    if (merged.status === 'PUBLISHED') assertPublishableSchedule(merged);
    if (merged.deliveryMode === 'RECORDED' || !merged.endsAt) return;
    assertWithinActiveAccess(
      merged.endsAt,
      await this.courses.earliestActiveTimedEnrollmentExpiry(id, new Date()),
    );
  }

  /**
   * صفوف ربط الشركاء بترتيب المصفوفة، أو `undefined` حين لا يُرسَل الحقل
   * (فلا يُمسّ الربط القائم).
   *
   * الشريك المؤرشف لا يُضاف من جديد، لكن المرتبط به المعسكر قبل أرشفته يبقى:
   * حفظ المعسكر لتعديل عنوانه لا يجب أن يُسقط شراكة قُدِّم بها.
   */
  private async partnerLinks(
    partners: CreateCourseInput['partners'],
    courseId: string | null,
  ): Promise<
    Array<{ partnerId: string; type: PartnershipType; sortOrder: number }> | undefined
  > {
    if (partners === undefined) return undefined;
    const ids = partners.map((link) => link.partnerId);
    const found = await this.courses.findPartnersForLinking(ids);
    if (found.length !== new Set(ids).size) {
      throw new NotFoundException('أحد الشركاء غير موجود');
    }
    const linked = new Set(courseId ? await this.courses.linkedPartnerIds(courseId) : []);
    if (found.some((partner) => partner.archivedAt && !linked.has(partner.id))) {
      throw new BadRequestException('لا يمكن ربط شريك مؤرشف بمعسكر');
    }
    return partners.map((link, index) => ({
      partnerId: link.partnerId,
      type: link.type,
      sortOrder: index,
    }));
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
  // قرارا عرض وتسليم لا محتوى: «قريباً» شارة تسويقية تديرها المنصّة، ومرشد
  // يقلب المعسكر «مسجّلاً» يلغي وعد الجلسات المباشرة لمن اشترى.
  'deliveryMode',
  'comingSoon',
  // عرض تسويقي للمنصّة لا محتوى تعليمي: ما يَعِد به الزائر في صفحة المعسكر
  // («شهادة إتمام»، «تسجيلات الجلسات») وعدٌ تديره المنصّة لا المرشد.
  'features',
  // الأسئلة الشائعة وعدٌ تسويقي تديره المنصّة كالمميزات.
  'faqs',
  // الشهادة وثيقة تُصدرها المنصّة باسمها — ومرشدٌ يوقفها يسحب وعداً قُطع
  // لمن اشترى، ومرشدٌ يفعّلها يَعِد بوثيقة لم تقرّرها المنصّة.
  'hasCertificate',
  // أهلية برنامج السفراء قرار عمولة تدفعه المنصّة لا المرشد.
  'ambassadorEligible',
  // الشراكة اتفاق بين المنصّة وجهة خارجية — ومرشدٌ يضيف «معتمد من» يَعِد
  // الزائر باعتمادٍ لم توقّعه المنصّة.
  'partners',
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

/** على الإنشاء: `null` و`undefined` سواء — كلاهما «بلا ارتباط» فيُسقَط المفتاح. */
function connectFor(
  name: 'mentor' | 'category',
  id: string | null | undefined,
): Record<string, unknown> {
  return id == null ? {} : { [name]: { connect: { id } } };
}

/** على التعديل: `null` يفكّ الارتباط، و`undefined` يتركه كما هو. */
function relationFor(
  name: 'mentor' | 'category',
  id: string | null | undefined,
): Record<string, unknown> {
  if (id === undefined) return {};
  return { [name]: id === null ? { disconnect: true } : { connect: { id } } };
}
