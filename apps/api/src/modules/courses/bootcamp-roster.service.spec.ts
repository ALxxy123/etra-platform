import { describe, expect, it, vi } from 'vitest';
import { BootcampRosterService } from './bootcamp-roster.service';

function service(overrides: Record<string, unknown> = {}) {
  const prisma = {
    liveSession: { findMany: vi.fn().mockResolvedValue([]) },
    enrollment: { findMany: vi.fn().mockResolvedValue([]) },
    sessionParticipant: {
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    ...overrides,
  };
  return { prisma, roster: new BootcampRosterService(prisma as never) };
}

describe('BootcampRosterService — إدراج المشاركين', () => {
  it('يُدرج الطالب في كل جلسات المعسكر عند التسجيل', async () => {
    const { prisma, roster } = service();
    prisma.liveSession.findMany.mockResolvedValue([
      { id: 'session-1' },
      { id: 'session-2' },
    ]);
    prisma.sessionParticipant.createMany.mockResolvedValue({ count: 2 });

    const count = await roster.addStudentToCourseSessions('course-1', 'student-1');

    expect(count).toBe(2);
    expect(prisma.sessionParticipant.createMany).toHaveBeenCalledWith({
      data: [
        { sessionId: 'session-1', studentId: 'student-1' },
        { sessionId: 'session-2', studentId: 'student-1' },
      ],
      // اللاأثرية بالتكرار مبنيّة على القيد لا على فحص مسبق.
      skipDuplicates: true,
    });
  });

  it('لا يكتب شيئاً لمعسكر بلا جلسات', async () => {
    const { prisma, roster } = service();

    await roster.addStudentToCourseSessions('course-1', 'student-1');

    expect(prisma.sessionParticipant.createMany).not.toHaveBeenCalled();
  });

  it('يُدرج كل المسجّلين في جلسة جديدة', async () => {
    const { prisma, roster } = service();
    prisma.enrollment.findMany.mockResolvedValue([
      { studentId: 'student-1' },
      { studentId: 'student-2' },
    ]);
    prisma.sessionParticipant.createMany.mockResolvedValue({ count: 2 });

    await roster.addEnrolledToSession('session-9', 'course-1');

    // الملغى والمحذوف والمنتهية صلاحيته لا يدخلون السجلّ.
    expect(prisma.enrollment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          courseId: 'course-1',
          deletedAt: null,
          status: { in: ['ACTIVE', 'COMPLETED'] },
          OR: expect.arrayContaining([{ expiresAt: null }]),
        }),
      }),
    );
    expect(prisma.sessionParticipant.createMany).toHaveBeenCalledWith({
      data: [
        { sessionId: 'session-9', studentId: 'student-1' },
        { sessionId: 'session-9', studentId: 'student-2' },
      ],
      skipDuplicates: true,
    });
  });
});

describe('BootcampRosterService — سحب الوصول عند الاسترداد', () => {
  /**
   * أهمّ قاعدة في الملف: حذف صفّ حضر صاحبه يزوّر التاريخ ويُفسد شاشة مشاركي
   * المرشد إن أعاد الطالب الشراء. يُسحب ما هو آتٍ، ويبقى ما مضى.
   */
  it('يحذف الجلسات المجدولة وحدها ولا يمسّ صفّاً بحضور مرصود', async () => {
    const { prisma, roster } = service();

    await roster.removeStudentFromCourseSessions('course-1', 'student-1');

    expect(prisma.sessionParticipant.deleteMany).toHaveBeenCalledWith({
      where: {
        studentId: 'student-1',
        attended: false,
        session: { courseId: 'course-1', status: 'SCHEDULED', deletedAt: null },
      },
    });
  });
});

describe('BootcampRosterService.syncQuietly', () => {
  /**
   * التسجيل والاسترداد يقعان بعد أخذ المال أو ردّه؛ فشل مزامنة السجلّ يجب
   * ألّا يُسقط أياً منهما.
   */
  it('يبتلع الخطأ ولا يُفشل المسار المستدعي', async () => {
    const { roster } = service();

    await expect(
      roster.syncQuietly('اختبار', () => Promise.reject(new Error('db down'))),
    ).resolves.toBeUndefined();
  });

  it('يمرّر النجاح بلا تدخّل', async () => {
    const { roster } = service();
    const run = vi.fn().mockResolvedValue(3);

    await roster.syncQuietly('اختبار', run);

    expect(run).toHaveBeenCalledOnce();
  });
});
