import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma, type LessonVideoUpload } from '@prisma/client';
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
import { LessonVideoPlaybackService } from './playback/lesson-video-playback.service';
import { CranlUploadsService, MAX_OPEN_UPLOADS } from './upload/cranl-uploads.service';
import { processingMode, uploadProvider } from './video-config';
import { videoEvent } from './video-events';

/**
 * ملف Bunny مستبدَل بمقطع CranL يُحفظ ولا يُحذف آلياً: لا حذف لمقاطع Bunny
 * قبل التحقّق من الوصول إلى الحساب واستخراج ملفاته (قرار المالك، 1.57.0).
 * تاريخ التنظيف البعيد يُخرجه من حلقة `retryCleanup` دون عمود جديد.
 */
const LEGACY_BUNNY_RETAIN_UNTIL = new Date('9999-12-31T00:00:00Z');

/** ما يحتاجه حذف ملفات رفعة أيّاً كان مزوّدها. */
type PurgeTarget = Pick<
  LessonVideoUpload,
  'id' | 'provider' | 'bunnyVideoId' | 'originalKey' | 'multipartUploadId'
>;

/** سبب الرفض الذي يُسجَّل حين يلغي المرشد رفعته ويفشل حذف ملفها. */
const CANCELLED_NOTE = 'أُلغيت الرفعة قبل المراجعة.';

