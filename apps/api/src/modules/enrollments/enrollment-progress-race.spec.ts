import { BadRequestException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EnrollmentsService } from './enrollments.service';

type EnrollmentFilter = {
  id?: string;
  status?: string | { in?: string[]; not?: string };
  deletedAt?: Date | null;
  expiresAt?: null | { gt: Date };
  OR?: EnrollmentFilter[];
};

function setup() {
  const row = {
    id: 'enrollment', status: 'ACTIVE', progressPercent: 0,
    deletedAt: null as Date | null, expiresAt: null as Date | null,
    completedAt: null as Date | null,
  };
  const matches = (where: EnrollmentFilter): boolean => {
    if (where.id && where.id !== row.id) return false;
    if (where.deletedAt === null && row.deletedAt !== null) return false;
    if (typeof where.status === 'string' && where.status !== row.status) return false;
    if (typeof where.status === 'object') {
      if (where.status.in && !where.status.in.includes(row.status)) return false;
      if (where.status.not === row.status) return false;
    }
    if (where.expiresAt === null && row.expiresAt !== null) return false;
    if (where.expiresAt && (!row.expiresAt || row.expiresAt <= where.expiresAt.gt)) return false;
    return !where.OR || where.OR.some(matches);
  };
  const write = vi.fn(async ({ where, data }: { where: EnrollmentFilter; data: Partial<typeof row> }) => {
    if (!matches(where)) return { count: 0 };
    Object.assign(row, data);
    return { count: 1 };
  });
  const certificate = { dispatch: vi.fn().mockResolvedValue(undefined) };
  const badges = { dispatch: vi.fn().mockResolvedValue(undefined) };
  const realtime = { emitToUser: vi.fn() };
  const prisma = {
    enrollment: {
      findUnique: vi.fn(async () => ({
        ...row, course: { kind: 'BOOTCAMP', status: 'PUBLISHED', deletedAt: null },
      })),
      // Keep the old unguarded API available so the regression fails on behavior.
      update: vi.fn(async ({ data }: { data: Partial<typeof row> }) => Object.assign(row, data)),
      updateMany: write,
    },
    lesson: {
      findFirst: vi.fn().mockResolvedValue({ id: 'lesson', durationSeconds: 0, module: { courseId: 'course' } }),
      count: vi.fn().mockResolvedValue(1),
    },
    lessonProgress: {
      findUnique: vi.fn().mockResolvedValue(null),
      upsert: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      count: vi.fn().mockResolvedValue(1),
    },
    payment: { findFirst: vi.fn().mockResolvedValue(null) },
    accessGrant: { findFirst: vi.fn().mockResolvedValue(null) },
    course: { findUnique: vi.fn().mockResolvedValue({ isFree: false, price: 100, deletedAt: null }) },
    $executeRaw: vi.fn().mockResolvedValue(1),
    $transaction: vi.fn(async (arg: unknown): Promise<unknown> =>
      typeof arg === 'function' ? arg(prisma) : Promise.all(arg as Promise<unknown>[]),
    ),
  };
  const service = new EnrollmentsService(
    prisma as never, {} as never, realtime as never, certificate as never,
    {
      removeStudentFromCourseSessions: vi.fn().mockResolvedValue(0),
      syncQuietly: vi.fn(async (_context, run) => run()),
    } as never,
    badges as never, {} as never,
  );
  const complete = () => service.updateLessonProgress('student', {
    lessonId: 'lesson', watchedSeconds: 0, completed: true,
  });
  return { row, prisma, service, complete, certificate, badges, realtime };
}

describe('lesson progress live enrollment write boundary', () => {
  afterEach(() => vi.useRealTimers());

  it('does not resurrect enrollment or emit completion after a concurrent refund', async () => {
    const fixture = setup();
    fixture.prisma.lessonProgress.count.mockImplementationOnce(async () => {
      await fixture.service.revokeAfterRefund('student', 'course', 'refunded-payment');
      return 1;
    });
    await expect(fixture.complete()).rejects.toBeInstanceOf(BadRequestException);
    expect(fixture.row).toMatchObject({ status: 'CANCELLED', progressPercent: 0, completedAt: null });
    expect(fixture.certificate.dispatch).not.toHaveBeenCalled();
    expect(fixture.badges.dispatch).not.toHaveBeenCalled();
    expect(fixture.realtime.emitToUser).not.toHaveBeenCalled();
  });

  it.each(['expiry', 'deletion'] as const)('rejects completion when %s occurs after the initial access check', async (boundary) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-16T10:00:00Z'));
    const fixture = setup();
    fixture.row.expiresAt = new Date(Date.now() + 1_000);
    fixture.prisma.lessonProgress.count.mockImplementationOnce(async () => {
      if (boundary === 'expiry') vi.setSystemTime(new Date(Date.now() + 1_000));
      else fixture.row.deletedAt = new Date();
      return 1;
    });
    await expect(fixture.complete()).rejects.toBeInstanceOf(BadRequestException);
    expect(fixture.row).toMatchObject({ status: 'ACTIVE', progressPercent: 0, completedAt: null });
    expect(fixture.certificate.dispatch).not.toHaveBeenCalled();
    expect(fixture.badges.dispatch).not.toHaveBeenCalled();
    expect(fixture.realtime.emitToUser).not.toHaveBeenCalled();
  });

  it('completes a live enrollment and issues rewards once across repeated saves', async () => {
    const fixture = setup();
    await expect(fixture.complete()).resolves.toEqual({ completed: true, progressPercent: 100 });
    const completedAt = fixture.row.completedAt;
    await expect(fixture.complete()).resolves.toEqual({ completed: true, progressPercent: 100 });
    expect(fixture.row).toMatchObject({ status: 'COMPLETED', completedAt });
    expect(fixture.certificate.dispatch).toHaveBeenCalledOnce();
    expect(fixture.badges.dispatch).toHaveBeenCalledTimes(3);
  });

  it('issues completion rewards once when two requests both read ACTIVE', async () => {
    const fixture = setup();
    let resume!: () => void;
    const gate = new Promise<void>((resolve) => { resume = resolve; });
    let entered!: () => void;
    const paused = new Promise<void>((resolve) => { entered = resolve; });
    fixture.prisma.lessonProgress.count.mockImplementationOnce(async () => {
      entered();
      await gate;
      return 1;
    });
    const first = fixture.complete();
    await paused;
    try {
      await expect(fixture.complete()).resolves.toEqual({ completed: true, progressPercent: 100 });
    } finally {
      resume();
    }
    await expect(first).resolves.toEqual({ completed: true, progressPercent: 100 });
    expect(fixture.certificate.dispatch).toHaveBeenCalledOnce();
    expect(fixture.badges.dispatch).toHaveBeenCalledTimes(3);
  });
});
