import { describe, expect, it } from 'vitest';
import { scrubSentryEvent } from './sentry-scrub';

describe('scrubSentryEvent', () => {
  it.each([
    { question: 'private name private@example.test' },
    '{"question":"private prompt"}',
  ])('drops all AI sandbox prompt bodies and identity breadcrumbs', (data) => {
    const event = {
      request: {
        url: 'https://local.test/api/admin/ai-support/test?private=query',
        data,
      },
      user: { email: 'private@example.test' },
      breadcrumbs: [{ data: 'private prompt' }],
    };
    expect(scrubSentryEvent(event)).toEqual({
      request: { url: '/api/admin/ai-support/test' },
    });
  });
  it.each([
    '/api/admin/ai-support/test/',
    '/API/Admin/AI-Support/TEST/?name=private',
    '/api/admin/ai-support/test?question=secret',
  ])(
    'scrubs Express route aliases and duplicated filter context for %s',
    (url) => {
      const event = {
        request: { url, data: { question: 'private prompt' } },
        contexts: { request: { url, method: 'POST' } },
        user: { id: 'private-id' },
        breadcrumbs: [{ message: 'private prompt' }],
      };
      expect(scrubSentryEvent(event)).toEqual({
        request: { url: '/api/admin/ai-support/test' },
      });
    },
  );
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
  it('drops the Sentry SDK query_string copy and any other sandbox request metadata', () => {
    const event = {
      request: {
        method: 'POST',
        url: '/api/admin/ai-support/test?private=query',
        query_string: 'private=query',
        headers: { referer: 'https://local.test/?private=query' },
        env: { PRIVATE: 'query' },
        data: { question: 'private' },
      },
    };
    expect(scrubSentryEvent(event)).toEqual({
      request: { method: 'POST', url: '/api/admin/ai-support/test' },
    });
  });
});
