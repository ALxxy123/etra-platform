import { describe, it, expect, vi } from 'vitest';
import { CertificatesService } from './certificates.service';
import { Prisma } from '@prisma/client';

function setup(overrides: Record<string, unknown> = {}) {
  const course = {
    id: 'c',
    title: 'Bootcamp',
    hasCertificate: true,
    kind: 'BOOTCAMP',
    deliveryMode: 'LIVE',
    isFree: true,
    price: 0,
    deletedAt: null,
    startsAt: new Date('2026-01-01'),
    endsAt: new Date('2026-01-02'),
    durationMinutes: 120,
    partners: [],
    certificateTemplate: null,
    ...overrides,
  };
  const prisma = {
    enrollment: {
      findFirst: vi.fn().mockResolvedValue({
        id: 'e',
        studentId: 's',
        courseId: 'c',
        status: 'ACTIVE',
        certificateConfirmedName: 'طالب',
        certificateNameConfirmedAt: new Date(),
        course,
      }),
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    course: { findUnique: vi.fn().mockResolvedValue(course) },
    liveSession: {
      findMany: vi.fn().mockResolvedValue([
        {
          status: 'COMPLETED',
          startAt: new Date('2026-01-01'),
          endAt: new Date('2026-01-02'),
          participants: [{ attended: true }],
        },
      ]),
    },
    lesson: { count: vi.fn().mockResolvedValue(1) },
    lessonProgress: { count: vi.fn().mockResolvedValue(1) },
    assignment: {
      count: vi.fn().mockResolvedValue(0),
      findMany: vi.fn().mockResolvedValue([
        {
          maxScore: 100,
          submissions: [{ id: 'sub', certificatePassed: true }],
        },
      ]),
    },
    notification: { create: vi.fn().mockResolvedValue({}) },
    payment: { findFirst: vi.fn().mockResolvedValue(null) },
    user: {
      findUnique: vi.fn().mockResolvedValue({ fullName: 'طالب', email: '' }),
    },
    certificate: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn(async ({ data }) => ({
        id: 'cert',
        issuedAt: new Date(),
        ...data,
      })),
    },
  };
  const notifications = { create: vi.fn().mockResolvedValue({}) };
  const realtime = { emitToUser: vi.fn() };
  const transaction = vi.fn(
    async (operation: (tx: typeof prisma) => Promise<unknown>) =>
      operation(prisma),
  );
  Object.assign(prisma, { $transaction: transaction });
  const service = new CertificatesService(
    prisma as never,
    notifications as never,
    realtime as never,
    { get: vi.fn() } as never,
    { dispatch: vi.fn().mockResolvedValue(undefined) } as never,
    { isConfigured: false } as never,
  );
  return { prisma, service, notifications, transaction, realtime };
}
const params = { enrollmentId: 'e', studentId: 's', courseId: 'c' };
describe('certificate lifecycle eligibility', () => {
  it('defers an eligible enrollment until the student confirms a name', async () => {
    const { prisma, service, realtime } = setup();
    const row = await prisma.enrollment.findFirst();
    prisma.enrollment.findFirst.mockResolvedValue({
      ...row,
      certificateConfirmedName: null,
      certificateNameConfirmedAt: null,
    } as never);
    await expect(service.generate(params)).rejects.toThrow('أكد الاسم');
    expect(prisma.certificate.create).not.toHaveBeenCalled();
    expect(realtime.emitToUser).toHaveBeenCalledWith(
      's',
      expect.any(String),
      expect.objectContaining({ pendingName: true }),
    );
  });
  it('retains admin delivery privately until name confirmation', async () => {
    const { prisma, service } = setup();
    const row = await prisma.enrollment.findFirst();
    prisma.enrollment.findFirst.mockResolvedValue({
      ...row,
      certificateConfirmedName: null,
      certificateNameConfirmedAt: null,
    } as never);
    const result = await service.issueForEnrollment(
      'e',
      { id: 'a', role: 'ADMIN' } as never,
      new Uint8Array([1, 2]),
    );
    expect(result).toMatchObject({ pendingName: true, certificate: null });
    expect(prisma.enrollment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          certificateManualPending: true,
          certificatePendingPdf: new Uint8Array([1, 2]),
        }),
      }),
    );
    expect(prisma.certificate.create).not.toHaveBeenCalled();
  });
  it('retries serializable conflicts while preparing manual delivery', async () => {
    const { prisma, service, transaction } = setup();
    const row = await prisma.enrollment.findFirst();
    prisma.enrollment.findFirst.mockResolvedValue({
      ...row,
      certificateConfirmedName: null,
      certificateNameConfirmedAt: null,
    } as never);
    const conflict = new Prisma.PrismaClientKnownRequestError('conflict', {
      code: 'P2034',
      clientVersion: '7.9.1',
    });
    transaction.mockRejectedValueOnce(conflict).mockRejectedValueOnce(conflict);
    expect(
      await service.issueForEnrollment('e', {
        id: 'a',
        role: 'ADMIN',
      } as never),
    ).toMatchObject({ pendingName: true });
    expect(prisma.enrollment.update).toHaveBeenCalledTimes(1);
  });
  it('bounds serializable manual-delivery retries', async () => {
    const { prisma, service, transaction } = setup();
    const row = await prisma.enrollment.findFirst();
    prisma.enrollment.findFirst.mockResolvedValue({
      ...row,
      certificateConfirmedName: null,
      certificateNameConfirmedAt: null,
    } as never);
    transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('conflict', {
        code: 'P2034',
        clientVersion: '7.9.1',
      }),
    );
    await expect(
      service.issueForEnrollment('e', { id: 'a', role: 'ADMIN' } as never),
    ).rejects.toThrow('conflict');
    expect(transaction).toHaveBeenCalledTimes(3);
  });
  it('live graduation needs at least one final project', async () => {
    const { prisma, service } = setup();
    prisma.assignment.findMany.mockResolvedValue([]);
    await expect(service.generate(params)).rejects.toThrow('مشروع نهائي');
  });
  it('claim rechecks student ownership before accepting the print name', async () => {
    const { prisma, service } = setup();
    prisma.enrollment.findFirst.mockResolvedValue(null as never);
    await expect(
      service.claim('stranger', {
        enrollmentId: '00000000-0000-4000-8000-000000000001',
        studentName: 'طالب جديد',
        confirmed: true,
      }),
    ).rejects.toThrow();
    expect(prisma.certificate.create).not.toHaveBeenCalled();
  });
  it('rejects nonexistent and mismatched enrollments before issuing', async () => {
    const { prisma, service } = setup();
    prisma.enrollment.findFirst.mockResolvedValue(null as never);
    await expect(service.generate(params)).rejects.toThrow();
    expect(prisma.certificate.create).not.toHaveBeenCalled();
  });
  it.each(['CANCELLED', 'EXPIRED', 'PENDING_PAYMENT'])(
    'rejects %s enrollment',
    async (status) => {
      const { prisma, service } = setup();
      const row = await prisma.enrollment.findFirst();
      prisma.enrollment.findFirst.mockResolvedValue({ ...row, status });
      await expect(service.generate(params)).rejects.toThrow();
    },
  );
  it('does not issue live certificates before the course ends', async () => {
    const { service } = setup({ endsAt: new Date('2099-01-01') });
    await expect(service.generate(params)).rejects.toThrow();
  });
  it('requires every session to finish with recorded attendance', async () => {
    const { service, prisma } = setup();
    prisma.liveSession.findMany.mockResolvedValue([
      { status: 'COMPLETED', endAt: new Date('2026-01-01'), participants: [] },
    ] as never);
    await expect(service.generate(params)).rejects.toThrow();
    prisma.liveSession.findMany.mockResolvedValue([]);
    await expect(service.generate(params)).rejects.toThrow();
  });
  it('does not let hybrid completed lessons bypass missing attendance', async () => {
    const { service, prisma } = setup({ deliveryMode: 'HYBRID' });
    prisma.liveSession.findMany.mockResolvedValue([]);
    await expect(service.generate(params)).rejects.toThrow();
  });
  it('paid enrollment needs a paid payment even automatically', async () => {
    const { service } = setup({ isFree: false, price: 100 });
    await expect(service.generate(params)).rejects.toThrow();
  });
  it('freezes the document and survives notification errors', async () => {
    const { service, notifications, prisma, realtime } = setup();
    notifications.create.mockRejectedValue(
      new Error('notifications unavailable'),
    );
    const cert = await service.generate(params);
    expect(cert).toHaveProperty('documentSnapshot.studentName', 'طالب');
    expect(prisma.enrollment.update).toHaveBeenCalled();
    expect(realtime.emitToUser).toHaveBeenCalledWith(
      's',
      expect.any(String),
      expect.objectContaining({ certificateId: 'cert' }),
    );
  });
  it('preserves a valid 200-character course title in the frozen document and verification', async () => {
    const title = 'م'.repeat(200);
    const { service, prisma } = setup({ title });
    const issued = await service.generate(params);
    expect(issued.documentSnapshot).toHaveProperty('courseTitle', title);
    prisma.certificate.findUnique.mockResolvedValue({
      ...issued,
      student: { fullName: 'student' },
      course: { title: 'changed' },
    } as never);
    expect((await service.verify(issued.verificationCode)).courseTitle).toBe(
      title,
    );
  });
  it('creates the certificate and completes enrollment in one transaction', async () => {
    const { service, transaction } = setup();
    await service.generate(params);
    expect(transaction).toHaveBeenCalledTimes(1);
  });
  it('revalidates required work inside the issuance transaction', async () => {
    const { service, prisma } = setup();
    prisma.assignment.count.mockResolvedValueOnce(0).mockResolvedValue(1);
    await expect(service.generate(params)).rejects.toThrow();
    expect(prisma.certificate.create).not.toHaveBeenCalled();
  });
  it('concurrent issuance recovers the winning enrollment certificate without duplicate notification', async () => {
    const { service, prisma, notifications } = setup();
    const winner = { id: 'winner', enrollmentId: 'e', status: 'ISSUED' };
    prisma.certificate.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(winner as never);
    prisma.certificate.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('unique enrollment', {
        code: 'P2002',
        clientVersion: '7.9.1',
      }),
    );
    await expect(service.generate(params)).resolves.toEqual(winner);
    expect(notifications.create).not.toHaveBeenCalled();
  });
  it('a manual attachment losing an issuance race reports an existing certificate', async () => {
    const { service, prisma } = setup();
    const winner = {
      id: 'winner',
      enrollmentId: 'e',
      status: 'ISSUED',
      source: 'GENERATED',
    };
    prisma.certificate.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValue(winner as never);
    prisma.certificate.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('unique enrollment', {
        code: 'P2002',
        clientVersion: '7.9.1',
      }),
    );
    const result = await service.issueForEnrollment(
      'e',
      { id: 'admin', role: 'ADMIN' } as never,
      new Uint8Array([1]),
    );
    expect(result.alreadyIssued).toBe(true);
    expect(result.certificate?.source).toBe('GENERATED');
  });
  it('rejects mismatched enrollment identity', async () => {
    const { service } = setup();
    await expect(
      service.generate({ ...params, studentId: 'another-student' }),
    ).rejects.toThrow();
  });
  it('rejects expired active access while preserving already-completed graduation', async () => {
    const { service, prisma } = setup();
    const enrollment = await prisma.enrollment.findFirst();
    prisma.enrollment.findFirst.mockResolvedValue({
      ...enrollment,
      expiresAt: new Date('2020-01-01'),
    } as never);
    await expect(service.generate(params)).rejects.toThrow();
    prisma.enrollment.findFirst.mockResolvedValue({
      ...enrollment,
      status: 'COMPLETED',
      expiresAt: new Date('2020-01-01'),
    } as never);
    await expect(service.generate(params)).resolves.toHaveProperty(
      'status',
      'ISSUED',
    );
  });
  it('does not publish a successful project assertion for unreviewed submissions', async () => {
    const { service, prisma } = setup();
    prisma.assignment.findMany.mockResolvedValue([
      { maxScore: 100, submissions: [] },
    ] as never);
    await expect(service.generate(params)).rejects.toThrow();
    expect(prisma.certificate.create).not.toHaveBeenCalled();
  });
  it('recorded learning requires actual completed lessons rather than cached progress', async () => {
    const { service, prisma } = setup({ deliveryMode: 'RECORDED' });
    prisma.lessonProgress.count.mockResolvedValue(0);
    await expect(service.generate(params)).rejects.toThrow();
  });
  it('rejects future and no-show sessions even when attendance is marked', async () => {
    const { service, prisma } = setup();
    prisma.liveSession.findMany.mockResolvedValue([
      {
        status: 'NO_SHOW',
        endAt: new Date('2026-01-01'),
        participants: [{ attended: true }],
      },
    ] as never);
    await expect(service.generate(params)).rejects.toThrow();
    prisma.liveSession.findMany.mockResolvedValue([
      {
        status: 'COMPLETED',
        endAt: new Date('2099-01-01'),
        participants: [{ attended: true }],
      },
    ] as never);
    await expect(service.generate(params)).rejects.toThrow();
  });
  it('allows an elapsed scheduled day when the real attendance record is complete', async () => {
    const { service, prisma } = setup();
    prisma.liveSession.findMany.mockResolvedValue([
      {
        status: 'SCHEDULED',
        endAt: new Date('2026-01-01'),
        participants: [{ attended: true }],
      },
    ] as never);
    await expect(service.generate(params)).resolves.toHaveProperty(
      'status',
      'ISSUED',
    );
  });
  it('revoked certificates cannot be automatically restored or complete an enrollment', async () => {
    const { service, prisma } = setup();
    prisma.certificate.findUnique.mockResolvedValue({
      status: 'REVOKED',
    } as never);
    const result = await service.issueForEnrollment('e');
    expect(result.certificate?.status).toBe('REVOKED');
    expect(prisma.enrollment.update).not.toHaveBeenCalled();
  });
});

