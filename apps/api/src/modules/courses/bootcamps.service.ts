import {
  ACTIVE_ENROLLMENT_STATUSES,
  activeEnrollmentWhere,
  isActiveEnrollment,
} from '../enrollments/enrollment-active';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { Course, PartnershipType, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  CURRICULUM_ORDER,
  PREVIEW_CANDIDATE_SELECT,
  autoPreviewLessonId,
  isApprovedPreview,
  type PreviewCandidate,
} from './preview-lesson';
import {
  PUBLIC_REVIEWS_LIMIT,
  publicBootcampRating,
  toPublicReview,
  type PublicBootcampRating,
  type PublicBootcampReview,
} from '../certificates/bootcamp-feedback';
import {
  averageAttendance,
  mentorDiscipline,
  occupancyRate,
  percent,
  riskFlags,
} from './bootcamp-performance';
import {
  evaluateBootcamp,
  redactCourseMeetingUrl,
  type BootcampAvailability,
} from './bootcamp-status';
import { toPublicCourse, type PublicCourseView } from './courses.service';
import {
  assertScheduleFitsAccess,
  hasAccessExpired,
} from '../enrollments/enrollment-access-policy';

type BootcampCourseView = PublicCourseView &
  Partial<Pick<Course, 'discordUrl' | 'createdById' | 'streampayProductId'>>;

/** معسكر في «معسكراتي» ومعه مدة وصول الطالب إليه. */
export type StudentBootcampView = BootcampView & {
  hasAccess: boolean;
  accessExpired: boolean;
  accessStartsAt: Date | null;
  /** `null` = تسجيل قديم على شروطه السابقة */
  expiresAt: Date | null;
  accessPolicyVersion: string | null;
};

/** معسكر بحالته المحسوبة كما تُعرض في القائمة والصفحة العامة. */
export interface BootcampView extends BootcampAvailability {
  course: BootcampCourseView;
  seatsTaken: number;
  /** نبذة المرشد تصل معه لعرضها في الصفحة العامة — تُكتب من لوحة الأدمن. */
  mentor: {
    id: string;
    fullName: string;
    avatarUrl: string | null;
    bio: string | null;
    /**
     * هل نشر الأدمن ملفّه في صفحة «مرشدو إترا»؟ ارتباطه بالمعسكر لا يكفي:
     * صفحة المرشدين لا تسرد إلا من نُشر صراحةً.
     */
    publishedOnLanding: boolean;
  } | null;
  /** الجهات الشريكة بترتيب العرض — مصفوفة فارغة لمعسكر بلا شريك. */
  partners: BootcampPartnerView[];
  /** Public outline only; lesson bodies, media and resources never enter this projection. */
  curriculum?: PublicCurriculumModule[];
  /** لا يُكشف إلا لمن اشترى — انظر `revealJoinLink`. */
  discordUrl?: string | null;
  /**
   * تقييم خرّيجي المعسكر من استبيان الختام — في صفحة التفاصيل العامة فقط،
   * و`null` ما لم يبلغ عدد الردود حدّ النشر. أرقام مجمّعة بلا نصّ ولا اسم.
   */
  rating?: PublicBootcampRating | null;
  /**
   * آراء الخرّيجين التي كتبوها للنشر واعتمدها الأدمن — الأحدث اعتماداً أولاً،
   * بحدّ `PUBLIC_REVIEWS_LIMIT`. `reviewsTotal` عدد المعتمد كله.
   */
  reviews?: PublicBootcampReview[];
  reviewsTotal?: number;
}

export interface PublicCurriculumModule {
  id: string;
  title: string;
  lessons: Array<{
    id: string;
    title: string;
    durationSeconds: number;
    /** درس معاينة مجانية يُفتح للزائر بلا حساب. */
    isPreview: boolean;
  }>;
}

export interface BootcampPartnerView {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  websiteUrl: string | null;
  bio: string | null;
  type: PartnershipType;
  /**
   * هل له صفحة عامة تُربط؟ المؤرشف يبقى معروضاً على معسكراته التاريخية،
   * لكن صفحته `/partners/:slug` تردّ ٤٠٤ — فربطها يعني رابطاً ميتاً.
   */
  hasPage: boolean;
}

const PARTNERS_INCLUDE = {
  orderBy: { sortOrder: 'asc' },
  select: {
    type: true,
    partner: {
      select: {
        id: true,
        slug: true,
        name: true,
        logoUrl: true,
        websiteUrl: true,
        bio: true,
        publishedAt: true,
        archivedAt: true,
      },
    },
  },
} as const;

type PartnerLinkRow = {
  type: PartnershipType;
  partner: {
    id: string;
    slug: string;
    name: string;
    logoUrl: string | null;
    websiteUrl: string | null;
    bio: string | null;
    publishedAt: Date | null;
    archivedAt: Date | null;
  };
};

export function toPartnerViews(
  links: readonly PartnerLinkRow[] | undefined,
): BootcampPartnerView[] {
  return (links ?? []).map(({ type, partner }) => {
    const { publishedAt, archivedAt, ...rest } = partner;
    return { ...rest, type, hasPage: publishedAt !== null && archivedAt === null };
  });
}

const MENTOR_SELECT = {
  select: {
    id: true,
    fullName: true,
    avatarUrl: true,
    bio: true,
    mentorPublishedAt: true,
  },
} as const;

/** صفّ المرشد كما تُرجعه Prisma بـ`MENTOR_SELECT` — قبل ترجمته للعرض. */
type MentorRow = {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  bio: string | null;
  mentorPublishedAt: Date | null;
};

/** ما يُحمَّل مع كل معسكر يُعرض: مرشده وشركاؤه. */
const BOOTCAMP_INCLUDE = {
  mentor: MENTOR_SELECT,
  partners: PARTNERS_INCLUDE,
} as const;

