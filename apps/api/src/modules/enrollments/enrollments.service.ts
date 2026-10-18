import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type { Enrollment } from '@prisma/client';
import { SOCKET_EVENTS } from '@etra/constants';
import { PrismaService } from '../../database/prisma/prisma.service';
import { CertificateDispatcher } from '../certificates/certificate.dispatcher';
import { BootcampRosterService } from '../courses/bootcamp-roster.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type { UpdateProgressInput } from '@etra/validators';
import { BadgeDispatcher } from '../badges/badge.dispatcher';
import { activeEnrollmentWhere, isActiveEnrollment } from './enrollment-active';
import {
  assertScheduleFitsAccess,
  enrollmentAccessWindow,
  hasAccessExpired,
  needsAccessWindow,
} from './enrollment-access-policy';
import { LifecycleService } from '../lifecycle/lifecycle.service';
import { DiscordAccessService } from '../discord/discord-access.service';
import { lockCourseAccess } from './course-access-lock';

/** نتيجة سحب الوصول بعد استرداد دفعة بعينها. */
export type RefundAccessOutcome =
  | { revoked: true }
  | {
      revoked: false;
      /** المصدر الذي ما زال يموّل الوصول، فلم يُلغَ التسجيل. */
      retainedBy: 'payment' | 'grant' | 'free_course';
      coveringId: string;
    };

/** أقصى سرعة تشغيل تُحتسب مشاهدتها — المشغّل يسمح بـ٢× وما دونها. */
const MAX_PLAYBACK_RATE = 2;
/** هامش عند فتح الدرس: استئناف قصير أو فارق ساعة بين الجهاز والخادم. */
const WATCH_START_SLACK_SECONDS = 60;

