import { randomUUID } from "node:crypto";
import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import type { AuthUser } from "@etra/types";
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
    await this.access.ensureCanAccessVideo(user, videoId);
    return {
      url: this.video.getPlaybackUrl(videoId),
      provider: this.video.name,
    };
  }

  createVideoUpload(title: string) {
    return this.video.createUpload(title);
  }

  async createFileUpload(fileName: string, contentType: string) {
    assertAllowedContentType(contentType);
    const key = buildObjectKey(fileName);
    const uploadUrl = await this.files.getUploadUrl(key, contentType);
    return { key, uploadUrl, publicUrl: this.files.getPublicUrl(key) };
  }

  async createProductImageUpload(
    fileName: string,
    contentType: string,
    fileSize: number,
  ) {
    const normalizedType = contentType.toLowerCase();
    const allowed = new Set(["image/jpeg", "image/png", "image/webp"]);
    if (!allowed.has(normalizedType)) {
      throw new BadRequestException("نوع صورة المنتج غير مسموح");
    }
    if (
      !Number.isInteger(fileSize) ||
      fileSize <= 0 ||
      fileSize > PRODUCT_IMAGE_MAX_BYTES
    ) {
      throw new BadRequestException("حجم صورة المنتج يجب ألا يتجاوز 12MB");
    }
    const key = buildObjectKey(fileName, "product-images");
    const uploadUrl = await this.files.getUploadUrl(key, normalizedType);
    return { key, uploadUrl };
  }

  async finalizeProductImageUpload(key: string) {
    if (
      !/^product-images\/\d{4}-\d{2}-\d{2}\/[\p{L}\p{N}-]+\.[a-z0-9]{1,8}$/u.test(
        key,
      )
    ) {
      throw new BadRequestException("مفتاح صورة المنتج غير صالح");
    }
    const metadata = await this.files.getObjectMetadata(key);
    const allowed = new Set(["image/jpeg", "image/png", "image/webp"]);
    if (
      metadata.contentLength <= 0 ||
      metadata.contentLength > PRODUCT_IMAGE_MAX_BYTES ||
      !allowed.has(metadata.contentType)
    ) {
      await this.files.deleteObject(key);
      throw new BadRequestException(
        "الصورة المرفوعة لا تطابق الحجم أو النوع المسموح",
      );
    }
    return { publicUrl: this.files.getPublicUrl(key) };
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

function assertAllowedContentType(contentType: string): void {
  const normalized = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!ALLOWED_CONTENT_TYPES.has(normalized)) {
    throw new BadRequestException(`نوع الملف غير مسموح: ${contentType}`);
  }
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
