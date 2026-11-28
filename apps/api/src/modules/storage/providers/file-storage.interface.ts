export const FILE_STORAGE = Symbol("FILE_STORAGE");

export interface IFileStorage {
  readonly name: string;
  /** Direct upload URL bound to contentType and, when provided, exact byte length. */
  getUploadUrl(key: string, contentType: string, contentLength?: number): Promise<string>;
  getObjectMetadata(
    key: string,
  ): Promise<{ contentLength: number; contentType: string }>;
  deleteObject(key: string): Promise<void>;
  /** الرابط العام للملف بعد الرفع */
  getPublicUrl(key: string): string;
  /**
   * رابط قراءة موقّع ينتهي — للملفات الخاصة (وسائط المحادثة) التي لا يُعطى
   * رابطها العام لأحد. `signingDate` يثبّت الرابط داخل نافذة زمنية كي لا
   * يتغيّر مع كل تحميل فيعيد المتصفّح تنزيل الصورة نفسها.
   */
  getSignedReadUrl(
    key: string,
    options: {
      expiresInSeconds: number;
      signingDate?: Date;
      contentType?: string;
      /** `attachment` لزرّ التنزيل، و`inline` (الافتراضي) للعرض. */
      disposition?: { type: "inline" | "attachment"; fileName?: string };
    },
  ): Promise<string>;
}
