import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma, type LessonVideoUpload } from '@prisma/client';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { SettingsService } from '../../settings/settings.service';
import { VIDEO_OBJECT_STORE, type VideoObjectStore } from '../storage/video-object-store';
import { originalKeyFor, processingMode, videoPrefix } from '../video-config';
import { videoEvent } from '../video-events';
import { sniffContainer, videoExtension } from './media-sniff';
import { partLength, partsProblem, planParts, type PartPlan } from './upload-plan';

/** عمر رابط الجزء: ساعة. الرابط يُطلب دفعةً دفعة، فلا داعي لرابطٍ يعيش يوماً. */
const PART_URL_TTL_SECONDS = 60 * 60;
/** أجزاء متوازية يرفعها المتصفّح — يُعلَن له ولا يُفرض عليه. */
const CLIENT_PART_CONCURRENCY = 4;
/** رفعاتٌ لم تكتمل بعد يحقّ للمرشد فتحها في آنٍ معاً. */
export const MAX_OPEN_UPLOADS = 2;
/** رفعةٌ لم تكتمل خلال يومين تُعدّ متروكة. */
export const ABANDONED_UPLOAD_HOURS = 48;
const CANCELLED_NOTE = 'أُلغيت الرفعة قبل المراجعة.';
const DIRECT_EXTENSIONS = new Set(['mp4', 'm4v', 'webm']);

const quotaMessage = (quota: number) =>
  `بلغت سقف المقاطع المرفوعة (${quota}). احذف مقطعاً قديماً أو استعمل رابط يوتيوب.`;

export interface CranlUploadTicket {
  uploadId: string;
  provider: 'CRANL';
  partSize: number;
  partCount: number;
  concurrency: number;
}

export function declaredSize(upload: Pick<LessonVideoUpload, 'partCount' | 'partSizeBytes' | 'lastPartBytes'>): number | null {
  if (!upload.partCount || !upload.partSizeBytes || upload.lastPartBytes == null) return null;
  return (upload.partCount - 1) * upload.partSizeBytes + upload.lastPartBytes;
}

function planOf(upload: LessonVideoUpload): { size: number; plan: PartPlan } {
  const size = declaredSize(upload);
  if (size === null || !upload.partSizeBytes || !upload.partCount) {
    throw new ConflictException('بيانات الرفعة ناقصة — ابدأ رفعاً جديداً.');
  }
  return { size, plan: { partSize: upload.partSizeBytes, partCount: upload.partCount } };
}

/**
 * الرفع إلى CranL Storage: من المتصفّح إلى الحاوية مباشرةً بأجزاء.
 *
 * الملف لا يمرّ بخادمنا (لا حدّ طلبٍ يقطعه ولا عاملٌ محجوز طوال الرفع). الخادم
 * يحجز المقعد من السقف، ويوقّع روابط الأجزاء دفعةً دفعة بمهلة ساعة وبحجم كل
 * جزء الدقيق، ثم **يتحقّق بنفسه** ممّا وصل قبل أن يعدّ الرفع ناجحاً: الأجزاء
 * كلها بأحجامها، ثم الحجم الكلّي، ثم توقيع الحاوية في أول البايتات.
 *
 * والاستكمال بعد الانقطاع لا يحتاج من المتصفّح أن يحفظ شيئاً سرّياً: يسأل
 * الخادمَ أيّ الأجزاء وصلت (`ListParts`) ويرفع الباقي.
 */
@Injectable()
export class CranlUploadsService {
  private readonly logger = new Logger(CranlUploadsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(VIDEO_OBJECT_STORE) private readonly store: VideoObjectStore,
    private readonly settings: SettingsService,
  ) {}

  get isConfigured(): boolean {
    return this.store.isConfigured;
  }

  private liveCount(db: Pick<PrismaService, 'lessonVideoUpload'>, uploadedById: string) {
    return db.lessonVideoUpload.count({
      where: { uploadedById, status: { in: ['PENDING', 'APPROVED'] } },
    });
  }

