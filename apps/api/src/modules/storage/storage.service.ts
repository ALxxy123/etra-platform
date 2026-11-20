import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ROLES } from "@etra/constants";
import type { AuthUser } from "@etra/types";
import {
  HTML_ATTACHMENT_MAX_BYTES,
  isHtmlAttachmentName,
  LESSON_HTML_PREFIX,
} from "@etra/validators";
import { CourseAccessService } from "../courses/course-access.service";
import {
  VIDEO_PROVIDER,
  type IVideoProvider,
} from "./providers/video-provider.interface";
import {
  FILE_STORAGE,
  type IFileStorage,
} from "./providers/file-storage.interface";

const PRODUCT_IMAGE_MAX_BYTES = 12 * 1024 * 1024;

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const CERTIFICATE_IMAGE_TYPES = new Set(["image/jpeg", "image/png"]);

/**
 * أغراض رفع الصور — **قائمة مغلقة**.
 *
 * كان في المنصّة مسار صور واحد (`product-images`) محصورٌ بالأدمن والمرشد،
 * فبقيت الأوسمة وأغلفة المدوّنة وصور الحسابات حقول «الصق رابطاً» — يلصق
 * فيها المستخدم رابط موقع آخر يتغيّر أو يسقط أو يعدّ زياراتنا.
 *
 * ولكل غرض بادئته وحدّه وصلاحيته: صورة الحساب يرفعها كل من له حساب، أما
 * أيقونة الوسام فالأدمن وحده — والحدّ الأدنى ليس اختياراً جمالياً بل سقفٌ
 * لما يُدفَع من حصّة التخزين ومن زمن تحميل الصفحة.
 */
export const IMAGE_PURPOSES = {
  "product-images": { maxBytes: PRODUCT_IMAGE_MAX_BYTES, roles: null },
  "blog-covers": { maxBytes: PRODUCT_IMAGE_MAX_BYTES, roles: null },
  // صور داخل متن المقال — يرفعها كاتبه (مرشد أو أدمن) بنسبتها الأصلية.
  "blog-images": { maxBytes: PRODUCT_IMAGE_MAX_BYTES, roles: null },
  "badge-icons": { maxBytes: 2 * 1024 * 1024, roles: [ROLES.ADMIN] },
  // كل مستخدم مصادَق: الطالب صاحب الحساب أولى الناس بصورته.
  avatars: { maxBytes: 4 * 1024 * 1024, roles: "any" },
  // `student-proofs` أُزيل عمداً: وثيقة هوية الطالب لا تُرفع إلى الحاوية
  // العامة — تُحفظ خاصّةً مع طلب التوثيق (`student-proof-file.ts`).
  "certificate-templates": {
    maxBytes: 8 * 1024 * 1024,
    roles: [ROLES.ADMIN],
    // pdf-lib لا يفك WEBP؛ الواجهة تحوّله إلى PNG قبل طلب تذكرة الرفع.
    types: CERTIFICATE_IMAGE_TYPES,
  },
  /*
   * شعار الجهة الشريكة — يُضمَّن في PDF الشهادة، فالقيد نفسه: PNG/JPEG.
   * ٢ ميغا تكفي شعاراً بدقّة طباعة، وأكبر منه يُبطئ كل بطاقة معسكر.
   */
  "partner-logos": {
    maxBytes: 2 * 1024 * 1024,
    roles: [ROLES.ADMIN],
    types: CERTIFICATE_IMAGE_TYPES,
  },
  /*
   * صور الإعلانات — تُرسل في البريد، فالقيد نفسه: PNG/JPEG. WebP لا يظهر في
   * Outlook لويندوز، وصورة لا تظهر في بريد تسويقي أسوأ من غيابها. ٥ ميغا
   * تكفي بوستراً بعرض 1200 بجودة عالية؛ الواجهة تصغّر قبل الرفع.
   */
  "announcement-images": {
    maxBytes: 5 * 1024 * 1024,
    roles: [ROLES.ADMIN],
    types: CERTIFICATE_IMAGE_TYPES,
  },
} as const satisfies Record<
  string,
  {
    maxBytes: number;
    roles: readonly string[] | null | "any";
    types?: ReadonlySet<string>;
  }
