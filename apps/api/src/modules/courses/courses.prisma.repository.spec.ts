import { describe, expect, it, vi } from 'vitest';
import {
  PrismaCoursesRepository,
  futureCourseSessionsWhere,
  handoverEnrollmentsWhere,
} from './courses.prisma.repository';

const NOW = new Date('2026-09-10T10:00:00.000Z');

/**
 * سيناريو المراجعة: الأدمن نقل المعسكر إلى مرشد جديد، فانتقل الطلاب وبقيت
 * الجلسات عند القديم — الجديد يُرفض بـ٤٠٣ حين يديرها والقديم يبقى مسموحاً.
 */
describe('شروط نقل المرشد', () => {
  it('التسجيلات: من كان مع السابق أو بلا مرشد، لا الإسناد الفردي لثالث', () => {
    expect(handoverEnrollmentsWhere('c-1', 'm-old')).toEqual({
      courseId: 'c-1',
      OR: [{ mentorId: 'm-old' }, { mentorId: null }],
    });
  });

  it('الجلسات: المجدولة التي لم تنتهِ وحدها — الماضية تبقى لمن قدّمها', () => {
    expect(futureCourseSessionsWhere('c-1', 'm-new', NOW)).toEqual({
      courseId: 'c-1',
      deletedAt: null,
      status: 'SCHEDULED',
      endAt: { gt: NOW },
      mentorId: { not: 'm-new' },
    });
  });
});

describe('PrismaCoursesRepository.updateWithMentorHandover', () => {
  function build(beforeMentorId: string | null) {
    const tx = {
      course: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({ mentorId: beforeMentorId }),
        update: vi.fn().mockResolvedValue({ id: 'c-1' }),
      },
      enrollment: { updateMany: vi.fn().mockResolvedValue({ count: 4 }) },
      liveSession: { updateMany: vi.fn().mockResolvedValue({ count: 3 }) },
    };
    const prisma = {
      $transaction: vi.fn((run: (client: typeof tx) => unknown) => run(tx)),
    };
    return { tx, repository: new PrismaCoursesRepository(prisma as never) };
  }

  it('ينقل التسجيلات والجلسات القادمة في المعاملة نفسها', async () => {
    const { tx, repository } = build('m-old');

    const result = await repository.updateWithMentorHandover('c-1', {}, 'm-new');

    expect(result.moved).toEqual({ enrollments: 4, sessions: 3 });
    expect(tx.enrollment.updateMany).toHaveBeenCalledWith({
      where: handoverEnrollmentsWhere('c-1', 'm-old'),
      data: { mentorId: 'm-new' },
    });
    expect(tx.liveSession.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        courseId: 'c-1',
        status: 'SCHEDULED',
        deletedAt: null,
      }),
      data: { mentorId: 'm-new' },
    });
  });

  it('إلغاء الإسناد لا يمسّ الجلسات — mentorId فيها إلزامي', async () => {
    const { tx, repository } = build('m-old');

    const result = await repository.updateWithMentorHandover('c-1', {}, null);

    expect(tx.enrollment.updateMany).toHaveBeenCalled();
    expect(tx.liveSession.updateMany).not.toHaveBeenCalled();
    expect(result.moved.sessions).toBe(0);
  });

  it('المرشد نفسه: لا نقل ولا كتابة زائدة', async () => {
    const { tx, repository } = build('m-same');

    const result = await repository.updateWithMentorHandover('c-1', {}, 'm-same');

    expect(tx.enrollment.updateMany).not.toHaveBeenCalled();
    expect(tx.liveSession.updateMany).not.toHaveBeenCalled();
    expect(result.moved).toEqual({ enrollments: 0, sessions: 0 });
  });
});

describe('PrismaCoursesRepository.earliestActiveTimedEnrollmentExpiry', () => {
  it('يطلب أقل expiresAt لتسجيل حالي مؤقت ويستبعد legacy null', async () => {
    const expiresAt = new Date('2026-11-10T10:00:00.000Z');
    const aggregate = vi.fn().mockResolvedValue({ _min: { expiresAt } });
    const repository = new PrismaCoursesRepository({ enrollment: { aggregate } } as never);

    await expect(
      repository.earliestActiveTimedEnrollmentExpiry('course-1', NOW),
    ).resolves.toEqual(expiresAt);
    expect(aggregate).toHaveBeenCalledWith({
      where: expect.objectContaining({
        courseId: 'course-1',
        deletedAt: null,
        status: { in: ['ACTIVE', 'COMPLETED'] },
        expiresAt: { gt: NOW },
      }),
      _min: { expiresAt: true },
    });
  });
});
