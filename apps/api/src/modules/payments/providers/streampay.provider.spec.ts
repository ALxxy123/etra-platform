import { createHmac } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import {
  StreamPayProvider,
  verifyStreamPaySignature,
} from './streampay.provider';

const SECRET = 'whsec_test_streampay_secret';

/** يبني ترويسة توقيع صالحة كما ترسلها StreamPay: t={ts},v1={hmac} */
function signHeader(rawBody: string, secret = SECRET, ts?: number): string {
  const t = ts ?? Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  return `t=${t},v1=${v1}`;
}

function providerWith(
  config: Record<string, string | undefined>,
  prisma: unknown = {},
) {
  const configService = {
    get: (key: string) => config[key],
  };
  return new StreamPayProvider(configService as never, prisma as never);
}

/** بيئة كافية لاختبار مسار المنتجات: قاعدة مزيّفة + fetch مُسيطَر عليه. */
function catalogHarness(options: {
  /** ما تحفظه القاعدة لكل مفتاح إعداد (معرّف منتج مخبَّأ) */
  settings?: Record<string, string>;
  /** ما تحمله الدورة في `streampayProductId` (المسار القديم) */
  courseProductId?: string | null;
  /** كتالوج StreamPay كما يردّه GET /products/:id */
  catalog?: Record<string, { id: string; price: string; type?: string }>;
}) {
  const settings = { ...(options.settings ?? {}) };
  const catalog = { ...(options.catalog ?? {}) };

  const settingUpsert = vi.fn().mockImplementation(({ where, create }) => {
    settings[where.key] = (create?.value ?? '') as string;
    return Promise.resolve({});
  });
  const courseUpdate = vi.fn().mockResolvedValue({});
  const prisma = {
    course: {
      findUnique: vi.fn().mockResolvedValue({
        streampayProductId: options.courseProductId ?? null,
      }),
      update: courseUpdate,
    },
    setting: {
      findUnique: vi
        .fn()
        .mockImplementation(({ where }) =>
          Promise.resolve(
            settings[where.key] ? { value: settings[where.key] } : null,
          ),
        ),
      upsert: settingUpsert,
    },
  };

  const createdProducts: Array<Record<string, unknown>> = [];
  const fetchMock = vi
    .fn()
    .mockImplementation((url: string, init: { method: string; body?: string }) => {
      const path = String(url).split('/api/v2')[1] ?? String(url);
      if (init.method === 'GET' && path.startsWith('/products/')) {
        const found = catalog[path.slice('/products/'.length)];
        return {
          ok: Boolean(found),
          status: found ? 200 : 404,
          text: async () => 'not found',
          json: async () => found,
        };
      }
      if (init.method === 'POST' && path === '/products') {
        const body = JSON.parse(init.body ?? '{}') as Record<string, unknown>;
        createdProducts.push(body);
        const id = `prod_new_${createdProducts.length}`;
        catalog[id] = {
          id,
          price: String(body.price),
          type: body.type as string,
        };
        return { ok: true, status: 200, json: async () => catalog[id] };
      }
      // POST /payment_links
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: 'link_1', url: 'https://streampay.sa/s/x' }),
      };
    });

  return { prisma, fetchMock, createdProducts, settings, courseUpdate };
}

const COURSE_PARAMS = {
  currency: 'SAR',
  description: 'شراء معسكر: معسكر إترا',
  callbackUrl: 'https://etra.sa/payment/callback?paymentId=p1',
  metadata: { paymentId: 'p1' },
  productRef: { kind: 'course' as const, id: 'course-1', name: 'معسكر إترا' },
};

