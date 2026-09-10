import { describe, expect, it, vi } from 'vitest';
import { SessionRemindersService } from './session-reminders.service';

const NOW = new Date('2026-12-07T10:00:00Z');

function session(overrides: Record<string, unknown> = {}) {
  return {
    id: 's-1',
    title: 'اليوم الأول',
    courseId: 'c-1',
    startAt: new Date('2026-12-08T09:00:00Z'),
    participants: [{ studentId: 'st-1' }, { studentId: 'st-2' }],
    course: { title: 'معسكر الذكاء الاصطناعي' },
    ...overrides,
  };
}

function build(
  byReminder: { dayBefore?: unknown[]; beforeStart?: unknown[] } = {},
  /** طلاب سُحب وصولهم — لا تسجيل نشط لهم في أي دورة. */
  revoked: string[] = [],
) {
  const findMany = vi.fn().mockImplementation(({ where }) =>
    Promise.resolve(
      where.remindedDayBeforeAt === null
        ? (byReminder.dayBefore ?? [])
        : (byReminder.beforeStart ?? []),
    ),
  );
  const enrollmentFindMany = vi.fn().mockImplementation(({ where }) =>
    Promise.resolve(
      (where.courseId.in as string[]).flatMap((courseId) =>
        (where.studentId.in as string[])
          .filter((studentId) => !revoked.includes(studentId))
          .map((studentId) => ({ courseId, studentId })),
      ),
    ),
  );
  const update = vi.fn().mockResolvedValue({});
  const create = vi.fn().mockResolvedValue({});
  const createForUsers = vi
    .fn()
    .mockImplementation((userIds: string[]) => Promise.resolve(userIds.length));
  const service = new SessionRemindersService(
    {
      liveSession: { findMany, update },
      enrollment: { findMany: enrollmentFindMany },
    } as never,
    { create, createForUsers } as never,
  );
  return { service, findMany, enrollmentFindMany, update, create, createForUsers };
}

describe('تذكيرات الجلسات', () => {
  it('يذكّر كل مشارك مرة، ويختم الجلسة حتى لا تتكرّر', async () => {
    const { service, update, createForUsers } = build({
      dayBefore: [session()],
    });

    await expect(service.dispatch(NOW)).resolves.toBe(2);

    // كتابة واحدة تحمل المشاركَين — لا صفّاً لكل طالب.
    expect(createForUsers).toHaveBeenCalledTimes(1);
    expect(createForUsers.mock.calls[0]![0]).toEqual(['st-1', 'st-2']);
    expect(update).toHaveBeenCalledWith({
      where: { id: 's-1' },
      data: { remindedDayBeforeAt: NOW },
    });
  });

  it('عدد كتابات الإشعارات يتبع عدد الجلسات لا عدد الطلاب', async () => {
    const many = Array.from({ length: 200 }, (_, i) => ({
      studentId: `st-${i}`,
    }));
    const { service, createForUsers } = build({
      dayBefore: [session({ participants: many })],
    });

    await expect(service.dispatch(NOW)).resolves.toBe(200);

    expect(createForUsers).toHaveBeenCalledTimes(1);
  });

  it('يبحث بعتبة لا بنافذة — فيلتقط ما فات بعد تعطّل الخادم', async () => {
    const { service, findMany } = build();

    await service.dispatch(NOW);

    const dayBefore = findMany.mock.calls[0]![0].where;
    // «تبدأ بعد الآن وخلال ٢٤ ساعة» لا «بعد ٢٤ ساعة ± دقائق»
    expect(dayBefore.startAt.gt).toEqual(NOW);
    expect(dayBefore.startAt.lte).toEqual(new Date('2026-12-08T10:00:00Z'));
    expect(dayBefore.remindedDayBeforeAt).toBeNull();
    // ولا يذكّر بجلسة ملغاة
    expect(dayBefore.status).toBe('SCHEDULED');
  });

  it('يستعمل أفق ربع ساعة للتذكير الثاني', async () => {
    const { service, findMany } = build();

    await service.dispatch(NOW);

    const beforeStart = findMany.mock.calls[1]![0].where;
    expect(beforeStart.startAt.lte).toEqual(new Date('2026-12-07T10:15:00Z'));
    expect(beforeStart.remindedBeforeStartAt).toBeNull();
  });

  it('يذكر اسم المعسكر مع اسم الجلسة', async () => {
    const { service, createForUsers } = build({ dayBefore: [session()] });

    await service.dispatch(NOW);

    expect(createForUsers.mock.calls[0]![1].message).toContain(
      'معسكر الذكاء الاصطناعي',
    );
    expect(createForUsers.mock.calls[0]![1].message).toContain('اليوم الأول');
  });

  it('يعمل مع جلسة بلا معسكر (إرشاد فردي)', async () => {
    const { service, createForUsers } = build({
      dayBefore: [session({ course: null, courseId: null, participants: [{ studentId: 'st-1' }] })],
    });

    await expect(service.dispatch(NOW)).resolves.toBe(1);
    expect(createForUsers.mock.calls[0]![1].message).toContain('اليوم الأول');
  });

  it('لا يذكّر مَن سُحب وصوله وإن بقي صفّ مشاركته', async () => {
    // صفّ المشاركة يبقى بعد السحب لمن حضر أو حين تفشل مزامنة السجلّ بصمت.
    const { service, createForUsers, enrollmentFindMany } = build(
      { dayBefore: [session()] },
      ['st-2'],
    );

    await expect(service.dispatch(NOW)).resolves.toBe(1);
    expect(createForUsers.mock.calls[0]![0]).toEqual(['st-1']);
    // استعلام واحد للدفعة كلّها بتعريف «النشط» الموحّد.
    expect(enrollmentFindMany).toHaveBeenCalledTimes(1);
    expect(enrollmentFindMany.mock.calls[0]![0].where).toMatchObject({
      deletedAt: null,
      status: { in: ['ACTIVE', 'COMPLETED'] },
    });
  });

  it('لا يستعلم عن التسجيلات لجلسات فردية بلا دورة', async () => {
    const { service, enrollmentFindMany } = build({
      dayBefore: [session({ course: null, courseId: null })],
    });

    await service.dispatch(NOW);
    expect(enrollmentFindMany).not.toHaveBeenCalled();
  });

  it('لا يفعل شيئاً حين لا جلسات مستحقّة', async () => {
    const { service, createForUsers, update } = build();

    await expect(service.dispatch(NOW)).resolves.toBe(0);
    expect(createForUsers).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });
});