>;

export type ImagePurpose = keyof typeof IMAGE_PURPOSES;

/** الأغراض التي يقتصر رفعها على الأدمن والمرشد (`roles: null`). */
const AUTHORING_ROLES: readonly string[] = [ROLES.ADMIN, ROLES.MENTOR];

export function isImagePurpose(value: string): value is ImagePurpose {
  return Object.prototype.hasOwnProperty.call(IMAGE_PURPOSES, value);
}

/**
 * الأنواع المسموحة لغرضٍ بعينه — صور فقط ما لم يصرّح الغرض بغير ذلك.
 *
 * الفحص نفسه يعمل في التذكرة وفي الاعتماد، فلا يُعتمد ملفٌ خالف نوعه ما وعدت
 * به تذكرته.
 */
function allowedTypesFor(purpose: ImagePurpose): ReadonlySet<string> {
  const spec = IMAGE_PURPOSES[purpose] as { types?: ReadonlySet<string> };
  return spec.types ?? IMAGE_TYPES;
}

/** وصفٌ بشري للأنواع المقبولة — الرسالة تخبر المستخدم بما يفعل لا بما فشل. */
function describeTypes(purpose: ImagePurpose): string {
  return [...allowedTypesFor(purpose)]
    .map((type) => type.split("/")[1]?.toUpperCase() ?? type)
    .join("، ");
}

@Injectable()
export class StorageService {
  constructor(
    @Inject(VIDEO_PROVIDER) private readonly video: IVideoProvider,
    @Inject(FILE_STORAGE) private readonly files: IFileStorage,
    private readonly access: CourseAccessService,
  ) {}

  async getVideoPlaybackUrl(
    videoId: string,
    user: AuthUser,
  ): Promise<{ url: string; provider: string }> {
    const access = await this.access.ensureCanAccessVideo(user, videoId);
    return {
      url: this.video.getPlaybackUrl(videoId, access?.accessExpiresAt),
      provider: this.video.name,
    };
  }

  /**
   * رابط تشغيل Bunny لدرس معاينة مجانية — لزائر بلا حساب.
   * يأخذ **الدرس** لا معرّف الفيديو: الصلاحية تُشتقّ من علامة المعاينة على
   * الدرس، ومعرّف فيديو يمرَّر مباشرةً كان سيفتح أي مقطع لمن يعرف معرّفه.
   */
  async getPreviewVideoPlaybackUrl(
    lessonId: string,
  ): Promise<{ url: string; provider: string }> {
    const lesson = await this.access.findPublicPreviewLesson(lessonId);
    if (!lesson.bunnyVideoId) {
      throw new NotFoundException('لا مقطع لهذا الدرس');
    }
    return {
      url: this.video.getPlaybackUrl(lesson.bunnyVideoId, null),
      provider: this.video.name,
    };
  }

  createVideoUpload(title: string) {
    return this.video.createUpload(title);
  }

