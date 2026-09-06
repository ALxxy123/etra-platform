import { describe, expect, it } from 'vitest';
import { SETTINGS_CATALOG } from './settings.catalog';

/**
 * ضوابط الرفع عبر المنصة إعداداتٌ لا ثوابت في الكود: الرقم يتغيّر بفاتورة
 * Bunny لا بنشر جديد.
 */
describe('ضوابط رفع الفيديو في كتالوج الإعدادات', () => {
  it('حدّ الحجم وسقف المرشد موجودان بقيم افتراضية معقولة', () => {
    expect(SETTINGS_CATALOG['video.maxUploadMb'].default).toBe(2048);
    expect(SETTINGS_CATALOG['video.mentorQuota'].default).toBe(10);
  });

  it('لا يقرؤهما المتصفّح — ضوابط تشغيلية لا أرقام عرض', () => {
    expect(SETTINGS_CATALOG['video.maxUploadMb'].publicRead).toBe(false);
    expect(SETTINGS_CATALOG['video.mentorQuota'].publicRead).toBe(false);
  });
});
