import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * حارس «مصدر واحد لحساب المبلغ».
 *
 * هذا الاختبار لا يفحص سلوكاً — يفحص **بنية**. وسببه أن العيب الذي يمنعه لا
 * يظهر في أي اختبار سلوكي: كل موضع يحسب المبلغ يعمل صحيحاً وحده، والعطب أن
 * موضعاً رابعاً يُضاف بعد شهور فيحسب بترتيب مختلف، فيرى العميل سعراً ويُخصم
 * منه آخر. المراجعة البشرية لا تلتقط ذلك لأن الإضافة تبدو سليمة معزولة.
 *
 * المواضع التي يجب أن تمرّ كلها عبر `checkout-pricing.ts`:
 *   ١. `createCoursePayment`      (payments.service.ts)
 *   ٢. `createSubscriptionPayment` (payments.service.ts)
 *   ٣. `CouponsService.preview`    (coupons.service.ts)
 */

const paymentsService = readFileSync(join(__dirname, 'payments.service.ts'), 'utf8');
const couponsService = readFileSync(
  join(__dirname, '..', 'coupons', 'coupons.service.ts'),
  'utf8',
);

describe('حساب المبلغ المستحق — مصدر واحد', () => {
  it('إنشاء الدفعة يحسب عبر checkout-pricing لا بطرح محلّي', () => {
    expect(paymentsService).toContain('studentCut(');
    expect(paymentsService).toContain('finalize(');
  });

  it('معاينة الكوبون تحسب بنفس الدالتين فتطابق ما يُحاسَب به', () => {
    expect(couponsService).toContain('studentCut(');
    expect(couponsService).toContain('finalize(');
  });

  it('لا موضع يستدعي applyDiscount خارج وحدة الحساب', () => {
    // `applyDiscount` تُرجع مبلغاً نهائياً محسوباً على أساس واحد، فاستعمالها
    // في موضع شراء يتجاوز ترتيب الخصمين كلّه.
    expect(paymentsService).not.toContain('applyDiscount(');
    expect(couponsService).not.toContain('applyDiscount(');
  });

  it('لا طرح يدوي للخصم من المبلغ في مواضع الشراء', () => {
    // نمط `x - discount` أو `amount - خصم` هو بالضبط ما نُقل إلى `finalize`.
    const manualSubtraction = /\b(amount|listPrice|price)\s*-\s*\w*[Dd]iscount/;
    expect(manualSubtraction.test(paymentsService)).toBe(false);
    expect(manualSubtraction.test(couponsService)).toBe(false);
  });

  it('حصّة المرشد تُحسب على النقد المدفوع بعد كل خصم — عبر دالة واحدة', () => {
    // قرار منتَج صريح: الخصم ينقص حصّة المرشد، ورصيد المحفظة لا يدخل فيها
    // (1.85.0). القسمة على ما سُحب فعلاً من العميل: البطاقة، التحويل، شراء المقاعد.
    // تثبيته هنا يمنع «تحسيناً» صامتاً يعيدها إلى سعر القائمة أو قيمة البيع.
    const sources = {
      'payments.service.ts': paymentsService,
      'manual-payments.service.ts': readFileSync(join(__dirname, 'manual-payments.service.ts'), 'utf8'),
      'bootcamp-seat-orders.service.ts': readFileSync(join(__dirname, 'bootcamp-seat-orders.service.ts'), 'utf8'),
    };
    for (const [file, source] of Object.entries(sources)) {
      // كل إنشاء دفعة له حصّة يمرّ عبر mentorShareOnCash…
      expect(source, file).toContain('mentorShareOnCash(');
      // …ولا حساب محلّي للنسبة يتجاوزها.
      expect(/\*\s*mentorSharePct|\.mul\(\s*mentorSharePct/.test(source), file).toBe(false);
    }
    // مسار المحفظة يقسم الجزء النقدي (`externalMinor`) لا الإجمالي.
    expect(paymentsService).toContain('mentorShareOnCash(split.externalMinor');
    expect(paymentsService).not.toMatch(/breakdown\.total\s*\*\s*mentorSharePct/);
  });

  it('خصم الطالب لا يُحشر في عمود خصم الكوبون', () => {
    // `discountAmount` يُقرأ في دفتر استهلاك الكوبونات؛ خلطهما يفسد الدفتر.
    expect(paymentsService).toContain('studentDiscountAmount');
    expect(paymentsService).toContain('recordRedemption');
  });
});