  async createFileUpload(fileName: string, contentType: string, fileSize?: number) {
    const isHtml = isHtmlAttachmentName(fileName);
    const resolvedType = resolveContentType(fileName, contentType);
    // A page opened before 1.87.0 doesn't send the size. Blaming the file's
    // size there sent a mentor with a small file chasing the wrong cause.
    if (isHtml && fileSize === undefined) {
      throw new BadRequestException(
        "الصفحة المفتوحة نسخة قديمة — حدّث الصفحة ثم ارفع ملف HTML مجدداً",
      );
    }
    if (isHtml && (!Number.isInteger(fileSize) || fileSize! < 1 || fileSize! > HTML_ATTACHMENT_MAX_BYTES)) {
      throw new BadRequestException("اختر ملف HTML بحجم لا يتجاوز ٥ ميغابايت");
    }
    // Public lesson files must stay inert even if opened directly on the file domain.
    const key = isHtml
      ? buildObjectKey(fileName.replace(/\.(?:html|htm)$/i, '-html.txt'), LESSON_HTML_PREFIX)
      : buildObjectKey(fileName);
    const uploadUrl = isHtml
      ? await this.files.getUploadUrl(key, resolvedType, fileSize)
      : await this.files.getUploadUrl(key, resolvedType);
    return {
      key,
      uploadUrl,
      publicUrl: this.files.getPublicUrl(key),
      contentType: resolvedType,
    };
  }

  /**
   * تذكرة رفع صورة لغرضٍ مصرَّح به.
   *
   * الصلاحية تُفحص هنا لا بـ`@Roles` على المسار: المسار واحد والصلاحية
   * تختلف بالغرض — صورة الحساب لكل مستخدم وأيقونة الوسام للأدمن وحده.
   */
  async createImageUpload(
    purpose: ImagePurpose,
    user: AuthUser,
    fileName: string,
    contentType: string,
    fileSize: number,
  ) {
    const spec = IMAGE_PURPOSES[purpose];
    this.assertMayUpload(purpose, user);

    const normalizedType = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
    if (!allowedTypesFor(purpose).has(normalizedType)) {
      throw new BadRequestException(
        `نوع الملف غير مسموح — المقبول: ${describeTypes(purpose)}`,
      );
    }
    if (
      !Number.isInteger(fileSize) ||
      fileSize <= 0 ||
      fileSize > spec.maxBytes
    ) {
      throw new BadRequestException(
        `حجم الملف يجب ألا يتجاوز ${Math.round(spec.maxBytes / (1024 * 1024))}MB`,
      );
    }
    const key = buildObjectKey(fileName, purpose);
    // Enforce the validated length at R2 even if the caller skips finalize.
    const uploadUrl = await this.files.getUploadUrl(key, normalizedType, fileSize);
    return { key, uploadUrl };
  }

  /**
   * الاعتماد بعد الرفع: يقرأ ما وصل فعلاً إلى التخزين.
   *
   * الحجم والنوع مربوطان بتوقيع التذكرة؛ وهذا فحص إضافي لما وصل فعلاً.
   * فالمخالف يُحذف من التخزين لا يُترك يتيماً يستهلك الحصّة.
   */
  async finalizeImageUpload(purpose: ImagePurpose, user: AuthUser, key: string) {
    const spec = IMAGE_PURPOSES[purpose];
    this.assertMayUpload(purpose, user);

    const pattern = new RegExp(
      `^${purpose}/\\d{4}-\\d{2}-\\d{2}/[\\p{L}\\p{N}-]+\\.[a-z0-9]{1,8}$`,
      "u",
    );
    if (!pattern.test(key)) {
      throw new BadRequestException("مفتاح الصورة غير صالح");
    }
    const metadata = await this.files.getObjectMetadata(key);
    if (
      metadata.contentLength <= 0 ||
      metadata.contentLength > spec.maxBytes ||
      !allowedTypesFor(purpose).has(metadata.contentType)
    ) {
      await this.files.deleteObject(key);
      throw new BadRequestException(
        "الملف المرفوع لا يطابق الحجم أو النوع المسموح",
      );
    }
    return { publicUrl: this.files.getPublicUrl(key) };
  }

  private assertMayUpload(purpose: ImagePurpose, user: AuthUser): void {
    const { roles } = IMAGE_PURPOSES[purpose];
    if (roles === "any") return;
    const allowed = roles ?? AUTHORING_ROLES;
    if (!allowed.includes(user.role)) {
      throw new ForbiddenException("لا تملك صلاحية رفع هذه الصورة");
    }
  }
}

