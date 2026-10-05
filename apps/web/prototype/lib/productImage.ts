export const PRODUCT_IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";
export const PRODUCT_IMAGE_MAX_BYTES = 12 * 1024 * 1024;
export const PRODUCT_IMAGE_MIN = { width: 1280, height: 720 } as const;

/**
 * مواصفة صورة قابلة للرفع في المنصة.
 *
 * كان هذا الملف يعرف شكلاً واحداً: ١٦:٩ بحدّ ١٢MB وسقف 1920×1080. فبقي كل
 * ما ليس غلافَ منتج حقلَ «الصق رابطاً»: أيقونة الوسام وغلاف المقال وصورة
 * الحساب. والفرق بينها ليس تجميلياً — الأيقونة مربّعة صغيرة، وصورة الحساب
 * تُعرض دائرة ٤٨ بكسل في القوائم وكبيرةً في الملف الشخصي.
 *
 * والسقف (`max`) أهمّ ما هنا: بلا قصّ وتصغير، ترفع صورة هاتفٍ حديث بـ٨MB
 * وتُحمَّل كما هي في كل قائمة تظهر فيها — «جودة عالية» تعني قصّاً محكماً
 * ودقّة تكفي شاشات 2x، لا الملف الأصلي كما خرج من الكاميرا.
 */
export type ImageSpec = {
  /** نسبة العرض إلى الارتفاع للقصّ. */
  aspect: number;
  /** أصغر أبعاد مقبولة في الأصل — دونها تكون النتيجة ممطوطة. */
  min: { width: number; height: number };
  /** سقف أبعاد المخرَج؛ لا تكبير أبداً فوق الأصل. */
  max: { width: number; height: number };
  maxBytes: number;
  /**
   * الشفافية.
   *
   * أيقونة الوسام تُوضع على خلفيات مختلفة، وتسطيحها على أبيض يرسم مربّعاً
   * حولها. فتُحفظ بقناة ألفا، وما عداها يُسطَّح لأن الخلفية المبهمة تضغط
   * أصغر بوضوح.
   */
  transparent: boolean;
  /** جودة WebP. */
  quality: number;
  /**
   * صيغة المخرَج. WebP افتراضاً لأنه الأصغر؛ و`png` لما يُضمَّن في PDF
   * (شعار الشريك في الشهادة) — pdf-lib لا يقرأ WebP؛ و`jpeg` لما يُرسل في
   * البريد — Outlook لويندوز لا يعرض WebP.
   */
  format?: 'webp' | 'png' | 'jpeg';
  /**
   * `cover` يقصّ بالنسبة ويتيح التكبير والإزاحة؛ `contain` يحفظ الصورة كاملة
   * بلا قصّ — الشعارات تصل بكل النسب، وقصّ حرفٍ من شعار جهة تشويهٌ لهويتها.
   */
  fit?: 'cover' | 'contain';
  /**
   * حدود عرض المعاينة في الرافع.
   *
   * كانت المعاينة ٥٢٠ بكسل لكل مواصفة، وصورة الحساب تُحفظ ٨٠٠×٨٠٠ — فعلى
   * شاشة 2x يُطلب ١٠٤٠ بكسل جهاز من مصدر ٨٠٠، فتظهر ضبابية في الملف الشخصي
   * رغم سلامة الرفع. و`round` لأن صورة الحساب دائرة في كل موضع تُعرض فيه،
   * فمعاينتها مستطيلةً تُري المستخدم غير ما سيراه الناس.
   */
  preview: { maxPx: number; round: boolean };
  /** غرض الرفع في الباكند (`IMAGE_PURPOSES`). */
  purpose:
    | 'product-images'
    | 'blog-covers'
    | 'blog-images'
    | 'badge-icons'
    | 'avatars'
    | 'partner-logos'
    | 'announcement-images';
  /** وصف يُعرض للمستخدم تحت العنوان. */
  hint: string;
  /** الحدّ المعروض («حتى 12MB»). */
  sizeHint: string;
};

