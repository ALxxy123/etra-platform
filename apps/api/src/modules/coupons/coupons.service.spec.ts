import { describe, expect, it } from 'vitest';
import { CouponsService } from './coupons.service';

/**
 * معاينة مسودة الكوبون. لا قاعدة بيانات هنا: الحساب دوالّ خالصة، فالخدمة
 * تُنشأ ببدائل عمياء لا تُستدعى.
 */
function service(): CouponsService {
  const prisma = {};
  const pricing = {};
  return new CouponsService(prisma as never, pricing as never);
}

const PERCENT_25 = {
  type: 'PERCENTAGE' as const,
  value: 25,
  maxDiscount: null,
  minAmount: null,
  scope: 'ALL' as const,
  courseIds: [] as string[],
  startsAt: null,
  expiresAt: null,
  isActive: true,
  amounts: [100, 330],
};

describe('معاينة مسودة الكوبون للأدمن', () => {
  it('يحسب الخصم على كل مبلغ عيّنة بنفس دوال الكوبون الحقيقي', () => {
    const { results } = service().previewDraft(PERCENT_25);

    expect(results).toEqual([
      { amount: 100, discount: 25, final: 75, rejection: null },
      { amount: 330, discount: 82.5, final: 247.5, rejection: null },
    ]);
  });

  it('سقف الخصم maxDiscount يُطبَّق كما على الكوبون المحفوظ', () => {
    const { results } = service().previewDraft({
      ...PERCENT_25,
      maxDiscount: 50,
      amounts: [330, 500],
    });

    expect(results).toEqual([
      { amount: 330, discount: 50, final: 280, rejection: null },
      { amount: 500, discount: 50, final: 450, rejection: null },
    ]);
  });

  it('الثابت الأكبر من المبلغ يُقيَّد بالمبلغ — لا سالب', () => {
    const { results } = service().previewDraft({
      ...PERCENT_25,
      type: 'FIXED' as const,
      value: 400,
      amounts: [330],
    });

    expect(results[0]).toMatchObject({ discount: 330, final: 0 });
  });

  it('أقل مبلغ شراء يُرفض برسالة الكود نفسها التي سيرى العميل', () => {
    const { results } = service().previewDraft({
      ...PERCENT_25,
      minAmount: 500,
      amounts: [330, 600],
    });

    expect(results[0]?.rejection).toBe('BELOW_MIN_AMOUNT');
    expect(results[1]?.rejection).toBeNull();
  });

  it('الكوبون منتهي الصلاحية يُرفض في المعاينة قبل أن يُحفظ خاطئاً', () => {
    const { results } = service().previewDraft({
      ...PERCENT_25,
      expiresAt: new Date('2020-01-01T00:00:00Z'),
      amounts: [330],
    });

    expect(results[0]?.rejection).toBe('EXPIRED');
  });

  it('نطاق «دورات بعينها» يُعايَر على أول دورة مختارة فلا رفض زائف', () => {
    const { results } = service().previewDraft({
      ...PERCENT_25,
      scope: 'SPECIFIC_COURSES' as const,
      courseIds: ['11111111-1111-1111-1111-111111111111'],
      amounts: [330],
    });

    expect(results[0]?.rejection).toBeNull();
  });
});
