import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { IFileStorage } from "./file-storage.interface";

/** ١٥ دقيقة: تكفي لرفع ملف كبير على اتصال متواضع، ولا تُبقي رابطاً موقّعاً حيّاً بلا داعٍ. */
const UPLOAD_URL_TTL_SECONDS = 15 * 60;

/**
 * ترويسة `Content-Disposition` باسم ملف عربي سليم (RFC 6266/5987).
 *
 * الاسم الأصلي يُكتب مرّتين: نسخة ASCII احتياطية بلا علامات تفسد الترويسة،
 * و`filename*` بترميز UTF-8 تقرؤها المتصفّحات الحديثة.
 */
export function contentDisposition(
  type: "inline" | "attachment",
  fileName?: string,
): string {
  if (!fileName) return type;
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\;]/g, "_").slice(0, 120) || "file";
  const encoded = encodeURIComponent(fileName.slice(0, 180)).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/**
 * تخزين Cloudflare R2 (متوافق مع S3).
 *
 * الرفع يمرّ **من المتصفح إلى R2 مباشرة** برابط موقّع، لا عبر الـAPI: ملف
 * بحجم غيغابايت يمرّ عبر الخادم يستهلك ذاكرته ونطاقه ويحجب عاملاً كاملاً طوال
 * الرفع. الخادم يوقّع فقط، والبايتات لا تلمسه.
 */
@Injectable()
export class R2Storage implements IFileStorage {
  readonly name = "R2";
  private readonly logger = new Logger(R2Storage.name);
  private client: S3Client | null = null;
  private warnedAboutPublicUrl = false;

  constructor(private readonly config: ConfigService) {}

  /**
   * أول قيمة مضبوطة من أسماء متغيّرات مترادفة.
   *
   * سبب وجوده: لوحة Cloudflare تسمّي العنوان `R2_ENDPOINT`، والاسم الشائع
   * للحاوية `R2_BUCKET_NAME`، وللنطاق العام `R2_PUBLIC_URL`. ضبط أيٍّ من
   * هذه بالاسم «الخطأ» كان يعني أن الخادم لا يرى الإعداد أصلاً فيردّ
   * «غير مهيّأ» — وهو أسوأ أنواع الأعطال: الإعداد صحيح والرسالة تقول إنه ناقص.
   */
  private firstOf(...keys: string[]): string | undefined {
    for (const key of keys) {
      const value = this.config.get<string>(key)?.trim();
      if (value) return value;
    }
    return undefined;
  }

  private get bucket(): string {
    return this.firstOf("R2_BUCKET_NAME", "R2_BUCKET") ?? "etra-files";
  }

  /**
   * عنوان واجهة S3 — للتوقيع والرفع والحذف.
   *
   * ⚠️ ليس النطاق العام: الروابط الموقّعة تُحسب على هذا العنوان تحديداً،
   * ووضع `files.etra.sa` مكانه يجعل كل توقيع غير صالح.
   */
  private get endpoint(): string | undefined {
    const explicit = this.firstOf("R2_ENDPOINT");
    if (explicit) return explicit.replace(/\/+$/, "");
    const accountId = this.firstOf("R2_ACCOUNT_ID");
    return accountId
      ? `https://${accountId}.r2.cloudflarestorage.com`
      : undefined;
  }

