/**
 * تقسيم الملف إلى أجزاء الرفع المتعدّد.
 *
 * ٨ م.ب أصغر جزء: صغيرٌ بما يكفي ليُعاد على شبكة جوال متقطّعة دون خسارة
 * كبيرة، وكبيرٌ بما يكفي ألّا يتجاوز ٢ غيغا ٢٥٦ جزءاً (٢٥٦ توقيعاً وطلباً).
 * والحدّ الأعلى لعدد الأجزاء ١٠٠٠٠ (قيد S3)؛ نكبّر الجزء قبل أن نبلغه.
 */
export const MIN_PART_BYTES = 8 * 1024 * 1024;
export const MAX_PARTS = 10_000;
/** حدّ S3 لحجم الجزء الواحد. */
export const MAX_PART_BYTES = 5 * 1024 * 1024 * 1024;

export interface PartPlan {
  partSize: number;
  partCount: number;
}

export function planParts(sizeBytes: number): PartPlan {
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) {
    throw new RangeError('حجم الملف غير صالح');
  }
  const mib = 1024 * 1024;
  const needed = Math.ceil(sizeBytes / MAX_PARTS);
  const partSize = Math.min(
    MAX_PART_BYTES,
    Math.max(MIN_PART_BYTES, Math.ceil(needed / mib) * mib),
  );
  return { partSize, partCount: Math.ceil(sizeBytes / partSize) };
}

/** الحجم الدقيق للجزء `partNumber` (يبدأ من ١) — الأخير أصغر غالباً. */
export function partLength(sizeBytes: number, plan: PartPlan, partNumber: number): number {
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > plan.partCount) {
    throw new RangeError(`رقم الجزء خارج النطاق: ${partNumber}`);
  }
  if (partNumber < plan.partCount) return plan.partSize;
  return sizeBytes - plan.partSize * (plan.partCount - 1);
}

/**
 * هل وصلت الأجزاء كلها بأحجامها المتوقّعة؟ يعيد سبب النقص بالعربية أو `null`.
 *
 * يُفحص قبل `CompleteMultipartUpload`: الإكمال يلصق ما وصل كما هو، فجزءٌ
 * ناقص يصنع ملفاً مبتوراً يمرّ فحص الحجم الكلّي ويفشل في الترميز لاحقاً.
 */
export function partsProblem(
  sizeBytes: number,
  plan: PartPlan,
  parts: { partNumber: number; size: number }[],
): string | null {
  const byNumber = new Map(parts.map((part) => [part.partNumber, part.size]));
  const missing: number[] = [];
  for (let n = 1; n <= plan.partCount; n += 1) {
    const size = byNumber.get(n);
    if (size === undefined) {
      missing.push(n);
      continue;
    }
    if (size !== partLength(sizeBytes, plan, n)) {
      return `الجزء ${n} وصل بحجم غير متوقّع — أعد رفعه`;
    }
  }
  if (missing.length) {
    return `لم تصل ${missing.length} من ${plan.partCount} أجزاء بعد`;
  }
  return null;
}
