import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import * as validators from '../index.js';

/**
 * مخططات التعديل الجزئي (PATCH) يجب ألا تحقن قيماً افتراضية.
 *
 * في zod 4 يُبقي `.partial()` قيمة `.default()` داخل الحقل فتُطبَّق على كل حقل
 * غائب، فتعديل حقل واحد من دورة يُعيد سعرها وحالتها إلى الافتراضي. المساعد
 * `partialPatch` يمنع ذلك؛ وهذا الاختبار يفحص كل مخطط `update*` مُصدَّر.
 */
describe('update schemas never inject defaults', () => {
  const updateSchemas = (
    Object.entries(validators) as unknown as [string, z.ZodType][]
  ).filter(
    ([name, schema]) =>
      /^update[A-Z]\w*Schema$/.test(name) &&
      typeof schema?.safeParse === 'function',
  );

  it('finds the update schemas it is meant to guard', () => {
    expect(updateSchemas.length).toBeGreaterThanOrEqual(10);
  });

  it.each(updateSchemas)('%s keeps an empty patch empty', (_name, schema) => {
    const result = schema.safeParse({});
    // مخططات "لا تغيير مطلوب" ترفض الجسم الفارغ — وهذا مقبول؛ المرفوض فقط
    // أن ينجح التحليل ويعيد مفاتيح لم يُرسلها المستخدم.
    if (result.success) expect(result.data).toEqual({});
  });

  it('keeps a single patched field alone', () => {
    const result = validators.updateCourseSchema.parse({ title: 'عنوان جديد' });
    expect(result).toEqual({ title: 'عنوان جديد' });
  });
});