  /**
   * العميل يُنشأ عند أول استعمال لا في الباني: بلا مفاتيح R2 يجب أن يقلع
   * الخادم طبيعياً وتفشل عمليات الرفع وحدها برسالة مفهومة.
   */
  private getClient(): S3Client {
    if (this.client) return this.client;

    const endpoint = this.endpoint;
    const accessKeyId = this.firstOf("R2_ACCESS_KEY_ID");
    const secretAccessKey = this.firstOf("R2_SECRET_ACCESS_KEY");

    if (!endpoint || !accessKeyId || !secretAccessKey) {
      throw new ServiceUnavailableException(
        "رفع الملفات غير مهيّأ — اضبط R2_ENDPOINT (أو R2_ACCOUNT_ID) و" +
          " R2_ACCESS_KEY_ID و R2_SECRET_ACCESS_KEY.",
      );
    }

    this.client = new S3Client({
      // R2 لا مناطق له؛ `auto` هي القيمة التي يتوقّعها توقيع SigV4.
      region: "auto",
      endpoint,
      credentials: { accessKeyId, secretAccessKey },
      /*
       * ⚠️ لا تُزَل. منذ إصدارات SDK الحديثة صار الافتراضي `WHEN_SUPPORTED`،
       * فيحقن `PutObject` معاملَي `x-amz-sdk-checksum-algorithm=CRC32` و
       * `x-amz-checksum-crc32` في **الرابط الموقّع نفسه** — وقيمتهما تُحسب
       * وقت التوقيع حيث لا جسم للطلب، أي CRC32 لجسم فارغ (`AAAAAA==`).
       * فيرفع المتصفّح الصورة، ويقارن R2 المحتوى بالبصمة الفارغة، ويردّ
       * 400 على كل رفع. `WHEN_REQUIRED` يُسقط الحقن لأن PutObject لا يوجب
       * بصمة، ونزاهة النقل مضمونة بـTLS وبفحص الاعتماد بعد الرفع.
       */
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
    this.logger.log(`R2 مهيّأ على الحاوية ${this.bucket} عبر ${endpoint}`);
    return this.client;
  }

  async getUploadUrl(
    key: string,
    contentType: string,
    contentLength?: number,
  ): Promise<string> {
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      // جزء من التوقيع: رفعٌ بنوع محتوى مختلف عمّا وُقِّع عليه يُرفض، فلا
      // يستطيع أحد تحويل رابط رفع صورة إلى رفع HTML قابل للتنفيذ من نطاقنا.
      ContentType: contentType,
      ContentLength: contentLength,
    });

    return getSignedUrl(this.getClient(), command, {
      expiresIn: UPLOAD_URL_TTL_SECONDS,
      // The S3 presigner excludes Content-Type by default, even when it is in
      // PutObjectCommand. Opt in explicitly so R2 enforces the approved type.
      // File/Blob PUTs send Content-Length automatically in the browser; JS
      // must not try to set that forbidden header itself.
      signableHeaders: new Set([
        "content-type",
        ...(contentLength === undefined ? [] : ["content-length"]),
      ]),
    });
  }

  async getSignedReadUrl(
    key: string,
    options: {
      expiresInSeconds: number;
      signingDate?: Date;
      contentType?: string;
      disposition?: { type: "inline" | "attachment"; fileName?: string };
    },
  ): Promise<string> {
    const disposition = options.disposition ?? { type: "inline" as const };
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      // النوع يُفرض على الاستجابة: لا يُقدَّم الملف بنوعٍ غير ما اعتُمد عليه.
      ResponseContentType: options.contentType,
      ResponseContentDisposition: contentDisposition(
        disposition.type,
        disposition.fileName,
      ),
      // خاص: لا يحفظه وسيط مشترك، والمتصفّح يحتفظ به ما دام الرابط صالحاً.
      ResponseCacheControl: "private, max-age=3600",
    });
    return getSignedUrl(this.getClient(), command, {
      expiresIn: options.expiresInSeconds,
      signingDate: options.signingDate,
    });
  }

  async getObjectMetadata(
    key: string,
  ): Promise<{ contentLength: number; contentType: string }> {
    const result = await this.getClient().send(
      new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
    );
    return {
      contentLength: result.ContentLength ?? 0,
      contentType: result.ContentType?.toLowerCase() ?? "",
    };
  }

  async deleteObject(key: string): Promise<void> {
    await this.getClient().send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
    );
  }

  /**
   * الرابط الذي يفتحه الطالب — نطاق مخصّص مربوط بالحاوية (`files.etra.sa`).
   *
   * ⚠️ الاحتياطي عند غياب الإعداد هو عنوان S3، وهو **لا يُفتح من المتصفح**
   * (كل طلب عليه يحتاج توقيعاً). فيُسجَّل تحذير مرة واحدة بدل أن يُكتشف
   * الأمر من طالب يضغط مرفقاً فيرى خطأ صلاحية.
   */
  getPublicUrl(key: string): string {
    const cleanKey = key.replace(/^\/+/, "");
    const base = this.firstOf("R2_PUBLIC_URL", "R2_PUBLIC_BASE_URL");
    if (base) return `${base.replace(/\/+$/, "")}/${cleanKey}`;

    if (!this.warnedAboutPublicUrl) {
      this.warnedAboutPublicUrl = true;
      this.logger.warn(
        "R2_PUBLIC_URL غير مضبوط — تُبنى روابط الملفات على عنوان S3 وهو لا " +
          "يُفتح من المتصفح. اربط نطاقاً مخصّصاً بالحاوية واضبطه.",
      );
    }
    return `${this.endpoint ?? ""}/${this.bucket}/${cleanKey}`;
  }
}