export const IMAGE_SPECS = {
  product: {
    aspect: 16 / 9,
    min: PRODUCT_IMAGE_MIN,
    max: { width: 1920, height: 1080 },
    maxBytes: PRODUCT_IMAGE_MAX_BYTES,
    transparent: false,
    quality: 0.92,
    preview: { maxPx: 520, round: false },
    purpose: 'product-images',
    hint: 'JPG أو PNG أو WebP، بدقة 1280×720 على الأقل. نحفظها WebP عالية الجودة بنسبة 16:9.',
    sizeHint: 'حتى 12MB',
  },
  blogCover: {
    aspect: 16 / 9,
    min: PRODUCT_IMAGE_MIN,
    max: { width: 1920, height: 1080 },
    maxBytes: PRODUCT_IMAGE_MAX_BYTES,
    transparent: false,
    quality: 0.92,
    preview: { maxPx: 520, round: false },
    purpose: 'blog-covers',
    hint: 'JPG أو PNG أو WebP، بدقة 1280×720 على الأقل. تُقصّ 16:9 وتُحفظ WebP.',
    sizeHint: 'حتى 12MB',
  },
  /*
   * صورة داخل متن المقال — تُحفظ بنسبتها الأصلية بلا قصّ: لقطة شاشة طولية أو
   * رسم بياني عريض يُشوّهه قصٌّ إلى ١٦:٩. ١٦٠٠ عرضاً تكفي العرض الكامل على
   * شاشات 2x دون ملفات ضخمة.
   */
  blogImage: {
    aspect: 16 / 9,
    min: { width: 480, height: 240 },
    max: { width: 1600, height: 2000 },
    maxBytes: PRODUCT_IMAGE_MAX_BYTES,
    transparent: false,
    quality: 0.9,
    fit: 'contain',
    preview: { maxPx: 520, round: false },
    purpose: 'blog-images',
    hint: 'JPG أو PNG أو WebP بعرض 480 بكسل على الأقل. تُحفظ كاملة بنسبتها بلا قصّ.',
    sizeHint: 'حتى 12MB',
  },
  avatar: {
    aspect: 1,
    // ٤٠٠ ترسم دائرة ٢٠٠ بكسل على شاشة 2x بلا تحبّب.
    min: { width: 400, height: 400 },
    max: { width: 800, height: 800 },
    maxBytes: 4 * 1024 * 1024,
    transparent: false,
    quality: 0.9,
    // ١٦٠ دائرةً: ٣٢٠ بكسل جهاز على شاشة 2x من مصدر ٨٠٠ — حادّة بفائض.
    preview: { maxPx: 160, round: true },
    purpose: 'avatars',
    hint: 'صورة مربّعة بدقة 400×400 على الأقل. تُقصّ دائرةً وتُحفظ WebP.',
    sizeHint: 'حتى 4MB',
  },
  badgeIcon: {
    aspect: 1,
    min: { width: 256, height: 256 },
    max: { width: 512, height: 512 },
    maxBytes: 2 * 1024 * 1024,
    transparent: true,
    quality: 0.95,
    preview: { maxPx: 160, round: false },
    purpose: 'badge-icons',
    hint: 'أيقونة مربّعة بدقة 256×256 على الأقل. PNG بخلفية شفافة أفضل — نحفظ الشفافية.',
    sizeHint: 'حتى 2MB',
  },
  partnerLogo: {
    // إطار المعاينة عريض لأن أغلب الشعارات أفقية — والصورة نفسها لا تُقصّ.
    aspect: 2,
    min: { width: 100, height: 40 },
    max: { width: 1000, height: 500 },
    maxBytes: 2 * 1024 * 1024,
    transparent: true,
    quality: 0.95,
    format: 'png',
    fit: 'contain',
    preview: { maxPx: 320, round: false },
    purpose: 'partner-logos',
    hint: 'شعار الجهة كاملاً بلا قصّ. PNG بخلفية شفافة أفضل — يُحفظ PNG ليظهر في الشهادة أيضاً.',
    sizeHint: 'حتى 2MB',
  },
  /*
   * صورة الإعلان — تُرسل في البريد وتظهر في شريط المنصة.
   *
   * ١٢٠٠ عرضاً = ضعف عرض رسالة البريد (٦٠٠)، فتبقى حادّة على شاشات الريتنا؛
   * أعرض منه لا يضيف تفصيلاً يُرى ويُبطئ فتح الرسالة على الجوال. بلا قصّ لأن
   * البوستر التسويقي يأتي بكل النسب (مربّع، طولي، عريض) وقصّ نصّه تشويه.
   * JPEG بجودة 0.95 لأن WebP لا يظهر في Outlook لويندوز، والجودة العالية تحفظ
   * حدّة الخطّ العربي المرسوم في البوستر.
   */
  announcement: {
    aspect: 16 / 9,
    min: { width: 600, height: 200 },
    max: { width: 1200, height: 2400 },
    maxBytes: PRODUCT_IMAGE_MAX_BYTES,
    transparent: false,
    quality: 0.95,
    format: 'jpeg',
    fit: 'contain',
    preview: { maxPx: 520, round: false },
    purpose: 'announcement-images',
    hint: 'بوستر أو صورة بعرض 600 بكسل على الأقل (1200 أفضل). لا تُقصّ — تُحفظ JPEG عالية الجودة تظهر في كل تطبيقات البريد.',
    sizeHint: 'حتى 12MB',
  },
} as const satisfies Record<string, ImageSpec>;