  async requestUpload(
    user: AuthUser,
    lessonId: string,
    dto: { fileName: string; sizeBytes: number; clientRequestId?: string },
  ): Promise<CranlUploadTicket> {
    if (!this.store.isConfigured) {
      throw new ServiceUnavailableException(
        'الرفع عبر المنصة غير مفعَّل حالياً — استعمل رابط يوتيوب.',
      );
    }
    const extension = videoExtension(dto.fileName);
    const mode = processingMode(process.env);
    if (!extension || (mode === 'direct' && !DIRECT_EXTENSIONS.has(extension))) {
      throw new BadRequestException(
        mode === 'direct'
          ? 'الصيغ المقبولة حالياً: MP4 أو WebM.'
          : 'الصيغ المقبولة: MP4 أو MOV أو M4V أو WebM أو MKV.',
      );
    }
    const maxMb = await this.settings.get('video.maxUploadMb');
    if (dto.sizeBytes > maxMb * 1024 * 1024) {
      throw new BadRequestException(`حجم المقطع يتجاوز الحدّ المسموح (${maxMb} ميغابايت)`);
    }

    // نفس الملف بنفس المعرّف = نفس الرفعة. لا مقعد ثانٍ ولا رفعٌ متعدّد ثانٍ.
    if (dto.clientRequestId) {
      const existing = await this.prisma.lessonVideoUpload.findUnique({
        where: { clientRequestId: dto.clientRequestId },
      });
      if (existing) return this.ticketFor(user, existing, lessonId, dto.sizeBytes);
    }

    const quota =
      user.role === ROLES.ADMIN ? null : await this.settings.get('video.mentorQuota');
    if (quota !== null && (await this.liveCount(this.prisma, user.id)) >= quota) {
      throw new BadRequestException(quotaMessage(quota));
    }

    const plan = planParts(dto.sizeBytes);
    const id = randomUUID();
    const key = originalKeyFor(id);
    let created: LessonVideoUpload;
    try {
      created = await this.prisma.$transaction(
        async (tx) => {
          if (quota !== null && (await this.liveCount(tx, user.id)) >= quota) {
            throw new BadRequestException(quotaMessage(quota));
          }
          const open = await tx.lessonVideoUpload.count({
            where: { uploadedById: user.id, processingStatus: 'UPLOADING', status: 'PENDING' },
          });
          if (open >= MAX_OPEN_UPLOADS) {
            throw new ConflictException(
              'لديك رفعتان لم تكتملا بعد. أكمل إحداهما أو ألغِها قبل بدء رفعٍ جديد.',
            );
          }
          return tx.lessonVideoUpload.create({
            data: {
              id,
              provider: 'CRANL',
              lessonId,
              uploadedById: user.id,
              fileName: dto.fileName,
              clientRequestId: dto.clientRequestId,
              status: 'PENDING',
              processingStatus: 'UPLOADING',
              originalKey: key,
              partSizeBytes: plan.partSize,
              partCount: plan.partCount,
              lastPartBytes: partLength(dto.sizeBytes, plan, plan.partCount),
            },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === 'P2034') {
        throw new ConflictException('طلب رفعٍ آخر يجري الآن على حسابك. أعد المحاولة بعد لحظة.');
      }
      if (code === 'P2002' && dto.clientRequestId) {
        const existing = await this.prisma.lessonVideoUpload.findUnique({
          where: { clientRequestId: dto.clientRequestId },
        });
        if (existing) return this.ticketFor(user, existing, lessonId, dto.sizeBytes);
      }
      throw error;
    }

    let multipartUploadId: string;
    try {
      multipartUploadId = await this.store.createMultipart(key, 'application/octet-stream');
    } catch (error) {
      // المقعد حُجز في القاعدة ولم يُنشأ شيء في الحاوية: يُحرَّر فوراً.
      await this.prisma.lessonVideoUpload.delete({ where: { id } }).catch(() => undefined);
      videoEvent(this.logger, 'storage.error', { op: 'createMultipart', uploadId: id });
      this.logger.error(`تعذّر بدء الرفع المتعدّد (${safeStorageErrorName(error)})`);
      throw new ServiceUnavailableException(
        'تعذّر الاتصال بمزوّد التخزين، فالرفع عبر المنصة متوقّف مؤقتاً. استعمل رابط يوتيوب أو أعد المحاولة لاحقاً.',
      );
    }
    await this.prisma.lessonVideoUpload.update({
      where: { id },
      data: { multipartUploadId },
    });
    videoEvent(this.logger, 'upload.created', {
      uploadId: id,
      parts: plan.partCount,
      sizeMb: Math.ceil(dto.sizeBytes / (1024 * 1024)),
    });
    return { uploadId: created.id, provider: 'CRANL', ...plan, concurrency: CLIENT_PART_CONCURRENCY };
  }

  private ticketFor(
    user: AuthUser,
    existing: LessonVideoUpload,
    lessonId: string,
    sizeBytes: number,
  ): CranlUploadTicket {
    if (
      existing.uploadedById !== user.id ||
      existing.lessonId !== lessonId ||
      declaredSize(existing) !== sizeBytes ||
      existing.provider !== 'CRANL'
    ) {
      // معرّف مكرّر لملفٍ آخر أو لمستخدم آخر: لا يُكشف شيء عن تلك الرفعة.
      throw new ConflictException('معرّف الطلب مستعمل — أعد اختيار الملف.');
    }
    return {
      uploadId: existing.id,
      provider: 'CRANL',
      partSize: existing.partSizeBytes ?? 0,
      partCount: existing.partCount ?? 0,
      concurrency: CLIENT_PART_CONCURRENCY,
    };
  }

  /** رفعة المستخدم نفسه على CranL، ما زالت قيد الرفع. */
  private async ownUploading(user: AuthUser, uploadId: string): Promise<LessonVideoUpload> {
    const upload = await this.prisma.lessonVideoUpload.findFirst({
      where: { id: uploadId, uploadedById: user.id, status: 'PENDING', provider: 'CRANL' },
    });
    if (!upload) throw new NotFoundException('الرفعة غير موجودة');
    if (upload.processingStatus !== 'UPLOADING' || !upload.multipartUploadId) {
      throw new ConflictException('اكتمل رفع هذا المقطع أو أُلغي.');
    }
    return upload;
  }

  async partUrls(user: AuthUser, uploadId: string, partNumbers: number[]) {
    const upload = await this.ownUploading(user, uploadId);
    const { size, plan } = planOf(upload);
    const unique = [...new Set(partNumbers)];
    if (unique.some((n) => n > plan.partCount)) {
      throw new BadRequestException('رقم جزء خارج حدود الملف');
    }
    const expiresAt = new Date(Date.now() + PART_URL_TTL_SECONDS * 1000);
    const parts = await Promise.all(
      unique.map(async (partNumber) => {
        const length = partLength(size, plan, partNumber);
        return {
          partNumber,
          size: length,
          url: await this.store.presignPart(
            upload.originalKey!,
            upload.multipartUploadId!,
            partNumber,
            length,
            PART_URL_TTL_SECONDS,
          ),
        };
      }),
    );
    return { expiresAt: expiresAt.toISOString(), parts };
  }

  /** الأجزاء التي وصلت فعلاً — بها يستكمل المتصفّح بعد انقطاع أو إعادة تحميل. */
  async uploadedParts(user: AuthUser, uploadId: string) {
    const upload = await this.ownUploading(user, uploadId);
    const { plan } = planOf(upload);
    const parts = await this.storageCall('listParts', () =>
      this.store.listParts(upload.originalKey!, upload.multipartUploadId!),
    );
    return {
      partSize: plan.partSize,
      partCount: plan.partCount,
      uploaded: parts.map(({ partNumber, size }) => ({ partNumber, size })),
    };
  }

  /**
   * إعلان اكتمال الرفع. **متساوي الأثر**: إعادته بعد نجاحٍ سابق تعيد الحالة نفسها.
   */
  async complete(user: AuthUser, uploadId: string) {
    const upload = await this.prisma.lessonVideoUpload.findFirst({
      where: { id: uploadId, uploadedById: user.id, status: 'PENDING', provider: 'CRANL' },
    });
    if (!upload) throw new NotFoundException('الرفعة غير موجودة');
    // S3 completion and database persistence cannot share a transaction. A
    // restart/storage outage after UPLOADED must resume verification, not
    // acknowledge a permanently stranded upload.
    if (!['UPLOADING', 'UPLOADED'].includes(upload.processingStatus ?? '')) return upload;

    const { size, plan } = planOf(upload);
    const key = upload.originalKey!;
    if (upload.multipartUploadId) {
      let parts;
      try {
        parts = await this.store.listParts(key, upload.multipartUploadId);
      } catch (error) {
        // اكتمل الرفع المتعدّد في نداءٍ سابق ثم انقطع قبل حفظ النتيجة.
        if ((error as { name?: string }).name !== 'NoSuchUpload') {
          throw this.storageUnavailable('listParts', uploadId, error);
        }
        parts = null;
      }
      if (parts) {
        const problem = partsProblem(size, plan, parts);
        if (problem) throw new ConflictException(problem);
        try {
          await this.store.completeMultipart(key, upload.multipartUploadId!, parts);
        } catch (error) {
          // Another completion request may have finished the same multipart
          // after our ListParts. Verify the resulting object below in both cases.
          if ((error as { name?: string }).name !== 'NoSuchUpload') {
            throw this.storageUnavailable('completeMultipart', uploadId, error);
          }
        }
      }
      await this.prisma.lessonVideoUpload.updateMany({
        where: { id: upload.id, status: 'PENDING', processingStatus: 'UPLOADING' },
        data: { multipartUploadId: null, processingStatus: 'UPLOADED' },
      });
    }

    const head = await this.storageCall('head', () => this.store.head(key));
    const maxMb = await this.settings.get('video.maxUploadMb');
    if (!head || head.contentLength !== size) {
      return this.rejectUpload(upload, 'لم يصل الملف كاملاً — أعد الرفع.');
    }
    if (head.contentLength > maxMb * 1024 * 1024) {
      return this.rejectUpload(upload, `حجم المقطع يتجاوز الحدّ المسموح (${maxMb} ميغابايت)`);
    }
    const container = sniffContainer(
      await this.storageCall('readRange', () => this.store.readRange(key, 0, 4095)),
    );
    if (!container) {
      return this.rejectUpload(upload, 'الملف ليس مقطع فيديو مدعوماً (MP4 أو MOV أو WebM أو MKV).');
    }

    const direct = processingMode(process.env) === 'direct';
    const extension = videoExtension(upload.fileName);
    const transitioned = await this.prisma.lessonVideoUpload.updateMany({
      // A delayed completion must never requeue a processing/ready video or
      // resurrect a cancelled upload after storage verification finishes.
      where: { id: upload.id, status: 'PENDING', processingStatus: 'UPLOADED' },
      data: {
        sizeMb: Math.ceil(head.contentLength / (1024 * 1024)),
        ...(direct
          ? {
              processingStatus: 'READY',
              processingCompletedAt: new Date(),
              playbackFormat: 'mp4',
              sourceMeta: { container, extension } as Prisma.InputJsonValue,
              processingNotifiedAt: null,
            }
          : { processingStatus: 'QUEUED', nextAttemptAt: new Date() }),
      },
    });
    const updated = await this.prisma.lessonVideoUpload.findFirst({
      where: { id: upload.id, uploadedById: user.id, status: 'PENDING', provider: 'CRANL' },
    });
    if (!updated) throw new ConflictException('أُلغي هذا الرفع أو تغيّرت حالته أثناء التأكيد.');
    if (transitioned.count) {
      videoEvent(this.logger, 'upload.completed', {
        uploadId: upload.id,
        sizeMb: updated.sizeMb,
        mode: direct ? 'direct' : 'hls',
      });
    }
    return updated;
  }

  /**
   * يرفض ما وصل مخالفاً ويحذفه فوراً — لا يبقى ملفٌ مدفوع لا يُراجَع.
   * يرمي `BadRequestException` ليعرف المرشد السبب.
   */
  private async rejectUpload(upload: LessonVideoUpload, note: string): Promise<never> {
    const claimed = await this.prisma.lessonVideoUpload.updateMany({
      where: { id: upload.id, status: 'PENDING', processingStatus: { in: ['UPLOADING', 'UPLOADED'] } },
      data: { status: 'REJECTED', reviewNote: note, reviewedAt: new Date(), multipartUploadId: null },
    });
    if (!claimed.count) throw new ConflictException('تغيّرت حالة الرفع أثناء التحقق — حدّث الصفحة.');
    if (await this.purge(upload)) {
      await this.prisma.lessonVideoUpload.update({
        where: { id: upload.id },
        data: { purgedAt: new Date() },
      });
    }
    videoEvent(this.logger, 'upload.failed', { uploadId: upload.id, reason: note.slice(0, 60) });
    throw new BadRequestException(note);
  }

  /**
   * إلغاء رفعةٍ لم تُعتمد — يحرّر المقعد ويوقف التكلفة. الترتيب كما في Bunny:
   * الحالة تُحسم أولاً بشرط `PENDING`، ثم يُحذف الملف، ثم يُمحى السجلّ إن نجح الحذف.
   */
  async cancel(upload: LessonVideoUpload) {
    const claimed = await this.prisma.lessonVideoUpload.updateMany({
      where: { id: upload.id, status: 'PENDING' },
      data: { status: 'REJECTED', reviewNote: CANCELLED_NOTE, reviewedAt: new Date() },
    });
    if (claimed.count === 0) throw new ConflictException('روجعت هذه الرفعة قبل إلغائها.');
    const purged = await this.purge(upload);
    if (purged) await this.prisma.lessonVideoUpload.delete({ where: { id: upload.id } });
    videoEvent(this.logger, 'upload.cancelled', { uploadId: upload.id, purged });
    return { ok: true as const, purged };
  }

  /** يحذف كل ملفات المقطع ورفعه المتعدّد المفتوح. لا يرمي — `purgedAt` الفارغ يُبقي الفشل مرئياً. */
  async purge(upload: Pick<LessonVideoUpload, 'id' | 'originalKey' | 'multipartUploadId'>): Promise<boolean> {
    if (!this.store.isConfigured) return false;
    try {
      if (upload.multipartUploadId && upload.originalKey) {
        await this.store.abortMultipart(upload.originalKey, upload.multipartUploadId);
      }
      await this.store.deletePrefix(videoPrefix(upload.id));
      return true;
    } catch (error) {
      videoEvent(this.logger, 'storage.error', { op: 'purge', uploadId: upload.id });
      this.logger.error(`تعذّر حذف ملفات ${upload.id} (${safeStorageErrorName(error)})`);
      return false;
    }
  }

  /** إعادة ترميزٍ فشل — للأدمن دائماً، وللمرشد ما لم يكن الملف نفسه معيباً. */
  async retryProcessing(user: AuthUser, uploadId: string) {
    const upload = await this.prisma.lessonVideoUpload.findFirst({
      where: { id: uploadId, provider: 'CRANL', status: 'PENDING' },
    });
    if (!upload) throw new NotFoundException('الرفعة غير موجودة');
    const isAdmin = user.role === ROLES.ADMIN;
    if (!isAdmin && upload.uploadedById !== user.id) throw new NotFoundException('الرفعة غير موجودة');
    if (upload.processingStatus !== 'FAILED') {
      throw new ConflictException('المقطع ليس في حالة فشل.');
    }
    if (!isAdmin && upload.processingErrorCode === 'INVALID_MEDIA') {
      throw new ForbiddenException('الملف نفسه معيب — إعادة المعالجة لن تُصلحه. ارفع نسخة سليمة.');
    }
    if (processingMode(process.env) === 'direct') {
      throw new ConflictException('المعالجة معطّلة في وضع التشغيل المباشر.');
    }
    const updated = await this.prisma.lessonVideoUpload.updateMany({
      where: { id: upload.id, processingStatus: 'FAILED' },
      data: {
        processingStatus: 'QUEUED',
        processingAttempts: 0,
        nextAttemptAt: new Date(),
        processingErrorCode: null,
        processingError: null,
        processingNotifiedAt: null,
      },
    });
    if (!updated.count) throw new ConflictException('تغيّرت حالة المقطع — حدّث الصفحة.');
    videoEvent(this.logger, 'processing.retried', { uploadId: upload.id, by: isAdmin ? 'admin' : 'mentor' });
    return this.prisma.lessonVideoUpload.findUnique({ where: { id: upload.id } });
  }

  /** رفعة CranL يملكها المستخدم (أو أيّ رفعة للأدمن)، ما زالت قيد المراجعة أو معتمدة. */
  private async manageable(user: AuthUser, uploadId: string): Promise<LessonVideoUpload> {
    const upload = await this.prisma.lessonVideoUpload.findFirst({
      where: { id: uploadId, provider: 'CRANL', status: { in: ['PENDING', 'APPROVED'] } },
    });
    if (!upload || (user.role !== ROLES.ADMIN && upload.uploadedById !== user.id)) {
      throw new NotFoundException('الرفعة غير موجودة');
    }
    return upload;
  }

  private subtitleKey(uploadId: string, language: string): string {
    return `${videoPrefix(uploadId)}subtitles/${language}.vtt`;
  }

  /**
   * ترجمة WebVTT: تذكرة رفع مباشر مربوطة بالنوع والطول، ثم اعتمادٌ يقرأ
   * رأس الملف. الملف يبقى خاصاً في الحاوية ويُسلَّم برابط الجلسة كالمقطع.
   */
  async subtitleUploadUrl(
    user: AuthUser,
    uploadId: string,
    dto: { language: string; label: string; sizeBytes: number },
  ) {
    const upload = await this.manageable(user, uploadId);
    const key = this.subtitleKey(upload.id, dto.language);
    const url = await this.storageCall('presignPut', () =>
      this.store.presignPut(key, 'text/vtt', dto.sizeBytes, 15 * 60),
    );
    return { uploadUrl: url, contentType: 'text/vtt' };
  }

  async finalizeSubtitle(user: AuthUser, uploadId: string, dto: { language: string; label: string }) {
    const upload = await this.manageable(user, uploadId);
    const key = this.subtitleKey(upload.id, dto.language);
    const head = await this.storageCall('head', () => this.store.head(key));
    if (!head || head.contentLength <= 0) throw new BadRequestException('لم يصل ملف الترجمة');
    if (head.contentLength > 2 * 1024 * 1024) {
      throw new BadRequestException('حجم ملف الترجمة يتجاوز الحدّ المسموح (٢ ميغابايت).');
    }
    const start = (await this.storageCall('readRange', () => this.store.readRange(key, 0, 15)))
      .toString('utf8')
      // علامة ترتيب البايت (BOM) التي يضيفها «المفكّرة» في ويندوز.
      .replace(/^\u{FEFF}/u, '');
    if (!/^WEBVTT(?:[ \t][^\r\n]*)?(?:\r?\n|$)/.test(start)) {
      await this.store.deletePrefix(key).catch(() => 0);
      throw new BadRequestException('ملف الترجمة ليس بصيغة WebVTT (يبدأ بـ WEBVTT).');
    }
    return this.prisma.lessonVideoSubtitle.upsert({
      where: { uploadId_language: { uploadId: upload.id, language: dto.language } },
      create: { uploadId: upload.id, language: dto.language, label: dto.label, key },
      update: { label: dto.label, key },
      select: { language: true, label: true },
    });
  }

  async deleteSubtitle(user: AuthUser, uploadId: string, language: string) {
    const upload = await this.manageable(user, uploadId);
    const row = await this.prisma.lessonVideoSubtitle.findUnique({
      where: { uploadId_language: { uploadId: upload.id, language } },
    });
    if (!row) throw new NotFoundException('لا ترجمة بهذه اللغة');
    // المفتاح كاملاً بادئةً: لا يطابق إلا ملف هذه اللغة.
    await this.storageCall('deleteSubtitle', () => this.store.deletePrefix(row.key));
    await this.prisma.lessonVideoSubtitle.delete({ where: { id: row.id } });
    return { ok: true as const };
  }

  /**
   * تنظيف دوري: الرفعات المتروكة، والرفع المتعدّد اليتيم، والمجلّدات بلا سجلّ.
   * يعمل من `LessonVideosService.retryCleanup` حين تكون الحاوية مهيّأة.
   */
  async cleanup(sweepOrphans: boolean): Promise<void> {
    if (!this.store.isConfigured) return;
    const abandoned = new Date(Date.now() - ABANDONED_UPLOAD_HOURS * 3_600_000);
    const stale = await this.prisma.lessonVideoUpload.findMany({
      where: {
        provider: 'CRANL',
        status: 'PENDING',
        processingStatus: { in: ['UPLOADING', 'UPLOADED'] },
        createdAt: { lt: abandoned },
      },
      take: 50,
    });
    for (const upload of stale) {
      const claimed = await this.prisma.lessonVideoUpload.updateMany({
        where: { id: upload.id, status: 'PENDING', processingStatus: upload.processingStatus },
        data: { status: 'REJECTED', reviewNote: 'انتهت مهلة الرفع دون تأكيد.', reviewedAt: new Date() },
      });
      if (!claimed.count) continue;
      if (await this.purge(upload)) {
        await this.prisma.lessonVideoUpload.update({
          where: { id: upload.id },
          data: { purgedAt: new Date(), multipartUploadId: null },
        });
      }
      videoEvent(this.logger, 'upload.expired', { uploadId: upload.id });
    }

    if (!sweepOrphans) return;
    try {
      // Multipart uploads have no visible object prefix until completion. A
      // crash between CreateMultipartUpload and persisting its id otherwise
      // leaves billable parts invisible to the object-prefix sweep forever.
      for (const open of await this.store.listMultipartUploads('videos/')) {
        if (!open.initiated || open.initiated >= abandoned) continue;
        const match = /^videos\/([0-9a-f-]{36})\/original$/.exec(open.key);
        if (!match) continue;
        const owner = await this.prisma.lessonVideoUpload.findFirst({
          where: { id: match[1], provider: 'CRANL', status: 'PENDING', multipartUploadId: open.uploadId },
          select: { id: true },
        });
        if (owner) continue;
        await this.store.abortMultipart(open.key, open.uploadId);
        videoEvent(this.logger, 'storage.multipart_orphan_removed', { uploadId: match[1] });
      }
      const prefixes = await this.store.listChildPrefixes('videos/');
      const ids = prefixes
        .map((prefix) => /^videos\/([0-9a-f-]{36})\/$/.exec(prefix)?.[1])
        .filter((id): id is string => Boolean(id));
      for (let i = 0; i < ids.length; i += 200) {
        const batch = ids.slice(i, i + 200);
        const known = new Set(
          (
            await this.prisma.lessonVideoUpload.findMany({
              where: { id: { in: batch } },
              select: { id: true },
            })
          ).map((row) => row.id),
        );
        for (const id of batch) {
          if (known.has(id)) continue;
          // مجلّدٌ لا سجلّ له: رفعة أُلغيت أثناء الترميز أو سجلّ حُذف بعد فشل حذف ملفه.
          for (const open of await this.store.listMultipartUploads(videoPrefix(id))) {
            await this.store.abortMultipart(open.key, open.uploadId);
          }
          await this.store.deletePrefix(videoPrefix(id));
          videoEvent(this.logger, 'storage.orphan_removed', { uploadId: id });
        }
      }
    } catch (error) {
      videoEvent(this.logger, 'storage.error', { op: 'sweepOrphans' });
      this.logger.error(`تعذّر كنس الملفات اليتيمة (${safeStorageErrorName(error)})`);
    }
  }

  private storageUnavailable(op: string, uploadId: string, error: unknown) {
    videoEvent(this.logger, 'storage.error', { op, uploadId });
    this.logger.error(`نداء التخزين ${op} فشل (${safeStorageErrorName(error)})`);
    return new ServiceUnavailableException(
      'تعذّر الاتصال بمزوّد التخزين. أعد المحاولة بعد قليل — ما رُفع محفوظ.',
    );
  }

  private async storageCall<T>(op: string, call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      throw this.storageUnavailable(op, '', error);
    }
  }
}

/** SDK messages/stacks can contain complete presigned URLs. Keep only a code. */
function safeStorageErrorName(error: unknown): string {
  const name = (error as { name?: unknown } | null)?.name;
  return typeof name === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(name) ? name : 'StorageError';
}
