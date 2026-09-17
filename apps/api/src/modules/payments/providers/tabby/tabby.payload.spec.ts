import { describe, expect, it } from 'vitest';
import type { PaymentBuyer } from '../payment-provider.interface';
import {
  normalizeSaudiMobile,
  tabbyRejectionMessage,
  TABBY_REJECTION_MESSAGES,
} from './tabby.messages';
import {
  buildPrescorePayload,
  buildSessionPayload,
  DIGITAL_DELIVERY_ADDRESS,
  mapTabbyPayment,
  money,
  type TabbyPayment,
} from './tabby.payload';

const buyer = (overrides: Partial<PaymentBuyer> = {}): PaymentBuyer => ({
  userId: 'user-1',
  name: 'سارة أحمد',
  email: 'sara@example.com',
  phone: '+966501234567',
  registeredSince: new Date('2026-03-01T10:00:00Z'),
  emailVerified: true,
  socialConnected: false,
  history: [],
  ...overrides,
});

function session(overrides: Partial<Parameters<typeof buildSessionPayload>[0]> = {}) {
  return buildSessionPayload({
    paymentId: '6f1c2a9e-1b2c-4d5e-8f90-123456789abc',
    merchantCode: 'ETRA',
    callbackUrl:
      'https://etra.sa/payment/callback?paymentId=6f1c2a9e-1b2c-4d5e-8f90-123456789abc&gateway=tabby',
    currency: 'SAR',
    buyer: buyer(),
    lineItem: { title: 'معسكر تطوير الويب', listPrice: 1200, discount: 240 },
    ...overrides,
  });
}

/** أي قيمة نصّية فارغة في الحمولة — تابي تطلب الحذف لا الفراغ. */
function emptyStrings(value: unknown, path = ''): string[] {
  if (value === '') return [path];
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => emptyStrings(v, `${path}.${k}`));
  }
  return [];
}

describe('money', () => {
  it('منزلتان عشريتان دائماً، بلا خطأ الفاصلة العائمة', () => {
    expect(money(340)).toBe('340.00');
    expect(money(0.1 + 0.2)).toBe('0.30');
    expect(money(99.99)).toBe('99.99');
    expect(money(12.5)).toBe('12.50');
  });
});

describe('normalizeSaudiMobile', () => {
  it.each(['0501234567', '501234567', '966501234567', '+966501234567', '+966 50 123 4567', '050-123-4567'])(
    'يوحّد %s',
    (input) => expect(normalizeSaudiMobile(input)).toBe('+966501234567'),
  );

  it.each(['0123', '', null, undefined, '+971501234567', '0401234567', '05012345678'])(
    'يرفض %s',
    (input) => expect(normalizeSaudiMobile(input)).toBeNull(),
  );
});

describe('رسائل الرفض', () => {
  it('سبب مجهول يُعامل رفضاً عاماً بنص تابي المعتمد', () => {
    expect(tabbyRejectionMessage('something_new')).toBe(TABBY_REJECTION_MESSAGES.not_available);
    expect(tabbyRejectionMessage(null)).toBe(TABBY_REJECTION_MESSAGES.not_available);
    expect(tabbyRejectionMessage('order_amount_too_low')).toContain('أقل من الحد الأدنى');
  });
});

