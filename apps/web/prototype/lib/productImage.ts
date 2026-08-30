export const PRODUCT_IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";
export const PRODUCT_IMAGE_MAX_BYTES = 12 * 1024 * 1024;
export const PRODUCT_IMAGE_MIN = { width: 1280, height: 720 } as const;

export type CropRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export function cropPreviewStyle(
  source: { width: number; height: number },
  crop: CropRect,
): {
  width: string;
  height: string;
  left: string;
  top: string;
} {
  return {
    width: `${crop.width > 0 ? (source.width / crop.width) * 100 : 0}%`,
    height: `${crop.height > 0 ? (source.height / crop.height) * 100 : 0}%`,
    left: `${crop.width > 0 ? (-crop.x / crop.width) * 100 : 0}%`,
    top: `${crop.height > 0 ? (-crop.y / crop.height) * 100 : 0}%`,
  };
}

export function validateProductImage(
  file: Pick<File, "type" | "size">,
  size: { width: number; height: number },
): string | null {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    return "اختر صورة بصيغة JPG أو PNG أو WebP.";
  }
  if (file.size > PRODUCT_IMAGE_MAX_BYTES) {
    return "حجم الصورة يجب ألا يتجاوز 12MB.";
  }
  if (
    size.width < PRODUCT_IMAGE_MIN.width ||
    size.height < PRODUCT_IMAGE_MIN.height
  ) {
    return "أبعاد الصورة يجب ألا تقل عن 1280×720.";
  }
  return null;
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

export function coverCrop(
  source: { width: number; height: number },
  zoom = 1,
  offsetX = 0,
  offsetY = 0,
): CropRect {
  const safeZoom = clamp(zoom, 1, 3);
  const sourceRatio = source.width / source.height;
  const width =
    sourceRatio >= 16 / 9
      ? (source.height * 16) / 9 / safeZoom
      : source.width / safeZoom;
  const height = (width * 9) / 16;
  const maxX = source.width - width;
  const maxY = source.height - height;
  return {
    x: clamp((maxX / 2) * (1 + offsetX), 0, maxX),
    y: clamp((maxY / 2) * (1 + offsetY), 0, maxY),
    width,
    height,
  };
}

export function outputSize(crop: CropRect): { width: number; height: number } {
  const scale = Math.min(1, 1920 / crop.width, 1080 / crop.height);
  return {
    width: Math.round(crop.width * scale),
    height: Math.round(crop.height * scale),
  };
}

export async function processProductImage(
  file: File,
  crop: CropRect,
): Promise<File> {
  const bitmap = await createImageBitmap(file, {
    imageOrientation: "from-image",
  });
  try {
    const size = outputSize(crop);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("تعذّرت معالجة الصورة في هذا المتصفح");
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(
      bitmap,
      crop.x,
      crop.y,
      crop.width,
      crop.height,
      0,
      0,
      size.width,
      size.height,
    );
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (value) =>
          value ? resolve(value) : reject(new Error("تعذّر إنشاء WebP")),
        "image/webp",
        0.92,
      ),
    );
    const stem = file.name.replace(/\.[^.]+$/, "") || "product-cover";
    return new File([blob], `${stem}.webp`, {
      type: "image/webp",
      lastModified: Date.now(),
    });
  } finally {
    bitmap.close();
  }
}
