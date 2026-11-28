import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { ChatAttachment } from '@prisma/client';
import {
  CHAT_MAX_ATTACHMENTS,
  CHAT_UPLOADS_PER_HOUR,
  chatMediaKindOf,
  chatMediaMaxBytes,
  normalizeChatContentType,
} from '@etra/validators';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  FILE_STORAGE,
  type IFileStorage,
} from '../storage/providers/file-storage.interface';
import type { RequestChatUploadDto } from './dto/chat.dto';

/** بادئة الوسائط الخاصة — لا يُبنى عليها رابط عام في أي مكان. */
export const CHAT_MEDIA_PREFIX = 'chat-media';

/**
 * نافذة توقيع روابط القراءة.
 *
 * الرابط الموقّع يحمل لحظة توقيعه، فلو وُقّع في كل طلب لتغيّر رابط الصورة
 * مع كل تحديث للمحادثة وأعاد المتصفّح تنزيلها. نثبّت لحظة التوقيع على بداية
 * نافذة من ست ساعات، ونجعل العمر اثنتي عشرة: كل رابط يُسلَّم يبقى صالحاً ست
 * ساعات على الأقل، ويبقى هو نفسه داخل النافذة.
 */
const SIGN_WINDOW_MS = 6 * 60 * 60 * 1000;
const READ_URL_TTL_SECONDS = 12 * 60 * 60;
/** ما بقي بلا رسالة بعد يوم = رفعٌ تُرك (أُغلقت الصفحة أو أُزيل من الدرج). */
const ORPHAN_AFTER_MS = 24 * 60 * 60 * 1000;

export type ChatAttachmentView = {
  id: string;
  kind: ChatAttachment['kind'];
  contentType: string;
  size: number;
  fileName: string;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  /** للعرض داخل المحادثة. */
  url: string;
  /** للتنزيل باسم الملف الأصلي. */
  downloadUrl: string;
};

type Presentable = Pick<
  ChatAttachment,
  'id' | 'kind' | 'contentType' | 'size' | 'fileName' | 'width' | 'height' | 'durationMs' | 'storageKey'
>;

/**
 * وسائط المحادثة الخاصة بين الطالب والمرشد.
 *
 * الرفع من المتصفّح إلى R2 مباشرةً برابط موقّع (البايتات لا تلمس الخادم)،
 * والقراءة كذلك برابط موقّع قصير العمر يُعطى لأطراف المحادثة وحدهم — لا رابط
 * عام دائم يُنسخ ويُتداول. وكل ملف يُفحص بعد وصوله (الحجم والنوع) قبل أن
 * يُربط برسالة، فتذكرة رفع صورة لا تصير طريقاً لرفع شيء آخر.
 */
@Injectable()
export class ChatMediaService {
  private readonly logger = new Logger(ChatMediaService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(FILE_STORAGE) private readonly files: IFileStorage,
  ) {}

