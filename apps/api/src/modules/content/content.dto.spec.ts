import { describe, expect, it } from 'vitest';
import { createLessonSchema, updateLessonSchema } from './dto/content.dto';

/**
 * `bunnyVideoId` لا يُكتب إلا من مسار الاعتماد. لو قَبِله مخطّط الدرس لصار كل
 * بناء الموافقة قابلاً للتجاوز بطلب PATCH واحد يكتب معرّف مقطعٍ لم يُراجَع.
 */
describe('مخطّط الدرس لا يقبل معرّف فيديو المنصة', () => {
  it('يُسقطه من الإنشاء', () => {
    const parsed = createLessonSchema.parse({
      moduleId: '11111111-1111-4111-8111-111111111111',
      title: 'درس',
      bunnyVideoId: 'مهرَّب',
    } as never);
    expect(parsed).not.toHaveProperty('bunnyVideoId');
  });

  it('يُسقطه من التعديل', () => {
    const parsed = updateLessonSchema.parse({ bunnyVideoId: 'مهرَّب' } as never);
    expect(parsed).not.toHaveProperty('bunnyVideoId');
  });
});
