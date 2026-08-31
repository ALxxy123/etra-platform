import { describe, expect, it, vi } from 'vitest';
import { CertificatesService } from './certificates.service';

describe('CertificatesService.generate', () => {
  it('يربط الشهادة برابط PDF حقيقي يولّده الخادم عند الطلب', async () => {
    const prisma = {
      certificate: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn(async ({ data }) => ({
          id: 'certificate-1',
          issuedAt: new Date(),
          ...data,
        })),
      },
      course: {
        findUnique: vi.fn().mockResolvedValue({ id: 'course-1', title: 'Course' }),
      },
    };
    const notifications = { create: vi.fn() };
    const realtime = { emitToUser: vi.fn() };
    const service = new CertificatesService(
      prisma as never,
      notifications as never,
      realtime as never,
      { get: vi.fn() } as never,
      { dispatch: vi.fn().mockResolvedValue(undefined) } as never,
    );

    const certificate = await service.generate({
      enrollmentId: 'enrollment-1',
      studentId: 'student-1',
      courseId: 'course-1',
    });

    expect(certificate.pdfUrl).toMatch(
      /\/certificates\/document\/[a-f0-9]+\/pdf$/,
    );
    expect(prisma.certificate.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ pdfUrl: expect.stringContaining('/pdf') }),
      }),
    );
    expect(realtime.emitToUser).toHaveBeenCalledWith(
      'student-1',
      expect.any(String),
      expect.objectContaining({ pdfUrl: expect.stringContaining('/pdf') }),
    );
  });
});
