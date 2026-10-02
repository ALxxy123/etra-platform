import { describe, expect, it } from 'vitest';
import {
  isSafeReturnPath,
  PaymentProductRegistry,
  paymentProductKind,
  paymentReturnPath,
  type PaymentProductHandler,
} from './payment-products';

const handler = (kind: string): PaymentProductHandler => ({
  kind,
  grant: async () => undefined,
  revoke: async () => undefined,
});

describe('PaymentProductRegistry', () => {
  it('دفعة دورة أو اشتراك (بلا منتج) ⇒ لا معالج', () => {
    const registry = new PaymentProductRegistry();
    expect(registry.forPayment({ metadata: { gateway: 'MOCK' } })).toBeNull();
    expect(registry.forPayment({ metadata: null })).toBeNull();
  });

  it('منتج مسجّل ⇒ معالجه', () => {
    const registry = new PaymentProductRegistry();
    const guidance = handler('guidance_package');
    registry.register(guidance);
    expect(registry.forPayment({ metadata: { product: 'guidance_package' } })).toBe(guidance);
  });

  it('منتج بلا معالج يرمي — لا تسوية صامتة بلا منح', () => {
    const registry = new PaymentProductRegistry();
    expect(() => registry.forPayment({ metadata: { product: 'unknown' } })).toThrow(/لا معالج/);
  });

  it('لا يُسجَّل معالجان للنوع نفسه', () => {
    const registry = new PaymentProductRegistry();
    registry.register(handler('guidance_package'));
    expect(() => registry.register(handler('guidance_package'))).toThrow();
  });
});

describe('مسار العودة بعد الدفع', () => {
  it.each(['/guidance/checkout/result', '/payment/callback'])('%s آمن', (path) => {
    expect(isSafeReturnPath(path)).toBe(true);
  });

  it.each(['//evil.test/x', 'https://evil.test', '/guidance//x', 'guidance', '/a?b=1', '/\\evil'])(
    '%s مرفوض',
    (path) => {
      expect(isSafeReturnPath(path)).toBe(false);
    },
  );

  it('يُقرأ من البيانات الوصفية ويُتجاهل غير الآمن', () => {
    expect(paymentReturnPath({ metadata: { returnPath: '/guidance/checkout/result' } })).toBe('/guidance/checkout/result');
    expect(paymentReturnPath({ metadata: { returnPath: '//evil.test' } })).toBeNull();
    expect(paymentProductKind({ metadata: ['x'] })).toBeNull();
  });
});
