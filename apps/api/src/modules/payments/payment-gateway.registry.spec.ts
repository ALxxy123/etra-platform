import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { PaymentGatewayRegistry } from './payment-gateway.registry';

const card = { name: 'STREAMPAY' };
const QA = 'qa@example.test';

function registry(tabbyConfigured: boolean) {
  const tabby = {
    name: 'TABBY',
    isConfigured: tabbyConfigured,
    publicConfig: tabbyConfigured ? { publicKey: 'pk_test_x', merchantCode: 'ETRA' } : null,
    // تجريبي محصور في حساب الفحص.
    availableTo: (email?: string | null) => tabbyConfigured && email === QA,
  };
  return { registry: new PaymentGatewayRegistry(card as never, tabby as never), tabby };
}

describe('PaymentGatewayRegistry', () => {
  it('البطاقة هي البوابة الأساسية', () => {
    const { registry: r } = registry(true);
    expect(r.primary).toBe(card);
    expect(r.forMethod('card')).toBe(card);
    expect(r.forMethod('card', 'anyone@example.test')).toBe(card);
  });

  it('تابي لمن يُتاح له وحده', () => {
    const on = registry(true);
    expect(on.registry.tabbyEnabled()).toBe(true);
    expect(on.registry.forMethod('tabby', QA)).toBe(on.tabby);
    expect(() => on.registry.forMethod('tabby', 'student@example.test')).toThrow(
      BadRequestException,
    );
    expect(() => on.registry.forMethod('tabby')).toThrow(BadRequestException);

    const off = registry(false);
    expect(off.registry.tabbyEnabled()).toBe(false);
    expect(() => off.registry.forMethod('tabby', QA)).toThrow(BadRequestException);
    // رمز ثابت تقرؤه الواجهة — لا يُفسَّر ٤٠٠ هنا خطأَ جوال.
    try {
      off.registry.forMethod('tabby', QA);
    } catch (error) {
      expect((error as BadRequestException).getResponse()).toMatchObject({ code: 'TABBY_UNAVAILABLE' });
    }
  });

  it('الإعداد العام لتابي لمن يُتاح له وحده', () => {
    expect(registry(true).registry.tabbyPublicConfig(QA)).toEqual({
      publicKey: 'pk_test_x',
      merchantCode: 'ETRA',
    });
    expect(registry(true).registry.tabbyPublicConfig('student@example.test')).toBeNull();
    expect(registry(true).registry.tabbyPublicConfig(undefined)).toBeNull();
    expect(registry(false).registry.tabbyPublicConfig(QA)).toBeNull();
  });

  /*
   * القائمة تحصر **البدء** لا المتابعة: دفعة تابي قائمة تُزامَن وتُستردّ
   * أياً كان صاحبها، وإلا علقت أموال حقيقية حين تتغيّر القائمة.
   */
  it('يحلّ بوابة الدفعة باسمها بلا قيد القائمة', () => {
    const on = registry(true);
    expect(on.registry.forProvider('STREAMPAY')).toBe(card);
    expect(on.registry.forProvider('TABBY')).toBe(on.tabby);
    expect(on.registry.forProvider('OFFLINE')).toBeNull();
    expect(on.registry.forProvider('MOYASAR')).toBeNull();
    // دفعة تابي بعد إطفائه: لا بوابة تُنادى بدلاً عنها.
    expect(registry(false).registry.forProvider('TABBY')).toBeNull();
  });
});
