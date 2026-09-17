import { describe, expect, it } from 'vitest';
import { SETTINGS_CATALOG, updateSettingsSchema } from './settings.catalog';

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

/**
 * بوّابات استقبال الطلبات — مفاتيح الأدمن لفتح وإغلاق ثلاثة قموع عامة.
 */
describe('بوّابات التسجيل في كتالوج الإعدادات', () => {
  const GATES = [
    'registration.mentorOpen',
    'registration.bootcampProposalOpen',
    'registration.clubPartnershipOpen',
  ] as const;

  const NOTES = [
    'registration.mentorClosedNote',
    'registration.bootcampProposalClosedNote',
    'registration.clubPartnershipClosedNote',
  ] as const;

  it('البوّابات الثلاث مفتوحة افتراضياً', () => {
    for (const key of GATES) {
      expect(SETTINGS_CATALOG[key].default).toBe(true);
    }
  });

  it('رسائل الإغلاق فارغة افتراضياً — الواجهة تسقط للنصّ القياسي', () => {
    for (const key of NOTES) {
      expect(SETTINGS_CATALOG[key].default).toBe('');
    }
  });

  /**
   * الشرط الأهم: الصفحة العامة هي من يقرّر عرض النموذج أو لوحة «مغلق»، وهي
   * تقرأ `/settings/public` بلا مصادقة. فنسيان `publicRead` يجعل المفتاح
   * يعمل في الخادم ولا يظهر أثره للزائر أبداً.
   */
  it('كلّها مقروءة من الواجهة العامة', () => {
    for (const key of [...GATES, ...NOTES]) {
      expect(SETTINGS_CATALOG[key].publicRead).toBe(true);
      expect(SETTINGS_CATALOG[key].group).toBe('registration');
    }
  });

  it('مخطط التحديث يقبل البوّابة كقيمة منطقية ويرفضها نصّاً', () => {
    expect(
      updateSettingsSchema.safeParse({ 'registration.mentorOpen': false })
        .success,
    ).toBe(true);
    expect(
      updateSettingsSchema.safeParse({ 'registration.mentorOpen': 'false' })
        .success,
    ).toBe(false);
  });
});
