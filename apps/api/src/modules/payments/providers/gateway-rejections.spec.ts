import { afterEach, describe, expect, it, vi } from 'vitest';
import { GatewayRequestRejectedError } from './gateway-errors';
import { StreamPayProvider } from './streampay.provider';

afterEach(() => vi.unstubAllGlobals());

describe('StreamPay checkout rejection certainty', () => {
  it.each([422, 408, 503])(
    'distinguishes a definitive HTTP %s rejection from an uncertain outcome',
    async (status) => {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValue({
            ok: false,
            status,
            text: async () => 'test rejection',
          }),
      );
      const values: Record<string, string> = {
        STREAMPAY_API_KEY: 'test-key',
        STREAMPAY_API_SECRET: 'test-secret',
      };
      const provider = new StreamPayProvider(
        { get: (key: string) => values[key] } as never,
        {
          setting: { findUnique: vi.fn().mockResolvedValue(null) },
          course: { findUnique: vi.fn().mockResolvedValue(null) },
        } as never,
      );
      const error = await provider
        .createPayment({
          amount: 100,
          currency: 'SAR',
          description: 'Course',
          callbackUrl: 'https://etra.test/return',
          metadata: { paymentId: 'test-payment' },
          productRef: { kind: 'course', id: 'test-course', name: 'Course' },
        })
        .catch((error: unknown) => error);
      expect(error).toBeInstanceOf(Error);
      expect(error instanceof GatewayRequestRejectedError).toBe(status === 422);
    },
  );
});
