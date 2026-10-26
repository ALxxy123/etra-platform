import type { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { isCurrentSessionReminder, sessionReminderMetadata } from './session-reminder-validity';

const NOW = new Date('2026-10-26T10:00:00.000Z');
const data = {
  enrollmentId: '11111111-1111-4111-8111-111111111111',
  sessionId: '22222222-2222-4222-8222-222222222222',
  slotId: '33333333-3333-4333-8333-333333333333',
  rescheduleCount: 1,
  startsAt: '2026-10-27T10:00:00.000Z',
};

describe('صلاحية تذكير الجلسة المؤجّل', () => {
  it('هوية محددة فقط، بمعرّفات صحيحة وتاريخ صالح وعدد نقل غير سالب', () => {
    expect(sessionReminderMetadata({ ...data, meetingUrl: 'secret' })).toEqual(data);
    for (const partial of [
      null, {}, { ...data, sessionId: '../admin' }, { ...data, enrollmentId: '' },
      { ...data, slotId: 'wrong' }, { ...data, startsAt: 'not a date' },
      { ...data, rescheduleCount: -1 }, { ...data, rescheduleCount: 0.5 },
    ]) expect(sessionReminderMetadata(partial)).toBeNull();
  });

  function fixture() {
    const endAt = new Date('2026-10-27T10:30:00.000Z');
    const session = { id: data.sessionId, mentorId: 'mentor', endAt, slot: { endAt }, enrollment: { endsAt: null as Date | null } };
    const db = {
      guidanceSession: { findFirst: vi.fn().mockResolvedValue(session) },
      guidanceMentorAssignment: { findFirst: vi.fn().mockResolvedValue({ id: 'assignment' }) },
    };
    const check = (now = NOW) => isCurrentSessionReminder(db as unknown as Prisma.TransactionClient, data, 'student', now);
    return { db, session, check };
  }

  it('يتحقق من صاحب الاشتراك والموعد ورقم النقل والاشتراك والمرشد عند الإرسال', async () => {
    const f = fixture();
    expect(await f.check()).toBe(true);
    expect(f.db.guidanceSession.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: data.sessionId, slotId: data.slotId, enrollmentId: data.enrollmentId,
        rescheduleCount: 1, startAt: new Date(data.startsAt), status: 'BOOKED', cancelledAt: null,
        enrollment: expect.objectContaining({ userId: 'student', status: { in: ['DIAGNOSIS', 'ACTIVE'] } }),
        slot: { startAt: new Date(data.startsAt), cancelledAt: null },
      }),
    }));
    expect(f.db.guidanceMentorAssignment.findFirst).toHaveBeenCalledWith({
      where: { enrollmentId: data.enrollmentId, mentorId: 'mentor', status: 'ACTIVE' }, select: { id: true },
    });
  });

  it('لا تذكير بعد بدء الجلسة حتى عند اللحظة نفسها', async () => {
    const f = fixture();
    expect(await f.check(new Date(data.startsAt))).toBe(false);
    expect(f.db.guidanceSession.findFirst).not.toHaveBeenCalled();
  });

  it('جلسة ملغاة أو منقولة أو منسوبة لطالب آخر لا تعود من الاستعلام المقيّد', async () => {
    const f = fixture();
    f.db.guidanceSession.findFirst.mockResolvedValue(null);
    expect(await f.check()).toBe(false);
    expect(f.db.guidanceMentorAssignment.findFirst).not.toHaveBeenCalled();
  });

  it('انتهاء الاشتراك أو تغير مدة الموعد أو سحب الإسناد يلغي التذكير القديم', async () => {
    const f = fixture();
    f.session.enrollment.endsAt = new Date(data.startsAt);
    expect(await f.check()).toBe(false);
    f.session.enrollment.endsAt = null;
    f.session.slot.endAt = new Date('2026-10-27T11:00:00.000Z');
    expect(await f.check()).toBe(false);
    f.session.slot.endAt = f.session.endAt;
    f.db.guidanceMentorAssignment.findFirst.mockResolvedValue(null);
    expect(await f.check()).toBe(false);
  });
});