@Injectable()
export class EnrollmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeGateway,
    private readonly certificateDispatcher: CertificateDispatcher,
    private readonly roster: BootcampRosterService,
    private readonly badges: BadgeDispatcher,
    private readonly lifecycle: LifecycleService,
    /**
     * أدوار مجتمع Discord تتبع الصلاحية. اختيارية ولا تُنتظر: الدفع والتسجيل
     * لا يعتمدان على توفّر Discord (`entitlementChanged` لا يرمي أبداً).
     */
    @Optional() private readonly discord?: DiscordAccessService,
  ) {}

  /** تسجيل مباشر (للدورات المجانية) أو يُستدعى من PaymentsService بعد الدفع */
  async enroll(studentId: string, courseId: string): Promise<Enrollment> {
    return this.createEnrollment(studentId, courseId, { allowPaid: false });
  }

  /** تسجيل بعد دفعة مؤكدة من مزود الدفع */
  async enrollAfterPayment(
    studentId: string,
    courseId: string,
  ): Promise<Enrollment> {
    return this.createEnrollment(studentId, courseId, { allowPaid: true });
  }

  /**
   * سحب التسجيل بعد استرداد **دفعة بعينها** (F-03). لا نحذف السجل — نُلغيه
   * فقط ليبقى التاريخ والتقدّم لو أعاد الطالب الشراء لاحقاً.
   *
   * ## الاسترداد يخصّ الدفعة لا المعسكر
   *
   * التسجيل سطرٌ واحد لكل طالب ومعسكر، والذي يموّله قد يكون أكثر من مصدر.
   * فلا يُلغى إلا إن لم يبقَ له مصدر وصول مشروع غير الدفعة المستردّة:
   * - دفعة أخرى `PAID` للمعسكر نفسه (شراء مكرّر، أو إعادة شراء بعد استرداد
   *   ثم وصول إعادة محاولة متأخرة لاسترداد الأولى)؛
   * - منحة مقعد نشطة (`activeGrantId`)؛
   * - معسكر صار مجانياً.
   *
   * الفحص والإلغاء تحت قفل وصول المعسكر نفسه الذي تأخذه التسوية قبل تفعيل
   * التسجيل: تسويةٌ متزامنة لدفعة أخرى إمّا تُرى `PAID` هنا فيُبقى الوصول، أو
   * تأتي بعد الإلغاء فتُعيد تفعيله — لا تشابك يُلغي وصولاً مدفوعاً.
   */
  async revokeAfterRefund(
    studentId: string,
    courseId: string,
    refundedPaymentId: string,
  ): Promise<RefundAccessOutcome> {
    const outcome = await this.prisma.$transaction(
      async (tx): Promise<RefundAccessOutcome> => {
        await lockCourseAccess(tx, studentId, courseId);
        const otherPayment = await tx.payment.findFirst({
          where: {
            userId: studentId,
            courseId,
            type: 'ONE_TIME',
            status: 'PAID',
            id: { not: refundedPaymentId },
          },
          orderBy: { paidAt: 'asc' },
          select: { id: true },
        });
        if (otherPayment) {
          return { revoked: false, retainedBy: 'payment', coveringId: otherPayment.id };
        }
        const enrollment = await tx.enrollment.findUnique({
          where: { studentId_courseId: { studentId, courseId } },
          select: { activeGrantId: true },
        });
        if (enrollment?.activeGrantId) {
          const grant = await tx.accessGrant.findFirst({
            where: { id: enrollment.activeGrantId, revokedAt: null },
            select: { id: true },
          });
          if (grant) return { revoked: false, retainedBy: 'grant', coveringId: grant.id };
        }
        const course = await tx.course.findUnique({
          where: { id: courseId },
          select: { isFree: true, price: true, deletedAt: true },
        });
        if (course && !course.deletedAt && course.isFree && Number(course.price) === 0) {
          return { revoked: false, retainedBy: 'free_course', coveringId: courseId };
        }
        await tx.enrollment.updateMany({
          where: { studentId, courseId, status: { not: 'CANCELLED' } },
          data: { status: 'CANCELLED', activeGrantId: null },
        });
        return { revoked: true };
      },
    );
    if (!outcome.revoked) return outcome;

    this.discord?.entitlementChanged(studentId);
    // إزالة الجلسات خارج القفل (تكتب صفوف مشاركة عبر خدمة أخرى)، ثم تحقّقٌ:
    // تسويةٌ لدفعة أخرى فعّلت التسجيل بعد إلغائنا تُعاد صفوفها لا تُترك ناقصة.
    await this.roster.removeStudentFromCourseSessions(courseId, studentId);
    const after = await this.prisma.enrollment.findUnique({
      where: { studentId_courseId: { studentId, courseId } },
      select: { status: true, deletedAt: true, expiresAt: true },
    });
    if (isActiveEnrollment(after)) {
      await this.roster.addStudentToCourseSessions(courseId, studentId);
      this.discord?.entitlementChanged(studentId);
    }
    return outcome;
  }

  /**
   * سحب وصول الطالب عن معسكر. يستدعيها الاسترداد وقرار الأدمن المباشر معاً —
   * فالأثر واحد في الحالتين، ونسخُه مرّتين يعني أن تصحيحاً في إحداهما يفوت
   * الأخرى.
   *
   * **لا يمسّ المال.** سحب الوصول قرارٌ تأديبي أو تصحيحي، والاسترداد قرارٌ
   * مالي منفصل يُتَّخذ من شاشته.
   */
  async revokeAccess(
    studentId: string,
    courseId: string,
    context: string,
    requireRosterSync = false,
  ): Promise<void> {
    await this.prisma.enrollment.updateMany({
      where: { studentId, courseId, status: { not: 'CANCELLED' } },
      data: { status: 'CANCELLED', activeGrantId: null },
    });
    // قبل مزامنة الجلسات: فشلُها في الاسترداد يرمي، والدور يُنزع في كل الأحوال.
    this.discord?.entitlementChanged(studentId);

    // يُسحب الوصول للجلسات المجدولة وحدها؛ ما حضره الطالب يبقى في السجلّ.
    const syncRoster = () =>
      this.roster.removeStudentFromCourseSessions(courseId, studentId);
    if (requireRosterSync) await syncRoster();
    else await this.roster.syncQuietly(context, syncRoster);
  }

  /**
   * إعادة وصول سُحب. يعيد الحالة `ACTIVE` بتقدّمها كما كانت — نفس مسار إعادة
   * التنشيط في `createEnrollment` — ويعيد الطالب إلى صفوف الجلسات القادمة.
   *
   * لا يُنشئ تسجيلاً جديداً: من لا تسجيل له لم يُسحب منه شيء، وإنشاؤه هنا
   * يعني منح وصولٍ لمعسكر مدفوع بلا دفعة.
   */
  async restoreAccess(studentId: string, courseId: string): Promise<void> {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { studentId, courseId, deletedAt: null },
      select: { id: true, status: true, expiresAt: true },
    });
    if (!enrollment) throw new NotFoundException('لا تسجيل لهذا الطالب');
    // الإعادة ترفع السحب ولا تمسّ المدة: نافذةٌ انتهت لا تُفتح بزر «إعادة».
    if (hasAccessExpired(enrollment)) {
      throw new ConflictException(
        'انتهت مدة وصول هذا التسجيل — إعادة الوصول لا تمدّد المدة',
      );
    }
    if (enrollment.status === 'ACTIVE' || enrollment.status === 'COMPLETED') {
      throw new ConflictException('وصول الطالب مفتوح أصلاً');
    }

    await this.prisma.enrollment.update({
      where: { id: enrollment.id },
      data: { status: 'ACTIVE' },
    });

    await this.roster.syncQuietly('إعادة وصول', () =>
      this.roster.addStudentToCourseSessions(courseId, studentId),
    );
    this.discord?.entitlementChanged(studentId);
  }

  /**
   * كم استهلك الطالب من المعسكر؟ لقطة للأدمن يقرؤها قبل قرار الاسترداد:
   * «مضى يومان وشاهد ٨٠٪ من المحتوى» قرارٌ مختلف عن «مضى يومان ولم يفتحه».
   *
   * تقرأ التسجيل مهما كانت حالته (بما فيها `CANCELLED`) — على خلاف `getProgress`
   * التي تحرس وصول الطالب لمحتواه. هذه تقرير إداري عن سلوك ماضٍ، وحجبه بعد
   * الإلغاء يُخفي عن الأدمن سببَ قراره نفسه.
   *
   * `null` حين لا تسجيل أصلاً (اشتراك، أو دفعة بلا معسكر) — الواجهة تقول ذلك
   * صراحةً بدل عرض أصفار توحي بطالب لم يشاهد شيئاً.
   */
  async progressSnapshot(
    studentId: string,
    courseId: string | null,
  ): Promise<{
    progressPercent: number;
    lessonsCompleted: number;
    lessonsTotal: number;
    watchedSeconds: number;
    lastActivityAt: Date | null;
    enrollmentStatus: string;
    enrolledAt: Date;
  } | null> {
    if (!courseId) return null;

    const enrollment = await this.prisma.enrollment.findUnique({
      where: { studentId_courseId: { studentId, courseId } },
      select: {
        status: true,
        enrolledAt: true,
        progressPercent: true,
        lessonProgress: {
          where: { lesson: { deletedAt: null, module: { deletedAt: null } } },
          select: { status: true, watchedSeconds: true, updatedAt: true },
        },
      },
    });
    if (!enrollment) return null;

    // الدروس المحذوفة ناعماً تخرج من المقام: نسبة محسوبة على دروس لم تعد
    // معروضة تُنتج «٣ من ١٢» لمعسكر فيه ٨ دروس.
    const lessonsTotal = await this.prisma.lesson.count({
      where: { deletedAt: null, module: { courseId, deletedAt: null } },
    });

    const rows = enrollment.lessonProgress;
    const lastActivityAt = rows.reduce<Date | null>(
      (latest, row) =>
        latest === null || row.updatedAt > latest ? row.updatedAt : latest,
      null,
    );

    return {
      progressPercent:
        lessonsTotal === 0
          ? 0
          : Math.min(
              100,
              Math.round(
                (rows.filter((row) => row.status === 'COMPLETED').length /
                  lessonsTotal) *
                  100,
              ),
            ),
      lessonsCompleted: rows.filter((row) => row.status === 'COMPLETED').length,
      lessonsTotal,
      watchedSeconds: rows.reduce((sum, row) => sum + row.watchedSeconds, 0),
      lastActivityAt,
      enrollmentStatus: enrollment.status,
      enrolledAt: enrollment.enrolledAt,
    };
  }

  /**
   * هل يملك الطالب وصولاً سارياً لهذه الدورة؟ يستخدمه إنشاء الدفع ليمنع
   * شراءً مكرراً لا يضيف شيئاً (نفس شرط التعارض في createEnrollment).
   *
   * ويرمي لتسجيلٍ انتهت مدته: الشراء الثاني لا يجدّد المدة (التسوية تحفظ
   * النافذة الأولى)، فقبول الدفع هنا يعني أخذ المال بلا وصول. التجديد قرار
   * منتج مستقل لم يُعتمد بعد.
   */
  async hasLiveEnrollment(
    studentId: string,
    courseId: string,
  ): Promise<boolean> {
    const existing = await this.prisma.enrollment.findUnique({
      where: { studentId_courseId: { studentId, courseId } },
      select: { status: true, deletedAt: true, expiresAt: true },
    });
    if (hasAccessExpired(existing)) {
      throw new ConflictException(
        'انتهت مدة وصولك إلى هذا المعسكر — تواصل مع الدعم قبل الشراء مجدداً',
      );
    }
    return isActiveEnrollment(existing);
  }

  private async createEnrollment(
    studentId: string,
    courseId: string,
    options: { allowPaid: boolean },
  ): Promise<Enrollment> {
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null, status: 'PUBLISHED' },
    });
    if (!course) throw new NotFoundException('المعسكر غير موجود');
    if (!options.allowPaid && (!course.isFree || Number(course.price) > 0)) {
      throw new BadRequestException('هذا المعسكر يتطلب دفعاً قبل التسجيل');
    }

    // التسجيل لا يُحذف عند الاسترداد أو الانتهاء — يبقى السطر بحالة CANCELLED
    // ليُحفظ التقدّم (انظر revokeAfterRefund). وقيد @@unique([studentId, courseId])
    // يمنع إنشاء سطر جديد، فإعادة الشراء تُعيد تفعيل السطر القائم بدل أن تفشل.
    //
    // القراءة والكتابة تحت قفل وصول المعسكر (F-03): استردادٌ متزامن لدفعة أخرى
    // لا يُلغي ما تفعّله هذه التسوية بعد أن قرأه حيّاً.
    const welcomePending =
      this.lifecycle.mode === 'live' || this.lifecycle.mode === 'dry-run';
    const decided = await this.prisma.$transaction(async (tx) => {
      await lockCourseAccess(tx, studentId, courseId);
      const existing = await tx.enrollment.findUnique({
        where: { studentId_courseId: { studentId, courseId } },
      });
      const isLive = isActiveEnrollment(existing);
      const expired = hasAccessExpired(existing);
      if (!options.allowPaid) {
        if (expired) {
          throw new ConflictException('انتهت مدة وصولك إلى هذا المعسكر');
        }
        if (isLive) throw new ConflictException('أنت مسجّل في هذا المعسكر بالفعل');
        // لا مال أُخذ بعد: الجدول المتعارض يُرفض هنا كما يُرفض عند بدء الدفع.
        assertScheduleFitsAccess(course);
      }
      // Settlement retries preserve progress and repair the roster after partial failures.
      if (isLive && existing) {
        // A late payment adds a funding source; it does not revoke an existing
        // grant. Keep its identity so refunding that payment can retain access.
        return { enrollment: existing, alreadyLive: true as const, expired };
      }

      /*
       * نافذة الوصول تُكتب مرة واحدة عند أول تفعيل وفق السياسة، ولا تُعاد:
       * - تسوية مكرّرة أو إعادة شراء بعد استرداد لا تمدّدان نافذة محفوظة
       *   (ولا تُفتح نافذة انتهت — `hasLiveEnrollment` يمنع الدفع لها أصلاً).
       * - التسجيل القديم المُلغى (بلا نافذة) يدخل السياسة الحالية حين يُفعَّل
       *   من جديد، بدل أن يرث وصولاً غير محدود لعملية استُردّت.
       */
      const window = needsAccessWindow(existing)
        ? enrollmentAccessWindow(course)
        : null;

      /*
       * `mentorId` يُنسخ من الدورة عند التسجيل.
       *
       * كان يُترك فارغاً دائماً، وهو الحقل الذي تقرؤه ثلاثة حرّاس مستقلّة:
       * `chat-access` (يسمح بمراسلة المرشد)، و`course-access::ensureCanReviewSubmission`
       * (يسمح للمرشد بتقييم التسليم)، و`assignments::submit` (يُشعر المرشد). فبقاؤه
       * فارغاً كان يعطّل الثلاثة معاً لكل مشترٍ — وأوضحها المعسكر، إذ يشتري المتعلّم
       * معسكراً لمرشد معلوم ثم لا يستطيع مراسلته ولا يستطيع المرشد تقييم تسليمه.
       *
       * وعند إعادة التفعيل لا يُمحى مرشد مُسنَد يدوياً حين تكون الدورة بلا مرشد.
       */
      const enrollment = existing
        ? await tx.enrollment.update({
            where: { id: existing.id },
            // التقدّم يبقى كما هو؛ نرفع الحجب فقط ونمنح وصولاً جديداً
            data: {
              status: 'ACTIVE',
              deletedAt: null,
              mentorId: course.mentorId ?? existing.mentorId,
              ...(window ?? {}),
              welcomePending,
            },
          })
        : await tx.enrollment.create({
            data: {
              studentId,
              courseId,
              status: 'ACTIVE',
              mentorId: course.mentorId,
              ...window,
              welcomePending,
            },
          });
      return { enrollment, alreadyLive: false as const, expired };
    });

    const { enrollment, expired } = decided;
    if (decided.alreadyLive) {
      if (course.kind === 'BOOTCAMP')
        await this.roster.addStudentToCourseSessions(courseId, studentId);
      return enrollment;
    }

    // شرط `BOOTCAMP` هو ما يمنع نمو صفوف مشاركة للدورات المسجّلة: لا جلسات لها.
    // والتسجيل المنتهي لا يعود إلى صفوف الجلسات القادمة.
    if (course.kind === 'BOOTCAMP' && !expired) {
      const syncRoster = () =>
        this.roster.addStudentToCourseSessions(courseId, studentId);
      // Paid settlement records failures and retries them durably. Direct free
      // enrollment keeps its successful response after the enrollment is saved.
      if (options.allowPaid) await syncRoster();
      else await this.roster.syncQuietly('تسجيل مجاني', syncRoster);
    }

    await this.notifications.create({
      userId: studentId,
      type: 'ENROLLMENT',
      title: 'تم تسجيلك في المعسكر',
      message: `تم تسجيلك بنجاح في "${course.title}"`,
      data: { courseId },
    });
    this.realtime.emitToUser(studentId, SOCKET_EVENTS.ENROLLMENT_CONFIRMED, {
      courseId,
      enrollmentId: enrollment.id,
    });
    // رسالة التأكيد بتاريخي البداية والنهاية — لا تُرسل لتسجيل منتهٍ.
    if (!expired) await this.lifecycle.enrollmentActivated(enrollment.id);
    this.discord?.entitlementChanged(studentId);

    return enrollment;
  }

  /**
   * معسكرات الطالب كما تعرضها بطاقاته.
   *
   * ## `select` دقيق — والسبب أمني قبل أن يكون أدائياً
   *
   * كانت `include: { course: … }` تُرجع صفّ الدورة كاملاً (٣٢ حقلاً)، وفيه
   * `discordUrl`: **رابط الدخول للمعسكر المباشر**. والشرط هنا `deletedAt: null`
   * بلا شرط حالة — عمداً، كي يبقى تقدّم من استُرد ماله محفوظاً ظاهراً — فكان
   * صاحب التسجيل `CANCELLED` يستلم الرابط الذي سُحب وصوله إليه.
   *
   * وهو رابط محميّ في كل مسار آخر: `revealJoinLink` لا تكشفه إلا لتسجيل حيّ،
   * و`toPublicCourse` تحجبه عن غير المشترين. فكان هذا المسار وحده يلتفّ على
   * الاثنين. ولا يُصلحه شرطُ حالة هنا — ذلك يُخفي صفوفاً تحتاجها الشاشة —
   * بل حصرُ الحقول بما تعرضه فعلاً.
   *
   * الحقول أدناه هي **كل** ما تقرؤه شاشات الطالب الأربع من هذا المسار
   * (تحقّقٌ في `enrollment-field-leak.e2e.spec.ts`). زيادةُ حقلٍ هنا تحتاج
   * زيادة قارئٍ له هناك.
   */
  async listMine(studentId: string) {
    const rows = await this.prisma.enrollment.findMany({
      where: { studentId, deletedAt: null },
      orderBy: { enrolledAt: 'desc' },
      select: {
        id: true,
        courseId: true,
        status: true,
        progressPercent: true,
        accessStartsAt: true,
        expiresAt: true,
        accessPolicyVersion: true,
        course: {
          select: {
            title: true,
            // معسكر حذفته الإدارة يبقى في القائمة بحالته — لا يختفي بلا تفسير.
            deletedAt: true,
            deliveryMode: true,
            level: true,
            durationMinutes: true,
            category: { select: { name: true } },
            // «بالشراكة مع …» في بطاقة الدورة الحالية — الاسم والشعار والنوع وحدها.
            partners: {
              orderBy: { sortOrder: 'asc' },
              select: {
                type: true,
                partner: { select: { name: true, logoUrl: true } },
              },
            },
          },
        },
      },
    });
    const now = new Date();
    return rows.map(({ course: { deletedAt: courseRemovedAt, ...course }, ...row }) => ({
      ...row,
      course,
      // المحذوف لا وصول إليه مهما كانت حالة التسجيل: كل مسار محتوى يستبعده.
      hasAccess: !courseRemovedAt && isActiveEnrollment(row, now),
      accessExpired: hasAccessExpired(row, now),
      courseRemovedAt,
    }));
  }

  async getProgress(studentId: string, courseId: string) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { studentId_courseId: { studentId, courseId } },
      include: { lessonProgress: true },
    });
    if (!enrollment) throw new NotFoundException('لست مسجّلاً في هذا المعسكر');
    /*
     * سطر التسجيل يبقى بعد الاسترداد بحالة `CANCELLED` كي يُحفظ التقدّم (انظر
     * `revokeAfterRefund`) — فوجوده ليس دليل وصول. وكان هذا المسار وحده يكتفي
     * بوجوده، فيقرأ مستردُّ ماله تقدّمه وسجلّ دروسه بعد سحب وصوله. بقيّة
     * المسارات تفحص الحالة (`ensureStudentCourseEnrollment`،
     * `updateLessonProgress`) وهذا يوافقها الآن.
     */
    if (!isActiveEnrollment(enrollment)) {
      throw new NotFoundException('لست مسجّلاً في هذا المعسكر');
    }
    return enrollment;
  }

  /** تحديث تقدّم درس + إعادة حساب النسبة + توليد شهادة عند 100% */
  async updateLessonProgress(
    studentId: string,
    input: UpdateProgressInput,
  ): Promise<{ progressPercent: number; completed: boolean }> {
    const lesson = await this.prisma.lesson.findFirst({
      where: { id: input.lessonId, deletedAt: null },
      include: { module: true },
    });
    if (!lesson || lesson.module.deletedAt)
      throw new NotFoundException('الدرس غير موجود');

    const courseId = lesson.module.courseId;
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { studentId_courseId: { studentId, courseId } },
      // نوع الدورة يلزم عند الإتمام لتمييز وسام المعسكر عن وسام الدورة.
      // يُجلب هنا لا باستعلام ثانٍ عند الإتمام: هذا نداء قائم أصلاً.
      include: {
        course: { select: { kind: true, status: true, deletedAt: true } },
      },
    });
    if (!enrollment)
      throw new BadRequestException('لست مسجّلاً في هذا المعسكر');
    if (
      !isActiveEnrollment(enrollment) ||
      enrollment.course?.deletedAt ||
      (enrollment.course?.status && enrollment.course.status !== 'PUBLISHED')
    ) {
      throw new BadRequestException('تسجيلك في هذا المعسكر غير نشط');
    }
    /*
     * ⚠️ مدة المشاهدة يحكم بها الخادم لا المتصفح.
     *
     * كانت `watchedSeconds` رقماً يرسله العميل وحده: طلبٌ برقم كبير — أو سحب
     * شريط الفيديو إلى آخره — يُكمل الدرس، وطلبات متتالية تُصدر شهادة معسكرٍ
     * لم يُشاهَد منه شيء. الآن أوّل حفظ للدرس (تفتحه الواجهة عند العرض) يُثبت
     * لحظة البدء، ولا تُصدَّق مشاهدةٌ أطول مما مرّ منذها بسرعة تشغيل ٢×.
     */
    const existing = await this.prisma.lessonProgress.findUnique({
      where: {
        enrollmentId_lessonId: {
          enrollmentId: enrollment.id,
          lessonId: input.lessonId,
        },
      },
      select: { status: true, watchedSeconds: true, createdAt: true },
    });
    const alreadyCompleted = existing?.status === 'COMPLETED';
    const elapsedSeconds = existing
      ? Math.max(0, Math.floor((Date.now() - existing.createdAt.getTime()) / 1000))
      : 0;
    const credibleSeconds = Math.max(
      existing?.watchedSeconds ?? 0,
      MAX_PLAYBACK_RATE * elapsedSeconds + WATCH_START_SLACK_SECONDS,
    );
    const watchedSeconds = Math.max(
      existing?.watchedSeconds ?? 0,
      Math.min(input.watchedSeconds, credibleSeconds),
    );

    if (input.completed && lesson.durationSeconds > 0 && !alreadyCompleted) {
      if (!existing) {
        throw new BadRequestException('ابدأ مشاهدة الدرس أولاً ثم أكمله');
      }
      if (watchedSeconds < Math.ceil(lesson.durationSeconds * 0.9)) {
        throw new BadRequestException('لم يتم استيفاء مدة مشاهدة الدرس');
      }
    }

    await this.prisma.lessonProgress.upsert({
      where: {
        enrollmentId_lessonId: {
          enrollmentId: enrollment.id,
          lessonId: input.lessonId,
        },
      },
      create: {
        enrollmentId: enrollment.id,
        lessonId: input.lessonId,
        studentId,
        watchedSeconds,
        status: input.completed ? 'COMPLETED' : 'IN_PROGRESS',
        completedAt: input.completed ? new Date() : null,
      },
      update: {
        ...(input.completed && !alreadyCompleted
          ? { status: 'COMPLETED', completedAt: new Date() }
          : {}),
      },
    });

    // طلب قديم أو تبويب آخر لا يُنقص المشاهدة: المقارنة والكتابة ذريّتان.
    await this.prisma.lessonProgress.updateMany({
      where: {
        enrollmentId: enrollment.id,
        lessonId: input.lessonId,
        watchedSeconds: { lt: watchedSeconds },
      },
      data: { watchedSeconds },
    });

    const [totalLessons, completedLessons] = await this.prisma.$transaction([
      this.prisma.lesson.count({
        where: { module: { courseId, deletedAt: null }, deletedAt: null },
      }),
      this.prisma.lessonProgress.count({
        where: {
          enrollmentId: enrollment.id,
          status: 'COMPLETED',
          lesson: { deletedAt: null, module: { courseId, deletedAt: null } },
        },
      }),
    ]);

    const completed = totalLessons > 0 && completedLessons >= totalLessons;
    const progressPercent =
      totalLessons === 0
        ? 0
        : completed ? 100 : Math.min(99, Math.round((completedLessons / totalLessons) * 100));

    // Access may have been revoked/expired while lesson progress was saved.
    // Claim completion against the live row: only one concurrent request may
    // transition ACTIVE -> COMPLETED and dispatch its completion rewards.
    let completedNow = false;
    if (completed) {
      const transition = await this.prisma.enrollment.updateMany({
        where: {
          id: enrollment.id,
          ...activeEnrollmentWhere(),
          status: 'ACTIVE',
          course: { deletedAt: null, status: 'PUBLISHED' },
        },
        data: { progressPercent, status: 'COMPLETED', completedAt: new Date() },
      });
      completedNow = transition.count > 0;
    }
    if (!completedNow) {
      // Already-completed enrollments still accept progress saves, but neither
      // this path nor a stale completion request may restore cancelled access.
      const saved = await this.prisma.enrollment.updateMany({
        where: {
          id: enrollment.id,
          ...activeEnrollmentWhere(),
          course: { deletedAt: null, status: 'PUBLISHED' },
        },
        data: { progressPercent },
      });
      if (saved.count === 0) {
        throw new BadRequestException('تسجيلك في هذا المعسكر غير نشط');
      }
    }

    this.realtime.emitToUser(studentId, SOCKET_EVENTS.COURSE_PROGRESS_UPDATED, {
      courseId,
      progressPercent,
    });

    // عند الإتمام لأول مرة: ولّد الشهادة (طابور مع Redis، أو مباشرة بدونه)
    if (completedNow) {
      await this.certificateDispatcher.dispatch({
        enrollmentId: enrollment.id,
        studentId,
        courseId,
      });

      /*
       * أوسمة الإتمام. الشرط أعلاه (`أول مرّة`) هو ما يجعل البثّ غير مكرّر
       * أصلاً، ويبقى قيد `UNIQUE(userId, badgeId)` حارساً ثانياً.
       *
       * ثلاثة أحداث لا واحد لتفصل أنواع الأوسمة عن بعضها في لوحة الإدارة:
       * «أول دورة» تحت `COURSE_COMPLETED`، و«خمس دورات» تحت
       * `MULTIPLE_COURSES`. ولو كانا حدثاً واحداً لاضطر الاثنان إلى التمييز
       * بشروط متداخلة على نفس المجموعة — و«و» بين شروطها يجعلهما متناقضين.
       *
       * والمعسكر ليس كياناً مستقلاً بل `Course` بـ`kind = BOOTCAMP`، فالحدث
       * الثالث يُبثّ حسب نوع الدورة لا حسب جدول آخر.
       */
      const kind = enrollment.course?.kind;
      const source = `enrollment:${enrollment.id}`;
      const events = [
        { eventType: 'COURSE_COMPLETED' as const, sourceEventId: source },
        {
          eventType: 'MULTIPLE_COURSES' as const,
          sourceEventId: `${source}:multi`,
        },
        ...(kind === 'BOOTCAMP'
          ? [
              {
                eventType: 'BOOTCAMP_COMPLETED' as const,
                sourceEventId: `${source}:bootcamp`,
              },
            ]
          : []),
      ];

      for (const event of events) {
        await this.badges
          .dispatch({
            ...event,
            userId: studentId,
            data: { courseId, courseKind: kind },
          })
          .catch(() => undefined);
      }
    }

    return { progressPercent, completed };
  }
}
