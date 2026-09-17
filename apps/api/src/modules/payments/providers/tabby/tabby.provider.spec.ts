import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GatewayDeclinedError } from '../gateway-errors';
import type { CreatePaymentParams, PaymentBuyer } from '../payment-provider.interface';
import { TABBY_REJECTION_MESSAGES } from './tabby.messages';
import { TabbyProvider } from './tabby.provider';

const SECRET_KEY = 'sk_test_unit';
const WEBHOOK_SECRET = 'whs_unit_secret';

const CONFIGURED: Record<string, string | undefined> = {
  TABBY_ENABLED: true as unknown as string,
  TABBY_MODE: 'sandbox',
  TABBY_QA_EMAILS: 'QA@Example.test, second@example.test',
  TABBY_SECRET_KEY: SECRET_KEY,
  TABBY_PUBLIC_KEY: 'pk_test_unit',
  TABBY_MERCHANT_CODE: 'ETRA',
  TABBY_WEBHOOK_SECRET: WEBHOOK_SECRET,
  TABBY_API_BASE: 'https://api.tabby.test/',
};

function provider(config: Record<string, string | undefined> = CONFIGURED) {
  return new TabbyProvider({ get: (key: string) => config[key] } as never);
}

type Reply = { status?: number; body: unknown } | Error;

