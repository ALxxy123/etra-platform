import { isHtmlAttachmentName } from "@etra/validators";
import { backendPost } from "./backendClient";
import { readHtmlFile } from "./htmlAttachment";

/**
 * رفع ملف إلى التخزين برابط موقّع: الخادم يصدر التذكرة، والمتصفّح يرفع
 * مباشرة إلى R2 فلا يمرّ الملف بالـAPI.
 *
 * `Content-Type` جزء من التوقيع — أي اختلاف عمّا وُقِّع عليه يجعل R2 يرفض
 * الرفع. والخادم قد يوحّد النوع (ZIP ويندوز `application/x-zip-compressed`
 * يصير `application/zip`)، فيُرسَل النوع الذي أعادته التذكرة لا `file.type`.
 *
 * @returns الرابط العام الصالح للحفظ في قاعدة البيانات.
 */
export async function uploadFileToStorage(file: File): Promise<string> {
  const isHtml = isHtmlAttachmentName(file.name);
  if (isHtml) await readHtmlFile(file);
  const requestedType = file.type || "application/octet-stream";
  const ticket = await backendPost<{
    uploadUrl: string;
    publicUrl: string;
    contentType?: string;
  }>("/storage/file/upload", {
    fileName: file.name,
    contentType: requestedType,
    ...(isHtml ? { fileSize: file.size } : {}),
  });
  const put = await fetch(ticket.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": ticket.contentType ?? requestedType },
    body: file,
  });
  if (!put.ok) throw new Error(`رفض التخزين الرفع (${put.status})`);
  return ticket.publicUrl;
}

export type ImageUploadPurpose =
  | "product-images"
  | "blog-covers"
  /** صور داخل متن المقال — بنسبتها الأصلية. */
  | "blog-images"
  | "badge-icons"
  | "avatars"
  | "certificate-templates"
  /** شعار الجهة الشريكة — PNG/JPEG وحدهما ليُضمَّن في PDF الشهادة. */
  | "partner-logos"
  /** صور الإعلانات — JPEG/PNG لتظهر في كل عملاء البريد. */
  | "announcement-images";

/**
 * رفع صورة إلى التخزين بتذكرة موقّعة، ثم اعتمادها.
 *
 * الاعتماد خطوة ثانية مقصودة: التذكرة تَعِد بحجم ونوع، والرفع يذهب مباشرة
 * إلى R2 بلا مرور بالـAPI — فلا يعرف الخادم ما وصل فعلاً حتى يقرأه. ولا
 * يُعاد رابط عام لصورة لم تُفحَص.
 *
 * @param purpose يحدّد البادئة والحدّ والصلاحية في الباكند.
 */
export async function uploadImage(
  file: File,
  purpose: ImageUploadPurpose,
  options: {
    onProgress?: (percent: number) => void;
    signal?: AbortSignal;
  } = {},
): Promise<string> {
  if (options.signal?.aborted) {
    throw new DOMException("أُلغي رفع الصورة", "AbortError");
  }

  const ticket = await backendPost<{
    uploadUrl: string;
    key: string;
  }>("/storage/image/upload", {
    purpose,
    fileName: file.name,
    contentType: file.type,
    fileSize: file.size,
  });

  if (options.signal?.aborted) {
    throw new DOMException("أُلغي رفع الصورة", "AbortError");
  }

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    options.signal?.addEventListener("abort", abort, { once: true });
    xhr.open("PUT", ticket.uploadUrl);
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        options.onProgress?.(Math.round((event.loaded / event.total) * 100));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`رفض التخزين الرفع (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("انقطع الاتصال أثناء رفع الصورة"));
    xhr.onabort = () =>
      reject(new DOMException("أُلغي رفع الصورة", "AbortError"));
    xhr.onloadend = () => options.signal?.removeEventListener("abort", abort);
    xhr.send(file);
  });

  if (options.signal?.aborted) {
    throw new DOMException("أُلغي رفع الصورة", "AbortError");
  }
  const finalized = await backendPost<{ publicUrl: string }>(
    "/storage/image/finalize",
    { purpose, key: ticket.key },
  );
  return finalized.publicUrl;
}

/** غلاف المنتج — الغرض الافتراضي، ويبقى للنداءات القائمة. */
export function uploadProductImage(
  file: File,
  options: {
    onProgress?: (percent: number) => void;
    signal?: AbortSignal;
  } = {},
): Promise<string> {
  return uploadImage(file, "product-images", options);
}
