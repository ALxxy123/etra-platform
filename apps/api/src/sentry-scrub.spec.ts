import { describe, expect, it } from 'vitest';
import { scrubSentryEvent } from './sentry-scrub';

describe('scrubSentryEvent', () => {
  it('يحذف الترويسات التي تحمل هوية أو توقيعاً', () => {
    const event = {
      request: {
        url: '/api/payments/webhook',
        headers: {
          authorization: 'Bearer real-access-token',
          cookie: 'etra_refresh=real-refresh-token',
          'x-webhook-signature': 't=1,v1=deadbeef',
          'user-agent': 'curl/8.0',
        },
      },
    };

    const scrubbed = scrubSentryEvent(event);

    expect(scrubbed.request.headers).toEqual({ 'user-agent': 'curl/8.0' });
  });

  it('يحذف الكوكيز ويحجب حقول الأسرار في الجسم', () => {
    const event = {
      request: {
        cookies: { etra_refresh: 'real-refresh-token' },
        data: {
          email: 'student@etra.sa',
          password: 'Sup3rSecret!',
          resetToken: 'abc123',
          fullName: 'أحمد',
        },
      },
    };

    const scrubbed = scrubSentryEvent(event) as typeof event;

    expect(scrubbed.request.cookies).toBeUndefined();
    expect(scrubbed.request.data.password).toBe('[redacted]');
    expect(scrubbed.request.data.resetToken).toBe('[redacted]');
    // ما ليس سرّاً يبقى — بدونه يصير الخطأ غير قابل للتشخيص أصلاً
    expect(scrubbed.request.data.email).toBe('student@etra.sa');
    expect(scrubbed.request.data.fullName).toBe('أحمد');
  });

  it('يمرّ بلا تغيير على حدث بلا طلب', () => {
    expect(scrubSentryEvent({ message: 'boom' })).toEqual({ message: 'boom' });
  });
});