describe('verifyStreamPaySignature', () => {
  const body = JSON.stringify({ event_type: 'PAYMENT_SUCCEEDED' });

  it('accepts a correctly signed, fresh payload', () => {
    expect(verifyStreamPaySignature(body, signHeader(body), SECRET)).toBe(true);
  });

  it('rejects a tampered body (signature no longer matches)', () => {
    const header = signHeader(body);
    const tampered = JSON.stringify({ event_type: 'PAYMENT_SUCCEEDED', hacked: 1 });
    expect(verifyStreamPaySignature(tampered, header, SECRET)).toBe(false);
  });

  it('rejects a forged signature made with the wrong secret', () => {
    const header = signHeader(body, 'attacker-guess');
    expect(verifyStreamPaySignature(body, header, SECRET)).toBe(false);
  });

  it('rejects a stale timestamp (replay outside tolerance)', () => {
    const old = Math.floor(Date.now() / 1000) - 10 * 60; // 10 دقائق
    expect(verifyStreamPaySignature(body, signHeader(body, SECRET, old), SECRET)).toBe(
      false,
    );
  });

  it('rejects a missing or malformed header', () => {
    expect(verifyStreamPaySignature(body, undefined, SECRET)).toBe(false);
    expect(verifyStreamPaySignature(body, 'garbage', SECRET)).toBe(false);
    expect(verifyStreamPaySignature(body, 't=123', SECRET)).toBe(false);
  });
});

describe('StreamPayProvider — كتالوج المنتجات', () => {
  const config = {
    STREAMPAY_API_KEY: 'key',
    STREAMPAY_API_SECRET: 'secret',
  };

  it('يعلن حدّ البوابة الأدنى (١ ﷼) فلا يبقى الرقم مدفوناً في الخدمة', () => {
    expect(providerWith(config).minAmount).toBe(1);
  });

  it('يعيد استعمال المنتج المخبَّأ لنفس السعر بلا إنشاء منتج جديد', async () => {
    const h = catalogHarness({
      settings: { 'streampay:product:course:course-1:300': 'prod_300' },
      catalog: { prod_300: { id: 'prod_300', price: '300', type: 'ONE_OFF' } },
    });
    vi.stubGlobal('fetch', h.fetchMock);

    const provider = providerWith(config, h.prisma);
    await provider.createPayment({ ...COURSE_PARAMS, amount: 300 });

    expect(h.createdProducts).toHaveLength(0);
    vi.unstubAllGlobals();
  });

  /**
   * جوهر عيب تضخّم الكتالوج: كان معرّف المنتج يُخزَّن على الدورة وحدها، فشراء
   * بكوبون يكتب المنتج المخفَّض فوق منتج السعر الكامل، والمشتري التالي بلا
   * كوبون يُنشئ ثالثاً — منتج لكل عملية بيع.
   */
  it('سعر مخفَّض يُخبَّأ بمفتاح مستقل ولا يمحو منتج الدورة الأصلي', async () => {
    const h = catalogHarness({
      courseProductId: 'prod_300',
      catalog: { prod_300: { id: 'prod_300', price: '300', type: 'ONE_OFF' } },
    });
    vi.stubGlobal('fetch', h.fetchMock);

    const provider = providerWith(config, h.prisma);
    await provider.createPayment({ ...COURSE_PARAMS, amount: 240 });

    expect(h.createdProducts).toHaveLength(1);
    expect(h.createdProducts[0]).toMatchObject({ price: 240 });
    expect(h.courseUpdate).not.toHaveBeenCalled();
    expect(h.settings['streampay:product:course:course-1:240']).toBe(
      'prod_new_1',
    );

    // وثانيةً بنفس السعر: يُعاد استعمال المنتج المخفَّض ولا يُنشأ رابع
    await provider.createPayment({ ...COURSE_PARAMS, amount: 240 });
    expect(h.createdProducts).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  it('أول منتج لدورة بلا معرّف محفوظ يُثبَّت على الدورة كذلك', async () => {
    const h = catalogHarness({ courseProductId: null });
    vi.stubGlobal('fetch', h.fetchMock);

    const provider = providerWith(config, h.prisma);
    await provider.createPayment({ ...COURSE_PARAMS, amount: 300 });

    expect(h.courseUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'course-1' },
        data: { streampayProductId: 'prod_new_1' },
      }),
    );
    vi.unstubAllGlobals();
  });
});

