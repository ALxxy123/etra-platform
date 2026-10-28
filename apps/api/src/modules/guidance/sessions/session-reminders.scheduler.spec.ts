import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../database/prisma/prisma.service';
import type { NotificationsService } from '../../notifications/notifications.service';
import type { GuidanceAvailabilityService } from '../core/guidance-availability.service';
import { GuidanceSessionRemindersScheduler } from './session-reminders.scheduler';

const NOW = new Date('2026-10-26T09:00:00.000Z');
const HOUR = 3_600_000;
const SESSION = '11111111-1111-4111-8111-111111111111';
const ENROLLMENT = '22222222-2222-4222-8222-222222222222';
const SLOT = '33333333-3333-4333-8333-333333333333';
const START = new Date(NOW.getTime() + 4 * HOUR);
const END = new Date(START.getTime() + HOUR / 2);

function fixture() {
  const session = {
    id: SESSION,
    enrollmentId: ENROLLMENT,
    mentorId: 'mentor-1',
    slotId: SLOT,
    rescheduleCount: 0,
    purpose: 'DIAGNOSIS',
    startAt: START,
    endAt: END,
    slot: { startAt: START, endAt: END },
    enrollment: { userId: 'student-1', endsAt: null as Date | null, track: { title: 'تطوير Backend' } },
  };
  const persisted = new Map<string, unknown>();
  const prisma = {
    guidanceSession: {
      findMany: vi.fn().mockResolvedValue([{ id: SESSION }]),
      findFirst: vi.fn().mockImplementation(async () => session),
    },
    guidanceMentorAssignment: { findFirst: vi.fn().mockResolvedValue({ id: 'assignment-1' }) },
    notification: {
      createMany: vi.fn().mockImplementation(async ({ data }: { data: { dedupeKey: string }[] }) => {
        let count = 0;
        for (const notice of data) {
          if (persisted.has(notice.dedupeKey)) continue;
          persisted.set(notice.dedupeKey, notice);
          count += 1;
        }
        return { count };
      }),
    },
    $queryRaw: vi.fn().mockResolvedValue([{ id: SESSION }]),
    $transaction: vi.fn(),
  };
  // Serializes fake transactions. Real cross-connection locking is covered by the DB integration test.
  let pending: Promise<unknown> = Promise.resolve();
  prisma.$transaction.mockImplementation((work: (tx: typeof prisma) => Promise<unknown>) => {
    const result = pending.then(() => work(prisma));
    pending = result.catch(() => undefined);
    return result;
  });
  const notifications = { create: vi.fn().mockResolvedValue(undefined) };
  const availability = { isAvailable: vi.fn().mockResolvedValue(true) };
  const make = () => new GuidanceSessionRemindersScheduler(
    prisma as unknown as PrismaService,
    notifications as unknown as NotificationsService,
    availability as unknown as GuidanceAvailabilityService,
  );
  return { session, persisted, prisma, notifications, availability, scheduler: make(), make };
}

afterEach(() => vi.useRealTimers());

