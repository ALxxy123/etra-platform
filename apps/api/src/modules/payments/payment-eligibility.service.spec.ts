import { UnprocessableEntityException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { SETTINGS_CATALOG } from '../settings/settings.catalog';
import {
  DEFAULT_TABBY_MIN_AMOUNT_MINOR,
  PAYMENT_METHOD_INELIGIBLE,
  PaymentEligibilityService,
} from './payment-eligibility.service';

function withMinimum(minAmountMinor: number) {
  const settings = { get: vi.fn().mockResolvedValue(minAmountMinor), getFresh: vi.fn().mockResolvedValue(minAmountMinor) };
  return { service: new PaymentEligibilityService(settings as never), settings };
}

describe('PaymentEligibilityService — قاعدة تابي بالمبلغ النهائي', () => {
  it('الحدّ الافتراضي ١٠١ ريال من كتالوج الإعدادات لا من رقم في الكود', () => {
    expect(SETTINGS_CATALOG['payments.tabby.minAmountMinor'].default).toBe(10_100);
    expect(DEFAULT_TABBY_MIN_AMOUNT_MINOR).toBe(10_100);
    // ليس مقروءاً للعامّة عبر `/settings/public`: يصل الواجهة مع `/payments/methods` وحده.
    expect(SETTINGS_CATALOG['payments.tabby.minAmountMinor'].publicRead).toBe(false);
  });

  it.each([
    [0, false],
    [39.99, false],
    [50, false],
    [99.99, false],
    [100, false],
    [100.99, false],
    [101, true],
    [150, true],
    [1000, true],
  ])('المبلغ النهائي %s ريال ⇒ تابي مؤهَّل: %s', async (amount, eligible) => {
    const { service } = withMinimum(10_100);
    const rules = await service.rules();
    expect(service.evaluate(rules.tabby, 'tabby', amount).eligible).toBe(eligible);
  });

  it('البطاقة لا تتأثّر بالقاعدة — كل مبلغ صالح مقبول', async () => {
    const { service } = withMinimum(10_100);
    const rules = await service.rules();
    for (const amount of [0, 0.5, 50, 100.99, 150]) {
      expect(service.evaluate(rules.card, 'card', amount)).toEqual({ method: 'card', eligible: true });
    }
  });

  it('تغيير الإعداد يغيّر القرار فوراً بلا تعديل كود', async () => {
    const { service, settings } = withMinimum(10_100);
    expect(service.evaluate(await service.ruleFor('tabby'), 'tabby', 60).eligible).toBe(false);
    settings.get.mockResolvedValue(5_000);
    expect(service.evaluate(await service.ruleFor('tabby'), 'tabby', 60).eligible).toBe(true);
    expect(settings.get).toHaveBeenCalledWith('payments.tabby.minAmountMinor');
  });

  it('نقاط الفرض تقرأ الحدّ من القاعدة الآن (fresh)، والعرض يكتفي بالمخزَّن مؤقتاً', async () => {
    // الكاش ما زال يحمل ١٠١ بعد أن رفع أدمن على نسخة أخرى الحدّ إلى ٢٠٠.
    const settings = { get: vi.fn().mockResolvedValue(10_100), getFresh: vi.fn().mockResolvedValue(20_000) };
    const service = new PaymentEligibilityService(settings as never);
    await expect(service.evaluateForProvider('TABBY', 150)).resolves.toMatchObject({ eligible: false, minAmountMinor: 20_000 });
    expect(settings.getFresh).toHaveBeenCalledWith('payments.tabby.minAmountMinor');
    await expect(service.ruleFor('tabby', { fresh: true })).resolves.toEqual({ minAmountMinor: 20_000, maxAmountMinor: null });
    await expect(service.ruleFor('tabby')).resolves.toEqual({ minAmountMinor: 10_100, maxAmountMinor: null });
  });

  it('بلا إعدادات مُحقَنة ⇒ الحدّ الافتراضي، لا غياب القاعدة (fail closed)', async () => {
    const service = new PaymentEligibilityService();
    const rules = await service.rules();
    expect(rules.tabby.minAmountMinor).toBe(10_100);
    expect(service.evaluate(rules.tabby, 'tabby', 100.99).eligible).toBe(false);
  });

  it('الرفض يحمل رسالة عربية بالحدّ الفعلي ورمزاً ثابتاً', async () => {
    const { service } = withMinimum(10_150);
    const rules = await service.rules();
    expect(service.evaluate(rules.tabby, 'tabby', 90)).toEqual({
      method: 'tabby',
      eligible: false,
      reason: 'BELOW_MINIMUM',
      message: 'التقسيط مع تابي متاح للطلبات بقيمة 101.50 ريال أو أكثر. اختر وسيلة دفع أخرى.',
      minAmountMinor: 10_150,
    });

    const error = (() => {
      try {
        service.assertEligible(rules.tabby, 'tabby', 90);
      } catch (caught) {
        return caught;
      }
    })();
    expect(error).toBeInstanceOf(UnprocessableEntityException);
    expect((error as UnprocessableEntityException).getResponse()).toMatchObject({
      code: PAYMENT_METHOD_INELIGIBLE,
      method: 'tabby',
      reason: 'BELOW_MINIMUM',
      minAmountMinor: 10_150,
    });
    expect(() => service.assertEligible(rules.tabby, 'tabby', 150)).not.toThrow();
  });

  it('البطاقة لا تقرأ الإعدادات أصلاً — عطلها لا يوقف الدفع بالبطاقة', async () => {
    const settings = {
      get: vi.fn().mockRejectedValue(new Error('settings down')),
      getFresh: vi.fn().mockRejectedValue(new Error('settings down')),
    };
    const service = new PaymentEligibilityService(settings as never);
    await expect(service.ruleFor('card')).resolves.toEqual({ minAmountMinor: null, maxAmountMinor: null });
    await expect(service.evaluateForProvider('STREAMPAY', 50)).resolves.toMatchObject({ eligible: true });
    expect(settings.get).not.toHaveBeenCalled();
    expect(settings.getFresh).not.toHaveBeenCalled();
    // وتابي يفشل مغلقاً: لا قاعدة ⇒ لا جلسة.
    await expect(service.evaluateForProvider('TABBY', 500)).rejects.toThrow('settings down');
  });

  it('مبلغ غير صالح (سالب، NaN) يُرفض لتابي', async () => {
    const { service } = withMinimum(10_100);
    const rules = await service.rules();
    expect(service.evaluate(rules.tabby, 'tabby', -150).eligible).toBe(false);
    expect(service.evaluate(rules.tabby, 'tabby', Number.NaN).eligible).toBe(false);
  });

  it('الوسيلة من المزوّد المخزَّن: TABBY ⇒ تابي، وما سواه بطاقة', async () => {
    const { service } = withMinimum(10_100);
    expect(service.methodForProvider('TABBY')).toBe('tabby');
    for (const provider of ['STREAMPAY', 'MOYASAR', 'MOCK', 'OFFLINE', 'WALLET']) {
      expect(service.methodForProvider(provider)).toBe('card');
    }
    await expect(service.evaluateForProvider('TABBY', 90)).resolves.toMatchObject({ eligible: false });
    await expect(service.evaluateForProvider('STREAMPAY', 90)).resolves.toMatchObject({ eligible: true });
  });
});
