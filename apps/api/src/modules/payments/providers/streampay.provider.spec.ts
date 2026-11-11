import { createHmac } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import {
  StreamPayProvider,
  verifyStreamPaySignature,
} from './streampay.provider';
import { GatewayRequestRejectedError, GatewayUnavailableError } from './gateway-errors';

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

  it('confirms an explicitly returned matching full refunded payment', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: 'pay_123', current_status: 'REFUNDED', amount: '100.00', currency: 'SAR' }) }));
    try { expect(await providerWith(config).refund({ ...params, verifiedPaymentId: 'pay_123' })).toEqual({ providerRefundId: 'pay_123', confirmed: true }); }
    finally { vi.unstubAllGlobals(); }
  });

  it.each([
    {}, { status: 'success' }, { id: 'other', current_status: 'REFUNDED', amount: 100, currency: 'SAR' },
    { id: 'pay_123', current_status: 'PROCESSING', amount: 100, currency: 'SAR' },
    { id: 'pay_123', current_status: 'REFUNDED', amount: 1, currency: 'SAR' },
    { id: 'pay_123', current_status: 'REFUNDED', amount: 100, currency: 'USD' },
  ])('does not infer refund confirmation from accepted or mismatched response %j', async body => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => body }));
    try { expect(await providerWith(config).refund({ ...params, verifiedPaymentId: 'pay_123' })).toEqual({ providerRefundId: 'pay_123' }); }
    finally { vi.unstubAllGlobals(); }
  });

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

