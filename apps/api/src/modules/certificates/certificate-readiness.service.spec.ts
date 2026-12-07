import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CertificateReadinessService } from './certificate-readiness.service';

const NOW = new Date('2026-12-07T12:00:00Z');
const PAST = new Date('2026-11-20T12:00:00Z');

function enrollment(id: string, studentId: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    studentId,
    status: 'ACTIVE',
    enrolledAt: PAST,
    completedAt: null,
    expiresAt: null,
    progressPercent: 1,
    activeGrantId: null,
    certificateManualPending: false,
    certificateNameConfirmedAt: PAST,
    certificateConfirmedName: 'اسم',
    certificate: null,
    bootcampFeedback: null,
    ...extra,
  };
}

function setup() {
  const prisma = {
    course: {
      findFirst: vi.fn().mockResolvedValue({
        id: 'c1',
        title: 'معسكر',
        kind: 'BOOTCAMP',
        deliveryMode: 'LIVE',
        endsAt: PAST,
        hasCertificate: true,
        isFree: false,
        price: 1500,
      }),
    },
    enrollment: {
      findFirst: vi.fn().mockResolvedValue({ courseId: 'c1', studentId: 's1' }),
      findMany: vi.fn().mockResolvedValue([
        enrollment('e1', 's1'),
        enrollment('e2', 's2', { activeGrantId: 'g2' }),
        enrollment('e3', 's3', { activeGrantId: 'g-other' }),
      ]),
    },
    payment: {
      findMany: vi
        .fn()
        .mockResolvedValueOnce([{ userId: 's1' }])
        .mockResolvedValue([]),
    },
    accessGrant: {
      findMany: vi.fn().mockResolvedValue([
        { id: 'g2', studentId: 's2' },
        // منحةٌ لطالب آخر لا تموّل s3 ولو طابق معرّفها.
        { id: 'g-other', studentId: 's9' },
      ]),
    },
    liveSession: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'l1',
          title: 'اليوم ١',
          startAt: PAST,
          endAt: PAST,
          status: 'COMPLETED',
          participants: [
            { studentId: 's1', attended: true },
            { studentId: 's2', attended: false },
          ],
        },
      ]),
    },
    lesson: { count: vi.fn().mockResolvedValue(2), findMany: vi.fn().mockResolvedValue([]) },
    lessonProgress: {
      groupBy: vi.fn().mockResolvedValue([{ enrollmentId: 'e1', _count: { _all: 2 } }]),
    },
    assignment: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'p1',
          title: 'المشروع',
          kind: 'PROJECT',
          isRequired: true,
          maxScore: 100,
          dueAt: null,
          submissions: [
            {
              studentId: 's1',
              status: 'GRADED',
              score: 90,
              certificatePassed: true,
              reviewedById: 'm1',
              submittedAt: PAST,
              reviewedAt: PAST,
              feedback: null,
            },
            {
              studentId: 's2',
              status: 'RETURNED',
              score: 40,
              certificatePassed: false,
              reviewedById: 'm1',
              submittedAt: PAST,
              reviewedAt: PAST,
              feedback: 'أعد',
            },
          ],
        },
      ]),
    },
    user: { findUnique: vi.fn().mockResolvedValue({ id: 's1', fullName: 'س' }) },
    quiz: { findMany: vi.fn().mockResolvedValue([]) },
  };
  const certificates = {
    officialBlockers: vi.fn().mockResolvedValue({ manual: null, automatic: null }),
  };
  const service = new CertificateReadinessService(prisma as never, certificates as never);
  return { service, prisma, certificates };
}

describe('CertificateReadinessService', () => {
  it('evaluates every student of a bootcamp from one batch of queries', async () => {
    const { service, prisma } = setup();
    const rows = await service.forCourse('c1', NOW);
    expect(rows.map((r) => [r.enrollmentId, r.status])).toEqual([
      ['e1', 'READY'],
      ['e2', 'BLOCKED'],
      ['e3', 'BLOCKED'],
    ]);
    // e2 مموَّل بمنحته لكن مشروعه مُعاد — الخطوة على الطالب.
    expect(rows[1]!.waitingOn).toEqual(['STUDENT']);
    // e3 بلا دفعة، ومنحة طالبٍ آخر لا تُحسب له.
    expect(rows[2]!.waitingOn).toContain('ADMIN');
    expect(prisma.assignment.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.liveSession.findMany).toHaveBeenCalledTimes(1);
  });

  it('returns the student detail with the official guard verdict', async () => {
    const { service, prisma, certificates } = setup();
    prisma.enrollment.findMany.mockResolvedValue([enrollment('e1', 's1')]);
    const report = await service.forEnrollment('e1', NOW);
    expect(certificates.officialBlockers).toHaveBeenCalledWith('e1');
    expect(report.readiness.status).toBe('READY');
    expect(report.official).toEqual({ manual: null, automatic: null, consistent: true });
    expect(prisma.enrollment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: ['e1'] } }),
      }),
    );
  });

  it('flags a disagreement between the breakdown and the real guard', async () => {
    const { service, prisma, certificates } = setup();
    prisma.enrollment.findMany.mockResolvedValue([enrollment('e1', 's1')]);
    certificates.officialBlockers.mockResolvedValue({ manual: 'سبب', automatic: 'سبب' });
    const report = await service.forEnrollment('e1', NOW);
    expect(report.official.consistent).toBe(false);
  });

  it('404s an unknown enrollment', async () => {
    const { service, prisma } = setup();
    prisma.enrollment.findFirst.mockResolvedValue(null);
    await expect(service.forEnrollment('nope', NOW)).rejects.toBeInstanceOf(NotFoundException);
  });
});