describe('StreamPayProvider.verifyWebhook', () => {
  it('throws when the webhook secret is not configured (fail closed)', async () => {
    const provider = providerWith({ STREAMPAY_WEBHOOK_SECRET: undefined });
    await expect(
      provider.verifyWebhook('{}', signHeader('{}')),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('throws on an invalid signature instead of trusting the body', async () => {
    const provider = providerWith({ STREAMPAY_WEBHOOK_SECRET: SECRET });
    const body = JSON.stringify({ event_type: 'PAYMENT_SUCCEEDED' });
    await expect(
      provider.verifyWebhook(body, 't=1,v1=deadbeef'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('maps PAYMENT_SUCCEEDED to paid and extracts custom_metadata.paymentId', async () => {
    const provider = providerWith({ STREAMPAY_WEBHOOK_SECRET: SECRET });
    const body = JSON.stringify({
      event_type: 'PAYMENT_SUCCEEDED',
      entity_id: 'pay_123',
      data: {
        payment: { id: 'pay_123', amount: 499 },
        payment_link: { custom_metadata: { paymentId: 'etra-payment-1' } },
      },
    });
    const result = await provider.verifyWebhook(body, signHeader(body));
    expect(result.status).toBe('paid');
    expect(result.metadata.paymentId).toBe('etra-payment-1');
    expect(result.providerPaymentId).toBe('pay_123');
    expect(result.verifiedPaymentId).toBe('pay_123');
  });

  it('extracts paymentId from data.metadata — الشكل الذي يرسله StreamPay فعلياً', async () => {
    const provider = providerWith({ STREAMPAY_WEBHOOK_SECRET: SECRET });
    const body = JSON.stringify({
      event_type: 'PAYMENT_SUCCEEDED',
      entity_type: 'PAYMENT',
      entity_id: 'pay_123',
      data: {
        payment: { id: 'pay_123', amount: '499.000' },
        payment_link: { id: 'link_9' },
        metadata: { paymentId: 'etra-payment-1', campaign_source: 'email' },
      },
    });
    const result = await provider.verifyWebhook(body, signHeader(body));
    expect(result.metadata.paymentId).toBe('etra-payment-1');
    // معرّف رابط الدفع هو ما نخزّنه عند الإنشاء — لازم للمطابقة الاحتياطية
    expect(result.providerLinkId).toBe('link_9');
    expect(result.amount).toBe(499);
  });

  it('accepts an explicitly typed payment entity without a nested payment object', async () => {
    const provider = providerWith({ STREAMPAY_WEBHOOK_SECRET: SECRET });
    const body = JSON.stringify({
      event_type: 'PAYMENT_SUCCEEDED',
      entity_type: 'PAYMENT',
      entity_id: 'pay_entity',
      data: {},
    });
    const result = await provider.verifyWebhook(body, signHeader(body));
    expect(result.verifiedPaymentId).toBe('pay_entity');
  });

  it('maps INVOICE_COMPLETED to paid with subscription/invoice refs (تجديد)', async () => {
    const provider = providerWith({ STREAMPAY_WEBHOOK_SECRET: SECRET });
    const body = JSON.stringify({
      event_type: 'INVOICE_COMPLETED',
      entity_type: 'INVOICE',
      entity_id: 'inv_77',
      data: {
        invoice: {
          id: 'inv_77',
          subscription_id: 'sub_1',
          payment_link_id: 'link_9',
          period_end: '2026-09-01T00:00:00Z',
          total_amount: '49.000',
        },
      },
    });
    const result = await provider.verifyWebhook(body, signHeader(body));
    expect(result.status).toBe('paid');
    expect(result.eventType).toBe('INVOICE_COMPLETED');
    expect(result.providerInvoiceId).toBe('inv_77');
    expect(result.verifiedPaymentId).toBeUndefined();
    expect(result.providerSubscriptionId).toBe('sub_1');
    expect(result.providerLinkId).toBe('link_9');
    expect(result.periodEnd?.toISOString()).toBe('2026-09-01T00:00:00.000Z');
  });

  it('SUBSCRIPTION_CYCLE_RENEWED_SUCCESSFULLY: يجلب الاشتراك ليأخذ آخر فاتورة ونهاية الدورة', async () => {
    const provider = providerWith({
      STREAMPAY_WEBHOOK_SECRET: SECRET,
      STREAMPAY_API_KEY: 'key',
      STREAMPAY_API_SECRET: 'secret',
    });
    // ردّ مختلف لكل مسار — الموفّر يجلب الاشتراك ثم الفاتورة
    const fetchMock = vi.fn().mockImplementation((url: string) => ({
      ok: true,
      json: async () =>
        url.includes('/subscriptions/')
          ? {
              id: 'sub_1',
              latest_invoice_id: 'inv_5',
              current_period_end: '2026-10-01T00:00:00Z',
              amount: '49.000',
            }
          : { id: 'inv_5', payment_link_id: 'link_9', subscription_id: 'sub_1' },
    }));
    vi.stubGlobal('fetch', fetchMock);

    const body = JSON.stringify({
      event_type: 'SUBSCRIPTION_CYCLE_RENEWED_SUCCESSFULLY',
      entity_type: 'SUBSCRIPTION',
      entity_id: 'sub_1',
      data: {},
    });
    const result = await provider.verifyWebhook(body, signHeader(body));

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/subscriptions/sub_1'),
      expect.objectContaining({ method: 'GET' }),
    );
    expect(result.status).toBe('paid');
    expect(result.providerSubscriptionId).toBe('sub_1');
    expect(result.providerInvoiceId).toBe('inv_5');
    expect(result.periodEnd?.toISOString()).toBe('2026-10-01T00:00:00.000Z');
    expect(result.amount).toBe(49);
    vi.unstubAllGlobals();
  });

  it('maps SUBSCRIPTION_CYCLE_RENEWAL_FAILED to failed', async () => {
    const provider = providerWith({ STREAMPAY_WEBHOOK_SECRET: SECRET });
    const body = JSON.stringify({
      event_type: 'SUBSCRIPTION_CYCLE_RENEWAL_FAILED',
      data: { subscription: { id: 'sub_1' } },
    });
    const result = await provider.verifyWebhook(body, signHeader(body));
    expect(result.status).toBe('failed');
    expect(result.providerSubscriptionId).toBe('sub_1');
  });

  it('maps PAYMENT_FAILED to failed', async () => {
    const provider = providerWith({ STREAMPAY_WEBHOOK_SECRET: SECRET });
    const body = JSON.stringify({ event_type: 'PAYMENT_FAILED', data: {} });
    const result = await provider.verifyWebhook(body, signHeader(body));
    expect(result.status).toBe('failed');
  });

  it('treats unrelated events as pending (no side effects)', async () => {
    const provider = providerWith({ STREAMPAY_WEBHOOK_SECRET: SECRET });
    const body = JSON.stringify({ event_type: 'INVOICE_CREATED', data: {} });
    const result = await provider.verifyWebhook(body, signHeader(body));
    expect(result.status).toBe('pending');
  });
});

describe('StreamPayProvider.refund references', () => {
  const config = { STREAMPAY_API_KEY: 'key', STREAMPAY_API_SECRET: 'secret' };
  const params = {
    providerPaymentId: 'link_9',
    amount: 100,
    reason: 'REQUESTED_BY_CUSTOMER' as const,
  };

  it('refunds an explicitly verified payment without requiring an invoice', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);
    try {
      await providerWith(config).refund({ ...params, verifiedPaymentId: 'pay_123' });
      expect(fetchMock).toHaveBeenCalledOnce();
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/payments/pay_123/refund'),
        expect.objectContaining({ method: 'POST' }),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('retains invoice lookup for older payments without a verified payment reference', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ items: [{ id: 'pay_old' }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);
    try {
      await providerWith(config).refund({ ...params, providerInvoiceId: 'inv_old' });
      expect(fetchMock).toHaveBeenNthCalledWith(1,
        expect.stringContaining('/payments?invoice_id=inv_old&limit=1'),
        expect.objectContaining({ method: 'GET' }),
      );
      expect(fetchMock).toHaveBeenNthCalledWith(2,
        expect.stringContaining('/payments/pay_old/refund'),
        expect.objectContaining({ method: 'POST' }),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('never treats a legacy ambiguous provider identifier as a payment identifier', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    try {
      await expect(providerWith(config).refund(params)).rejects.toThrow('StreamPay');
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