const quotaMessage = (quota: number) =>
  `بلغت سقف المقاطع المرفوعة (${quota}). احذف مقطعاً قديماً أو استعمل رابط يوتيوب.`;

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
    private readonly cranl: CranlUploadsService,
    private readonly playback: LessonVideoPlaybackService,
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
    const used = isAdmin ? 0 : await this.liveCount(this.prisma, user.id);
    const provider = uploadProvider(process.env);
    return {
      enabled: provider === 'CRANL' ? this.cranl.isConfigured : this.video.isConfigured,
      provider,
      processingMode: provider === 'CRANL' ? processingMode(process.env) : null,
      maxUploadMb,
      quota: isAdmin ? null : quota,
      used,
      maxOpenUploads: provider === 'CRANL' ? MAX_OPEN_UPLOADS : null,
    };
  }

  async requestUpload(user: AuthUser, dto: RequestUploadDto) {
    // المزوّد يُختار للرفعات **الجديدة** وحدها؛ كل رفعة قائمة تبقى على مزوّدها.
    if (uploadProvider(process.env) === 'CRANL') {
      const lesson = await this.ensureManageableLesson(user, dto.lessonId);
      return this.cranl.requestUpload(user, lesson.id, dto);
    }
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
    const quota =
      user.role === ROLES.ADMIN
        ? null
        : await this.settings.get('video.mentorQuota');

    /*
     * فحصٌ مبكّر للسقف — سريعٌ لا حاسم. غايته ألّا يُنشأ كائن في Bunny لمرشدٍ
     * بلغ سقفه أصلاً؛ أما الحسم الذرّي فعند الإدراج أدناه.
     */
    if (quota !== null && (await this.liveCount(this.prisma, user.id)) >= quota)
      throw new BadRequestException(quotaMessage(quota));

    // التذكرة تُطلب **بعد** كل الحرّاس: نداء ناجح هنا يخلق كائناً في Bunny،
    // ورميُ خطأٍ بعده يترك يتيماً لا يحذفه أحد — فما بعدها يُنظّف بنفسه.
    const intent = await this.prisma.videoUploadIntent.create({
      data: { cleanupAfter: new Date(Date.now() + 60 * 60_000) },
    });
    const ticket = await this.openTusUpload(`etra-upload:${intent.id}`);

    let upload: { id: string };
    try {
      upload = await this.createWithinQuota(
        {
          lessonId: lesson.id,
          uploadedById: user.id,
          bunnyVideoId: ticket.videoId,
          fileName: dto.fileName,
          status: 'PENDING',
        },
        quota,
        intent.id,
      );
    } catch (error) {
      // السقف (أو تعارض) ردّ الرفعة بعد إنشاء الكائن — لا يُترك مدفوعاً.
      await this.purge(ticket.videoId);
      throw error;
    }

    return { uploadId: upload.id, provider: 'BUNNY' as const, ...ticket };
  }

  partUrls(user: AuthUser, uploadId: string, partNumbers: number[]) {
    return this.cranl.partUrls(user, uploadId, partNumbers);
  }

  uploadedParts(user: AuthUser, uploadId: string) {
    return this.cranl.uploadedParts(user, uploadId);
  }

  retryProcessing(user: AuthUser, uploadId: string) {
    return this.cranl.retryProcessing(user, uploadId);
  }

  /**
   * إدراج الرفعة والعدّ في معاملةٍ واحدة `Serializable`.
   *
   * العدّ ثم الإدراج في نداءين منفصلين يترك ثغرة: طلبان متزامنان يقرآن آخر
   * خانة متاحة فيستعملانها معاً. العزل هنا يجعل قراءة العدّ جزءاً ممّا يُحمى،
   * فيُجهض أحدهما بـP2034 بدل أن يمرّا.
   */
  private async createWithinQuota(
    data: Prisma.LessonVideoUploadUncheckedCreateInput,
    quota: number | null,
    intentId: string,
  ): Promise<{ id: string }> {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          if (
            quota !== null &&
            (await this.liveCount(tx, data.uploadedById)) >= quota
          )
            throw new BadRequestException(quotaMessage(quota));
          // Removing the intent and recording the video must commit together.
          await tx.videoUploadIntent.delete({
            where: {
              id: intentId,
              createdAt: { gt: new Date(Date.now() - 60 * 60_000) },
            },
          });
          return tx.lessonVideoUpload.create({ data });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if ((error as { code?: string }).code === 'P2034')
        throw new ConflictException(
          'طلب رفعٍ آخر يجري الآن على حسابك. أعد المحاولة بعد لحظة.',
        );
      throw error;
    }
  }

  /** ما يشغل مقعداً من سقف المرشد: المنتظِر والمعتمَد وحدهما. */
  private liveCount(
    db: Pick<PrismaService, 'lessonVideoUpload'>,
    uploadedById: string,
  ): Promise<number> {
    return db.lessonVideoUpload.count({
      where: { uploadedById, status: { in: ['PENDING', 'APPROVED'] } },
    });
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
    if (upload.provider === 'CRANL') return this.cranl.complete(user, upload.id);
    const bunnyVideoId = upload.bunnyVideoId!;
    const remote = await this.readRemote(bunnyVideoId);

    const maxMb = await this.settings.get('video.maxUploadMb');
    if (remote.sizeBytes > maxMb * 1024 * 1024) {
      const claimed = await this.prisma.lessonVideoUpload.updateMany({
        where: { id: upload.id, status: 'PENDING' },
        data: {
          status: 'REJECTED',
          reviewNote: `تجاوز الحدّ المسموح (${maxMb} ميغابايت)`,
          reviewedAt: new Date(),
        },
      });
      if (!claimed.count)
        throw new ConflictException('روجعت الرفعة أثناء التحقق.');
      if (await this.purge(bunnyVideoId)) {
        await this.prisma.lessonVideoUpload.update({
          where: { id: upload.id },
          data: { purgedAt: new Date() },
        });
      }
      throw new BadRequestException(
        `حجم المقطع المرفوع يتجاوز الحدّ المسموح (${maxMb} ميغابايت)`,
      );
    }

    /*
     * صفر بايت = لم يصل شيء. إعلان اكتمالٍ لرفعةٍ لم تبدأ يُدخل الطابور سجلاً
     * «مكتملاً» بلا ملف، والأدمن يقابَل بمقطعٍ لا يُشغَّل.
     */
    if (remote.sizeBytes <= 0) {
      throw new BadRequestException(
        'لم يصل الملف إلى مزوّد البثّ بعد. أعد الرفع أو ألغِ الرفعة.',
      );
    }

    const completed = await this.prisma.lessonVideoUpload.updateMany({
      where: { id: upload.id, status: 'PENDING' },
      data: {
        sizeMb: Math.ceil(remote.sizeBytes / (1024 * 1024)),
        durationSeconds: remote.durationSeconds,
      },
    });

    if (!completed.count)
      throw new ConflictException('روجعت الرفعة أثناء التحقق.');

    /*
     * رفعة الأدمن تُعتمد ذاتياً: هو المُراجِع، وإدخاله طابوراً ينتظر فيه نفسه
     * عبثٌ ظاهر. لكن الترميز غير فوريّ — ومقطعٌ لم يُرمَّز بعدُ لا يُشغَّل، فلا
     * يُكتب في الدرس. حينها يدخل الطابور كغيره ويعتمده الأدمن حين يجهز.
     */
    if (user.role === ROLES.ADMIN && remote.encoded) {
      return this.approve(user, upload.id);
    }

    await this.notifications.notifyAdmins({
      type: 'SYSTEM',
      title: 'مقطع درس بانتظار المراجعة',
      message: `رفع ${user.fullName} مقطعاً عبر المنصة ينتظر موافقتك.`,
      data: { uploadId: upload.id, lessonId: upload.lessonId },
      dedupeKey: `lesson-video:${upload.id}`,
    });
    return this.prisma.lessonVideoUpload.findUnique({
      where: { id: upload.id },
    });
  }

  /**
   * إلغاء رفعة لم تُراجَع بعد — يحرّر مقعدها من السقف ويوقف تكلفتها.
   *
   * الترتيب مقصود: الحالة تُحسم أولاً بشرطٍ على `PENDING` فلا يسابقنا اعتمادٌ
   * أو رفضٌ إلى نفس السجل، ثم يُحذف الملف. ومحو السجل مشروطٌ بنجاح الحذف: سجلٌ
   * ممحوّ وملفٌ باقٍ في Bunny هو بالضبط الفيديو المدفوع الذي لا يتابعه أحد.
   */
  async cancelUpload(user: AuthUser, uploadId: string) {
    const upload = await this.ensureOwnUpload(user, uploadId);
    if (upload.provider === 'CRANL') return this.cranl.cancel(upload);
    const claimed = await this.prisma.lessonVideoUpload.updateMany({
      where: { id: upload.id, status: 'PENDING' },
      data: {
        status: 'REJECTED',
        reviewNote: CANCELLED_NOTE,
        reviewedAt: new Date(),
      },
    });
    if (claimed.count === 0)
      throw new ConflictException('روجعت هذه الرفعة قبل إلغائها.');

    // المقعد تحرّر بالحالة أعلاه؛ فشل الحذف يبقى مرئياً في `purgedAt` الفارغ.
    const purged = await this.purge(upload.bunnyVideoId!);
    if (purged) {
      await this.prisma.lessonVideoUpload.delete({ where: { id: upload.id } });
    }
    return { ok: true as const, purged };
  }

  /**
   * رفعات المرشد بما يحتاجه ليعرف أين هي: الرفع، ثم المعالجة، ثم قرار الإدارة.
   * مفاتيح التخزين ومعرّف الرفع المتعدّد لا تُعاد — لا شأن للواجهة بها.
   */
  listMine(user: AuthUser, lessonId?: string) {
    return this.prisma.lessonVideoUpload.findMany({
      where: {
        uploadedById: user.id,
        ...(lessonId ? { lessonId } : {}),
        status: { not: 'REPLACED' },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        lessonId: true,
        provider: true,
        fileName: true,
        status: true,
        reviewNote: true,
        sizeMb: true,
        durationSeconds: true,
        processingStatus: true,
        processingProgress: true,
        processingErrorCode: true,
        processingError: true,
        partCount: true,
        partSizeBytes: true,
        lastPartBytes: true,
        renditions: true,
        createdAt: true,
        subtitles: { select: { language: true, label: true } },
      },
    });
  }

  /** طابور المراجعة — الرفعات المكتملة وحدها؛ غير المكتملة لا شيء فيها يُراجَع. */
  listPending() {
    return this.prisma.lessonVideoUpload.findMany({
      where: {
        status: 'PENDING',
        sizeMb: { not: null },
        // رفعة CranL لم تصل الحاوية كاملةً بعد لا شيء فيها يُراجَع.
        OR: [{ provider: 'BUNNY' }, { processingStatus: { not: 'UPLOADING' } }],
      },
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
  async previewUrl(user: AuthUser, uploadId: string) {
    const upload = await this.prisma.lessonVideoUpload.findUnique({
      where: { id: uploadId },
      select: { bunnyVideoId: true, provider: true },
    });
    if (!upload) throw new NotFoundException('الرفعة غير موجودة');
    if (upload.provider === 'CRANL') {
      return { kind: 'player' as const, session: await this.playback.reviewSession(user, uploadId) };
    }
    return { kind: 'embed' as const, url: this.video.getPlaybackUrl(upload.bunnyVideoId!) };
  }

  /**
   * اعتماد مقطع — **حفظةٌ واحدة**، وبعد التثبّت من أنه يعمل أصلاً.
   *
   * الاعتماد قرارٌ مركّب: يكتب المقطع في الدرس، ويُقصي المعتمد السابق، ويقيّد
   * القرار في سجل الرفعة. تنفيذها نداءات متفرّقة يعني أن عطلاً في المنتصف يترك
   * الدرس يعرض مقطعاً سجلّه ما زال `PENDING`. المعاملة تجعلها كلاًّ أو لا شيء،
   * والشرط `status: 'PENDING'` في الحجز يجعل اعتماداً ورفضاً متزامنين
   * ينتهيان بفائزٍ واحد لا بحالتين متعارضتين.
   *
   * وقبل ذلك كله: المقطع يُقرأ من المزوّد. سجلٌّ مكتمل لا يعني ملفاً قابلاً
   * للتشغيل — الترميز يستغرق وقتاً، واعتمادُ ما لم يُرمَّز يستبدل مقطعاً يعمل
   * بآخر لا يعمل أمام الطلاب.
   */
  async approve(admin: AuthUser, uploadId: string) {
    const upload = await this.ensureReviewable(uploadId);
    if (upload.sizeMb === null)
      throw new ConflictException(
        'لم يكتمل رفع هذا المقطع بعد — لا شيء فيه يُعتمد.',
      );

    const cranl = upload.provider === 'CRANL';
    let remote = { sizeBytes: 0, durationSeconds: upload.durationSeconds, encoded: false };
    if (cranl) {
      // الترميز عندنا لا عند المزوّد: الحكم لحالة المعالجة التي كتبها العامل بعد فحص مخرجاته.
      if (upload.processingStatus !== 'READY')
        throw new ConflictException(
          upload.processingStatus === 'FAILED'
            ? 'فشلت معالجة المقطع — أعد تشغيل المعالجة أو ارفضه.'
            : 'ما زال المقطع قيد المعالجة — لن يُشغَّل قبل أن ينتهي. أعد المحاولة بعد قليل.',
        );
    } else {
      remote = await this.readRemote(upload.bunnyVideoId!);
      const maxMb = await this.settings.get('video.maxUploadMb');
      if (remote.sizeBytes <= 0 || remote.sizeBytes > maxMb * 1024 * 1024)
        throw new ConflictException('حجم المقطع غير صالح للاعتماد.');
      if (!remote.encoded)
        throw new ConflictException(
          'ما زال المزوّد يرمّز المقطع — لن يُشغَّل قبل أن ينتهي. أعد المحاولة بعد قليل.',
        );
    }

    const { approved, previous, replacedIds, replacedCranl } = await this.prisma.$transaction(
      async (tx) => {
        // Lock the shared lesson before reading its current video or claiming an upload.
        await tx.$queryRaw`SELECT id FROM lessons WHERE id = ${upload.lessonId}::uuid FOR UPDATE`;
        const lesson = await tx.lesson.findFirst({
          where: { id: upload.lessonId, deletedAt: null },
        });
        if (!lesson) throw new NotFoundException('الدرس غير موجود');

        /*
         * حجز الرفعة أولاً: من يصل ثانياً — اعتماداً كان أو رفضاً — يجد صفراً
         * ويُجهض قبل أن يمسّ الدرس.
         */
        const claimed = await tx.lessonVideoUpload.updateMany({
          where: { id: upload.id, status: 'PENDING' },
          data: { status: 'APPROVED' },
        });
        if (claimed.count === 0)
          throw new ConflictException(
            'روجعت هذه الرفعة للتوّ. حدّث الطابور قبل الاعتماد.',
          );

        /*
         * تعارض: رفعةٌ أحدث اعتُمدت بينما كانت هذه في الطابور. اعتمادها الآن
         * يعيد الدرس إلى مقطع أقدم بلا أن يقصد الأدمن ذلك — والأصل أن يُرفض
         * صراحةً لا أن يُدهس صامتاً.
         */
        const current = await tx.lessonVideoUpload.findFirst({
          where: {
            lessonId: lesson.id,
            status: 'APPROVED',
            id: { not: upload.id },
          },
          orderBy: { createdAt: 'desc' },
        });
        if (current && current.createdAt > upload.createdAt)
          throw new ConflictException(
            'اعتُمد مقطع أحدث لهذا الدرس. حدّث الطابور قبل الاعتماد.',
          );

        const previous = lesson.bunnyVideoId;
        /*
         * الدرس يحمل مقطعاً واحداً: اعتماد CranL يُفرغ معرّف Bunny والعكس، وإلا
         * بقي المقطع القديم يسبق الجديد في التشغيل أو يُشغَّل بعد حذفه.
         * والمفتاح الأجنبي يُكتب قيمةً لا `connect` (انظر مزلق `connect` في
         * علاقات واحد-لواحد).
         */
        await tx.lesson.update({
          where: { id: lesson.id },
          data: {
            bunnyVideoId: cranl ? null : upload.bunnyVideoId,
            videoUploadId: cranl ? upload.id : null,
            ...(remote.durationSeconds > 0
              ? { durationSeconds: remote.durationSeconds }
              : {}),
          },
        });

        /*
         * المعتمد السابق يصير REPLACED: درسٌ واحد لا يحتاج نسختين مدفوعتين.
         * لكن `purgedAt` لا يُكتب هنا — يُكتب بعد نجاح الحذف فعلاً، وإلا صار
         * السجل يشهد بحذفٍ لم يقع فيضيع الملف من كل متابعة.
         */
        let replacedIds: string[] = [];
        let replacedCranl: PurgeTarget[] = [];
        const outgoing = {
          lessonId: lesson.id,
          status: 'APPROVED' as const,
          id: { not: upload.id },
        };
        if (previous && previous !== upload.bunnyVideoId) {
          const bunnyOutgoing = { ...outgoing, provider: 'BUNNY' as const };
          replacedIds = (
            await tx.lessonVideoUpload.findMany({
              where: bunnyOutgoing,
              select: { id: true },
            })
          ).map((row) => row.id);
          await tx.lessonVideoUpload.updateMany({
            where: bunnyOutgoing,
            // مقطع Bunny يستبدله مقطع CranL: يُحفظ ملفه (انظر LEGACY_BUNNY_RETAIN_UNTIL).
            data: cranl
              ? { status: 'REPLACED', cleanupRetryAt: LEGACY_BUNNY_RETAIN_UNTIL }
              : { status: 'REPLACED' },
          });
        }
        const cranlOutgoing = { ...outgoing, provider: 'CRANL' as const };
        replacedCranl = await tx.lessonVideoUpload.findMany({
          where: cranlOutgoing,
          select: {
            id: true,
            provider: true,
            bunnyVideoId: true,
            originalKey: true,
            multipartUploadId: true,
          },
        });
        if (replacedCranl.length > 0) {
          await tx.lessonVideoUpload.updateMany({
            where: cranlOutgoing,
            data: { status: 'REPLACED' },
          });
        }

        const approved = await tx.lessonVideoUpload.update({
          where: { id: upload.id },
          data: {
            reviewedAt: new Date(),
            reviewedById: admin.id,
            durationSeconds: remote.durationSeconds,
          },
        });
        return { approved, previous, replacedIds, replacedCranl };
      },
    );

    // خارج المعاملة: نداء الشبكة لا يُبقي معاملةً مفتوحة، وفشله لا يُسقط قراراً حُفظ.
    if (
      !cranl &&
      previous &&
      previous !== upload.bunnyVideoId &&
      (await this.purge(previous)) &&
      replacedIds.length > 0
    ) {
      await this.prisma.lessonVideoUpload.updateMany({
        where: { id: { in: replacedIds } },
        data: { purgedAt: new Date() },
      });
    }
    for (const row of replacedCranl) {
      if (await this.cranl.purge(row)) {
        await this.prisma.lessonVideoUpload.update({
          where: { id: row.id },
          data: { purgedAt: new Date() },
        });
      }
    }
    videoEvent(this.logger, 'review.approved', { uploadId: upload.id, provider: upload.provider });

    // الإشعار لا يُسقط اعتماداً حُفظ: فشله يُسجَّل ويمضي.
    await this.notifyMentorsOfAdminUpload(upload).catch((error: unknown) =>
      this.logger.error('تعذّر إشعار المرشد بمقطعٍ رفعته الإدارة', error),
    );

    if (upload.uploadedById !== admin.id) {
      await this.notifications
        .create({
          userId: upload.uploadedById,
          type: 'SYSTEM',
          title: 'اعتُمد مقطع درسك',
          message: 'صار المقطع ظاهراً لطلاب المعسكر.',
          data: { uploadId: upload.id, lessonId: upload.lessonId },
        })
        .catch((error: unknown) =>
          this.logger.error('تعذّر إشعار اعتماد المقطع', error),
        );
    }
    return approved;
  }

  /**
   * الإدارة رفعت المقطع نيابةً عن المرشد — والمرشد يعرف ذلك من إترا لا من طلابه.
   *
   * المستلمون: مرشد المعسكر المسؤول، ومن أنشأه إن كان مرشداً (كلاهما يملك
   * المحتوى في `ensureCanManageCourse`). رفعة المرشد نفسه لا تمرّ من هنا: دور
   * الرافع يُقرأ من القاعدة، لا من دور من ضغط «اعتماد».
   */
  private async notifyMentorsOfAdminUpload(upload: {
    id: string;
    lessonId: string;
    uploadedById: string;
  }): Promise<void> {
    const [uploader, lesson] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: upload.uploadedById },
        select: { role: true },
      }),
      this.prisma.lesson.findUnique({
        where: { id: upload.lessonId },
        select: {
          title: true,
          module: {
            select: {
              course: {
                select: { id: true, title: true, mentorId: true, createdById: true },
              },
            },
          },
        },
      }),
    ]);
    if (uploader?.role !== ROLES.ADMIN || !lesson) return;
    const course = lesson.module.course;
    const candidates = [course.mentorId, course.createdById].filter(
      (id): id is string => Boolean(id) && id !== upload.uploadedById,
    );
    if (candidates.length === 0) return;
    const mentors = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(candidates)] }, role: ROLES.MENTOR },
      select: { id: true },
    });
    for (const mentor of mentors) {
      await this.notifications.create({
        userId: mentor.id,
        type: 'SYSTEM',
        title: 'أضافت الإدارة مقطعاً لدرسك',
        message: `رفعت الإدارة مقطع درس «${lesson.title}» في «${course.title}» نيابةً عنك، وصار ظاهراً لطلاب المعسكر.`,
        data: { uploadId: upload.id, lessonId: upload.lessonId, courseId: course.id },
        dedupeKey: `lesson-video-on-behalf:${upload.id}:${mentor.id}`,
      });
    }
  }

  /**
   * المقطع المعروض الآن في الدرس ومن رفعه — لمرشدٍ رفعت الإدارة عنه، أو أدمنٍ
   * يرفع فوق مقطع المرشد. `mine` وحده لا يكفي: لا يُظهر إلا رفعات صاحبه.
   */
  async currentForLesson(user: AuthUser, lessonId: string) {
    const lesson = await this.ensureManageableLesson(user, lessonId);
    const select = {
      id: true,
      fileName: true,
      provider: true,
      reviewedAt: true,
      uploadedById: true,
      uploadedBy: { select: { fullName: true, email: true, role: true } },
    } as const;
    const active = lesson.videoUploadId
      ? await this.prisma.lessonVideoUpload.findUnique({
          where: { id: lesson.videoUploadId },
          select,
        })
      : lesson.bunnyVideoId
        ? await this.prisma.lessonVideoUpload.findUnique({
            where: { bunnyVideoId: lesson.bunnyVideoId },
            select,
          })
        : null;
    if (!active) return { current: null };
    return {
      current: {
        uploadId: active.id,
        fileName: active.fileName,
        provider: active.provider,
        approvedAt: active.reviewedAt,
        uploadedByName: active.uploadedBy.fullName?.trim() || active.uploadedBy.email,
        byAdmin: active.uploadedBy.role === ROLES.ADMIN,
        mine: active.uploadedById === user.id,
      },
    };
  }

  /**
   * الرفض يقيَّد قبل أن يُحذف الملف — لا العكس.
   *
   * الحذف أولاً يعني أن اعتماداً متزامناً قد يفوز بالسجل بعد أن صار ملفه
   * محذوفاً، فيظهر للطلاب درسٌ بمقطعٍ لم يعد موجوداً.
   */
  async reject(admin: AuthUser, uploadId: string, note: string) {
    const upload = await this.ensureReviewable(uploadId);
    const claimed = await this.prisma.lessonVideoUpload.updateMany({
      where: { id: upload.id, status: 'PENDING' },
      data: {
        status: 'REJECTED',
        reviewNote: note,
        reviewedAt: new Date(),
        reviewedById: admin.id,
      },
    });
    if (claimed.count === 0)
      throw new ConflictException(
        'روجعت هذه الرفعة للتوّ. حدّث الطابور قبل الرفض.',
      );

    const purged = await this.purgeUpload(upload);
    videoEvent(this.logger, 'review.rejected', { uploadId: upload.id, provider: upload.provider, purged });
    const rejected = await this.prisma.lessonVideoUpload.update({
      where: { id: upload.id },
      data: { purgedAt: purged ? new Date() : null },
    });

    await this.notifications
      .create({
        userId: upload.uploadedById,
        type: 'SYSTEM',
        title: 'لم يُعتمد مقطع درسك',
        message: note,
        data: { uploadId: upload.id, lessonId: upload.lessonId },
      })
      .catch((error: unknown) =>
        this.logger.error('تعذّر إشعار رفض المقطع', error),
      );
    return rejected;
  }

  /**
   * تنظيف مقاطع درسٍ حُذف. الحذف عندنا ناعم (`deletedAt`)، فلا حذفَ متتالياً
   * يُشغَّل — وبدون هذا يبقى كل مقطع في درسٍ محذوف يُدفَع عنه إلى الأبد.
   */
  async purgeLessonVideos(lessonId: string): Promise<void> {
    const uploads = await this.prisma.lessonVideoUpload.findMany({
      where: { lessonId, purgedAt: null },
      select: {
        id: true,
        provider: true,
        bunnyVideoId: true,
        originalKey: true,
        multipartUploadId: true,
      },
    });
    for (const upload of uploads) {
      if (await this.purgeUpload(upload)) {
        await this.prisma.lessonVideoUpload.update({
          where: { id: upload.id },
          data: { purgedAt: new Date() },
        });
      }
    }
  }

  private cleanupRunning = false;

  private cleanupRuns = 0;

  @Cron('29 */5 * * * *')
  async retryCleanup(): Promise<void> {
    const bunny = this.video.isConfigured;
    const cranl = this.cranl.isConfigured;
    if ((!bunny && !cranl) || this.cleanupRunning) return;
    this.cleanupRunning = true;
    try {
      // الرفعات المتروكة على CranL، والرفع المتعدّد اليتيم؛ والكنس الكامل كل ساعة.
      if (cranl) await this.cranl.cleanup(this.cleanupRuns++ % 12 === 0);
      const abandoned = new Date(Date.now() - 48 * 60 * 60_000);
      if (bunny)
        await this.prisma.lessonVideoUpload.updateMany({
          where: {
            provider: 'BUNNY',
            status: 'PENDING',
            sizeMb: null,
            createdAt: { lt: abandoned },
          },
          data: { status: 'REJECTED', reviewNote: 'انتهت مهلة الرفع دون تأكيد.' },
        });
      const providers = [...(bunny ? ['BUNNY' as const] : []), ...(cranl ? ['CRANL' as const] : [])];
      const rows = await this.prisma.lessonVideoUpload.findMany({
        where: {
          provider: { in: providers },
          purgedAt: null,
          cleanupRetryAt: { lte: new Date() },
          OR: [
            { status: { in: ['REJECTED', 'REPLACED'] } },
            { lesson: { deletedAt: { not: null } } },
          ],
        },
        orderBy: { cleanupRetryAt: 'asc' },
        take: 20,
      });
      for (const row of rows) {
        // Terminal uploads cannot be approved again. Never delete a live lesson's video.
        const live = await this.prisma.lesson.findFirst({
          where:
            row.provider === 'CRANL'
              ? { videoUploadId: row.id, deletedAt: null }
              : { bunnyVideoId: row.bunnyVideoId, deletedAt: null },
          select: { id: true },
        });
        const purged = !live && (await this.purgeUpload(row));
        await this.prisma.lessonVideoUpload.updateMany({
          where: { id: row.id, purgedAt: null },
          data: {
            ...(purged ? { purgedAt: new Date() } : {}),
            cleanupRetryAt: new Date(Date.now() + 5 * 60_000),
          },
        });
      }
      const intents = !bunny ? [] : await this.prisma.videoUploadIntent.findMany({
        where: { cleanupAfter: { lte: new Date() } },
        orderBy: { cleanupAfter: 'asc' },
        take: 10,
      });
      for (const intent of intents) {
        try {
          // Claim work without holding a database connection during provider calls.
          const claimed = await this.prisma.videoUploadIntent.updateMany({
            where: { id: intent.id, cleanupAfter: { lte: new Date() } },
            data: { cleanupAfter: new Date(Date.now() + 5 * 60_000) },
          });
          if (!claimed.count) continue;
          const ids = await this.video.findVideosByTitle(
            `etra-upload:${intent.id}`,
          );
          for (const id of ids) {
            const recorded = await this.prisma.lessonVideoUpload.findUnique({
              where: { bunnyVideoId: id },
            });
            if (!recorded && !(await this.purge(id)))
              throw new Error('Remote cleanup failed');
          }
          // Keep empty ambiguous requests for a week in case the provider completes late.
          if (
            ids.length ||
            intent.createdAt < new Date(Date.now() - 7 * 86400_000)
          )
            await this.prisma.videoUploadIntent.deleteMany({
              where: { id: intent.id },
            });
        } catch (error) {
          this.logger.error('تعذّر تنظيف طلب رفع متعثر', error);
        }
      }
    } finally {
      this.cleanupRunning = false;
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
    if (!upload)
      throw new NotFoundException('لا توجد رفعة منتظرة بهذا المعرّف');
    return upload;
  }

  /**
   * حقيقة الملف عند المزوّد. عطلُ شبكةٍ هنا لا يُقرأ «المقطع غير صالح» بل
   * «لا نعرف بعد» — و503 تقول للأدمن أعد المحاولة بدل أن تدفعه لقرارٍ أعمى.
   */
  private async readRemote(bunnyVideoId: string) {
    try {
      return await this.video.getVideo(bunnyVideoId);
    } catch (error) {
      this.logger.error(
        `تعذّرت قراءة ${bunnyVideoId} من المزوّد`,
        error as Error,
      );
      throw new ServiceUnavailableException(
        'تعذّر التحقّق من المقطع لدى مزوّد البثّ. أعد المحاولة بعد قليل.',
      );
    }
  }

  /**
   * تذكرة الرفع من المزوّد. رفضُه (مفتاح API مرفوض، عطل شبكة) ليس خطأً في طلب
   * المرشد — و«Internal server error» تتركه يعيد المحاولة بلا جدوى. 503 تقول له
   * إن الرفع متوقّف من جهتنا وإن يوتيوب متاح. طلب الرفع `intent` يبقى عمداً:
   * المزوّد ربما أنشأ الكائن قبل أن يفشل الردّ، والتنظيف الدوري يبحث عنه.
   */
  private async openTusUpload(title: string) {
    try {
      return await this.video.createTusUpload(title);
    } catch (error) {
      this.logger.error(`تعذّر فتح رفعٍ لدى المزوّد (${title})`, error as Error);
      throw new ServiceUnavailableException(
        'تعذّر الاتصال بمزوّد البثّ، فالرفع عبر المنصة متوقّف مؤقتاً. استعمل رابط يوتيوب أو أعد المحاولة لاحقاً.',
      );
    }
  }

  /** حذف ملفات رفعةٍ بحسب مزوّدها. لا يرمي — `purgedAt` الفارغ يُبقي الفشل مرئياً. */
  private purgeUpload(upload: PurgeTarget): Promise<boolean> {
    if (upload.provider === 'CRANL') return this.cranl.purge(upload);
    return upload.bunnyVideoId ? this.purge(upload.bunnyVideoId) : Promise.resolve(true);
  }

  private notifyRunning = false;

  /**
   * نتائج المعالجة إلى أصحابها — العامل لا يرسل إشعارات (لا Socket.io عنده).
   *
   * الجاهز يصل الأدمن ليراجعه، والفاشل يصل المرشد ليعرف السبب. ورفعة الأدمن
   * الجاهزة تُعتمد ذاتياً كما في Bunny: هو المُراجِع. الحجز بـ`updateMany` على
   * `processingNotifiedAt: null` أولاً: نسختان من الـAPI لا ترسلان الإشعار مرتين.
   */
  @Cron('17 * * * * *')
  async notifyProcessingOutcomes(): Promise<void> {
    if (this.notifyRunning || !this.cranl.isConfigured) return;
    this.notifyRunning = true;
    try {
      const rows = await this.prisma.lessonVideoUpload.findMany({
        where: {
          provider: 'CRANL',
          status: 'PENDING',
          processingStatus: { in: ['READY', 'FAILED'] },
          processingNotifiedAt: null,
        },
        include: { uploadedBy: { select: { id: true, role: true, fullName: true, email: true } } },
        take: 20,
      });
      for (const row of rows) {
        const claimed = await this.prisma.lessonVideoUpload.updateMany({
          where: { id: row.id, processingNotifiedAt: null },
          data: { processingNotifiedAt: new Date() },
        });
        if (!claimed.count) continue;
        try {
          if (row.processingStatus === 'FAILED') {
            await this.notifications.create({
              userId: row.uploadedById,
              type: 'SYSTEM',
              title: 'تعذّرت معالجة مقطع درسك',
              message:
                row.processingErrorCode === 'INVALID_MEDIA'
                  ? `الملف «${row.fileName}» تالف أو بصيغة غير مدعومة. ارفع نسخة سليمة.`
                  : `تعذّرت معالجة «${row.fileName}». يمكنك إعادة المحاولة من صفحة الدرس.`,
              data: { uploadId: row.id, lessonId: row.lessonId },
            });
          } else if (row.uploadedBy.role === ROLES.ADMIN) {
            await this.approve(row.uploadedBy as unknown as AuthUser, row.id);
          } else {
            await this.notifications.notifyAdmins({
              type: 'SYSTEM',
              title: 'مقطع درس بانتظار المراجعة',
              message: `رفع ${row.uploadedBy.fullName ?? row.uploadedBy.email} مقطعاً عبر المنصة ينتظر موافقتك.`,
              data: { uploadId: row.id, lessonId: row.lessonId },
              dedupeKey: `lesson-video:${row.id}`,
            });
          }
        } catch (error) {
          this.logger.error(`تعذّر إبلاغ نتيجة معالجة ${row.id}`, error as Error);
        }
      }
    } finally {
      this.notifyRunning = false;
    }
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