describe('certificate public document safety', () => {
  const cert = {
    status: 'ISSUED',
    certificateNumber: 'ETRA-1',
    verificationCode: 'code',
    issuedAt: new Date(),
    source: 'ATTACHED',
    attachedPdf: new Uint8Array([1, 2, 3]),
    student: { fullName: 'new name' },
    course: { title: 'new title', mentor: null },
    documentSnapshot: {
      studentName: 'Original name',
      courseTitle: 'Original course',
      startsAt: null,
      endsAt: null,
      trainingHours: 25,
      projectCompleted: false,
    },
  };
  it('serves attachments through the same validated endpoint and freezes verification names', async () => {
    const { service, prisma } = setup();
    prisma.certificate.findUnique.mockResolvedValue(cert as never);
    expect(await service.renderPdf('code')).toEqual(cert.attachedPdf);
    expect(await service.verify('code')).toMatchObject({
      studentName: 'Original name',
      courseTitle: 'Original course',
    });
  });
  it('revocation blocks verification, HTML, PDF and email resend for attached certificates', async () => {
    const { service, prisma } = setup();
    prisma.certificate.findUnique.mockResolvedValue({
      ...cert,
      status: 'REVOKED',
    } as never);
    await expect(service.renderPdf('code')).rejects.toThrow();
    await expect(service.renderDocument('code')).rejects.toThrow();
    await expect(service.verify('code')).rejects.toThrow();
    await expect(service.resendEmail('cert')).rejects.toThrow();
  });
  it('keeps the original mentor and an explicitly absent mentor after course reassignment', async () => {
    const { service, prisma } = setup();
    prisma.certificate.findUnique.mockResolvedValue({
      ...cert,
      source: 'GENERATED',
      course: {
        title: 'new title',
        mentor: { fullName: 'Replacement mentor' },
      },
      documentSnapshot: {
        ...cert.documentSnapshot,
        mentorName: 'Original mentor',
      },
    } as never);
    const data = await (
      service as unknown as {
        documentData(code: string): Promise<{ mentorName: string | null }>;
      }
    ).documentData('code');
    expect(data.mentorName).toBe('Original mentor');
    prisma.certificate.findUnique.mockResolvedValue({
      ...cert,
      course: {
        title: 'new title',
        mentor: { fullName: 'Replacement mentor' },
      },
      documentSnapshot: { ...cert.documentSnapshot, mentorName: null },
    } as never);
    expect(
      (
        await (
          service as unknown as {
            documentData(code: string): Promise<{ mentorName: string | null }>;
          }
        ).documentData('code')
      ).mentorName,
    ).toBeNull();
  });
  it('admin issuing response never exposes attachment bytes or overwrites an existing certificate', async () => {
    const { service, prisma } = setup();
    prisma.certificate.findUnique.mockResolvedValue(cert as never);
    const response = await service.issueForEnrollment(
      'e',
      { id: 'admin', role: 'ADMIN' } as never,
      new Uint8Array([9]),
    );
    expect(response.certificate).not.toHaveProperty('attachedPdf');
    expect(response.alreadyIssued).toBe(true);
    expect(prisma.certificate.create).not.toHaveBeenCalled();
  });
});

