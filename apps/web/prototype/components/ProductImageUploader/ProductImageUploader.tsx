import { ImageUploader } from "../ImageUploader/ImageUploader";

/**
 * غلاف المنتج — `ImageUploader` بمواصفة `product` (١٦:٩، حتى 12MB).
 *
 * المنطق كلّه انتقل إلى `ImageUploader` حين احتاجت الأوسمة وأغلفة المدوّنة
 * وصور الحسابات الرافعَ نفسه بأشكال أخرى. وبقي هذا الاسم لأن نماذج الدورات
 * والمعسكرات تقرؤه، ولأن «غلاف المنتج» مفهومٌ في موضعه أوضح من مواصفة.
 */
export type ProductImageUploaderProps = {
  value: string | null;
  onChange: (url: string | null) => void;
  onBusyChange?: (busy: boolean) => void;
  disabled?: boolean;
  label?: string;
};

export function ProductImageUploader({
  label = "صورة المنتج",
  ...rest
}: ProductImageUploaderProps) {
  return <ImageUploader {...rest} label={label} spec="product" />;
}