  /**
   * تذكرة رفع. العضوية وصلاحية الكتابة تُفحصان قبلها في `ChatService`.
   */
  async createUpload(
    userId: string,
    conversationId: string,
    dto: RequestChatUploadDto,
  ): Promise<{ attachmentId: string; uploadUrl: string; contentType: string; kind: ChatAttachment['kind'] }> {
    const contentType = normalizeChatContentType(dto.contentType);
    const kind = chatMediaKindOf(contentType);
    if (!kind) {
      throw new BadRequestException(
        'نوع الملف غير مدعوم — أرسل صورة (JPG، PNG، WebP، GIF) أو مقطعاً (MP4، WebM، MOV)',
      );
    }
    const max = chatMediaMaxBytes(kind);
    if (dto.fileSize > max) {
      throw new BadRequestException(
        kind === 'IMAGE'
          ? `حجم الصورة يتجاوز ${Math.round(max / (1024 * 1024))} ميغابايت`
          : `حجم المقطع يتجاوز ${Math.round(max / (1024 * 1024))} ميغابايت — اختر مقطعاً أقصر أو بجودة أقل`,
      );
    }

    const recent = await this.prisma.chatAttachment.count({
      where: { uploaderId: userId, createdAt: { gt: new Date(Date.now() - 60 * 60 * 1000) } },
    });
    if (recent >= CHAT_UPLOADS_PER_HOUR) {
      throw new HttpException(
        'رفعت عدداً كبيراً من الملفات خلال ساعة — انتظر قليلاً ثم أعد المحاولة',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const storageKey = buildChatMediaKey(conversationId, contentType);
    // الحجم جزء من التوقيع: R2 يرفض جسماً بطول غير المعلَن.
    const uploadUrl = await this.files.getUploadUrl(storageKey, contentType, dto.fileSize);
    const row = await this.prisma.chatAttachment.create({
      data: {
        conversationId,
        uploaderId: userId,
        kind,
        storageKey,
        contentType,
        size: dto.fileSize,
        fileName: cleanFileName(dto.fileName),
        width: dto.width ?? null,
        height: dto.height ?? null,
        durationMs: dto.durationMs ?? null,
      },
      select: { id: true },
    });
    return { attachmentId: row.id, uploadUrl, contentType, kind };
  }

  /**
   * يتحقّق من أن كل مرفق مذكور رفعه هذا المستخدم لهذه المحادثة، ولم يُربط
   * برسالة بعد، ووصل إلى التخزين بالحجم والنوع الموعودين.
   *
   * المخالف يُحذف من التخزين ومن الجدول: لا يبقى ملفٌ لم يُعتمد يستهلك الحصّة.
   */
  async assertAttachable(
    userId: string,
    conversationId: string,
    ids: readonly string[],
  ): Promise<void> {
    if (ids.length > CHAT_MAX_ATTACHMENTS) {
      throw new BadRequestException(`أقصى عدد في الرسالة الواحدة ${CHAT_MAX_ATTACHMENTS} ملفات`);
    }
    const rows = await this.prisma.chatAttachment.findMany({
      where: { id: { in: [...ids] }, conversationId, uploaderId: userId, messageId: null },
    });
    if (rows.length !== ids.length) {
      throw new BadRequestException('بعض المرفقات غير صالحة أو أُرسلت من قبل — أعد إرفاقها');
    }

    const checks = await Promise.all(
      rows.map(async (row) => {
        try {
          const meta = await this.files.getObjectMetadata(row.storageKey);
          const ok =
            meta.contentLength === row.size &&
            normalizeChatContentType(meta.contentType) === row.contentType;
          return { row, ok, missing: false };
        } catch {
          return { row, ok: false, missing: true };
        }
      }),
    );
    const failed = checks.filter((check) => !check.ok);
    if (!failed.length) return;

    // ما لم يكتمل رفعه بعد (`missing`) يبقى: قد يكون الرفع جارياً فعلاً.
    const invalid = failed.filter((check) => !check.missing).map((check) => check.row);
    await this.discard(invalid);
    throw new BadRequestException(
      failed.some((check) => check.missing)
        ? 'لم يكتمل رفع بعض الملفات — انتظر حتى يكتمل ثم أرسل'
        : 'أحد الملفات المرفوعة لا يطابق نوعه أو حجمه — أعد إرفاقه',
    );
  }

  /** يُزيل مرفقاً من الدرج قبل الإرسال — صاحبه وحده، وما لم يُرسل بعد. */
  async discardPending(userId: string, attachmentId: string): Promise<void> {
    const row = await this.prisma.chatAttachment.findFirst({
      where: { id: attachmentId, uploaderId: userId, messageId: null },
    });
    if (row) await this.discard([row]);
  }

  async present(rows: readonly Presentable[]): Promise<ChatAttachmentView[]> {
    if (!rows.length) return [];
    const signingDate = new Date(Math.floor(Date.now() / SIGN_WINDOW_MS) * SIGN_WINDOW_MS);
    return Promise.all(
      rows.map(async (row) => {
        const fileName = downloadName(row);
        const [url, downloadUrl] = await Promise.all([
          this.files.getSignedReadUrl(row.storageKey, {
            expiresInSeconds: READ_URL_TTL_SECONDS,
            signingDate,
            contentType: row.contentType,
          }),
          this.files.getSignedReadUrl(row.storageKey, {
            expiresInSeconds: READ_URL_TTL_SECONDS,
            signingDate,
            contentType: row.contentType,
            disposition: { type: 'attachment', fileName },
          }),
        ]);
        return {
          id: row.id,
          kind: row.kind,
          contentType: row.contentType,
          size: row.size,
          fileName: row.fileName,
          width: row.width,
          height: row.height,
          durationMs: row.durationMs,
          url,
          downloadUrl,
        };
      }),
    );
  }

  /** كل ساعة: يحذف الرفع المتروك (بلا رسالة) بعد يوم، ملفاً وسجلّاً. */
  @Cron('0 41 * * * *', { name: 'chat-media-orphans', waitForCompletion: true })
  async sweepOrphans(): Promise<void> {
    const rows = await this.prisma.chatAttachment.findMany({
      where: { messageId: null, createdAt: { lt: new Date(Date.now() - ORPHAN_AFTER_MS) } },
      take: 200,
    });
    if (!rows.length) return;
    await this.discard(rows);
    this.logger.log(`حُذف ${rows.length} مرفق محادثة متروك`);
  }

  private async discard(rows: readonly Pick<ChatAttachment, 'id' | 'storageKey'>[]): Promise<void> {
    if (!rows.length) return;
    await Promise.all(
      rows.map((row) =>
        this.files.deleteObject(row.storageKey).catch(() => {
          // ملف غير موجود أصلاً لا يمنع حذف سجلّه.
        }),
      ),
    );
    await this.prisma.chatAttachment.deleteMany({
      where: { id: { in: rows.map((row) => row.id) }, messageId: null },
    });
  }
}

const EXTENSION: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
};

/**
 * المفتاح من الخادم وحده: معرّف المحادثة وتاريخ وUUID ولاحقة من النوع
 * المعتمد — لا شيء من اسم الملف الذي أرسله المستخدم.
 */
export function buildChatMediaKey(conversationId: string, contentType: string): string {
  const today = new Date().toISOString().slice(0, 10);
  return `${CHAT_MEDIA_PREFIX}/${conversationId}/${today}/${randomUUID()}.${EXTENSION[contentType] ?? 'bin'}`;
}

/** اسم للعرض فقط: بلا مسارات ولا محارف تحكّم، ومقصوص. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 160);
  return clean || 'ملف';
}

/** اسم التنزيل يحمل لاحقة النوع الفعلي — الصورة المضغوطة صارت JPEG مثلاً. */
function downloadName(row: Pick<ChatAttachment, 'fileName' | 'contentType'>): string {
  const extension = EXTENSION[row.contentType];
  if (!extension) return row.fileName;
  const stem = row.fileName.replace(/\.[^.]{1,8}$/, '') || 'etra';
  return `${stem}.${extension}`;
}
