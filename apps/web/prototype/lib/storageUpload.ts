import { backendPost } from "./backendClient";

/**
 * رفع ملف إلى التخزين برابط موقّع: الخادم يصدر التذكرة، والمتصفّح يرفع
 * مباشرة إلى R2 فلا يمرّ الملف بالـAPI.
 *
 * `Content-Type` جزء من التوقيع — أي اختلاف عمّا طُلب في التذكرة يجعل R2
 * يرفض الرفع، فيُرسَل النوع نفسه في الطلبين.
 *
 * @returns الرابط العام الصالح للحفظ في قاعدة البيانات.
 */
export async function uploadFileToStorage(file: File): Promise<string> {
  const contentType = file.type || "application/octet-stream";
  const ticket = await backendPost<{ uploadUrl: string; publicUrl: string }>(
    "/storage/file/upload",
    { fileName: file.name, contentType },
  );
  const put = await fetch(ticket.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: file,
  });
  if (!put.ok) throw new Error(`رفض التخزين الرفع (${put.status})`);
  return ticket.publicUrl;
}

export async function uploadProductImage(
  file: File,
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
  }>("/storage/product-image/upload", {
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
    "/storage/product-image/finalize",
    { key: ticket.key },
  );
  return finalized.publicUrl;
}