/** fetch مُسيطَر عليه: يعيد الردود بالترتيب ويسجّل كل نداء. */
function mockFetch(...replies: Reply[]) {
  const fn = vi.fn(async (_url: string, _init?: RequestInit) => {
    const reply = replies.shift();
    if (!reply) throw new Error('نداء غير متوقَّع');
    if (reply instanceof Error) throw reply;
    const status = reply.status ?? 200;
    return new Response(JSON.stringify(reply.body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fn);
  return {
    fn,
    call: (i: number) => {
      const [url, init] = fn.mock.calls[i]!;
      return {
        url,
        method: init?.method,
        headers: new Headers(init?.headers),
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      };
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const buyer: PaymentBuyer = {
  userId: 'user-1',
  name: 'سارة',
  email: 'sara@example.com',
  phone: '+966501234567',
  registeredSince: new Date('2026-01-01T00:00:00Z'),
  emailVerified: true,
  socialConnected: false,
  history: [],
};

const params: CreatePaymentParams = {
  amount: 960,
  currency: 'SAR',
  description: 'شراء معسكر',
  callbackUrl: 'https://etra.sa/payment/callback?paymentId=etra-pay-1&gateway=tabby',
  metadata: { paymentId: 'etra-pay-1' },
  buyer,
  lineItem: { title: 'معسكر الويب', listPrice: 1200, discount: 240 },
};

const created = {
  id: 'session-1',
  status: 'created',
  configuration: {
    available_products: {
      installments: [{ web_url: 'https://checkout.tabby.sa/?sessionId=session-1' }],
    },
    products: { installments: { is_available: true, rejection_reason: null } },
  },
  payment: { id: 'tabby-pay-1', status: 'CREATED' },
};

const rejected = (reason: string) => ({
  id: 'session-2',
  status: 'rejected',
  configuration: {
    available_products: {},
    products: { installments: { is_available: false, rejection_reason: reason } },
  },
  payment: { id: 'tabby-pay-2', status: 'CREATED' },
});

describe('TabbyProvider — الإعداد', () => {
  it('بلا مفاتيح: غير مهيّأ ولا إعداد عام، والإنشاء يرفض', async () => {
    const p = provider({});
    expect(p.isConfigured).toBe(false);
    expect(p.publicConfig).toBeNull();
    await expect(p.createPayment(params)).rejects.toThrow('Tabby غير مهيّأ');
  });

  it('الإعداد العام لا يحمل المفتاح السرّي', () => {
    const cfg = provider().publicConfig;
    expect(cfg).toEqual({ publicKey: 'pk_test_unit', merchantCode: 'ETRA' });
    expect(JSON.stringify(cfg)).not.toContain('sk_');
  });

  it('مطفأ صراحةً ⇒ غير مهيّأ ولو وُجدت المفاتيح', () => {
    const off = provider({ ...CONFIGURED, TABBY_ENABLED: false as unknown as string });
    expect(off.isConfigured).toBe(false);
    expect(off.availableTo('qa@example.test')).toBe(false);
  });

  it('الوضع من TABBY_MODE', () => {
    expect(provider().isSandbox).toBe(true);
    expect(provider({ ...CONFIGURED, TABBY_MODE: 'live' }).isSandbox).toBe(false);
  });

  /*
   * مفاتيح الاختبار على الإنتاج لفحص تابي وحده: الطالب العادي لا يرى الخيار
   * فلا يُكمل دفعة تجريبية يظنّها حقيقية.
   */
  it('التجريبي: لحسابات الفحص وحدها، بلا حساسية لحالة الأحرف', () => {
    const p = provider();
    expect(p.availableTo('qa@example.test')).toBe(true);
    expect(p.availableTo(' Second@Example.TEST ')).toBe(true);
    expect(p.availableTo('student@example.test')).toBe(false);
    expect(p.availableTo(undefined)).toBe(false);
    expect(p.availableTo(null)).toBe(false);
  });

  it('التجريبي بـ«*» (خارج الإنتاج): للجميع', () => {
    expect(provider({ ...CONFIGURED, TABBY_QA_EMAILS: '*' }).availableTo(undefined)).toBe(true);
  });

  it('الحيّ: للجميع والقائمة لا أثر لها', () => {
    const live = provider({ ...CONFIGURED, TABBY_MODE: 'live', TABBY_QA_EMAILS: '' });
    expect(live.availableTo(undefined)).toBe(true);
    expect(live.availableTo('student@example.test')).toBe(true);
  });
});

describe('TabbyProvider.createPayment', () => {
  it('ينشئ الجلسة بالمفتاح السرّي ويعيد معرّف الدفعة ورابط صفحة تابي', async () => {
    const http = mockFetch({ body: created });

    const result = await provider().createPayment(params);

    expect(result).toEqual({
      providerPaymentId: 'tabby-pay-1',
      paymentUrl: 'https://checkout.tabby.sa/?sessionId=session-1',
    });
    const call = http.call(0);
    expect(call.url).toBe('https://api.tabby.test/api/v2/checkout');
    expect(call.method).toBe('POST');
    expect(call.headers.get('authorization')).toBe(`Bearer ${SECRET_KEY}`);
    expect(call.body.payment.amount).toBe('960.00');
    expect(call.body.payment.order.reference_id).toBe('etra-pay-1');
    expect(call.body.merchant_urls.cancel).toContain('outcome=cancel');
  });

  it.each(['order_amount_too_low', 'order_amount_too_high', 'not_available'] as const)(
    'الرفض (%s) نتيجة تجارية بالرسالة المعتمدة لا عطل',
    async (reason) => {
      mockFetch({ body: rejected(reason) });
      const error = await provider().createPayment(params).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(GatewayDeclinedError);
      expect((error as GatewayDeclinedError).reason).toBe(reason);
      expect((error as GatewayDeclinedError).customerMessage).toBe(
        TABBY_REJECTION_MESSAGES[reason],
      );
    },
  );

  it('«created» بلا رابط صفحة الدفع يُعامل رفضاً — لا تحويل إلى لا شيء', async () => {
    mockFetch({
      body: { ...created, configuration: { available_products: {}, products: {} } },
    });
    await expect(provider().createPayment(params)).rejects.toBeInstanceOf(GatewayDeclinedError);
  });

  /*
   * الواجهة تحوّل المشتري إلى هذا الرابط كما هو — فلا يُقبل إلا صفحة دفع
   * تابي عبر https، ولو جاء من ردّ الخادم.
   */
  it.each([
    'http://checkout.tabby.sa/?sessionId=x',
    'https://checkout.tabby.sa.evil.example/?sessionId=x',
    'https://evil.example/checkout.tabby.sa',
    'javascript:alert(1)',
  ])('يرفض رابط دفع خارج نطاق تابي (%s)', async (webUrl) => {
    mockFetch({
      body: {
        ...created,
        configuration: { ...created.configuration, available_products: { installments: [{ web_url: webUrl }] } },
      },
    })
    const error = await provider().createPayment(params).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(GatewayDeclinedError)
  })

  it.each(['https://checkout.tabby.sa/?x=1', 'https://checkout.tabby.ai/?x=1'])(
    'يقبل صفحة دفع تابي (%s)',
    async (webUrl) => {
      mockFetch({
        body: {
          ...created,
          configuration: { ...created.configuration, available_products: { installments: [{ web_url: webUrl }] } },
        },
      })
      await expect(provider().createPayment(params)).resolves.toMatchObject({ paymentUrl: webUrl })
    },
  )

  it('خطأ HTTP عطلٌ لا رفض، ولا يتسرّب جسمه في الرسالة', async () => {
    mockFetch({ status: 400, body: { status: 'error', errorType: 'bad_data', error: 'secret detail' } });
    const error = await provider().createPayment(params).catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(GatewayDeclinedError);
    expect(String(error)).toContain('400');
    expect(String(error)).not.toContain('secret detail');
  });

  it('يرفض بلا مشترٍ أو بند — لا حمولة ناقصة تصل تابي', async () => {
    const http = mockFetch();
    await expect(provider().createPayment({ ...params, buyer: undefined })).rejects.toThrow();
    await expect(provider().createPayment({ ...params, lineItem: undefined })).rejects.toThrow();
    expect(http.fn).not.toHaveBeenCalled();
  });
});

describe('TabbyProvider.prescore', () => {
  const input = { amount: 960, buyer };

  it('متاح', async () => {
    const http = mockFetch({ body: created });
    await expect(provider().prescore(input)).resolves.toEqual({ available: true });
    expect(http.call(0).body.merchant_urls).toBeUndefined();
  });

  it('مرفوض بسببه', async () => {
    mockFetch({ body: rejected('order_amount_too_high') });
    await expect(provider().prescore(input)).resolves.toEqual({
      available: false,
      reason: 'order_amount_too_high',
    });
  });

  // توصية تابي: عند الخطأ أو انتهاء المهلة يبقى الخيار ظاهراً ولا يُحجب الشراء.
  it.each([
    ['خطأ شبكة', new Error('ECONNRESET')],
    ['خطأ خادم', { status: 503, body: {} }],
  ] as const)('يفشل مفتوحاً عند %s', async (_label, reply) => {
    mockFetch(reply as Reply);
    await expect(provider().prescore(input)).resolves.toEqual({ available: true });
  });
});

describe('TabbyProvider.verifyWebhook', () => {
  const body = JSON.stringify({ id: 'tabby-pay-1', status: 'closed' });

  it('يرفض بلا سرّ مهيّأ', async () => {
    const p = provider({ ...CONFIGURED, TABBY_WEBHOOK_SECRET: undefined });
    await expect(p.verifyWebhook(body, WEBHOOK_SECRET)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it.each([undefined, '', 'wrong', `${WEBHOOK_SECRET}x`])('يرفض ترويسة غير صحيحة (%s)', async (header) => {
    const http = mockFetch();
    await expect(provider().verifyWebhook(body, header)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(http.fn).not.toHaveBeenCalled();
  });

  it('لا يثق بحالة الجسم: يقرأ الدفعة من تابي', async () => {
    const http = mockFetch({
      body: {
        id: 'tabby-pay-1',
        status: 'AUTHORIZED',
        amount: '960',
        order: { reference_id: 'etra-pay-1' },
        captures: [],
        refunds: [],
      },
    });

    const verified = await provider().verifyWebhook(body, WEBHOOK_SECRET);

    expect(verified.status).toBe('authorized');
    expect(verified.metadata).toEqual({ paymentId: 'etra-pay-1' });
    expect(http.call(0).url).toBe('https://api.tabby.test/api/v2/payments/tabby-pay-1');
    expect(http.call(0).method).toBe('GET');
  });

  // معرّف لا تعرفه تابي نفسها: ٤٠٤ نظيف لا ٥٠٠ بأثر مكدّس (رُصد حيّاً).
  it('دفعة لا تعرفها تابي ⇒ 404', async () => {
    mockFetch({ status: 404, body: { status: 'error', errorType: 'not_found' } })
    await expect(provider().verifyWebhook(body, WEBHOOK_SECRET)).rejects.toBeInstanceOf(
      NotFoundException,
    )
  })

  it.each(['not json', JSON.stringify({ status: 'closed' }), JSON.stringify({ id: '../x' })])(
    'جسم بلا معرّف صالح ⇒ 400 (%s)',
    async (raw) => {
      await expect(provider().verifyWebhook(raw, WEBHOOK_SECRET)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    },
  );
});

describe('TabbyProvider.capture / refund', () => {
  it('يحصّل المبلغ كاملاً بمفتاح التكرار', async () => {
    const http = mockFetch({ body: { id: 'tabby-pay-1', status: 'CLOSED' } });
    await provider().capture({
      providerPaymentId: 'tabby-pay-1',
      amount: 960,
      referenceId: 'capture-etra-pay-1',
    });
    const call = http.call(0);
    expect(call.url).toBe('https://api.tabby.test/api/v2/payments/tabby-pay-1/captures');
    expect(call.body).toEqual({ amount: '960.00', reference_id: 'capture-etra-pay-1' });
  });

  it('فشل التحصيل يُرمى — لا يُفترض النجاح', async () => {
    mockFetch({ status: 400, body: { errorType: 'bad_data' } });
    await expect(
      provider().capture({ providerPaymentId: 'p', amount: 1, referenceId: 'capture-x' }),
    ).rejects.toThrow('400');
  });

  it('يستردّ بمفتاح مشتقّ من دفعة إترا ويعيد أحدث استرداد بالتاريخ', async () => {
    const http = mockFetch({
      body: {
        id: 'tabby-pay-1',
        status: 'CLOSED',
        refunds: [
          { id: 'r-new', amount: '960', created_at: '2026-09-16T12:00:00Z' },
          { id: 'r-old', amount: '1', created_at: '2026-09-01T12:00:00Z' },
        ],
      },
    });

    const result = await provider().refund({
      providerPaymentId: 'tabby-pay-1',
      amount: 960,
      reason: 'REQUESTED_BY_CUSTOMER',
      note: 'طلب العميل',
      referenceId: 'etra-pay-1',
    });

    expect(result).toEqual({ providerRefundId: 'r-new' });
    const call = http.call(0);
    // الجمع لا المفرد — `/refund` يردّ ٤٠٤ (رُصد حيّاً على بيئة تابي التجريبية).
    expect(call.url).toBe('https://api.tabby.test/api/v2/payments/tabby-pay-1/refunds');
    expect(call.body).toEqual({
      amount: '960.00',
      reference_id: 'refund-etra-pay-1',
      reason: 'REQUESTED_BY_CUSTOMER: طلب العميل',
    });
  });
});
