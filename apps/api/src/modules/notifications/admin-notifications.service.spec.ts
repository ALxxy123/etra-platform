import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../database/prisma/prisma.service';
import type { MailService } from '../mail/mail.service';
import { AdminNotificationsService, sendDirectNotificationSchema } from './admin-notifications.service';
import type { NotificationsService } from './notifications.service';
import { withPushSchedule } from './notifications.service';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

function fixture(mailConfigured = true) {
  const users = [
    { id: A, email: 'a@example.test', fullName: 'أحمد', role: 'STUDENT', emailVerifiedAt: new Date() },
  ];
  const prisma = {
    user: { findMany: vi.fn(async () => users) },
    browserPushSubscription: { findMany: vi.fn(async () => [{ userId: A }]) },
  };
  const createForUsers = vi.fn(async (ids: string[]) => ids.length);
  const send = vi.fn(async () => true);
  const service = new AdminNotificationsService(
    prisma as unknown as PrismaService,
    { createForUsers } as unknown as NotificationsService,
    { isConfigured: mailConfigured, send } as unknown as MailService,
  );
  return { service, prisma, createForUsers, send };
}

describe('admin direct notification', () => {
  it('notifies only active recipients in-app (and so on their phones) and reports who has a device', async () => {
    const { service, createForUsers, send, prisma } = fixture();
    const result = await service.send('admin', sendDirectNotificationSchema.parse({ userIds: [A, B], title: 'تنبيه', message: 'مرحباً بك', link: '/student/bootcamps' }));
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: 'ACTIVE', deletedAt: null }) }));
    expect(createForUsers).toHaveBeenCalledWith([A], expect.objectContaining({ title: 'تنبيه', data: expect.objectContaining({ link: '/student/bootcamps', kind: 'admin-direct' }) }));
    expect(send).not.toHaveBeenCalled();
    expect(result).toEqual({ recipients: 1, skipped: 1, notified: 1, withDevices: 1, emailed: 0, emailFailed: 0 });
  });

  it('emails when asked, with the platform link and escaped text', async () => {
    const { service, send } = fixture();
    const result = await service.send('admin', sendDirectNotificationSchema.parse({ userIds: [A], title: 'تنبيه', message: '<b>نص</b>', sendEmail: true }));
    expect(result.emailed).toBe(1);
    const mail = (send.mock.calls[0] as unknown as [{ to: string; html: string }])[0];
    expect(mail.to).toBe('a@example.test');
    expect(mail.html).toContain('&lt;b&gt;نص&lt;/b&gt;');
    expect(mail.html).toContain('/student/notifications');
  });

  it('refuses email when the platform has no mail provider, before writing anything', async () => {
    const { service, createForUsers } = fixture(false);
    await expect(service.send('admin', sendDirectNotificationSchema.parse({ userIds: [A], title: 'تنبيه', message: 'نص', sendEmail: true })))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(createForUsers).not.toHaveBeenCalled();
  });

  it('rejects external links and duplicate recipients at validation', () => {
    expect(sendDirectNotificationSchema.safeParse({ userIds: [A], title: 'تنبيه', message: 'نص', link: 'https://evil.example' }).success).toBe(false);
    expect(sendDirectNotificationSchema.safeParse({ userIds: [A], title: 'تنبيه', message: 'نص', link: '//evil.example' }).success).toBe(false);
    expect(sendDirectNotificationSchema.safeParse({ userIds: [A, A], title: 'تنبيه', message: 'نص' }).success).toBe(false);
  });
});

describe('push scheduling default', () => {
  it('every notification is due for phone delivery unless push is turned off', () => {
    type P = { title: string; push?: boolean; browserPushDueAt?: Date };
    const now = new Date('2026-11-23T10:00:00Z');
    expect(withPushSchedule<P>({ title: 'x' }).browserPushDueAt).toBeInstanceOf(Date);
    expect(withPushSchedule<P>({ title: 'x', browserPushDueAt: now }).browserPushDueAt).toBe(now);
    const off = withPushSchedule<P>({ title: 'x', push: false });
    expect(off.browserPushDueAt).toBeNull();
    expect(off).not.toHaveProperty('push');
  });
});
