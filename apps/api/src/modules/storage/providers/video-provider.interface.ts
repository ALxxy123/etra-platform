export const VIDEO_PROVIDER = Symbol('VIDEO_PROVIDER');

export interface CreateVideoUploadResult {
  videoId: string;
  uploadUrl: string;
  /** ترويسات/توكنات يحتاجها العميل للرفع */
  headers?: Record<string, string>;
}

/**
 * تذكرة رفع TUS — كل ما يحتاجه المتصفّح، ولا شيء ممّا لا يحتاجه.
 *
 * لا مفتاح فيها: `createUpload` القديم يعيد رابطاً لا يعمل إلا بترويسة
 * `AccessKey`، وتسليمها للمتصفّح يعني أن كل من يفتح تبويب الشبكة يملك حذف
 * مكتبة الفيديو كلّها. التوقيع بديلٌ محدود بالمقطع وبمهلته.
 */
export interface TusUploadTicket {
  videoId: string;
  libraryId: string;
  /** نقطة رفع TUS */
  endpoint: string;
  /** sha256(libraryId + apiKey + expirationTime + videoId) */
  signature: string;
  /** ثوانٍ منذ الحقبة — بعدها تموت التذكرة */
  expirationTime: number;
}

/** ما يعرفه المزوّد عن ملفٍ وصله فعلاً. */
export interface RemoteVideo {
  sizeBytes: number;
  durationSeconds: number;
  /** انتهى الترميز فالمقطع قابل للمشاهدة */
  encoded: boolean;
}

/**
 * عقد مزوّد الفيديو (Strategy). Bunny.net اليوم — Mux/غيره غداً
 * بتنفيذ نفس العقد دون تغيير باقي الكود (Open/Closed).
 */
export interface IVideoProvider {
  readonly name: string;
  /**
   * هل المزوّد مهيّأ فعلاً؟
   *
   * الرفع عبر المنصة ميزة اختيارية: منصةٌ تعتمد يوتيوب وحده لا تحتاج حساب
   * بثّ. وبلا هذا العلم يظهر للمرشد زرّ رفعٍ يردّ خطأ خادم — والعطل يبدو
   * عطلاً في المنصة لا إعداداً ناقصاً.
   */
  readonly isConfigured: boolean;
  /** رابط تشغيل آمن للفيديو */
  getPlaybackUrl(videoId: string, accessExpiresAt?: Date | null): string;
  /** تهيئة رفع فيديو جديد */
  createUpload(title: string): Promise<CreateVideoUploadResult>;
  /** تذكرة رفع مباشر من المتصفّح — المفتاح لا يغادر الخادم */
  createTusUpload(title: string): Promise<TusUploadTicket>;
  /** حقيقة الملف كما يراها المزوّد — لا كما يدّعيها العميل */
  getVideo(videoId: string): Promise<RemoteVideo>;
  findVideosByTitle(title: string): Promise<string[]>;
  deleteVideo(videoId: string): Promise<void>;
}
