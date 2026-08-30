export const FILE_STORAGE = Symbol("FILE_STORAGE");

export interface IFileStorage {
  readonly name: string;
  /** رابط رفع مباشر (presigned) لمفتاح معيّن */
  getUploadUrl(key: string, contentType: string): Promise<string>;
  getObjectMetadata(
    key: string,
  ): Promise<{ contentLength: number; contentType: string }>;
  deleteObject(key: string): Promise<void>;
  /** الرابط العام للملف بعد الرفع */
  getPublicUrl(key: string): string;
}