const PUBLIC_DETAIL_INCLUDE = {
  ...BOOTCAMP_INCLUDE,
  modules: {
    where: { deletedAt: null },
    orderBy: CURRICULUM_ORDER,
    select: {
      id: true,
      title: true,
      lessons: {
        where: { deletedAt: null },
        orderBy: CURRICULUM_ORDER,
        // حقول الحكم على المعاينة تُقرأ هنا وتُسقَط في `toPublicCurriculum`:
        // لا رابط فيديو ولا معرّف مقطع يخرج في الاستجابة العامة.
        select: {
          title: true,
          durationSeconds: true,
          isPreview: true,
          previewApprovedAt: true,
          ...PREVIEW_CANDIDATE_SELECT,
        },
      },
    },
  },
} as const;

/**
 * المنهج كما يراه الزائر: عنوان ومدة وعلامة «معاينة مجانية» فقط.
 *
 * العلامة = أول درس قابل للمشاهدة تلقائياً + ما علّمه المرشد ووافق عليه
 * الأدمن (طلب معلَّق لا يُظهر زراً)، بالقاعدة نفسها
 * التي يفتح بها `CourseAccessService` الدرس.
 */
function toPublicCurriculum(
  modules: ReadonlyArray<{
    id: string;
    title: string;
    lessons: ReadonlyArray<
      PreviewCandidate & {
        title: string;
        durationSeconds: number;
        isPreview: boolean;
        previewApprovedAt: Date | null;
      }
    >;
  }>,
): PublicCurriculumModule[] {
  const autoId = autoPreviewLessonId(modules);
  return modules.map((module) => ({
    id: module.id,
    title: module.title,
    lessons: module.lessons.map((lesson) => ({
      id: lesson.id,
      title: lesson.title,
      durationSeconds: lesson.durationSeconds,
      isPreview: isApprovedPreview(lesson) || lesson.id === autoId,
    })),
  }));
}

/**
 * ترتيب واجهة العرض — **مصدر واحد** للرئيسية و`/bootcamps` وصفحات الشركاء.
 *
 * ترتيب الأدمن اليدوي أولاً، ثم ما لم يُرتَّب بالترتيب التلقائي القديم
 * (الأقرب بداية أولاً، وغير المجدول في الآخر). فمعسكر يُنشر لاحقاً لا يقفز
 * فوق ما رتّبه الأدمن، ولا يختفي: يظهر بعد المرتَّبة حتى يضعه في مكانه.
 */
export const PUBLIC_CATALOG_ORDER = [
  { catalogPosition: { sort: 'asc', nulls: 'last' } },
  { startsAt: 'asc' },
  { createdAt: 'desc' },
] satisfies Prisma.CourseOrderByWithRelationInput[];

function toMentorView(mentor: MentorRow | null): BootcampView['mentor'] {
  if (!mentor) return null;
  const { mentorPublishedAt, ...rest } = mentor;
  return { ...rest, publishedOnLanding: mentorPublishedAt !== null };
}

