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
}
