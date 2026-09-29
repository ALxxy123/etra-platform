import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AnnouncementDispatcher } from './announcement.dispatcher';

/* eslint-disable @typescript-eslint/no-explicit-any */
const NOW = new Date('2026-09-29T10:00:00Z');
const ANN = { id: 'ann', title: 'عنوان', body: 'نص', imageUrls: [], personalize: true, featuredCourseId: null };

function claimed(userId: string, attempts = 1) {
  return { id: `d-${userId}`, announcementId: 'ann', userId, attempts };
}

describe('AnnouncementDispatcher', () => {
  let prisma: any;
  let mail: any;
  let lifecycle: any;
  let announcements: any;
  let dispatcher: AnnouncementDispatcher;

  const outcomeFor = (id: string) =>
    prisma.announcementDelivery.updateMany.mock.calls
      .map((call: any[]) => call[0])
      .find((arg: any) => arg.where.id === id)?.data;

  beforeEach(() => {
    prisma = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      announcement: {
        findUnique: vi.fn().mockResolvedValue(ANN),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      announcementDelivery: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        groupBy: vi.fn().mockResolvedValue([
          { status: 'SENT', _count: { _all: 1 } },
          { status: 'SKIPPED', _count: { _all: 2 } },
        ]),
      },
      user: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'ok', email: 'ok@x.sa', fullName: 'سارة', status: 'ACTIVE', deletedAt: null, emailVerifiedAt: NOW },
          { id: 'off', email: 'off@x.sa', fullName: 'خالد', status: 'ACTIVE', deletedAt: null, emailVerifiedAt: NOW },
          { id: 'gone', email: 'g@x.sa', fullName: 'نورة', status: 'SUSPENDED', deletedAt: null, emailVerifiedAt: NOW },
        ]),
      },
    };
    mail = { isConfigured: true, send: vi.fn().mockResolvedValue(true) };
    lifecycle = {
      newsOptedOut: vi.fn().mockResolvedValue(new Set(['off'])),
      unsubscribeUrl: vi.fn().mockReturnValue('https://etra.sa/email/unsubscribe?token=t'),
    };
    announcements = {
      featuredCard: vi.fn().mockResolvedValue(null),
      dueScheduled: vi.fn().mockResolvedValue([]),
      publish: vi.fn(),
    };
    dispatcher = new AnnouncementDispatcher(prisma, mail, lifecycle, announcements);
  });

  it('يعيد فحص الأهلية وقت الإرسال ويرسل لمن بقي مؤهّلاً فقط', async () => {
    prisma.$queryRaw.mockResolvedValue([claimed('ok'), claimed('off'), claimed('gone')]);

    await expect(dispatcher.process()).resolves.toBe(3);

    expect(mail.send).toHaveBeenCalledTimes(1);
    expect(mail.send.mock.calls[0][0].to).toBe('ok@x.sa');
    expect(mail.send.mock.calls[0][0].text).toContain('إيقاف بريد الإعلانات');
    expect(outcomeFor('d-ok').status).toBe('SENT');
    expect(outcomeFor('d-off').status).toBe('SKIPPED');
    expect(outcomeFor('d-gone').status).toBe('SKIPPED');
    // العدّادات من الصندوق نفسه
    expect(prisma.announcement.updateMany).toHaveBeenCalledWith({
      where: { id: 'ann' },
      data: { emailedCount: 1, emailFailedCount: 0 },
    });
  });

  it('رفض المزوّد يعيد الجدولة، واستنفاد المحاولات يُفشل', async () => {
    mail.send.mockResolvedValue(false);
    prisma.$queryRaw.mockResolvedValue([claimed('ok', 1)]);
    await dispatcher.process();
    expect(outcomeFor('d-ok')).toMatchObject({ status: 'PENDING' });
    expect(outcomeFor('d-ok').nextAttemptAt).toBeInstanceOf(Date);

    prisma.announcementDelivery.updateMany.mockClear();
    prisma.$queryRaw.mockResolvedValue([claimed('ok', 3)]);
    await dispatcher.process();
    expect(outcomeFor('d-ok').status).toBe('FAILED');
  });

  it('خطأ ملتبس لا يُعاد — ربما وصلت الرسالة', async () => {
    mail.send.mockRejectedValue(new Error('timeout'));
    prisma.$queryRaw.mockResolvedValue([claimed('ok', 1)]);
    await dispatcher.process();
    expect(outcomeFor('d-ok').status).toBe('FAILED');
    expect(outcomeFor('d-ok').lastError).toContain('ربما وصلت');
  });

  it('لا يعمل بلا مزوّد بريد', async () => {
    mail.isConfigured = false;
    await expect(dispatcher.process()).resolves.toBe(0);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('المُجدوِل ينشر ما حان، ويعيد الفاشل مسودّةً بدل التكرار كل دقيقة', async () => {
    announcements.dueScheduled.mockResolvedValue([{ id: 'good' }, { id: 'bad' }]);
    announcements.publish.mockImplementation(async (id: string) => {
      if (id === 'bad') throw new Error('مزوّد البريد غير مضبوط');
    });

    await expect(dispatcher.publishDue(NOW)).resolves.toBe(1);
    expect(prisma.announcement.updateMany).toHaveBeenCalledWith({
      where: { id: 'bad', isPublished: false },
      data: { scheduledAt: null },
    });
  });
});