@Injectable()
export class BootcampsService {
  private readonly logger = new Logger(BootcampsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * يضع ترتيب الأدمن لواجهة العرض: `ids` معسكرات منشورة بالترتيب المطلوب.
   *
   * كل المعرّفات يجب أن تكون معسكرات **منشورة** قائمة: قائمة قديمة في متصفّح
   * الأدمن (معسكر أُلغي نشره أو حُذف في تبويب آخر) تُرفض ولا تُطبَّق نصفاً.
   * المنشور الذي لم يُذكر يعود إلى الترتيب التلقائي بعد المذكورة، أمّا غير
   * المنشور فيحتفظ بموضعه ليعود إليه إن نُشر.
   *
   * معاملة واحدة: لا يرى الزائر ترتيباً نصف مكتوب.
   */
  async setCatalogOrder(ids: readonly string[]): Promise<BootcampView[]> {
    const found = await this.prisma.course.findMany({
      where: {
        id: { in: [...ids] },
        kind: 'BOOTCAMP',
        status: 'PUBLISHED',
        deletedAt: null,
      },
      select: { id: true },
    });
    if (found.length !== ids.length) {
      throw new BadRequestException(
        'تغيّرت قائمة المعسكرات المنشورة منذ فتحت الصفحة — حدّثها ثم أعد الترتيب.',
      );
    }

    await this.prisma.$transaction([
      this.prisma.course.updateMany({
        where: {
          kind: 'BOOTCAMP',
          status: 'PUBLISHED',
          id: { notIn: [...ids] },
          catalogPosition: { not: null },
        },
        data: { catalogPosition: null },
      }),
      ...ids.map((id, index) =>
        this.prisma.course.update({
          where: { id },
          data: { catalogPosition: index + 1 },
          select: { id: true },
        }),
      ),
    ]);
    return this.listPublished();
  }

  /** يمحو الترتيب اليدوي كله فتعود الواجهة إلى الترتيب التلقائي. */
  async resetCatalogOrder(): Promise<BootcampView[]> {
    await this.prisma.course.updateMany({
      where: { kind: 'BOOTCAMP', catalogPosition: { not: null } },
      data: { catalogPosition: null },
    });
    return this.listPublished();
  }

  /**
   * المعسكرات المنشورة بترتيب واجهة العرض (`PUBLIC_CATALOG_ORDER`).
   *
   * `limit` اختياري ويقيّد القراءة (مساعد إترا يطلب سقفاً+١ فيعرف هل بقي غيرها
   * دون قراءة الكتالوج كله). قيمة غير صحيحة موجبة تُهمَل: لا تصل قاعدة البيانات.
   */
  async listPublished(
    filter: { partnerId?: string; limit?: number } = {},
  ): Promise<BootcampView[]> {
    const bootcamps = await this.prisma.course.findMany({
      where: {
        kind: 'BOOTCAMP',
        status: 'PUBLISHED',
        deletedAt: null,
        ...(filter.partnerId
          ? { partners: { some: { partnerId: filter.partnerId } } }
          : {}),
      },
      include: BOOTCAMP_INCLUDE,
      orderBy: PUBLIC_CATALOG_ORDER,
      ...(Number.isInteger(filter.limit) && (filter.limit as number) > 0
        ? { take: filter.limit }
        : {}),
    });

    const counts = await this.seatsTakenFor(bootcamps.map((b) => b.id));
    return bootcamps.map((b) => this.toView(b, counts.get(b.id) ?? 0, false));
  }

  async getBySlug(slug: string, viewerId?: string): Promise<BootcampView> {
    const bootcamp = await this.prisma.course.findFirst({
      where: { slug, kind: 'BOOTCAMP', status: 'PUBLISHED', deletedAt: null },
      include: PUBLIC_DETAIL_INCLUDE,
    });
    if (!bootcamp) throw new NotFoundException('المعسكر غير موجود');

    // رأي مسحوب التسجيل (استرداد/حذف) لا يبقى شاهداً على معسكر لم يعد صاحبه فيه.
    const approvedReviews = {
      courseId: bootcamp.id,
      publicReviewStatus: 'APPROVED',
      publicReview: { not: null },
      enrollment: { deletedAt: null },
    } as const;
    const [counts, enrolled, feedback, reviews, reviewsTotal] = await Promise.all([
      this.seatsTakenFor([bootcamp.id]),
      viewerId
        ? this.isEnrolled(viewerId, bootcamp.id)
        : Promise.resolve(false),
      // الأعمدة الثلاثة المجمَّعة وحدها: نصوص الاستبيان لا تُقرأ في مسار عام.
      this.prisma.bootcampFeedback.findMany({
        where: { courseId: bootcamp.id },
        select: { overallRating: true, hadIssues: true, skillsImpact: true },
      }),
      // الرأي العام وحده مع الاسم الأول: حقول الاستبيان الخاصة لا تُختار هنا.
      this.prisma.bootcampFeedback.findMany({
        where: approvedReviews,
        orderBy: [{ publicReviewDecidedAt: 'desc' }, { id: 'asc' }],
        take: PUBLIC_REVIEWS_LIMIT,
        select: {
          id: true,
          overallRating: true,
          publicReview: true,
          publicReviewConsentAt: true,
          createdAt: true,
          student: { select: { fullName: true } },
        },
      }),
      this.prisma.bootcampFeedback.count({ where: approvedReviews }),
    ]);

    const { modules, ...course } = bootcamp;
    return {
      ...this.toView(course, counts.get(bootcamp.id) ?? 0, enrolled),
      curriculum: toPublicCurriculum(modules),
      rating: publicBootcampRating(feedback),
      reviews: reviews.flatMap((row) => toPublicReview(row) ?? []),
      reviewsTotal,
    };
  }

  /**
   * يمنع بيع مقعد غير موجود — **قبل إنشاء الدفعة فقط**.
   *
   * لا يُنادى عند التسوية عمداً: هناك يكون المال قد أُخذ فعلاً، ورمي استثناء
   * يعني عميلاً دفع ولم يحصل على شيء. حالة التسوية يعالجها
   * `noteOversellAtSettlement` أدناه بالتسجيل والإشعار لا بالمنع.
   */
  async ensurePurchasable(courseId: string): Promise<void> {
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null },
      select: {
        kind: true,
        seats: true,
        startsAt: true,
        endsAt: true,
        enrollmentClosesAt: true,
        deliveryMode: true,
        comingSoon: true,
      },
    });
    if (!course) throw new NotFoundException('المعسكر غير موجود');
    if (course.kind !== 'BOOTCAMP') return;
    // قبل أخذ المال: جدولٌ يمتد بعد نهاية وصول المشتري يُرفض هنا لا بعد الدفع.
    assertScheduleFitsAccess(course);

    const taken = (await this.seatsTakenFor([courseId])).get(courseId) ?? 0;
    const availability = evaluateBootcamp(course, taken);
    if (availability.enrollmentOpen) return;

    throw new BadRequestException(
      availability.closedReason === 'SOLD_OUT'
        ? 'اكتملت مقاعد هذا المعسكر'
        : 'أُغلق التسجيل في هذا المعسكر',
    );
  }

  /**
   * تجاوز السعة عند التسوية: يُسجَّل ويُشعَر به الأدمن، **ولا يُرمى أبداً**.
   *
   * بين الضغط على «ادفع» والعودة من البوابة تمرّ دقائق قد يُباع فيها آخر مقعد
   * لغيره. والقرار أن يُمنح الوصول على أي حال: المال أُخذ، ومقعد زائد في معسكر
   * أونلاين مشكلة إدارية صغيرة، أمّا أخذ المال بلا وصول فكارثة ثقة.
   *
   * ولأن النتيجة إشعار لا منع، **فلا حاجة لقفل ولا معاملة**: تسويتان متزامنتان
   * تُشعران معاً، وهو مقبول. هذا هو سبب صحّة النسخة البسيطة.
   */
  async noteOversellAtSettlement(
    courseId: string,
    studentId: string,
  ): Promise<void> {
    try {
      const course = await this.prisma.course.findFirst({
        where: { id: courseId, deletedAt: null },
        select: {
          kind: true,
          title: true,
          seats: true,
          startsAt: true,
          endsAt: true,
          enrollmentClosesAt: true,
          deliveryMode: true,
          comingSoon: true,
        },
      });
      if (!course || course.kind !== 'BOOTCAMP') return;

      const taken = (await this.seatsTakenFor([courseId])).get(courseId) ?? 0;
      const availability = evaluateBootcamp(course, taken);
      if (availability.enrollmentOpen) return;

      const reason =
        availability.closedReason === 'SOLD_OUT'
          ? 'اكتملت المقاعد'
          : 'أُغلق التسجيل';
      await this.notifications.notifyAdmins({
        type: 'SYSTEM',
        title: 'تسجيل يتجاوز سعة معسكر',
        message:
          `اكتملت تسوية دفعة لمعسكر «${course.title}» بعد أن ${reason}. ` +
          'مُنح المتعلّم وصوله لأن الدفعة تمّت — راجع السعة.',
        data: { courseId, studentId, seatsTaken: taken },
      });
    } catch (error) {
      // لا يُفشل التسوية بحال: الإشعار مساعِد لا شرط لمنح الوصول.
      this.logger.error(`تعذّر فحص سعة المعسكر ${courseId}: ${String(error)}`);
    }
  }

  /**
   * الاسترداد قبل بدء المعسكر فقط: المقعد حُجز وحُرم منه غيره، والجلسة
   * المباشرة لا تُستعاد بعد حضورها. الدورات المسجّلة لا يمسّها هذا القيد.
   */
  async ensureRefundable(courseId: string | null): Promise<void> {
    if (await this.hasStarted(courseId)) {
      throw new BadRequestException(
        'لا يُستردّ مبلغ معسكر بدأ فعلاً — الاسترداد متاح قبل موعد الانطلاق.',
      );
    }
  }

  /**
   * هل انطلق المعسكر؟ سؤالٌ مفصول عن الرمي لأن لوحة الأدمن تحتاج الجواب
   * **لتعرضه** قبل القرار وتسجّله في دفتر التدقيق، لا لتُمنع به. دالة ترمي
   * وحدها تُجبر مناديها على `try/catch` ليقرأ حقيقة بسيطة.
   *
   * `false` لدفعة بلا دورة أو لدورة محذوفة: لا معسكر ثمّة كي ينطلق.
   */
  async hasStarted(courseId: string | null): Promise<boolean> {
    if (!courseId) return false;
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null },
      select: {
        kind: true,
        deliveryMode: true,
        startsAt: true,
        endsAt: true,
        enrollmentClosesAt: true,
        seats: true,
      },
    });
    if (
      !course ||
      course.kind !== 'BOOTCAMP' ||
      course.deliveryMode === 'RECORDED'
    )
      return false;

    return !evaluateBootcamp(course, 0).refundable;
  }

  /** رابط الدخول لا يُكشف إلا لمن اشترى: رابط عام يعني حضوراً بلا دفع. */
  async revealJoinLink(
    courseId: string,
    studentId: string,
  ): Promise<string | null> {
    const [course, enrolled] = await Promise.all([
      this.prisma.course.findFirst({
        where: { id: courseId, deletedAt: null },
        select: { discordUrl: true },
      }),
      this.isEnrolled(studentId, courseId),
    ]);
    return enrolled ? (course?.discordUrl ?? null) : null;
  }

  // ─────────────────────────── لوحات الأدوار ───────────────────────────

  /** معسكرات الطالب المشتراة — تُعرض في لوحته بجانب دوراته. */
  /**
   * «معسكراتي»: كل معسكر اشتراه الطالب ولم يُسحب أو يُسترد — **ومنه ما
   * انتهت مدة وصوله**. المعسكر المنتهي يبقى ظاهراً بتاريخه وحالته (سياسة
   * الشهرين)، لكنه يُعرض بالرؤية العامة: لا رابط دخول لمن انتهى وصوله.
   */
  async listMine(
    studentId: string,
    now: Date = new Date(),
  ): Promise<StudentBootcampView[]> {
    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        studentId,
        deletedAt: null,
        status: { in: [...ACTIVE_ENROLLMENT_STATUSES] },
        course: { kind: 'BOOTCAMP', deletedAt: null },
      },
      select: {
        courseId: true,
        status: true,
        deletedAt: true,
        expiresAt: true,
        accessStartsAt: true,
        accessPolicyVersion: true,
      },
    });
    if (!enrollments.length) return [];

    const byCourse = new Map(enrollments.map((e) => [e.courseId, e]));
    const ids = [...byCourse.keys()];
    const [bootcamps, counts] = await Promise.all([
      this.prisma.course.findMany({
        where: { id: { in: ids } },
        include: BOOTCAMP_INCLUDE,
        orderBy: { startsAt: 'asc' },
      }),
      this.seatsTakenFor(ids),
    ]);
    return bootcamps.map((b) => {
      const enrollment = byCourse.get(b.id)!;
      const hasAccess = isActiveEnrollment(enrollment, now);
      return {
        ...this.toView(b, counts.get(b.id) ?? 0, hasAccess),
        hasAccess,
        accessExpired: hasAccessExpired(enrollment, now),
        accessStartsAt: enrollment.accessStartsAt,
        expiresAt: enrollment.expiresAt,
        accessPolicyVersion: enrollment.accessPolicyVersion,
      };
    });
  }

  /**
   * معسكرات اشترك فيها الطالب ثم حذفتها الإدارة.
   *
   * `listMine` تستبعد المحذوف (لا محتوى ولا جلسات تُعرض له)، فكان المعسكر
   * يختفي من «معسكراتي» بلا أثر ويظنّ من دفع أن اشتراكه ضاع. هذه القائمة
   * تُبقيه ظاهراً بعنوانه وتاريخ إزالته فقط — لا رابط ولا محتوى.
   *
   * الشرط حالة التسجيل لا وجوده: من سُحب وصوله أو استُرد ماله قبل الحذف لم
   * يفقد شيئاً بالحذف، فلا يُبلَّغ به.
   */
  async listRemovedForStudent(studentId: string) {
    const rows = await this.prisma.enrollment.findMany({
      where: {
        studentId,
        deletedAt: null,
        status: { in: [...ACTIVE_ENROLLMENT_STATUSES] },
        course: { kind: 'BOOTCAMP', deletedAt: { not: null } },
      },
      orderBy: { enrolledAt: 'desc' },
      select: {
        courseId: true,
        enrolledAt: true,
        course: { select: { title: true, deletedAt: true } },
      },
    });
    return rows.map((row) => ({
      courseId: row.courseId,
      title: row.course.title,
      enrolledAt: row.enrolledAt,
      removedAt: row.course.deletedAt,
    }));
  }

  /**
   * صفحة المعسكر للطالب المشترك: الجلسات بمواعيدها وتسجيلاتها ورابط الدخول.
   *
   * التسجيل يُعرض لكل من اشترى بلا شرط حضور — من فاتته الجلسة يتابعها، وهذا
   * أصل الوعد الذي بيع له.
   */
  async enrolledDetail(
    courseId: string,
    studentId: string,
    now: Date = new Date(),
  ) {
    if (!(await this.isEnrolled(studentId, courseId))) {
      throw new ForbiddenException('لم تشترك في هذا المعسكر');
    }
    const bootcamp = await this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null },
      include: BOOTCAMP_INCLUDE,
    });
    if (!bootcamp) throw new NotFoundException('المعسكر غير موجود');

    const rows = await this.prisma.liveSession.findMany({
      where: { courseId, deletedAt: null },
      orderBy: { startAt: 'asc' },
      select: {
        id: true,
        title: true,
        description: true,
        startAt: true,
        endAt: true,
        status: true,
        summary: true,
        recordingUrl: true,
        meetingUrl: true,
        delivery: true,
        recordingSegments: { where: { state: 'READY' }, select: { id: true }, take: 1 },
        classroom: { select: { state: true, blockedUserIds: true } },
        // حضور الطالب نفسه وحده — تُبنى عليه «جلسات لم يُسجَّل حضورك فيها»
        // فيجد من فاته يومٌ تسجيلَه أولاً.
        participants: {
          where: { studentId },
          select: { attended: true },
        },
      },
    });
    // `null` = لا صفّ مشاركة (جلسة سبقت اشتراكه) — لا يُقرأ غياباً.
    // والرابط لا يُرسل قبل نافذة الدخول (انظر `redactCourseMeetingUrl`).
    const sessions = rows.map(({ participants, recordingSegments, classroom, ...session }) => ({
      ...redactCourseMeetingUrl({ ...session, courseId }, now),
      attended: participants[0]?.attended ?? null,
      hasAutoRecording: Boolean(bootcamp.status === 'PUBLISHED' && recordingSegments?.length && classroom && session.status !== 'CANCELLED' &&
        (classroom.state === 'ENDED' || session.endAt <= now) && !classroom.blockedUserIds.includes(studentId)),
    }));

    const taken = (await this.seatsTakenFor([courseId])).get(courseId) ?? 0;
    return {
      ...this.toView(bootcamp, taken, true),
      sessions,
      // رابط الجلسة إن وُجد، وإلا رابط المعسكر العام
      joinUrl: bootcamp.discordUrl,
    };
  }

  /** معسكرات المرشد المسنَد إليه — لا معسكرات غيره. */
  async listForMentor(mentorId: string): Promise<BootcampView[]> {
    const bootcamps = await this.prisma.course.findMany({
      where: {
        kind: 'BOOTCAMP',
        deletedAt: null,
        OR: [{ mentorId }, { createdById: mentorId }],
      },
      include: BOOTCAMP_INCLUDE,
      orderBy: { startsAt: 'asc' },
    });
    const counts = await this.seatsTakenFor(bootcamps.map((b) => b.id));
    return bootcamps.map((b) => this.toView(b, counts.get(b.id) ?? 0, true));
  }

  /** كل المعسكرات للأدمن — المسودّات والمؤرشفة معها. */
  async listForAdmin(): Promise<BootcampView[]> {
    const bootcamps = await this.prisma.course.findMany({
      where: { kind: 'BOOTCAMP', deletedAt: null },
      include: BOOTCAMP_INCLUDE,
      orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
    });
    const counts = await this.seatsTakenFor(bootcamps.map((b) => b.id));
    return bootcamps.map((b) => this.toView(b, counts.get(b.id) ?? 0, true));
  }

  /**
   * المسجّلون في معسكر بحضورهم — يقرؤها الأدمن قبل إصدار الشهادات، وتبني
   * عليها صفحة تفاصيل المعسكر جدولها.
   *
   * تشمل `CANCELLED` عمداً: من سُحب وصوله أو استُرد ماله يجب أن يبقى مرئياً
   * للأدمن، وإلا نقص العدد بلا تفسير ولم يجد زرّاً يعيده. يميّزهم `hasAccess`.
   */
  async participants(courseId: string, now: Date = new Date()) {
    const [course, enrollments, sessions] = await Promise.all([
      this.prisma.course.findUnique({
        where: { id: courseId },
        select: { isFree: true, price: true, startsAt: true, endsAt: true },
      }),
      this.prisma.enrollment.findMany({
        where: { courseId, deletedAt: null },
        select: {
          id: true,
          status: true,
          expiresAt: true,
          enrolledAt: true,
          progressPercent: true,
          student: {
            select: {
              id: true,
              fullName: true,
              email: true,
              lastLoginAt: true,
            },
          },
          certificate: { select: { id: true, status: true } },
        },
        orderBy: { enrolledAt: 'asc' },
      }),
      /*
       * المقام: الجلسات المنقضية لا «المُعلَنة منتهية» وحدها.
       *
       * كان الشرط `status: 'COMPLETED'` فقط، وهي حالة لا تُوضع إلا بضغط
       * المرشد «إنهاء الجلسة» يدوياً. مرشدٌ واحد ينسى ⇒ المقام صفر ⇒ حضور
       * كل طلابه صفر ⇒ لوحة الأداء كلها أصفار كاذبة. جلسةٌ مضى وقتها جلسةٌ
       * مضت، أعلنها أحدٌ أم لا. والملغاة تُستثنى: لم تُعقد فلا تُحاسَب.
       */
      this.prisma.liveSession.findMany({
        where: {
          courseId,
          deletedAt: null,
          status: { not: 'CANCELLED' },
          OR: [{ status: 'COMPLETED' }, { endAt: { lt: now } }],
        },
        select: {
          participants: { select: { studentId: true, attended: true } },
        },
      }),
    ]);

    /*
     * المعسكر المجاني: كل مسجّل دفع صفراً وهو بالتعريف مدفوع.
     * المعسكر المدفوع: نبحث عن دفعة `PAID` للطالب على هذا المعسكر بالذات.
     * غياب الدفعة لا يعني بالضرورة احتيالاً — قد يكون اشترك قبل أن يُضاف السعر
     * أو عبر إضافة يدوية — لكن الأدمن يرى المعلومة ويقرّر.
     */
    const courseIsFree = !course || course.isFree || Number(course.price) === 0;
    let paidStudentIds = new Set<string>();
    if (!courseIsFree && enrollments.length > 0) {
      const studentIds = enrollments.map((e) => e.student.id);
      const payments = await this.prisma.payment.findMany({
        where: {
          courseId,
          userId: { in: studentIds },
          status: 'PAID',
        },
        select: { userId: true },
      });
      paidStudentIds = new Set(payments.map((p) => p.userId));
    }

    const total = sessions.length;
    const attendedBy = new Map<string, number>();
    for (const session of sessions) {
      for (const p of session.participants) {
        if (p.attended) {
          attendedBy.set(p.studentId, (attendedBy.get(p.studentId) ?? 0) + 1);
        }
      }
    }

    /*
     * «جارٍ» يقرّر ما إذا كان الخمول يُقاس أصلاً. معسكر بلا تاريخ بدء يُعدّ
     * جارياً: محتواه متاح فور الشراء، فالهجر فيه هجرٌ حقيقي.
     */
    const bootcampRunning =
      !course?.startsAt ||
      (course.startsAt <= now && (!course.endsAt || course.endsAt >= now));

    return enrollments.map((enrollment) => {
      const attended = attendedBy.get(enrollment.student.id) ?? 0;
      const { lastLoginAt, ...student } = enrollment.student;
      const hasAccess = isActiveEnrollment(enrollment);
      const hasPaid = courseIsFree || paidStudentIds.has(enrollment.student.id);
      const attendanceRate = total ? Math.round((attended / total) * 100) : 0;
      return {
        enrollmentId: enrollment.id,
        student,
        attended,
        totalSessions: total,
        // النسبة تُحسب هنا لا في الواجهة: قرار الشهادة يُبنى عليها.
        attendanceRate,
        /*
         * هل دفع هذا الطالب ثمن المعسكر؟ للمجاني دائماً true.
         * للمدفوع: true فقط إن وُجدت دفعة PAID باسمه على هذا المعسكر.
         * يعرضها الأدمن قبل قرار إصدار الشهادة.
         */
        hasPaid,
        // ── ما يلي تقرأه صفحة تفاصيل المعسكر ──
        enrollmentStatus: enrollment.status,
        /** له وصول فعلي الآن؟ `CANCELLED`/`EXPIRED` = مسحوب. */
        hasAccess,
        enrolledAt: enrollment.enrolledAt,
        progressPercent: enrollment.progressPercent,
        lastLoginAt,
        certificate: enrollment.certificate,
        /*
         * الأعلام تُحسب هنا لا في الواجهة: عتبةٌ منسوخة في الطرفين تفترق يوم
         * يتغيّر أحدهما، فيرى الأدمن في الجدول غير ما يراه في التصدير.
         */
        riskFlags: riskFlags(
          {
            attended,
            totalSessions: total,
            attendanceRate,
            hasPaid,
            hasAccess,
            lastLoginAt,
          },
          bootcampRunning,
          now,
        ),
      };
    });
  }

  // ─────────────────────── قراءات لوحة الأدمن ───────────────────────

  /**
   * لقطة أداء معسكر واحد: الإشغال والمال والحضور والجلسات والشهادات.
   *
   * كلّها استعلامات تجميع متوازية لا حلقة على المسجّلين — الصفحة تُفتح على
   * معسكر فيه مئة مشترك، ونداءٌ لكل واحد يجعلها ثانيتين بلا سبب.
   */
  async adminOverview(courseId: string, now: Date = new Date()) {
    const bootcamp = await this.prisma.course.findFirst({
      where: { id: courseId, kind: 'BOOTCAMP', deletedAt: null },
      include: BOOTCAMP_INCLUDE,
    });
    if (!bootcamp) throw new NotFoundException('المعسكر غير موجود');

    const [rows, money, sessions, certificates, seats] = await Promise.all([
      this.participants(courseId, now),
      this.prisma.payment.groupBy({
        by: ['status'],
        where: { courseId, status: { in: ['PAID', 'REFUNDED'] } },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      this.prisma.liveSession.findMany({
        where: { courseId, deletedAt: null },
        select: {
          status: true,
          endAt: true,
          recordingUrl: true,
          summary: true,
        },
      }),
      this.prisma.certificate.count({
        where: { courseId, status: { not: 'REVOKED' } },
      }),
      this.seatsTakenFor([courseId]),
    ]);

    const seatsTaken = seats.get(courseId) ?? 0;
    const active = rows.filter((r) => r.hasAccess);
    const paidRow = money.find((m) => m.status === 'PAID');
    const refundedRow = money.find((m) => m.status === 'REFUNDED');
    const elapsedSessions = sessions.filter(
      (s) =>
        s.status !== 'CANCELLED' && (s.status === 'COMPLETED' || s.endAt < now),
    ).length;

    return {
      ...this.toView(bootcamp, seatsTaken, true),
      enrolled: {
        active: active.length,
        revoked: rows.length - active.length,
        occupancyRate: occupancyRate(seatsTaken, bootcamp.seats),
      },
      revenue: {
        // `Decimal` لا يعبر JSON سليماً — يُحوَّل هنا لا في الواجهة.
        paid: Number(paidRow?._sum.amount ?? 0),
        refunded: Number(refundedRow?._sum.amount ?? 0),
        paidCount: paidRow?._count._all ?? 0,
        refundedCount: refundedRow?._count._all ?? 0,
      },
      attendance: {
        average: averageAttendance(active.map((r) => r.attendanceRate)),
        elapsedSessions,
        totalSessions: sessions.length,
      },
      certificatesIssued: certificates,
      mentorDiscipline: mentorDiscipline(sessions, now),
    };
  }

  /**
   * الحاضرون في كل جلسة بترتيبها الزمني — منحنى التسرّب.
   *
   * `expected` = المشاركون المسجّلون في تلك الجلسة لا مسجّلو المعسكر اليوم:
   * من اشترك بعد الجلسة الثالثة لم يتغيّب عن الأولى.
   */
  async attendanceCurve(courseId: string) {
    const sessions = await this.prisma.liveSession.findMany({
      where: { courseId, deletedAt: null, status: { not: 'CANCELLED' } },
      orderBy: { startAt: 'asc' },
      select: {
        id: true,
        title: true,
        startAt: true,
        endAt: true,
        status: true,
        recordingUrl: true,
        participants: { select: { attended: true } },
      },
    });

    return sessions.map((s) => ({
      id: s.id,
      title: s.title,
      startAt: s.startAt,
      endAt: s.endAt,
      status: s.status,
      hasRecording: s.recordingUrl !== null,
      expected: s.participants.length,
      attended: s.participants.filter((p) => p.attended).length,
    }));
  }

  /**
   * معسكرات طالب واحد كما يراها الأدمن في صفحته — الجواب المباشر على
   * «ما المفتوح لهذا الشخص؟» من ناحية الشخص لا من ناحية المعسكر.
   */
  async listForStudent(studentId: string, now: Date = new Date()) {
    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        studentId,
        deletedAt: null,
        course: { kind: 'BOOTCAMP', deletedAt: null },
      },
      orderBy: { enrolledAt: 'desc' },
      select: {
        id: true,
        status: true,
        expiresAt: true,
        accessStartsAt: true,
        accessPolicyVersion: true,
        enrolledAt: true,
        progressPercent: true,
        courseId: true,
        course: {
          select: {
            id: true,
            title: true,
            slug: true,
            startsAt: true,
            endsAt: true,
          },
        },
        certificate: { select: { id: true, status: true } },
      },
    });
    if (!enrollments.length) return [];

    const courseIds = enrollments.map((e) => e.courseId);
    const [sessions, payments] = await Promise.all([
      this.prisma.liveSession.findMany({
        where: {
          courseId: { in: courseIds },
          deletedAt: null,
          status: { not: 'CANCELLED' },
          OR: [{ status: 'COMPLETED' }, { endAt: { lt: now } }],
        },
        select: {
          courseId: true,
          participants: {
            where: { studentId },
            select: { attended: true },
          },
        },
      }),
      this.prisma.payment.findMany({
        where: {
          userId: studentId,
          courseId: { in: courseIds },
          status: 'PAID',
        },
        select: { courseId: true, amount: true },
      }),
    ]);

    const elapsed = new Map<string, number>();
    const attended = new Map<string, number>();
    for (const s of sessions) {
      if (!s.courseId) continue;
      elapsed.set(s.courseId, (elapsed.get(s.courseId) ?? 0) + 1);
      if (s.participants.some((p) => p.attended)) {
        attended.set(s.courseId, (attended.get(s.courseId) ?? 0) + 1);
      }
    }
    const paidBy = new Map(
      payments.map((p) => [p.courseId as string, Number(p.amount)]),
    );

    return enrollments.map((e) => {
      const total = elapsed.get(e.courseId) ?? 0;
      const hit = attended.get(e.courseId) ?? 0;
      return {
        enrollmentId: e.id,
        course: e.course,
        enrollmentStatus: e.status,
        hasAccess: isActiveEnrollment(e),
        expiresAt: e.expiresAt,
        accessStartsAt: e.accessStartsAt,
        accessPolicyVersion: e.accessPolicyVersion,
        accessExpired: hasAccessExpired(e, now),
        enrolledAt: e.enrolledAt,
        progressPercent: e.progressPercent,
        attended: hit,
        totalSessions: total,
        attendanceRate: percent(hit, total),
        certificate: e.certificate,
        amountPaid: paidBy.get(e.courseId) ?? null,
      };
    });
  }

  /**
   * صفٌّ لكل معسكر وصفٌّ لكل مرشد — شاشة المقارنة التي تُجيب «أيّ معسكر
   * يستحقّ التكرار؟». كل الأرقام من أربعة استعلامات مجمّعة، لا استعلام لكل صف.
   */
  async performanceComparison(now: Date = new Date()) {
    const bootcamps = await this.prisma.course.findMany({
      where: { kind: 'BOOTCAMP', deletedAt: null },
      include: BOOTCAMP_INCLUDE,
      orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
    });
    if (!bootcamps.length) return { bootcamps: [], mentors: [] };

    const ids = bootcamps.map((b) => b.id);
    const [enrollments, money, sessions, certificates] = await Promise.all([
      this.prisma.enrollment.groupBy({
        by: ['courseId', 'status'],
        where: { courseId: { in: ids }, deletedAt: null },
        _count: { _all: true },
      }),
      this.prisma.payment.groupBy({
        by: ['courseId', 'status'],
        where: { courseId: { in: ids }, status: { in: ['PAID', 'REFUNDED'] } },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      this.prisma.liveSession.findMany({
        where: { courseId: { in: ids }, deletedAt: null },
        select: {
          courseId: true,
          status: true,
          endAt: true,
          recordingUrl: true,
          summary: true,
          participants: { select: { attended: true } },
        },
      }),
      this.prisma.certificate.groupBy({
        by: ['courseId'],
        where: { courseId: { in: ids }, status: { not: 'REVOKED' } },
        _count: { _all: true },
      }),
    ]);

    const sessionsBy = new Map<string, typeof sessions>();
    for (const s of sessions) {
      if (!s.courseId) continue;
      const list = sessionsBy.get(s.courseId);
      if (list) list.push(s);
      else sessionsBy.set(s.courseId, [s]);
    }

    const rows = bootcamps.map((b) => {
      const mine = enrollments.filter((e) => e.courseId === b.id);
      const seatsTaken = mine
        .filter((e) => isActiveEnrollment(e))
        .reduce((sum, e) => sum + e._count._all, 0);
      const completed =
        mine.find((e) => e.status === 'COMPLETED')?._count._all ?? 0;
      const paid = money.find(
        (m) => m.courseId === b.id && m.status === 'PAID',
      );
      const refunded = money.find(
        (m) => m.courseId === b.id && m.status === 'REFUNDED',
      );
      const mySessions = sessionsBy.get(b.id) ?? [];
      const elapsed = mySessions.filter(
        (s) =>
          s.status !== 'CANCELLED' &&
          (s.status === 'COMPLETED' || s.endAt < now),
      );
      const seatsOffered = elapsed.reduce(
        (sum, s) => sum + s.participants.length,
        0,
      );
      const seatsFilled = elapsed.reduce(
        (sum, s) => sum + s.participants.filter((p) => p.attended).length,
        0,
      );
      const paidCount = paid?._count._all ?? 0;
      const refundedCount = refunded?._count._all ?? 0;

      return {
        id: b.id,
        title: b.title,
        slug: b.slug,
        status: b.status,
        startsAt: b.startsAt,
        endsAt: b.endsAt,
        availability: evaluateBootcamp(b, seatsTaken, now),
        mentor: toMentorView(b.mentor),
        seatsTaken,
        seats: b.seats,
        occupancyRate: occupancyRate(seatsTaken, b.seats),
        revenue: Number(paid?._sum.amount ?? 0),
        refunded: Number(refunded?._sum.amount ?? 0),
        // مقام نسبة الاسترداد كل الدفعات المكتملة يوماً ما، لا القائمة اليوم.
        refundRate: percent(refundedCount, paidCount + refundedCount),
        attendanceRate: percent(seatsFilled, seatsOffered),
        completionRate: percent(completed, seatsTaken),
        certificatesIssued:
          certificates.find((c) => c.courseId === b.id)?._count._all ?? 0,
        discipline: mentorDiscipline(elapsed, now),
      };
    });

    // تجميع المرشدين من صفوف المعسكرات نفسها — مصدر واحد للأرقام.
    const mentors = new Map<
      string,
      {
        id: string;
        fullName: string;
        bootcamps: number;
        students: number;
        revenue: number;
        attendanceRates: number[];
        closedRates: number[];
        recordedRates: number[];
      }
    >();
    for (const row of rows) {
      if (!row.mentor) continue;
      const entry = mentors.get(row.mentor.id) ?? {
        id: row.mentor.id,
        fullName: row.mentor.fullName,
        bootcamps: 0,
        students: 0,
        revenue: 0,
        attendanceRates: [],
        closedRates: [],
        recordedRates: [],
      };
      entry.bootcamps += 1;
      entry.students += row.seatsTaken;
      entry.revenue += row.revenue;
      // المعسكر الذي لم تنقضِ منه جلسة لا رأي له في متوسط الالتزام.
      if (row.discipline.elapsedSessions > 0) {
        entry.attendanceRates.push(row.attendanceRate);
        entry.closedRates.push(row.discipline.closedRate);
        entry.recordedRates.push(row.discipline.recordedRate);
      }
      mentors.set(entry.id, entry);
    }

    return {
      bootcamps: rows,
      mentors: [...mentors.values()]
        .map((m) => ({
          id: m.id,
          fullName: m.fullName,
          bootcamps: m.bootcamps,
          students: m.students,
          revenue: m.revenue,
          attendanceRate: averageAttendance(m.attendanceRates),
          closedRate: averageAttendance(m.closedRates),
          recordedRate: averageAttendance(m.recordedRates),
        }))
        .sort((a, b) => b.revenue - a.revenue),
    };
  }

  private async isEnrolled(
    studentId: string,
    courseId: string,
  ): Promise<boolean> {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: {
        studentId,
        courseId,
        ...activeEnrollmentWhere(),
      },
      select: { id: true },
    });
    return Boolean(enrollment);
  }

  /**
   * المقاعد المشغولة = التسجيلات الحيّة. تُحسب بتجميعة واحدة لكل القائمة
   * بدل استعلام لكل معسكر (N+1 على صفحة المتجر).
   */
  private async seatsTakenFor(
    courseIds: string[],
  ): Promise<Map<string, number>> {
    if (!courseIds.length) return new Map();
    const rows = await this.prisma.enrollment.groupBy({
      by: ['courseId'],
      where: {
        courseId: { in: courseIds },
        ...activeEnrollmentWhere(),
      },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.courseId, row._count._all]));
  }

  private toView(
    course: Course & { mentor: MentorRow | null; partners?: PartnerLinkRow[] },
    seatsTaken: number,
    canSeePrivate: boolean,
  ): BootcampView {
    const { mentor, partners, ...courseWithoutMentor } = course;
    return {
      ...evaluateBootcamp(course, seatsTaken),
      course: canSeePrivate
        ? courseWithoutMentor
        : toPublicCourse(courseWithoutMentor),
      seatsTaken,
      mentor: toMentorView(mentor),
      partners: toPartnerViews(partners),
      ...(canSeePrivate ? { discordUrl: course.discordUrl } : {}),
    };
  }
}
