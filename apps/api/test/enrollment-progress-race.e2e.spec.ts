import { randomUUID } from 'node:crypto';
import { BadRequestException, type INestApplication } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { EnrollmentsService } from '../src/modules/enrollments/enrollments.service';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema } from './e2e-setup';

const suite = hasTestDatabase ? describe : describe.skip;

suite('persisted enrollment progress concurrency boundary', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let sequence = 0;

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
  }, 180_000);
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => { await app?.close(); });

  async function fixture() {
    const name = `progress-race-${++sequence}`;
    const student = await prisma.user.create({ data: {
      email: `${name}@etra.test`, passwordHash: 'x', fullName: name, role: 'STUDENT',
    } });
    const course = await prisma.course.create({ data: {
      // Paid: since 1.40.0 a free bootcamp is itself an access source, so a
      // refund there legitimately keeps access (F-03).
      title: name, slug: name, kind: 'BOOTCAMP', deliveryMode: 'RECORDED',
      isFree: false, price: 100, status: 'PUBLISHED',
    } });
    const module = await prisma.module.create({ data: { title: name, courseId: course.id } });
    const lesson = await prisma.lesson.create({ data: { title: name, moduleId: module.id, durationSeconds: 0 } });
    const enrollment = await prisma.enrollment.create({ data: { studentId: student.id, courseId: course.id } });
    const certificate = { dispatch: vi.fn().mockResolvedValue(undefined) };
    const badges = { dispatch: vi.fn().mockResolvedValue(undefined) };
    const realtime = { emitToUser: vi.fn() };
    const service = new EnrollmentsService(
      prisma, {} as never, realtime as never, certificate as never,
      {
        removeStudentFromCourseSessions: vi.fn().mockResolvedValue(0),
        syncQuietly: vi.fn(async (_context, run) => run()),
      } as never,
      badges as never, {} as never,
    );
    const complete = () => service.updateLessonProgress(student.id, {
      lessonId: lesson.id, watchedSeconds: 0, completed: true,
    });
    return { student, course, enrollment, service, complete, certificate, badges, realtime };
  }

  // Pause after the real enrollment read/access check. The new lesson has no
  // progress yet; all writes (including conditional mutations) use real SQL.
  function pauseAfterAccessCheck() {
    let resume!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>((resolve) => { resume = resolve; });
    const paused = new Promise<void>((resolve) => { entered = resolve; });
    vi.spyOn(prisma.lessonProgress, 'findUnique').mockImplementationOnce(async () => {
      entered();
      await gate;
      return null;
    });
    return { paused, resume };
  }

  it.each(['refund', 'expiry', 'deletion', 'course removal'] as const)(
    'rejects an in-flight completion after %s without restoring access or dispatching rewards',
    async (boundary) => {
      const f = await fixture();
      const gate = pauseAfterAccessCheck();
      const request = f.complete();
      const result = expect(request).rejects.toBeInstanceOf(BadRequestException);
      await gate.paused;
      try {
        if (boundary === 'refund') {
          await f.service.revokeAfterRefund(f.student.id, f.course.id, randomUUID());
        } else if (boundary === 'course removal') {
          await prisma.course.update({ where: { id: f.course.id }, data: { deletedAt: new Date() } });
        } else {
          await prisma.enrollment.update({ where: { id: f.enrollment.id }, data:
            boundary === 'expiry' ? { expiresAt: new Date(Date.now() - 1) } : { deletedAt: new Date() },
          });
        }
      } finally {
        gate.resume();
      }
      await result;
      expect(await prisma.enrollment.findUniqueOrThrow({ where: { id: f.enrollment.id } }))
        .toMatchObject({ status: boundary === 'refund' ? 'CANCELLED' : 'ACTIVE', progressPercent: 0, completedAt: null });
      expect(f.certificate.dispatch).not.toHaveBeenCalled();
      expect(f.badges.dispatch).not.toHaveBeenCalled();
      expect(f.realtime.emitToUser).not.toHaveBeenCalled();
    },
  );

  it('completes live access once across overlapping ACTIVE reads and repeated saves', async () => {
    const f = await fixture();
    const gate = pauseAfterAccessCheck();
    const first = f.complete();
    await gate.paused;
    try {
      await expect(f.complete()).resolves.toEqual({ completed: true, progressPercent: 100 });
    } finally {
      gate.resume();
    }
    await expect(first).resolves.toEqual({ completed: true, progressPercent: 100 });
    const row = await prisma.enrollment.findUniqueOrThrow({ where: { id: f.enrollment.id } });
    expect(row).toMatchObject({ status: 'COMPLETED', progressPercent: 100, completedAt: expect.any(Date) });
    await expect(f.complete()).resolves.toEqual({ completed: true, progressPercent: 100 });
    expect((await prisma.enrollment.findUniqueOrThrow({ where: { id: row.id } })).completedAt).toEqual(row.completedAt);
    expect(f.certificate.dispatch).toHaveBeenCalledOnce();
    expect(f.badges.dispatch).toHaveBeenCalledTimes(3);
  });
});