describe('تذكير جلسات الإرشاد', () => {
  it('المفتاح المطفأ يمنع القراءة والكتابة حتى عند استدعاء run مباشرة', async () => {
    const f = fixture();
    f.availability.isAvailable.mockResolvedValue(false);
    expect(await f.scheduler.run(NOW)).toBe(0);
    expect(f.prisma.guidanceSession.findMany).not.toHaveBeenCalled();
    expect(f.prisma.notification.createMany).not.toHaveBeenCalled();
  });

  it('يحدد نافذة الـ24 ساعة، ويعيد فحص الحالة والهوية والموعد قبل تذكير التشخيص', async () => {
    const f = fixture();
    expect(await f.scheduler.run(NOW)).toBe(1);
    expect(f.prisma.guidanceSession.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { status: 'BOOKED', startAt: { gt: NOW, lte: new Date(NOW.getTime() + 24 * HOUR) } },
    }));
    expect(f.prisma.guidanceSession.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        status: 'BOOKED',
        cancelledAt: null,
        slot: { cancelledAt: null },
        enrollment: {
          status: { in: ['DIAGNOSIS', 'ACTIVE'] }, cancelledAt: null,
          user: { status: 'ACTIVE', deletedAt: null },
        },
        mentor: { status: 'ACTIVE', user: { role: 'MENTOR', status: 'ACTIVE', deletedAt: null } },
      }),
    }));
    const notice = f.notifications.create.mock.calls[0]![0];
    expect(notice).toMatchObject({
      userId: 'student-1', type: 'SYSTEM',
      dedupeKey: `guidance-session:${SESSION}:reminder:${SLOT}:0`,
      data: { enrollmentId: ENROLLMENT, sessionId: SESSION, slotId: SLOT, startsAt: START.toISOString(), rescheduleCount: 0 },
    });
    expect(notice.message).toContain('توقيت الرياض');
    expect(JSON.stringify(notice)).not.toMatch(/meetingUrl|internalNotes/);
    expect(f.persisted.size).toBe(1);
  });

  it('التشغيل المتكرر والمثيلان المتزامنان يحفظان إشعاراً واحداً ويبثانه مرة', async () => {
    const f = fixture();
    const counts = await Promise.all([f.scheduler.run(NOW), f.make().run(NOW)]);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(1);
    expect(await f.scheduler.run(NOW)).toBe(0);
    expect(f.persisted.size).toBe(1);
    expect(f.notifications.create).toHaveBeenCalledTimes(1);
    const query = f.prisma.$queryRaw.mock.calls[0]![0] as TemplateStringsArray;
    expect(query.join('')).toContain('FOR UPDATE');
  });

  it.each(['cancelled', 'rescheduled outside window', 'inactive enrollment', 'suspended account'])('%s بين اختيار المرشح وقفل الصف لا ينتج تذكيراً', async () => {
    const f = fixture();
    f.prisma.guidanceSession.findFirst.mockResolvedValue(null);
    expect(await f.scheduler.run(NOW)).toBe(0);
    expect(f.prisma.notification.createMany).not.toHaveBeenCalled();
  });

  it('عدم تطابق الموعد الأصلي مع الجلسة يمنع تذكيراً قديماً', async () => {
    const f = fixture();
    f.session.slot.startAt = new Date(START.getTime() + HOUR);
    expect(await f.scheduler.run(NOW)).toBe(0);
    expect(f.persisted.size).toBe(0);
  });

  it('انتهاء المدة عند بداية الجلسة يمنع التذكير ولو لم تعمل مهمة الانتهاء بعد', async () => {
    const f = fixture();
    f.session.enrollment.endsAt = START;
    expect(await f.scheduler.run(NOW)).toBe(0);
    expect(f.persisted.size).toBe(0);
  });

  it('سحب تعيين المرشد يمنع تذكير الموعد القديم', async () => {
    const f = fixture();
    f.prisma.guidanceMentorAssignment.findFirst.mockResolvedValue(null);
    expect(await f.scheduler.run(NOW)).toBe(0);
    expect(f.persisted.size).toBe(0);
  });

  it('تغيير الموعد يتيح تذكيراً جديداً لهويته الجديدة دون إعادة القديم', async () => {
    const f = fixture();
    expect(await f.scheduler.run(NOW)).toBe(1);
    f.session.slotId = '44444444-4444-4444-8444-444444444444';
    f.session.rescheduleCount = 1;
    expect(await f.scheduler.run(NOW)).toBe(1);
    expect(await f.scheduler.run(NOW)).toBe(0);
    expect(f.persisted.size).toBe(2);
  });

  it('تعطل البث لا يفقد الإشعار المحفوظ ولا يعيد إنشاؤه', async () => {
    const f = fixture();
    f.notifications.create.mockRejectedValue(new Error('realtime unavailable'));
    expect(await f.scheduler.run(NOW)).toBe(1);
    expect(await f.scheduler.run(NOW)).toBe(0);
    expect(f.persisted.size).toBe(1);
  });

  it('الحفظ الفاشل يعاد في التشغيل التالي بلا تسجيل نجاح وهمي', async () => {
    const f = fixture();
    f.prisma.notification.createMany.mockRejectedValueOnce(new Error('database unavailable'));
    await expect(f.scheduler.run(NOW)).rejects.toThrow('database unavailable');
    expect(f.persisted.size).toBe(0);
    expect(await f.scheduler.run(NOW)).toBe(1);
  });

  it('يقرأ ما بعد أول 200 مرشح ولا يجوع المواعيد التالية', async () => {
    const f = fixture();
    f.prisma.guidanceSession.findMany
      .mockResolvedValueOnce(Array.from({ length: 200 }, (_, n) => ({ id: `session-${n}` })))
      .mockResolvedValueOnce([{ id: SESSION }]);
    f.prisma.guidanceSession.findFirst.mockImplementation(async ({ where }: { where: { id: string } }) => where.id === SESSION ? f.session : null);
    expect(await f.scheduler.run(NOW)).toBe(1);
    expect(f.prisma.guidanceSession.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({ cursor: { id: 'session-199' }, skip: 1 }));
  });

  it('المفتاح المطفأ أثناء الدفعة يوقف بقية المرشحين', async () => {
    const f = fixture();
    f.availability.isAvailable.mockResolvedValueOnce(true).mockResolvedValue(false);
    expect(await f.scheduler.run(NOW)).toBe(0);
    expect(f.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('tick يستعمل الساعة المحددة ويمنع تشغيلين متداخلين في المثيل نفسه', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const f = fixture();
    const run = vi.spyOn(f.scheduler, 'run');
    await Promise.all([f.scheduler.tick(), f.scheduler.tick()]);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(NOW);
    expect(f.persisted.size).toBe(1);
  });
});
