import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { PrismaService } from '../../database/prisma/prisma.service';
import { CourseAccessService } from '../courses/course-access.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';
import {
  VIDEO_PROVIDER,
  type IVideoProvider,
} from '../storage/providers/video-provider.interface';
import type { RequestUploadDto } from './dto/lesson-videos.dto';

/**
 * رفع مقاطع الدروس عبر المنصة — بديلٌ ليوتيوب لا نظيرٌ له.
 *
 * يوتيوب لا يكلّف إترا شيئاً؛ وكل مقطع هنا يكلّف تخزيناً وترميزاً وحزمة نقل.
 * لذلك يمرّ هذا المسار بثلاثة صنابير: حدّ حجم، وسقف عدد لكل مرشد، وموافقة أدمن
 * قبل أن يراه أي طالب.
 *
 * و`Lesson.bunnyVideoId` لا يُكتب إلا من `approve` في هذا الملف: المقطع غير
 * المعتمد غير موجود في الدرس أصلاً، فلا يحتاج بوابة عرضٍ يمكن نسيانها.
 */
@Injectable()
export class LessonVideosService {
  private readonly logger = new Logger(LessonVideosService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(VIDEO_PROVIDER) private readonly video: IVideoProvider,
    private readonly settings: SettingsService,
    private readonly access: CourseAccessService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * ما تحتاجه الواجهة قبل أن تعرض زرّ الرفع: هل الميزة مفعَّلة أصلاً، وكم
   * بقي للمرشد من سقفه.
   *
   * بدونه تعرض الواجهة زرّاً يعطي خطأ خادم على منصةٍ لم يُضبط فيها حساب
   * بثّ — والمرشد يقرأ ذلك عطلاً في إترا لا إعداداً ناقصاً.
   */
  async availability(user: AuthUser) {
    const [maxUploadMb, quota] = await Promise.all([
      this.settings.get('video.maxUploadMb'),
      this.settings.get('video.mentorQuota'),
    ]);
    const isAdmin = user.role === ROLES.ADMIN;
    const used = isAdmin
      ? 0
      : await this.prisma.lessonVideoUpload.count({
          where: {
            uploadedById: user.id,
            status: { in: ['PENDING', 'APPROVED'] },
          },
        });
    return {
      enabled: this.video.isConfigured,
      maxUploadMb,
      quota: isAdmin ? null : quota,
      used,
    };
  }

  async requestUpload(user: AuthUser, dto: RequestUploadDto) {
    if (!this.video.isConfigured) {
      throw new ServiceUnavailableException(
        'الرفع عبر المنصة غير مفعَّل حالياً — استعمل رابط يوتيوب.',
      );
    }
    const lesson = await this.ensureManageableLesson(user, dto.lessonId);

    const maxMb = await this.settings.get('video.maxUploadMb');
    if (dto.sizeBytes > maxMb * 1024 * 1024) {
      throw new BadRequestException(
        `حجم المقطع يتجاوز الحدّ المسموح (${maxMb} ميغابايت)`,
      );
    }

    // الأدمن هو المُراجِع، فلا معنى لسقفٍ يحاسبه على ما يعتمده بنفسه.
    if (user.role !== ROLES.ADMIN) {
      const quota = await this.settings.get('video.mentorQuota');
      const live = await this.prisma.lessonVideoUpload.count({
        where: {
          uploadedById: user.id,
          status: { in: ['PENDING', 'APPROVED'] },
        },
      });
      if (live >= quota) {
        throw new BadRequestException(
          `بلغت سقف المقاطع المرفوعة (${quota}). احذف مقطعاً قديماً أو استعمل رابط يوتيوب.`,
        );
      }
    }

    // التذكرة تُطلب **بعد** كل الحرّاس: نداء ناجح هنا يخلق كائناً في Bunny،
    // ورميُ خطأٍ بعده يترك يتيماً لا يحذفه أحد.
    const ticket = await this.video.createTusUpload(
      `${lesson.id} — ${dto.fileName}`,
    );

    const upload = await this.prisma.lessonVideoUpload.create({
      data: {
        lessonId: lesson.id,
        uploadedById: user.id,
        bunnyVideoId: ticket.videoId,
        fileName: dto.fileName,
        status: 'PENDING',
      },
    });

    return { uploadId: upload.id, ...ticket };
  }

  /**
   * إعلان اكتمال الرفع — **والحقيقة تُقرأ من المزوّد**.
   *
   * ما يقوله العميل عن حجم ملفه وعدٌ لا إثبات: متصفّحٌ معدَّل يعلن ميغابايت
   * ويرفع جيغابايت. هنا نسأل Bunny عمّا وصله فعلاً، والمخالف يُحذف فوراً بدل
   * أن يبقى مدفوعاً في المكتبة.
   */
  async completeUpload(user: AuthUser, uploadId: string) {
    const upload = await this.ensureOwnUpload(user, uploadId);
    const remote = await this.video.getVideo(upload.bunnyVideoId);

    const maxMb = await this.settings.get('video.maxUploadMb');
    if (remote.sizeBytes > maxMb * 1024 * 1024) {
      const purged = await this.purge(upload.bunnyVideoId);
      await this.prisma.lessonVideoUpload.update({
        where: { id: upload.id },
        data: {
          status: 'REJECTED',
          reviewNote: `تجاوز الحدّ المسموح (${maxMb} ميغابايت)`,
          reviewedAt: new Date(),
          purgedAt: purged ? new Date() : null,
        },
      });
      throw new BadRequestException(
        `حجم المقطع المرفوع يتجاوز الحدّ المسموح (${maxMb} ميغابايت)`,
      );
    }

    const completed = await this.prisma.lessonVideoUpload.update({
      where: { id: upload.id },
      data: {
        sizeMb: Math.ceil(remote.sizeBytes / (1024 * 1024)),
        durationSeconds: remote.durationSeconds,
      },
    });

    // رفعة الأدمن تُعتمد ذاتياً: هو المُراجِع، وإدخاله طابوراً ينتظر فيه نفسه
    // عبثٌ ظاهر.
    if (user.role === ROLES.ADMIN) {
      return this.approve(user, upload.id);
    }

    await this.notifications.notifyAdmins({
      type: 'SYSTEM',
      title: 'مقطع درس بانتظار المراجعة',
      message: `رفع ${user.fullName} مقطعاً عبر المنصة ينتظر موافقتك.`,
      data: { uploadId: upload.id, lessonId: upload.lessonId },
      dedupeKey: `lesson-video:${upload.id}`,
    });
    return completed;
  }

  /** إلغاء رفعة لم تُراجَع بعد — يحرّر مقعدها من السقف ويوقف تكلفتها. */
  async cancelUpload(user: AuthUser, uploadId: string) {
    const upload = await this.ensureOwnUpload(user, uploadId);
    await this.purge(upload.bunnyVideoId);
    await this.prisma.lessonVideoUpload.delete({ where: { id: upload.id } });
    return { ok: true as const };
  }

  listMine(user: AuthUser, lessonId?: string) {
    return this.prisma.lessonVideoUpload.findMany({
      where: {
        uploadedById: user.id,
        ...(lessonId ? { lessonId } : {}),
        status: { not: 'REPLACED' },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  /** طابور المراجعة — الرفعات المكتملة وحدها؛ غير المكتملة لا شيء فيها يُراجَع. */
  listPending() {
    return this.prisma.lessonVideoUpload.findMany({
      where: { status: 'PENDING', sizeMb: { not: null } },
      orderBy: { createdAt: 'asc' },
      include: {
        uploadedBy: { select: { id: true, fullName: true, email: true } },
        lesson: {
          select: {
            id: true,
            title: true,
            module: {
              select: { course: { select: { id: true, title: true } } },
            },
          },
        },
      },
      take: 100,
    });
  }

  /**
   * رابط معاينة للمُراجِع.
   *
   * لا يمرّ بـ`StorageService.getVideoPlaybackUrl`: حارسه يبحث عن **درسٍ** يحمل
   * هذا المعرّف، والمقطع قيد المراجعة ليس في أي درس بعد — فكان الأدمن يقابَل
   * بـ404 على ما يُطلب منه مراجعته. الصلاحية هنا الدور نفسه على المسار.
   */
  async previewUrl(uploadId: string): Promise<{ url: string }> {
    const upload = await this.prisma.lessonVideoUpload.findUnique({
      where: { id: uploadId },
      select: { bunnyVideoId: true },
    });
    if (!upload) throw new NotFoundException('الرفعة غير موجودة');
    return { url: this.video.getPlaybackUrl(upload.bunnyVideoId) };
  }

  async approve(admin: AuthUser, uploadId: string) {
    const upload = await this.ensureReviewable(uploadId);
    const lesson = await this.prisma.lesson.findFirst({
      where: { id: upload.lessonId, deletedAt: null },
    });
    if (!lesson) throw new NotFoundException('الدرس غير موجود');

    /*
     * تعارض: رفعةٌ أحدث اعتُمدت بينما كانت هذه في الطابور. اعتمادها الآن يعيد
     * الدرس إلى مقطع أقدم بلا أن يقصد الأدمن ذلك — والأصل أن يُرفض صراحةً لا
     * أن يُدهس صامتاً.
     */
    const current = await this.prisma.lessonVideoUpload.findFirst({
      where: { lessonId: lesson.id, status: 'APPROVED' },
      orderBy: { createdAt: 'desc' },
    });
    if (current && current.createdAt > upload.createdAt) {
      throw new ConflictException(
        'اعتُمد مقطع أحدث لهذا الدرس. حدّث الطابور قبل الاعتماد.',
      );
    }

    const previous = lesson.bunnyVideoId;
    await this.prisma.lesson.update({
      where: { id: lesson.id },
      data: {
        bunnyVideoId: upload.bunnyVideoId,
        ...(upload.durationSeconds > 0
          ? { durationSeconds: upload.durationSeconds }
          : {}),
      },
    });

    // المعتمد السابق يصير REPLACED ويُحذف: درسٌ واحد لا يحتاج نسختين مدفوعتين.
    if (previous && previous !== upload.bunnyVideoId) {
      await this.prisma.lessonVideoUpload.updateMany({
        where: { lessonId: lesson.id, status: 'APPROVED' },
        data: { status: 'REPLACED', purgedAt: new Date() },
      });
      await this.purge(previous);
    }

    const approved = await this.prisma.lessonVideoUpload.update({
      where: { id: upload.id },
      data: {
        status: 'APPROVED',
        reviewedAt: new Date(),
        reviewedById: admin.id,
      },
    });

    if (upload.uploadedById !== admin.id) {
      await this.notifications.create({
        userId: upload.uploadedById,
        type: 'SYSTEM',
        title: 'اعتُمد مقطع درسك',
        message: 'صار المقطع ظاهراً لطلاب المعسكر.',
        data: { uploadId: upload.id, lessonId: upload.lessonId },
      });
    }
    return approved;
  }

  async reject(admin: AuthUser, uploadId: string, note: string) {
    const upload = await this.ensureReviewable(uploadId);
    const purged = await this.purge(upload.bunnyVideoId);

    const rejected = await this.prisma.lessonVideoUpload.update({
      where: { id: upload.id },
      data: {
        status: 'REJECTED',
        reviewNote: note,
        reviewedAt: new Date(),
        reviewedById: admin.id,
        purgedAt: purged ? new Date() : null,
      },
    });

    await this.notifications.create({
      userId: upload.uploadedById,
      type: 'SYSTEM',
      title: 'لم يُعتمد مقطع درسك',
      message: note,
      data: { uploadId: upload.id, lessonId: upload.lessonId },
    });
    return rejected;
  }

  /**
   * تنظيف مقاطع درسٍ حُذف. الحذف عندنا ناعم (`deletedAt`)، فلا حذفَ متتالياً
   * يُشغَّل — وبدون هذا يبقى كل مقطع في درسٍ محذوف يُدفَع عنه إلى الأبد.
   */
  async purgeLessonVideos(lessonId: string): Promise<void> {
    const uploads = await this.prisma.lessonVideoUpload.findMany({
      where: { lessonId, purgedAt: null },
      select: { id: true, bunnyVideoId: true },
    });
    for (const upload of uploads) {
      if (await this.purge(upload.bunnyVideoId)) {
        await this.prisma.lessonVideoUpload.update({
          where: { id: upload.id },
          data: { purgedAt: new Date() },
        });
      }
    }
  }

  private async ensureManageableLesson(user: AuthUser, lessonId: string) {
    const lesson = await this.prisma.lesson.findFirst({
      where: { id: lessonId, deletedAt: null },
      include: { module: true },
    });
    if (!lesson) throw new NotFoundException('الدرس غير موجود');
    await this.access.ensureCanManageCourse(user, lesson.module.courseId);
    return lesson;
  }

  /** رفعة المستخدم نفسه وهي `PENDING` — غيرها لا يُعدَّل من هذا المسار. */
  private async ensureOwnUpload(user: AuthUser, uploadId: string) {
    const upload = await this.prisma.lessonVideoUpload.findFirst({
      where: { id: uploadId, uploadedById: user.id, status: 'PENDING' },
    });
    if (!upload) throw new NotFoundException('الرفعة غير موجودة');
    return upload;
  }

  private async ensureReviewable(uploadId: string) {
    const upload = await this.prisma.lessonVideoUpload.findFirst({
      where: { id: uploadId, status: 'PENDING' },
    });
    if (!upload) throw new NotFoundException('لا توجد رفعة منتظرة بهذا المعرّف');
    return upload;
  }

  /**
   * حذف الملف من المزوّد. لا يرمي: قرار قاعدتنا لا يجوز أن يسقط بسبب عطل شبكة
   * عند Bunny — و`purgedAt` الفارغ هو ما يبقي الفشل مرئياً قابلاً للإعادة.
   */
  private async purge(bunnyVideoId: string): Promise<boolean> {
    try {
      await this.video.deleteVideo(bunnyVideoId);
      return true;
    } catch (error) {
      this.logger.error(`تعذّر حذف ${bunnyVideoId} من المزوّد`, error as Error);
      return false;
    }
  }
}
