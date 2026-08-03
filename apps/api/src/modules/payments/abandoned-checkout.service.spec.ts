import { describe, expect, it, vi } from 'vitest';
import { AbandonedCheckoutService } from './abandoned-checkout.service';
import { toInternational } from '../notifications/messaging.service';

function pendingPayment(overrides: Record<string, unknown> = {}) {
  return {
    id: 'pay-1',
    userId: 'user-1',
    type: 'ONE_TIME',
    status: 'PENDING',
    amount: 499,
    currency: 'SAR',
    description: 'شراء دورة',
    metadata: {},
    createdAt: new Date(Date.now() - 5 * 60 * 60 * 1000),
    user: { id: 'user-1', email: 'student@etra.sa', fullName: 'أحمد' },
    course: { title: 'أساسيات الويب', slug: 'intro-web' },
    ...overrides,
  };
}

function build(payments: unknown[]) {
  const update = vi.fn().mockResolvedValue({});
  const prisma = { payment: { findMany: vi.fn().mockResolvedValue(payments), update } };
  const mail = { send: vi.fn().mockResolvedValue(true) };
  const messaging = { sendToUser: vi.fn().mockResolvedValue(false) };
  const notifications = { create: vi.fn().mockResolvedValue({}) };
  const config = { get: (key: string) => (key === 'WEB_ORIGIN' ? 'https://etra.sa' : undefined) };

  const service = new AbandonedCheckoutService(
    prisma as never,
    mail as never,
    messaging as never,
    notifications as never,
    config as never,
  );
  return { service, prisma, mail, messaging, notifications, update };
}

describe('AbandonedCheckoutService', () => {
  it('يذكّر العميل ويوجّهه لصفحة الدورة نفسها', async () => {
    const { service, mail } = build([pendingPayment()]);

    await expect(service.remindAll()).resolves.toBe(1);

    expect(mail.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'student@etra.sa' }),
    );
    const message = mail.send.mock.calls[0]![0] as { text: string };
    expect(message.text).toContain('https://etra.sa/courses/intro-web');
  });

  it('لا يذكّر مرّتين بالعملية نفسها', async () => {
    const { service, mail } = build([
      pendingPayment({ metadata: { abandonedReminderAt: '2026-08-03T10:00:00Z' } }),
    ]);

    await expect(service.remindAll()).resolves.toBe(0);
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('يختم العملية حتى لو فشل الإرسال', async () => {
    const { service, mail, update } = build([pendingPayment()]);
    mail.send.mockResolvedValue(false);

    await expect(service.remindAll()).resolves.toBe(0);

    // بلا ختم تُعاد المحاولة كل ساعة على بريد مرفوض — عطل مؤقت يصير إزعاجاً دائماً
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          metadata: expect.objectContaining({
            abandonedReminderAt: expect.any(String),
          }),
        },
      }),
    );
  });

  it('يتخطّى من لا بريد له', async () => {
    const { service, mail } = build([pendingPayment({ user: null })]);

    await expect(service.remindAll()).resolves.toBe(0);
    expect(mail.send).not.toHaveBeenCalled();
  });
});

describe('toInternational', () => {
  it('يوحّد أشكال الرقم السعودي', () => {
    expect(toInternational('0512345678')).toBe('966512345678');
    expect(toInternational('+966512345678')).toBe('966512345678');
    expect(toInternational('512345678')).toBe('966512345678');
  });

  it('يرفض ما ليس رقماً سعودياً صالحاً', () => {
    expect(toInternational('12345')).toBeNull();
    expect(toInternational('0412345678')).toBeNull();
  });
});
