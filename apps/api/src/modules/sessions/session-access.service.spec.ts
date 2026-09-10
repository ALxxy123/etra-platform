import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { SessionAccessService } from './session-access.service';

const NOW = new Date('2026-09-10T10:00:00.000Z');

const STUDENT = { id: 'student-1', role: 'STUDENT' } as never;
const OTHER_STUDENT = { id: 'student-2', role: 'STUDENT' } as never;
const MENTOR = { id: 'mentor-1', role: 'MENTOR' } as never;
const ADMIN = { id: 'admin-1', role: 'ADMIN' } as never;

function courseSession(overrides: Record<string, unknown> = {}) {
  return {
    id: 'session-1',
    mentorId: 'mentor-1',
    courseId: 'course-1',
    participants: [{ studentId: 'student-1', attended: true }],
    ...overrides,
  };
}

function build(session: unknown, activeStudents: string[] = ['student-1']) {
  const filterActiveCourseStudents = vi.fn(
    async (_courseId: string, ids: string[]) =>
      ids.filter((id) => activeStudents.includes(id)),
  );
  const repository = {
    findById: vi.fn().mockResolvedValue(session),
    filterActiveCourseStudents,
  };
  return {
    access: new SessionAccessService(repository as never),
    filterActiveCourseStudents,
  };
}

/**
 * سيناريو المراجعة: طالب حضر جلسة المعسكر ثم سُحب وصوله. صفّ حضوره يبقى
 * للتاريخ، فكان الحارس يقبله ويكشف الملخّص والتسجيل.
 */
describe('SessionAccessService.ensureCanView', () => {
  it('يرى المشارك جلسة معسكره ما دام تسجيله نشطاً', async () => {
    const { access, filterActiveCourseStudents } = build(courseSession());

    await expect(access.ensureCanView(STUDENT, 'session-1', NOW)).resolves.toMatchObject({
      id: 'session-1',
    });
    expect(filterActiveCourseStudents).toHaveBeenCalledWith(
      'course-1',
      ['student-1'],
      NOW,
    );
  });

  it('يرفض المسحوب وصوله وإن بقي صفّ حضوره', async () => {
    const { access } = build(courseSession(), []);

    await expect(access.ensureCanView(STUDENT, 'session-1', NOW)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('الجلسة الفردية بلا دورة لا تمرّ على فحص التسجيل', async () => {
    const { access, filterActiveCourseStudents } = build(
      courseSession({ courseId: null }),
      [],
    );

    await expect(access.ensureCanView(STUDENT, 'session-1', NOW)).resolves.toBeTruthy();
    expect(filterActiveCourseStudents).not.toHaveBeenCalled();
  });

  it('غير المشارك يُرفض قبل أي فحص تسجيل', async () => {
    const { access, filterActiveCourseStudents } = build(courseSession());

    await expect(
      access.ensureCanView(OTHER_STUDENT, 'session-1', NOW),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(filterActiveCourseStudents).not.toHaveBeenCalled();
  });

  it('المرشد صاحب الجلسة والأدمن يريانها بلا تسجيل', async () => {
    const { access, filterActiveCourseStudents } = build(courseSession(), []);

    await expect(access.ensureCanView(MENTOR, 'session-1', NOW)).resolves.toBeTruthy();
    await expect(access.ensureCanView(ADMIN, 'session-1', NOW)).resolves.toBeTruthy();
    expect(filterActiveCourseStudents).not.toHaveBeenCalled();
  });

  it('جلسة غير موجودة ⇒ 404', async () => {
    const { access } = build(null);

    await expect(access.ensureCanView(STUDENT, 'missing', NOW)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('SessionAccessService.ensureManage — بعد نقل المرشد', () => {
  it('المرشد السابق لا يدير جلسة انتقلت، والجديد يديرها', async () => {
    const moved = courseSession({ mentorId: 'mentor-2' });

    await expect(
      build(moved).access.ensureCanManage(MENTOR, 'session-1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      build(moved).access.ensureCanManage(
        { id: 'mentor-2', role: 'MENTOR' } as never,
        'session-1',
      ),
    ).resolves.toBeTruthy();
  });
});
