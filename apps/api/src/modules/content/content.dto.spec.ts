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

  // مقطع CranL المعتمد (1.57.0) بالحارس نفسه: يُكتب من `approve` وحده.
  it('يُسقط videoUploadId من الإنشاء والتعديل', () => {
    const smuggled = { videoUploadId: '22222222-2222-4222-8222-222222222222' };
    expect(
      createLessonSchema.parse({
        moduleId: '11111111-1111-4111-8111-111111111111',
        title: 'درس',
        ...smuggled,
      } as never),
    ).not.toHaveProperty('videoUploadId');
    expect(updateLessonSchema.parse(smuggled as never)).not.toHaveProperty('videoUploadId');
  });
});

/**
 * رابط مشاركة Google Drive صفحةُ HTML لا ملف فيديو. كان يُقبل فيُعرض للطالب
 * مشغّلاً أسود عالقاً على 0:00 (ستّة دروس في معسكر الوكلاء، 2026-11-01).
 */
describe('مخطّط الدرس يرفض روابط فيديو لا يشغّلها المشغّل', () => {
  const drive =
    'https://drive.google.com/file/d/1vorvQtcTNe6RYul_0E0bEk18Z0gC70Af/view?usp=sharing';

  it('يرفض رابط Google Drive برسالة تدلّ المرشد على البديل', () => {
    const result = updateLessonSchema.safeParse({ videoUrl: drive });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain('ارفع المقطع عبر المنصة');
  });

  it('يرفضه عند الإنشاء أيضاً', () => {
    const result = createLessonSchema.safeParse({
      moduleId: '11111111-1111-4111-8111-111111111111',
      title: 'درس',
      videoUrl: drive,
    });
    expect(result.success).toBe(false);
  });

  it('يقبل YouTube والملف المباشر، و`null` لتفريغ الرابط', () => {
    expect(updateLessonSchema.parse({ videoUrl: 'https://youtu.be/x9MH1-uPnpI' })).toEqual({
      videoUrl: 'https://youtu.be/x9MH1-uPnpI',
    });
    expect(updateLessonSchema.safeParse({ videoUrl: 'https://files.etra.sa/a.mp4' }).success).toBe(true);
    expect(updateLessonSchema.parse({ videoUrl: null })).toEqual({ videoUrl: null });
  });

  it('حقل غائب في التعديل يبقى غائباً', () => {
    expect(updateLessonSchema.parse({ title: 'عنوان جديد' })).not.toHaveProperty('videoUrl');
  });
});
