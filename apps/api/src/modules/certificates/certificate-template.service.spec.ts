import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CertificatesService } from './certificates.service';

function build() {
  const prisma = {
    course: { findFirst: vi.fn().mockResolvedValue({ id: 'course-1', kind: 'BOOTCAMP' }) },
    certificateTemplate: {
      findUnique: vi.fn(),
      upsert: vi.fn(async ({ create }) => ({ id: 'template-1', ...create })),
      deleteMany: vi.fn(),
    },
    enrollment: { findFirst: vi.fn(), update: vi.fn() },
    certificate: { findUnique: vi.fn() },
    payment: { findFirst: vi.fn().mockResolvedValue({ id: 'pay-1' }) },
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

    expect(prisma.enrollment.update).toHaveBeenCalledWith({
      where: { id: 'e1' },
      data: { status: 'COMPLETED', completedAt: expect.any(Date) },
    });
    expect(result).toEqual({ certificate: existing, alreadyIssued: true, emailed: false });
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