/**
 * أنواع المحتوى المسموح رفعها.
 *
 * قائمة سماح لا قائمة منع: نوع مثل `text/html` أو `image/svg+xml` يُقدَّم من
 * نطاق ملفاتنا يصير ثغرة XSS مخزَّنة، وقائمة المنع تنسى دائماً حالة.
 */
const ALLOWED_CONTENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "application/zip",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/plain",
  "text/csv",
  "video/mp4",
  "video/webm",
  "audio/mpeg",
  "audio/mp4",
]);

/**
 * أسماء بديلة يرسلها المتصفّح لنوعٍ مسموح أصلاً.
 *
 * `File.type` لا يأتي من الملف بل من سجلّ نظام التشغيل: ويندوز يسمّي ZIP
 * `application/x-zip-compressed`، فكان كل مرشد على ويندوز يُمنع من رفع مرفق
 * مضغوط بينما يمرّ الملف نفسه من ماك. نوحّد الاسم ولا نوسّع القائمة.
 */
const CONTENT_TYPE_ALIASES: Record<string, string> = {
  "application/x-zip-compressed": "application/zip",
  "application/x-zip": "application/zip",
  "multipart/x-zip": "application/zip",
  "application/csv": "text/csv",
  "audio/mp3": "audio/mpeg",
  "audio/x-m4a": "audio/mp4",
};

/**
 * النوع من اللاحقة — حين لا يعرف المتصفّح النوع (`""` أو `octet-stream`).
 * كل قيمة هنا من قائمة السماح، فاللاحقة لا تفتح نوعاً جديداً.
 */
const EXTENSION_CONTENT_TYPES: Record<string, string> = {
  zip: "application/zip",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  txt: "text/plain",
  csv: "text/csv",
};

/**
 * النوع الموحَّد الذي يُوقَّع عليه الرفع، أو رفضٌ.
 *
 * يُعاد إلى الواجهة لترسله هو في طلب الرفع: التوقيع مربوط بالنوع، فلو أرسلت
 * الاسم البديل لرفض R2 الرفع.
 */
function resolveContentType(fileName: string, contentType: string): string {
  const normalized = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (isHtmlAttachmentName(fileName)) return "application/octet-stream";
  const canonical = CONTENT_TYPE_ALIASES[normalized] ?? normalized;
  if (ALLOWED_CONTENT_TYPES.has(canonical)) return canonical;

  if (canonical === "" || canonical === "application/octet-stream") {
    const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
    const inferred = EXTENSION_CONTENT_TYPES[extension];
    if (inferred) return inferred;
  }
  throw new BadRequestException(
    `نوع الملف غير مسموح (${contentType || "غير معروف"}) — المقبول: HTML، PDF، ZIP، Word، PowerPoint، Excel، نص، صور، صوت وفيديو`,
  );
}

/**
 * مفتاح الكائن في التخزين.
 *
 * الاسم الأصلي **لا يُستعمل مفتاحاً**: قد يحوي `../` أو شرطات مائلة فيكتب خارج
 * المسار المقصود، وقد يصطدم باسم موجود فيدهسه. نبقي منه اللاحقة وجزءاً
 * منظَّفاً للقراءة البشرية فقط، والتفرّد من UUID.
 */
function buildObjectKey(fileName: string, prefix?: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const dot = base.lastIndexOf(".");
  const extension =
    dot > 0
      ? base
          .slice(dot + 1)
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "")
          .slice(0, 8)
      : "";
  const stem = (dot > 0 ? base.slice(0, dot) : base)
    // العربية والحروف اللاتينية والأرقام فقط؛ ما عداها يصير شرطة.
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

  const today = new Date().toISOString().slice(0, 10);
  const name = [stem, randomUUID()].filter(Boolean).join("-");
  const file = extension ? `${name}.${extension}` : name;
  return [prefix, today, file].filter(Boolean).join("/");
}
