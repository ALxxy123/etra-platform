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

function providerWith(config: Record<string, string | undefined>) {
  const configService = {
    get: (key: string) => config[key],
  };
  const prisma = {} as never;
  return new StreamPayProvider(configService as never, prisma);
}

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