describe('buildSessionPayload', () => {
  it('المبلغ = سعر القائمة − الخصم، والخصم على مستوى الطلب', () => {
    const body = session();
    expect(body.payment.amount).toBe('960.00');
    expect(body.payment.order.items[0]!.unit_price).toBe('1200.00');
    expect(body.payment.order.discount_amount).toBe('240.00');
    expect(body.payment.currency).toBe('SAR');
    expect(body.lang).toBe('ar');
    expect(body.merchant_code).toBe('ETRA');
  });

  it('ثابتة تابي تصمد أمام أي خصم (حتى الفلس)', () => {
    for (let i = 0; i < 200; i += 1) {
      const listPrice = Math.round(Math.random() * 500_000) / 100;
      const discount = Math.round(Math.random() * listPrice * 100) / 100;
      const body = session({ lineItem: { title: 'x', listPrice, discount } });
      const lines = body.payment.order.items.reduce(
        (sum, item) => sum + Math.round(Number(item.unit_price) * 100) * item.quantity,
        0,
      );
      expect(Math.round(Number(body.payment.amount) * 100)).toBe(
        lines - Math.round(Number(body.payment.order.discount_amount) * 100),
      );
    }
  });

  it('يربط الجلسة بدفعة إترا من ثلاث جهات', () => {
    const body = session();
    const id = '6f1c2a9e-1b2c-4d5e-8f90-123456789abc';
    expect(body.payment.order.reference_id).toBe(id);
    expect(body.payment.meta.order_id).toBe(id);
    expect(body.payment.meta.customer).toBe('user-1');
  });

  it('روابط العودة الثلاثة تحمل الدفعة ونوع العودة', () => {
    const { merchant_urls: urls } = session();
    for (const outcome of ['success', 'cancel', 'failure'] as const) {
      expect(urls[outcome]).toContain('paymentId=6f1c2a9e-1b2c-4d5e-8f90-123456789abc');
      expect(urls[outcome]).toContain('gateway=tabby');
      expect(urls[outcome]).toContain(`outcome=${outcome}`);
    }
  });

  it('عنوان التوصيل ثابت رقمي صريح لا عنوان مختلق للطالب', () => {
    expect(session().payment.shipping_address).toEqual(DIGITAL_DELIVERY_ADDRESS);
    expect(DIGITAL_DELIVERY_ADDRESS.address).toContain('etra.sa');
  });

  it('المشتري وتاريخه من بيانات حقيقية', () => {
    const body = session({
      buyer: buyer({
        socialConnected: true,
        history: [
          { purchasedAt: new Date('2026-06-02T08:00:00Z'), amount: 300, status: 'PAID', provider: 'STREAMPAY', title: 'أ' },
          { purchasedAt: new Date('2026-05-02T08:00:00Z'), amount: 150, status: 'REFUNDED', provider: 'STREAMPAY', title: 'ب' },
          { purchasedAt: new Date('2026-04-02T08:00:00Z'), amount: 90, status: 'PAID', provider: 'OFFLINE', title: 'ج' },
          { purchasedAt: new Date('2026-04-01T08:00:00Z'), amount: 90, status: 'FAILED', provider: 'TABBY', title: 'د' },
          { purchasedAt: new Date('2026-03-20T08:00:00Z'), amount: 90, status: 'PENDING', provider: 'STREAMPAY', title: 'هـ' },
        ],
      }),
    });
    expect(body.payment.buyer).toEqual({
      name: 'سارة أحمد',
      email: 'sara@example.com',
      phone: '+966501234567',
    });
    expect(body.payment.buyer_history).toEqual({
      registered_since: '2026-03-01T10:00:00.000Z',
      loyalty_level: 2,
      is_email_verified: true,
      is_social_networks_connected: true,
    });
    const history = body.payment.order_history;
    expect(history.map((h) => h.status)).toEqual(['complete', 'refunded', 'complete', 'canceled', 'new']);
    expect(history.map((h) => h.payment_method)).toEqual(['card', 'card', undefined, undefined, 'card']);
    expect(history[0]).toMatchObject({
      purchased_at: '2026-06-02T08:00:00.000Z',
      amount: '300.00',
      items: [{ title: 'أ', quantity: 1, unit_price: '300.00', category: 'Education' }],
    });
    expect(body.payment.attachment?.body.payment_history_simple).toEqual({
      unique_account_identifier: 'user-1',
      paid_before_flag: true,
      date_of_last_paid_purchase: '2026-06-02',
      date_of_first_paid_purchase: '2026-04-02',
    });
  });

  it('مشترٍ جديد: لا تاريخ، ولا تواريخ مصطنعة', () => {
    const body = session();
    expect(body.payment.order_history).toEqual([]);
    expect(body.payment.buyer_history.loyalty_level).toBe(0);
    expect(body.payment.attachment?.body.payment_history_simple).toEqual({
      unique_account_identifier: 'user-1',
      paid_before_flag: false,
    });
  });

  it('عشر دفعات سابقة على الأكثر', () => {
    const history = Array.from({ length: 14 }, (_, i) => ({
      purchasedAt: new Date(Date.UTC(2026, 0, 20 - i)),
      amount: 10,
      status: 'PAID' as const,
      provider: 'STREAMPAY',
      title: `دورة ${i}`,
    }));
    const body = session({ buyer: buyer({ history }) });
    expect(body.payment.order_history).toHaveLength(10);
    // الولاء يُحسب على التاريخ كلّه لا على المعروض منه.
    expect(body.payment.buyer_history.loyalty_level).toBe(14);
  });

  it('روابط المنتج والصورة تُحذف حين لا تُعرف، ولا نصّ فارغ في أي حقل', () => {
    const bare = session();
    expect('product_url' in bare.payment.order.items[0]!).toBe(false);
    expect('image_url' in bare.payment.order.items[0]!).toBe(false);
    expect(emptyStrings(bare)).toEqual([]);

    const rich = session({
      lineItem: {
        title: 'x',
        listPrice: 10,
        discount: 0,
        productUrl: 'https://etra.sa/bootcamps/web',
        imageUrl: 'https://files.etra.sa/c.png',
      },
    });
    expect(rich.payment.order.items[0]).toMatchObject({
      product_url: 'https://etra.sa/bootcamps/web',
      image_url: 'https://files.etra.sa/c.png',
      reference_id: '6f1c2a9e-1b2c-4d5e-8f90-123456789abc',
      is_refundable: true,
    });
  });
});