describe('certificate reconciliation', () => {
  it('continues after an ineligible batch and reconciles only the requested student', async () => {
    const { service, prisma } = setup();
    const candidates = Array.from({ length: 100 }, (_, i) => ({
      id: `e-${i}`,
      studentId: 's',
      courseId: 'c',
    }));
    prisma.enrollment.findMany
      .mockResolvedValueOnce(candidates as never)
      .mockResolvedValueOnce([
        { id: 'later', studentId: 's', courseId: 'c' },
      ] as never);
    const generate = vi
      .spyOn(service, 'generate')
      .mockRejectedValue(new Error('temporary failure'));
    vi.spyOn(
      (service as unknown as { logger: { error: (message: string) => void } })
        .logger,
      'error',
    ).mockImplementation(() => undefined);
    await service.reconcile('s');
    expect(generate).toHaveBeenCalledTimes(101);
    expect(prisma.enrollment.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        cursor: { id: 'e-99' },
        skip: 1,
        where: expect.objectContaining({ studentId: 's' }),
      }),
    );
  });
});

describe('officialBlockers (dry run of the real guards)', () => {
  it('passes both paths without writing anything', async () => {
    const { service, prisma, notifications } = setup();
    await expect(service.officialBlockers('e')).resolves.toEqual({
      manual: null,
      automatic: null,
    });
    expect(prisma.certificate.create).not.toHaveBeenCalled();
    expect(prisma.enrollment.updateMany).not.toHaveBeenCalled();
    expect(notifications.create).not.toHaveBeenCalled();
  });
  it('reports the required-work message the issue button would show', async () => {
    const { service, prisma } = setup();
    prisma.assignment.count.mockResolvedValue(2);
    const result = await service.officialBlockers('e');
    expect(result.manual).toContain('أكمل تسليم جميع الواجبات');
    expect(result.automatic).toContain('أكمل تسليم جميع الواجبات');
  });
  it('separates attendance (automatic only) from manual issuance', async () => {
    const { service, prisma } = setup();
    prisma.liveSession.findMany.mockResolvedValue([
      {
        status: 'COMPLETED',
        startAt: new Date('2026-01-01'),
        endAt: new Date('2026-01-02'),
        participants: [{ attended: false }],
      },
    ]);
    const result = await service.officialBlockers('e');
    expect(result.manual).toBeNull();
    expect(result.automatic).toContain('حضور');
  });
});
