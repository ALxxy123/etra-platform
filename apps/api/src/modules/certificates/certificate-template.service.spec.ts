import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CertificatesService } from './certificates.service';

function build() {
  const prisma = {
    course: { findFirst: vi.fn().mockResolvedValue({ id: 'course-1', kind: 'BOOTCAMP' }) },
    certificateTemplate: {
      findUnique: vi.fn(),
      upsert: vi.fn(async ({ create }) => ({ id: 'template-1', ...create })),
      deleteMany: vi.fn(),
    },
    enrollment: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    certificate: { findUnique: vi.fn() },
    payment: { findFirst: vi.fn().mockResolvedValue({ id: 'pay-1' }) },
    accessGrant: { findFirst: vi.fn().mockResolvedValue(null) },
    assignment: { count: vi.fn().mockResolvedValue(0) },
  };
  Object.assign(prisma, { $transaction: vi.fn(async (operation: (tx: typeof prisma) => Promise<unknown>) => operation(prisma)) });
  const service = new CertificatesService(
    prisma as never,
    { create: vi.fn() } as never,
    { emitToUser: vi.fn() } as never,
    { get: vi.fn((key: string) => key === 'R2_PUBLIC_URL' ? 'https://files.etra.sa' : undefined) } as never,
    { dispatch: vi.fn() } as never,
    { send: vi.fn() } as never,
  );
  return { prisma, service };
}

const input = {
  backgroundUrl: 'https://files.etra.sa/certificate-templates/x.png', backgroundKey: 'certificate-templates/x.png', width: 1600, height: 1131,
  fields: [{ key: 'studentName' as const, x: 50, y: 45, width: 60, fontSize: 4, color: '#111111', align: 'center' as const }],
};

