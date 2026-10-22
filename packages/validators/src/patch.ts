import { z } from 'zod';

type StripDefault<F> = F extends z.ZodDefault<infer Inner extends z.ZodType>
  ? Inner
  : F;
type PatchShape<Shape extends z.ZodRawShape> = {
  [K in keyof Shape]: z.ZodOptional<StripDefault<Shape[K]>>;
};

function stripDefault(field: z.ZodType): z.ZodType {
  if (field instanceof z.ZodDefault) {
    return stripDefault(field.unwrap() as z.ZodType);
  }
  if (field instanceof z.ZodOptional) {
    return stripDefault(field.unwrap() as z.ZodType).optional();
  }
  if (field instanceof z.ZodNullable) {
    return stripDefault(field.unwrap() as z.ZodType).nullable();
  }
  return field;
}

/**
 * مخطط تعديل جزئي (PATCH) من مخطط إنشاء.
 *
 * في zod 4 يُبقي `.partial()` قيمة `.default()` داخل الحقل، فتُطبَّق على كل
 * حقل غائب: تعديل حقل واحد من دورة كان سيُعيد سعرها وحالتها وبقية حقولها
 * إلى القيم الافتراضية. هنا تُنزع الافتراضيات أولاً، فالحقل الغائب يبقى غائباً
 * (سلوك zod 3). يُمرَّر مخطط كائن بلا `.refine` — أضف التحقق بعد الاستدعاء.
 */
export function partialPatch<T extends z.ZodObject>(
  schema: T,
): z.ZodObject<PatchShape<T['shape']>, T['_zod']['config']> {
  const shape = Object.fromEntries(
    Object.entries(schema.shape).map(([key, field]) => [
      key,
      stripDefault(field as z.ZodType),
    ]),
  );
  return schema.extend(shape).partial() as unknown as z.ZodObject<
    PatchShape<T['shape']>,
    T['_zod']['config']
  >;
}