/** مستطيل القصّ لمواصفة: الصورة كلّها في `contain`، وقصّ بالنسبة في `cover`. */
export function cropForSpec(
  source: { width: number; height: number },
  spec: Pick<ImageSpec, 'aspect' | 'fit'>,
  zoom = 1,
  offsetX = 0,
  offsetY = 0,
): CropRect {
  if (spec.fit === 'contain') {
    return { x: 0, y: 0, width: source.width, height: source.height };
  }
  return coverCrop(source, zoom, offsetX, offsetY, spec.aspect);
}

export type ImageSpecKey = keyof typeof IMAGE_SPECS;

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

const megabytes = (bytes: number) => Math.round(bytes / (1024 * 1024));

export function validateImage(
  file: Pick<File, "type" | "size">,
  size: { width: number; height: number },
  spec: ImageSpec,
): string | null {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    return "اختر صورة بصيغة JPG أو PNG أو WebP.";
  }
  if (file.size > spec.maxBytes) {
    return `حجم الصورة يجب ألا يتجاوز ${megabytes(spec.maxBytes)}MB.`;
  }
  if (size.width < spec.min.width || size.height < spec.min.height) {
    return `أبعاد الصورة يجب ألا تقل عن ${spec.min.width}×${spec.min.height}.`;
  }
  return null;
}

/** غلاف المنتج — الشكل الافتراضي، ويبقى للنداءات القائمة. */
export function validateProductImage(
  file: Pick<File, "type" | "size">,
  size: { width: number; height: number },
): string | null {
  return validateImage(file, size, IMAGE_SPECS.product);
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** مستطيل القصّ الأكبر بنسبة `aspect` داخل الأصل، مُزاحاً ومقصوصاً داخله. */
export function coverCrop(
  source: { width: number; height: number },
  zoom = 1,
  offsetX = 0,
  offsetY = 0,
  aspect = 16 / 9,
): CropRect {
  const safeZoom = clamp(zoom, 1, 3);
  const sourceRatio = source.width / source.height;
  const width =
    sourceRatio >= aspect
      ? (source.height * aspect) / safeZoom
      : source.width / safeZoom;
  const height = width / aspect;
  const maxX = source.width - width;
  const maxY = source.height - height;
  return {
    x: clamp((maxX / 2) * (1 + offsetX), 0, maxX),
    y: clamp((maxY / 2) * (1 + offsetY), 0, maxY),
    width,
    height,
  };
}

/**
 * أبعاد المخرَج — **لا تكبير أبداً**.
 *
 * تكبير قصاصة 300×300 إلى 800×800 لا يضيف تفصيلاً واحداً، ويضاعف حجم
 * الملف على كل من يفتح الصفحة. `Math.min(1, …)` هو ما يمنع ذلك.
 */
export function outputSize(
  crop: CropRect,
  max: { width: number; height: number } = { width: 1920, height: 1080 },
): { width: number; height: number } {
  const scale = Math.min(1, max.width / crop.width, max.height / crop.height);
  return {
    width: Math.round(crop.width * scale),
    height: Math.round(crop.height * scale),
  };
}

export async function processImage(
  file: File,
  crop: CropRect,
  spec: ImageSpec,
): Promise<File> {
  const bitmap = await createImageBitmap(file, {
    imageOrientation: "from-image",
  });
  try {
    const size = outputSize(crop, spec.max);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d", { alpha: spec.transparent });
    if (!context) throw new Error("تعذّرت معالجة الصورة في هذا المتصفح");
    const format = spec.format ?? "webp";
    // JPEG بلا قناة ألفا: الشفافية تصير سوداء ما لم تُسطَّح على أبيض أولاً.
    if (format === "jpeg") {
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, size.width, size.height);
    }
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
    const mime = `image/${format}`;
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (value) =>
          value
            ? resolve(value)
            : reject(new Error(`تعذّر إنشاء ${format.toUpperCase()}`)),
        mime,
        spec.quality,
      ),
    );
    const stem = file.name.replace(/\.[^.]+$/, "") || "image";
    return new File([blob], `${stem}.${format === "jpeg" ? "jpg" : format}`, {
      type: mime,
      lastModified: Date.now(),
    });
  } finally {
    bitmap.close();
  }
}

export function processProductImage(file: File, crop: CropRect): Promise<File> {
  return processImage(file, crop, IMAGE_SPECS.product);
}
