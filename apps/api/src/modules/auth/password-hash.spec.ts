import * as argon2 from 'argon2';
import { describe, expect, it } from 'vitest';

/**
 * تجزئات **حقيقية** وُلِّدت بإصدارات argon2 التي مرّت على الإنتاج، ومعها
 * كلمات مرورها.
 *
 * ⚠️ لماذا يوجد هذا الملف: كلمات المرور تُخزَّن مجزَّأة ولا سبيل لاستعادتها.
 * لو غيّر إصدار جديد من `argon2` طريقة قراءة التجزئات القديمة، لفشل تحقّق كل
 * مستخدم مسجَّل بكلمة مرور — **بلا أي خطأ في البناء أو الاختبارات الأخرى**،
 * ولاكتُشف الأمر من شكوى عميل لا يستطيع الدخول.
 *
 * فلا تحذف أي سطر من `LEGACY_HASHES` ولا تُعِد توليده: قيمته كلها في أنه
 * أثرٌ مجمَّد من إصدار سابق. أضِف صفاً جديداً عند كل ترقية بدل استبدال القديم.
 */
const LEGACY_HASHES: Array<{ version: string; password: string; hash: string }> = [
  {
    version: '0.41.1',
    password: 'Etra!RealPassword2026',
    hash: '$argon2id$v=19$m=65536,t=3,p=4$NTRS2vU9VyA5HSuG+UsoPw$663AHp5u2V+eVhiokO8MukEV5Lmtombjl8LJs+JspK4',
  },
];

describe('توافق تجزئة كلمات المرور عبر إصدارات argon2', () => {
  for (const legacy of LEGACY_HASHES) {
    it(`يتحقق من تجزئة وُلِّدت بالإصدار ${legacy.version}`, async () => {
      await expect(argon2.verify(legacy.hash, legacy.password)).resolves.toBe(true);
    });

    it(`يرفض كلمة خاطئة على تجزئة الإصدار ${legacy.version}`, async () => {
      await expect(argon2.verify(legacy.hash, 'كلمة-مرور-خاطئة')).resolves.toBe(false);
    });
  }

  it('لا يُضعف الإصدار الحالي معاملات التجزئة', async () => {
    const fresh = await argon2.hash('any-password');
    const params = Object.fromEntries(
      fresh
        .split('$')[3]!
        .split(',')
        .map((pair) => pair.split('=') as [string, string]),
    );

    // الحدّ الأدنى الذي اعتمدناه: ٦٤ ميغابايت ذاكرة و٣ جولات. ترتيب كتابة
    // هذه الحقول في النصّ تغيّر بين 0.41 و0.45 — فتُقارَن قيمها لا نصّها.
    expect(Number(params.m)).toBeGreaterThanOrEqual(65536);
    expect(Number(params.t)).toBeGreaterThanOrEqual(3);
    expect(Number(params.p)).toBeGreaterThanOrEqual(1);
    expect(fresh.startsWith('$argon2id$')).toBe(true);
  });
});
