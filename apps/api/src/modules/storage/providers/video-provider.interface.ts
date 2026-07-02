export const VIDEO_PROVIDER = Symbol('VIDEO_PROVIDER');

export interface CreateVideoUploadResult {
  videoId: string;
  uploadUrl: string;
  /** ترويسات/توكنات يحتاجها العميل للرفع */
  headers?: Record<string, string>;
}

/**
 * عقد مزوّد الفيديو (Strategy). Bunny.net اليوم — Mux/غيره غداً
 * بتنفيذ نفس العقد دون تغيير باقي الكود (Open/Closed).
 */
export interface IVideoProvider {
  readonly name: string;
  /** رابط تشغيل آمن للفيديو */
  getPlaybackUrl(videoId: string): string;
  /** تهيئة رفع فيديو جديد */
  createUpload(title: string): Promise<CreateVideoUploadResult>;
}
