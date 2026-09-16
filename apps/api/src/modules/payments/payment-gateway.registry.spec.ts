import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { PaymentGatewayRegistry } from './payment-gateway.registry';

const card = { name: 'STREAMPAY' };

function registry(tabbyConfigured: boolean) {
  const tabby = {
    name: 'TABBY',
    isConfigured: tabbyConfigured,
    publicConfig: tabbyConfigured ? { publicKey: 'pk_test_x', merchantCode: 'ETRA' } : null,
  };
  return { registry: new PaymentGatewayRegistry(card as never, tabby as never), tabby };
}

describe('PaymentGatewayRegistry', () => {
  it('البطاقة هي البوابة الأساسية', () => {
    const { registry: r } = registry(true);
    expect(r.primary).toBe(card);
    expect(r.forMethod('card')).toBe(card);
  });

  it('تابي بحسب تهيئته', () => {
    const on = registry(true);
    expect(on.registry.tabbyEnabled()).toBe(true);
    expect(on.registry.forMethod('tabby')).toBe(on.tabby);

    const off = registry(false);
    expect(off.registry.tabbyEnabled()).toBe(false);
    expect(() => off.registry.forMethod('tabby')).toThrow(BadRequestException);
  });

  it('الإعداد العام لتابي يمرّ كما هو، ولا شيء وهو مطفأ', () => {
    expect(registry(true).registry.tabbyPublicConfig()).toEqual({
      publicKey: 'pk_test_x',
      merchantCode: 'ETRA',
    });
    expect(registry(false).registry.tabbyPublicConfig()).toBeNull();
  });

  it('يحلّ بوابة الدفعة باسمها', () => {
    const on = registry(true);
    expect(on.registry.forProvider('STREAMPAY')).toBe(card);
    expect(on.registry.forProvider('TABBY')).toBe(on.tabby);
    expect(on.registry.forProvider('OFFLINE')).toBeNull();
    expect(on.registry.forProvider('MOYASAR')).toBeNull();
    // دفعة تابي بعد إطفاء مفاتيحه: لا بوابة تُنادى بدلاً عنها.
    expect(registry(false).registry.forProvider('TABBY')).toBeNull();
  });
});
