import { describe, expect, it } from 'vitest';
import { buildPushPayload, internalPath, notificationsPath, PUSH_BODY_MAX, testPushPayload } from './push-payload';

const origin = 'https://etra.sa';
const notice = (over: Partial<Parameters<typeof buildPushPayload>[0]> = {}) => ({
  id: 'n1', title: 'إعلان جديد', message: 'افتتاح **معسكر** الأمن السيبراني', data: null, dedupeKey: null, ...over,
});

describe('push payload', () => {
  it('carries the real title and text like a mobile app, without markdown', () => {
    const payload = buildPushPayload(notice(), 'STUDENT', origin);
    expect(payload).toMatchObject({ v: 1, title: 'إعلان جديد', body: 'افتتاح معسكر الأمن السيبراني', url: '/student/notifications', tag: 'etra-n1' });
  });

  it('opens the stored internal link on tap', () => {
    expect(buildPushPayload(notice({ data: { link: '/admin/transactions' } }), 'ADMIN', origin).url).toBe('/admin/transactions');
    expect(buildPushPayload(notice({ data: { link: 'https://etra.sa/bootcamps?x=1' } }), 'ADMIN', origin).url).toBe('/bootcamps?x=1');
  });

  it('never turns an external or protocol-relative link into a tap target', () => {
    for (const link of ['https://evil.example/x', '//evil.example/x', 'javascript:alert(1)', 'https://user:pw@etra.sa/']) {
      expect(buildPushPayload(notice({ data: { link } }), 'MENTOR', origin).url).toBe('/mentor/notifications');
    }
    expect(internalPath('//evil.example', origin)).toBeNull();
  });

  it('keeps private Guidance notices off the lock screen', () => {
    for (const dedupeKey of ['guidance-session:abc', 'lab-submitted:xyz']) {
      const payload = buildPushPayload(notice({ dedupeKey, title: 'جلسة خاصة', message: 'تفاصيل خاصة' }), 'STUDENT', origin);
      expect(payload.title).toBe('إشعار جديد من إترا');
      expect(JSON.stringify(payload)).not.toContain('خاصة');
    }
  });

  it('clips long text by characters so Arabic is never split mid-letter', () => {
    const payload = buildPushPayload(notice({ message: 'ع'.repeat(500) }), 'STUDENT', origin);
    expect(Array.from(payload.body)).toHaveLength(PUSH_BODY_MAX);
    expect(payload.body.endsWith('…')).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(payload))).toBeLessThan(3000);
  });

  it('routes each role to its own notifications page and the waitlist to the bootcamp', () => {
    expect(notificationsPath('AMBASSADOR')).toBe('/ambassador/notifications');
    expect(notificationsPath('FINANCE')).toBe('/finance');
    expect(buildPushPayload(notice({ data: { kind: 'bootcamp_waitlist', slug: 'cyber' } }), 'STUDENT', origin).url).toBe('/bootcamps/cyber');
    expect(testPushPayload('ADMIN').url).toBe('/admin/notifications');
  });
});
