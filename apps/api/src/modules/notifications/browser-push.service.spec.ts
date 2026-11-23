import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { WebPushError } from 'web-push';
import type { PrismaService } from '../../database/prisma/prisma.service';
import { BrowserPushService } from './browser-push.service';

const sendNotification = vi.hoisted(() => vi.fn());
vi.mock('web-push', () => {
  class MockWebPushError extends Error {
    constructor(message: string, public statusCode: number) { super(message); }
  }
  return { sendNotification, WebPushError: MockWebPushError };
});

const env: Record<string, string | undefined> = {
  WEB_PUSH_PUBLIC_KEY: 'A'.repeat(87),
  WEB_PUSH_PRIVATE_KEY: 'B'.repeat(43),
  WEB_PUSH_SUBJECT: 'mailto:dev@example.test',
};
const config = { get: (key: string) => env[key] } as unknown as ConfigService;
const device = (id: string) => ({ id, endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, p256dh: 'p', auth: 'a', updatedAt: new Date() });
const sentPayload = (call = 0) => JSON.parse(String(sendNotification.mock.calls[call]?.[1])) as Record<string, unknown>;

function fixture(due: unknown[], devices = [device('d1')]) {
  const prisma = {
    notification: {
      updateMany: vi.fn(async (_args: { where: unknown }) => ({ count: 1 })),
      findMany: vi.fn(async () => due),
    },
    browserPushSubscription: {
      findMany: vi.fn(async () => devices),
      deleteMany: vi.fn(async () => ({ count: 1 })),
    },
  };
  return { service: new BrowserPushService(prisma as unknown as PrismaService, config), prisma };
}

describe('browser push dispatch', () => {
  beforeEach(() => sendNotification.mockReset().mockResolvedValue({ statusCode: 201 }));

  it('sends the real title and text, after dropping rows that have no device', async () => {
    const now = new Date();
    const { service, prisma } = fixture([{
      id: 'n1', userId: 'u1', title: 'عملية دفع جديدة', message: 'أحمد دفع 500 SAR', data: { link: '/admin/transactions' },
      dedupeKey: 'payment:p:admin-sale:u1', browserPushDueAt: now, createdAt: now, user: { role: 'ADMIN' },
    }]);
    expect(await service.dispatch(now)).toBe(1);
    expect(JSON.stringify(prisma.notification.updateMany.mock.calls[0]?.[0].where)).toContain('browserPushSubscriptions');
    expect(sentPayload()).toMatchObject({ title: 'عملية دفع جديدة', body: 'أحمد دفع 500 SAR', url: '/admin/transactions' });
  });

  it('does nothing when VAPID keys are missing', async () => {
    const { service, prisma } = fixture([]);
    const saved = env.WEB_PUSH_PRIVATE_KEY;
    env.WEB_PUSH_PRIVATE_KEY = undefined;
    try {
      expect(await service.dispatch()).toBe(0);
      expect(prisma.notification.findMany).not.toHaveBeenCalled();
    } finally {
      env.WEB_PUSH_PRIVATE_KEY = saved;
    }
  });

  it('test send reports delivered and removes expired subscriptions', async () => {
    const { service, prisma } = fixture([], [device('ok'), device('gone')]);
    const Gone = WebPushError as unknown as new (message: string, status: number) => Error;
    // Devices are pushed in order: the first accepts, the second has expired at the provider.
    sendNotification.mockResolvedValueOnce({ statusCode: 201 }).mockRejectedValueOnce(new Gone('gone', 410));
    const result = await service.sendTest({ id: 'u1', role: 'STUDENT' });
    expect(result).toEqual({ devices: 2, delivered: 1, removed: 1, failed: 0 });
    expect(prisma.browserPushSubscription.deleteMany).toHaveBeenCalledOnce();
    expect(sentPayload().title).toBe('إشعار تجريبي من إترا');
  });
});