describe('buildPrescorePayload', () => {
  it('حمولة مختصرة بلا روابط عودة — الفحص لا يفتح جلسة دفع', () => {
    const body = buildPrescorePayload({
      merchantCode: 'ETRA',
      currency: 'SAR',
      amount: 960,
      buyer: buyer(),
    });
    expect(body).toMatchObject({
      lang: 'ar',
      merchant_code: 'ETRA',
      payment: {
        amount: '960.00',
        currency: 'SAR',
        buyer: { name: 'سارة أحمد', email: 'sara@example.com', phone: '+966501234567' },
        buyer_history: { loyalty_level: 0 },
      },
    });
    expect('merchant_urls' in body).toBe(false);
  });
});

describe('mapTabbyPayment', () => {
  const base = (overrides: Partial<TabbyPayment>): TabbyPayment => ({
    id: 'tabby-pay-1',
    status: 'CREATED',
    amount: '960',
    order: { reference_id: 'etra-pay-1' },
    captures: [],
    refunds: [],
    meta: null,
    ...overrides,
  });

  it.each([
    ['AUTHORIZED', [], [], 'authorized'],
    ['authorized', [], [], 'authorized'],
    // تحصيل قيد التنفيذ: حدث `closed` لاحق يسوّيه — لا تحصيل ثانٍ.
    ['AUTHORIZED', [{ amount: '960' }], [], 'pending'],
    ['CLOSED', [{ amount: '960' }], [], 'paid'],
    ['closed', [{ amount: '960' }], [], 'paid'],
    ['CLOSED', [{ amount: '960' }], [{ amount: '960' }], 'refunded'],
    ['CLOSED', [{ amount: '500' }, { amount: '460' }], [{ amount: '460' }, { amount: '500' }], 'refunded'],
    ['CLOSED', [{ amount: '960' }], [{ amount: '100' }], 'paid'],
    // إغلاق بلا تحصيل = إلغاء كامل: المال أُعيد للعميل.
    ['CLOSED', [], [], 'failed'],
    ['REJECTED', [], [], 'failed'],
    ['EXPIRED', [], [], 'failed'],
    ['CREATED', [], [], 'pending'],
    ['SOMETHING_NEW', [], [], 'pending'],
  ] as const)('%s captures=%j refunds=%j ⇒ %s', (status, captures, refunds, expected) => {
    const verified = mapTabbyPayment(
      base({ status, captures: [...captures], refunds: [...refunds] }),
    );
    expect(verified.status).toBe(expected);
  });

  it('المبلغ المدفوع = مجموع التحصيلات لا موضعها في المصفوفة', () => {
    const verified = mapTabbyPayment(
      base({ status: 'CLOSED', captures: [{ amount: '460' }, { amount: '500' }] }),
    );
    expect(verified.amount).toBe(960);
  });

  it('المحجوز يُقرأ بمبلغ الدفعة', () => {
    expect(mapTabbyPayment(base({ status: 'AUTHORIZED' })).amount).toBe(960);
  });

  it('يمرّر العملة كما هي لتُطابَق في الخدمة', () => {
    expect(mapTabbyPayment(base({ status: 'AUTHORIZED', currency: 'SAR' })).currency).toBe('SAR');
    expect(mapTabbyPayment(base({ status: 'AUTHORIZED', currency: 'aed' })).currency).toBe('AED');
    expect(mapTabbyPayment(base({ status: 'AUTHORIZED' })).currency).toBeUndefined();
  });

  it('يستخرج مراجع الربط', () => {
    const verified = mapTabbyPayment(base({ status: 'AUTHORIZED' }));
    expect(verified).toMatchObject({
      providerPaymentId: 'tabby-pay-1',
      providerLinkId: 'tabby-pay-1',
      metadata: { paymentId: 'etra-pay-1' },
      eventType: 'TABBY_AUTHORIZED',
    });
  });

  it('يرجع إلى meta.order_id إن غاب مرجع الطلب', () => {
    const verified = mapTabbyPayment(
      base({ order: { reference_id: '' }, meta: { order_id: 'etra-pay-2', customer: null } }),
    );
    expect(verified.metadata).toEqual({ paymentId: 'etra-pay-2' });
  });

  it('بلا أي مرجع: لا paymentId مختلق', () => {
    const verified = mapTabbyPayment(base({ order: undefined, meta: null }));
    expect(verified.metadata).toEqual({});
  });
});
