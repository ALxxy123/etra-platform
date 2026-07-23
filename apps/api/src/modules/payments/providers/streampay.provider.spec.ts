import { createHmac } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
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