describe('StreamPayProvider — دورة حياة رابط الدفع (P-01)', () => {
  const config = { STREAMPAY_API_KEY: 'key', STREAMPAY_API_SECRET: 'secret' };

  function linkBodies(fetchMock: ReturnType<typeof vi.fn>) {
    return fetchMock.mock.calls
      .filter(([url, init]) => String(url).endsWith('/payment_links') && init.method === 'POST')
      .map(([, init]) => JSON.parse(init.body) as Record<string, unknown>);
  }

  it('يرسل `valid_until` فتفرض البوابة انتهاء الرابط بنفسها', async () => {
    const h = catalogHarness({
      settings: { 'streampay:product:course:course-1:300': 'prod_300' },
      catalog: { prod_300: { id: 'prod_300', price: '300', type: 'ONE_OFF' } },
    });
    vi.stubGlobal('fetch', h.fetchMock);
    try {
      const expiresAt = new Date('2026-10-18T10:00:00.000Z');
      await providerWith(config, h.prisma).createPayment({ ...COURSE_PARAMS, amount: 300, expiresAt });
      expect(linkBodies(h.fetchMock)).toEqual([
        expect.objectContaining({ valid_until: '2026-10-18T10:00:00.000Z', max_number_of_payments: 1 }),
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('بلا `expiresAt` يبقى الطلب كما كان (توافق المنادين القدامى)', async () => {
    const h = catalogHarness({
      settings: { 'streampay:product:course:course-1:300': 'prod_300' },
      catalog: { prod_300: { id: 'prod_300', price: '300', type: 'ONE_OFF' } },
    });
    vi.stubGlobal('fetch', h.fetchMock);
    try {
      await providerWith(config, h.prisma).createPayment({ ...COURSE_PARAMS, amount: 300 });
      expect(linkBodies(h.fetchMock)[0]).not.toHaveProperty('valid_until');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('يوقف الرابط بـPATCH status=INACTIVE على المسار الموثَّق', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'INACTIVE' }) });
    vi.stubGlobal('fetch', fetchMock);
    try {
      await providerWith(config).deactivatePaymentLink('link 1/x');
      expect(fetchMock).toHaveBeenCalledOnce();
      const [url, init] = fetchMock.mock.calls[0]!;
      expect(String(url)).toMatch(/\/payment_links\/link%201%2Fx\/status$/);
      expect(init.method).toBe('PATCH');
      expect(JSON.parse(init.body)).toMatchObject({ status: 'INACTIVE' });
      // The returned state is what the provider declared, not the fact that we asked.
      await expect(providerWith(config).deactivatePaymentLink('x')).resolves.toMatchObject({ status: 'INACTIVE' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('رفض البوابة الإيقاف (4xx) يُرمى خطأَ رفضٍ لا خطأ شبكة — فلا يُحرَّر حجز', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 422, text: async () => 'completed' });
    vi.stubGlobal('fetch', fetchMock);
    try {
      await expect(providerWith(config).deactivatePaymentLink('link_paid')).rejects.toBeInstanceOf(
        GatewayRequestRejectedError,
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('عطل البوابة (5xx) خطأ عابر يُعاد لاحقاً', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 503, text: async () => 'down' });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const error = await providerWith(config).deactivatePaymentLink('link_x').catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(GatewayRequestRejectedError);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('يقرأ حالة الرابط وما حُصّل عليه قراءةً فقط (GET + insights)', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string, init: { method: string }) => ({
      ok: true,
      json: async () =>
        String(url).endsWith('/insights')
          ? { amount_collected: '90.00' }
          : { id: 'link_1', status: 'INACTIVE', valid_until: '2026-10-18T10:00:00Z' },
      method: init.method,
    }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      await expect(providerWith(config).inspectPaymentLink('link_1')).resolves.toEqual({
        status: 'INACTIVE',
        validUntil: new Date('2026-10-18T10:00:00Z'),
        amountCollected: 90,
      });
      expect(fetchMock.mock.calls.map(([, init]) => init.method)).toEqual(['GET', 'GET']);
      expect(fetchMock.mock.calls.map(([url]) => String(url).split('/api/v2')[1])).toEqual([
        '/payment_links/link_1',
        '/payment_links/link_1/insights',
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('لا يفترض ما لم تعلنه البوابة: مبلغ محصَّل غائب = null لا صفر', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);
    try {
      await expect(providerWith(config).inspectPaymentLink('link_2')).resolves.toEqual({
        status: 'UNKNOWN',
        validUntil: null,
        amountCollected: null,
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    [{ data: { status: 'INACTIVE' } }, { data: { amount_collected: '0' } }],
    [{ payment_link: { status: 'INACTIVE' } }, { amount_collected: '' }],
    [{ status: 'inactive' }, { amount_collected: '-1' }],
    [{ status: 'CLOSED' }, { amount_collected: '1e2' }],
    [null, { amount_collected: 'NaN' }],
    [[], { amount_collected: true }],
  ])('keeps undocumented or malformed provider shapes unknown (%j, %j)', async (link, insights) => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => link })
      .mockResolvedValueOnce({ ok: true, json: async () => insights });
    vi.stubGlobal('fetch', fetchMock);
    try {
      await expect(providerWith(config).inspectPaymentLink('link_2')).resolves.toEqual({
        status: 'UNKNOWN',
        validUntil: null,
        amountCollected: null,
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('StreamPayProvider request deadline', () => {
  const config = { STREAMPAY_API_KEY: 'key', STREAMPAY_API_SECRET: 'secret' };

  it.each(['fetch', 'json', 'text'] as const)(
    'bounds a stalled %s and classifies its unknown outcome as retryable',
    async (stage) => {
      vi.useFakeTimers();
      const never = () => new Promise<never>(() => {});
      const fetchMock = vi.fn().mockImplementation(() => {
        if (stage === 'fetch') return never();
        return Promise.resolve({
          ok: stage === 'json',
          status: stage === 'json' ? 200 : 422,
          json: never,
          text: never,
        });
      });
      vi.stubGlobal('fetch', fetchMock);
      try {
        const outcome = providerWith(config).deactivatePaymentLink('link_stalled')
          .catch((error: unknown) => error);
        const signal = fetchMock.mock.calls[0]![1].signal as AbortSignal;
        expect(signal.aborted).toBe(false);
        await vi.advanceTimersByTimeAsync(14_999);
        expect(signal.aborted).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        const error = await outcome;
        expect(error).toBeInstanceOf(GatewayUnavailableError);
        expect(error).not.toBeInstanceOf(GatewayRequestRejectedError);
        expect(signal.aborted).toBe(true);
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
        vi.unstubAllGlobals();
      }
    },
  );

  it('aborts cooperative transport and releases the total deadline timer', async () => {
    vi.useFakeTimers();
    const aborted = vi.fn();
    const fetchMock = vi.fn().mockImplementation((_: string, init: RequestInit) =>
      new Promise((_, reject) => {
        init.signal!.addEventListener('abort', () => {
          aborted();
          reject(init.signal!.reason);
        }, { once: true });
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const outcome = providerWith(config).deactivatePaymentLink('link_stalled')
        .catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(await outcome).toBeInstanceOf(GatewayUnavailableError);
      expect(aborted).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it('shares one total budget between waiting for headers and reading the body', async () => {
    vi.useFakeTimers();
    const readBody = vi.fn(() => new Promise<never>(() => {}));
    const fetchMock = vi.fn().mockImplementation(() => new Promise((resolve) => {
      setTimeout(() => resolve({ ok: true, json: readBody }), 10_000);
    }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const outcome = providerWith(config).deactivatePaymentLink('link_slow')
        .catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(readBody).toHaveBeenCalledOnce();
      const signal = fetchMock.mock.calls[0]![1].signal as AbortSignal;
      expect(signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(await outcome).toBeInstanceOf(GatewayUnavailableError);
      expect(signal.aborted).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it.each([200, 422, 503])('clears the deadline after a completed HTTP %i response', async (status) => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: status === 200,
      status,
      json: async () => ({ status: 'INACTIVE' }),
      text: async () => 'provider response',
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const outcome = await providerWith(config).deactivatePaymentLink('link_1')
        .catch((error: unknown) => error);
      if (status === 200) expect(outcome).toMatchObject({ status: 'INACTIVE' });
      else expect(outcome).toBeInstanceOf(status === 422 ? GatewayRequestRejectedError : GatewayUnavailableError);
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(15_000);
      expect((fetchMock.mock.calls[0]![1].signal as AbortSignal).aborted).toBe(false);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

/*
 * شبكة الأمان حين لا يصل الـwebhook: الدفعة المحصَّلة على رابط الدفع كما
 * تعلنها البوابة (`GET /invoices?payment_link_id=…&include_payments=true`).
 */
describe('StreamPayProvider.fetchLinkPayment', () => {
  const config = { STREAMPAY_API_KEY: 'key', STREAMPAY_API_SECRET: 'secret' };
  const LINK = 'bbcae2b9-1c99-4e91-8525-d16cffa37720';

  function invoice(payments: Array<Record<string, unknown>>, overrides: Record<string, unknown> = {}) {
    return { id: 'inv_1', payment_link_id: LINK, currency: 'SAR', status: 'COMPLETED', payments, ...overrides };
  }

  async function lookup(body: unknown) {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => body });
    vi.stubGlobal('fetch', fetchMock);
    try {
      return { result: await providerWith(config).fetchLinkPayment(LINK), fetchMock };
    } finally {
      vi.unstubAllGlobals();
    }
  }

  it('يقرأ فاتورة الرابط بدفعاتها — GET واحد، والفلتر برابط الدفعة', async () => {
    const { fetchMock } = await lookup({ data: [] });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(init.method).toBe('GET');
    expect(String(url).split('/api/v2')[1]).toBe(
      `/invoices?payment_link_id=${LINK}&include_payments=true&limit=10`,
    );
  });

  it.each(['SUCCEEDED', 'SETTLED'])('دفعة %s ⇒ مدفوعة بمعرّفها ومبلغها وفاتورتها', async (status) => {
    const { result } = await lookup({
      data: [invoice([
        { id: 'pay_failed', amount: '85.00', current_status: 'FAILED' },
        { id: 'pay_ok', amount: '85.00', currency: 'SAR', current_status: status },
      ])],
    });
    expect(result).toEqual({
      providerPaymentId: 'pay_ok',
      verifiedPaymentId: 'pay_ok',
      status: 'paid',
      amount: 85,
      currency: 'SAR',
      metadata: {},
      eventType: 'GATEWAY_RECONCILIATION',
      providerLinkId: LINK,
      providerInvoiceId: 'inv_1',
    });
  });

  it.each(['PENDING', 'PROCESSING', 'FAILED', 'CANCELED', 'UNDER_REVIEW', 'EXPIRED', 'REFUNDED', 'PARTIALLY_REFUNDED'])(
    'دفعة %s ليست مالاً محصَّلاً ⇒ null',
    async (status) => {
      const { result } = await lookup({ data: [invoice([{ id: 'p', amount: '85', current_status: status }])] });
      expect(result).toBeNull();
    },
  );

  it('ردٌّ يتجاهل الفلتر لا يسوّي رابطاً آخر', async () => {
    const { result } = await lookup({
      data: [invoice([{ id: 'p', amount: '85', current_status: 'SUCCEEDED' }], { payment_link_id: 'another-link' })],
    });
    expect(result).toBeNull();
  });

  it.each([[{}], [{ data: null }], [{ data: {} }], [null], [{ data: [null, { payments: null }] }]])(
    'بنية غير موثّقة لا تُفسَّر دفعاً (%j)',
    async (body) => {
      const { result } = await lookup(body);
      expect(result).toBeNull();
    },
  );

  it('رفض البوابة يُرمى ولا يُبتلع — المنادي يقرّر', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, text: async () => 'no' }));
    try {
      await expect(providerWith(config).fetchLinkPayment(LINK)).rejects.toBeInstanceOf(GatewayRequestRejectedError);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('StreamPayProvider.listLinkPayments', () => {
  const config = { STREAMPAY_API_KEY: 'key', STREAMPAY_API_SECRET: 'secret' };
  const LINK = 'bbcae2b9-1c99-4e91-8525-d16cffa37720';

  async function list(body: unknown) {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => body });
    vi.stubGlobal('fetch', fetchMock);
    try {
      return { result: await providerWith(config).listLinkPayments(LINK), fetchMock };
    } finally {
      vi.unstubAllGlobals();
    }
  }

  it('returns every attempt on this link with its status and exact halalas, ignoring other links', async () => {
    const { result, fetchMock } = await list({ data: [
      { id: 'inv_1', payment_link_id: LINK, payments: [
        { id: 'p1', current_status: 'FAILED', amount: '100.00' },
        { id: 'p2', current_status: 'PROCESSING', amount: '100' },
        { id: 'p3', amount: '100.005' },
      ] },
      { id: 'inv_2', payment_link_id: 'another-link', payments: [{ id: 'x', current_status: 'SUCCEEDED', amount: '100' }] },
    ] });
    expect(String(fetchMock.mock.calls[0]![0]).split('/api/v2')[1]).toBe(`/invoices?payment_link_id=${LINK}&include_payments=true&limit=100`);
    expect(result).toEqual([
      { id: 'p1', status: 'FAILED', amountMinor: 10_000n },
      { id: 'p2', status: 'PROCESSING', amountMinor: 10_000n },
      { id: 'p3', status: 'UNKNOWN', amountMinor: null },
    ]);
  });

  it('an unexpected envelope is an error, never an empty (= no payment) list', async () => {
    await expect(list({ items: [] })).rejects.toThrow('without data[]');
    await expect(list({ data: [], pagination: { has_next_page: true } })).rejects.toThrow('incomplete');
    await expect(list({ data: [{ id: 'inv_1', payment_link_id: LINK }] })).rejects.toThrow('missing payment attempts');
  });
});