describe('CertificatesService template administration', () => {
  afterEach(() => vi.useRealTimers());
  it('upserts one template per bootcamp', async () => {
    const { service, prisma } = build();
    await service.upsertTemplate('course-1', input, 'admin-1');
    expect(prisma.certificateTemplate.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { courseId: 'course-1' } }));
  });

  it('rejects a mentor issuing for another mentor bootcamp', async () => {
    const { service, prisma } = build();
    prisma.course.findFirst.mockResolvedValue({ id: 'course-1', mentorId: 'other' });
    prisma.enrollment.findFirst.mockResolvedValue({ id: 'e1', studentId: 's1', courseId: 'course-1', status: 'ACTIVE', course: { mentorId: 'other', isFree: false, price: 500 } });
    await expect(service.issueForEnrollment('e1', { id: 'mentor-1', role: 'MENTOR' } as never)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('repairs an active enrollment when its certificate was already issued', async () => {
    const { service, prisma } = build();
    const existing = { id: 'certificate-1', enrollmentId: 'e1', emailedAt: null, status: 'ISSUED' };
    prisma.enrollment.findFirst.mockResolvedValue({
      id: 'e1', studentId: 's1', courseId: 'course-1', status: 'ACTIVE',
      course: { mentorId: 'mentor-1', isFree: false, price: 500 },
    });
    prisma.enrollment.update.mockResolvedValue(undefined);
    prisma.certificate.findUnique.mockResolvedValue(existing);

    const result = await service.issueForEnrollment('e1', { id: 'admin-1', role: 'ADMIN' } as never);

    expect(prisma.enrollment.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: 'e1', status: 'ACTIVE', deletedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: expect.any(Date) } }],
      }),
      data: { status: 'COMPLETED', completedAt: expect.any(Date) },
    });
    expect(result).toEqual({ certificate: existing, alreadyIssued: true, emailed: false });
  });

  it.each(['revocation', 'expiry', 'deletion'] as const)(
    'does not repair access when %s occurs after enrollment validation',
    async (boundary) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-10-16T10:00:00Z'));
      const { service, prisma } = build();
      const row = {
        id: 'e1', studentId: 's1', courseId: 'course-1', status: 'ACTIVE',
        expiresAt: new Date(Date.now() + 1_000), deletedAt: null as Date | null,
        completedAt: null as Date | null,
        course: { mentorId: 'mentor-1', isFree: true, price: 0, deletedAt: null },
      };
      prisma.enrollment.findFirst.mockImplementation(async () => row.deletedAt ? null : { ...row });
      prisma.enrollment.update.mockImplementation(async ({ data }) => Object.assign(row, data));
      prisma.enrollment.updateMany.mockResolvedValue({ count: 0 });
      prisma.certificate.findUnique.mockImplementationOnce(async () => {
        if (boundary === 'revocation') row.status = 'CANCELLED';
        else if (boundary === 'expiry') vi.setSystemTime(new Date(Date.now() + 1_000));
        else row.deletedAt = new Date();
        return { id: 'certificate-1', enrollmentId: row.id, status: 'ISSUED' };
      });

      await expect(service.issueForEnrollment(row.id, { id: 'admin-1', role: 'ADMIN' } as never)).rejects.toThrow();
      expect(row.status).toBe(boundary === 'revocation' ? 'CANCELLED' : 'ACTIVE');
      expect(row.completedAt).toBeNull();
      expect(prisma.enrollment.update).not.toHaveBeenCalled();
      expect(prisma.enrollment.updateMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          id: row.id, status: 'ACTIVE', deletedAt: null,
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        }),
        data: { status: 'COMPLETED', completedAt: expect.any(Date) },
      });
    },
  );

  it('preserves the completion timestamp when another request repairs the enrollment first', async () => {
    const { service, prisma } = build();
    const completedAt = new Date('2026-10-15T10:00:00Z');
    const row = {
      id: 'e1', studentId: 's1', courseId: 'course-1', status: 'ACTIVE', completedAt: null as Date | null,
      course: { mentorId: 'mentor-1', isFree: true, price: 0 },
    };
    prisma.enrollment.findFirst.mockImplementation(async () => ({ ...row }));
    prisma.enrollment.update.mockImplementation(async ({ data }) => Object.assign(row, data));
    prisma.enrollment.updateMany.mockResolvedValue({ count: 0 });
    const existing = { id: 'certificate-1', enrollmentId: row.id, status: 'ISSUED', emailedAt: null };
    prisma.certificate.findUnique.mockImplementationOnce(async () => {
      row.status = 'COMPLETED';
      row.completedAt = completedAt;
      return existing;
    });

    await expect(service.issueForEnrollment(row.id, { id: 'admin-1', role: 'ADMIN' } as never))
      .resolves.toEqual({ certificate: existing, alreadyIssued: true, emailed: false });
    expect(row.completedAt).toEqual(completedAt);
    expect(prisma.enrollment.update).not.toHaveBeenCalled();
  });

  it('rejects issuing a certificate when the student has no PAID payment on a paid bootcamp', async () => {
    const { service, prisma } = build();
    prisma.enrollment.findFirst.mockResolvedValue({
      id: 'e1', studentId: 's1', courseId: 'course-1', status: 'ACTIVE',
      course: { mentorId: 'mentor-1', isFree: false, price: 500 },
    });
    prisma.payment.findFirst.mockResolvedValue(null); // لا دفعة
    await expect(
      service.issueForEnrollment('e1', { id: 'admin-1', role: 'ADMIN' } as never),
    ).rejects.toThrow(/لم يُسدَّد ثمن/);
  });

  it('issues a certificate for a seat the admin gifted on a paid bootcamp', async () => {
    const { service, prisma } = build();
    const existing = { id: 'cert-gift', enrollmentId: 'e1', emailedAt: null, status: 'ISSUED' };
    prisma.enrollment.findFirst.mockResolvedValue({
      id: 'e1', studentId: 's1', courseId: 'course-1', status: 'COMPLETED', activeGrantId: 'grant-1',
      course: { mentorId: 'mentor-1', isFree: false, price: 500 },
    });
    prisma.payment.findFirst.mockResolvedValue(null);
    prisma.accessGrant.findFirst.mockResolvedValue({ id: 'grant-1' });
    prisma.certificate.findUnique.mockResolvedValue(existing);

    await expect(service.issueForEnrollment('e1', { id: 'admin-1', role: 'ADMIN' } as never))
      .resolves.toMatchObject({ alreadyIssued: true });
    expect(prisma.accessGrant.findFirst).toHaveBeenCalledWith({
      where: { id: 'grant-1', studentId: 's1', courseId: 'course-1', revokedAt: null },
      select: { id: true },
    });
  });

  it('still rejects a paid bootcamp whose gifted seat was revoked', async () => {
    const { service, prisma } = build();
    prisma.enrollment.findFirst.mockResolvedValue({
      id: 'e1', studentId: 's1', courseId: 'course-1', status: 'ACTIVE', activeGrantId: 'grant-1',
      course: { mentorId: 'mentor-1', isFree: false, price: 500 },
    });
    prisma.payment.findFirst.mockResolvedValue(null);
    prisma.accessGrant.findFirst.mockResolvedValue(null); // revokedAt set
    await expect(
      service.issueForEnrollment('e1', { id: 'admin-1', role: 'ADMIN' } as never),
    ).rejects.toThrow(/لم يُسدَّد ثمن/);
  });

  it('blocks certificate issuance while required work is outstanding', async () => {
    const { service, prisma } = build();
    prisma.enrollment.findFirst.mockResolvedValue({
      id: 'e1', studentId: 's1', courseId: 'course-1', status: 'ACTIVE',
      course: { mentorId: 'mentor-1', isFree: true, price: 0 },
    });
    prisma.assignment.count.mockResolvedValue(1);

    await expect(service.issueForEnrollment('e1', { id: 'admin-1', role: 'ADMIN' } as never)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.assignment.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        courseId: 'course-1',
        isRequired: true,
        submissions: {
          none: {
            studentId: 's1',
            status: { in: ['SUBMITTED', 'REVIEWED', 'GRADED'] },
          },
        },
      }),
    });
  });

  it('allows issuing a certificate for a free bootcamp without a payment record', async () => {
    const { service, prisma } = build();
    const existing = { id: 'cert-free', enrollmentId: 'e2', emailedAt: null };
    prisma.enrollment.findFirst.mockResolvedValue({
      id: 'e2', studentId: 's2', courseId: 'course-free', status: 'ACTIVE',
      course: { mentorId: 'mentor-1', isFree: true, price: 0 },
    });
    prisma.certificate.findUnique.mockResolvedValue(existing);
    prisma.enrollment.update.mockResolvedValue(undefined);

    // payment.findFirst يجب ألا يُنادى أصلاً للمجاني
    const result = await service.issueForEnrollment('e2', { id: 'admin-1', role: 'ADMIN' } as never);
    expect(prisma.payment.findFirst).not.toHaveBeenCalled();
    expect(result.alreadyIssued).toBe(true);
  });

  it('rejects preview images outside the configured storage origin', async () => {
    const { service } = build();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(service.previewTemplate('course-1', {
      ...input,
      backgroundUrl: 'https://127.0.0.1/certificate-templates/x.png',
    })).rejects.toThrow(/التخزين/);
    expect(fetchMock).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });
});
