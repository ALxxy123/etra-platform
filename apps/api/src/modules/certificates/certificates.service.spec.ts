import { describe, expect, it, vi } from 'vitest';
import { CertificatesService } from './certificates.service';
import { CertificateDisabledError } from './required-work.error';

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
        findUnique: vi.fn().mockResolvedValue({
          id: 'course-1', title: 'Course', certificateTemplate: null, mentor: null,
          partners: [{ type: 'PARTNERSHIP', partner: { name: '  جامعة‮ أ ', logoUrl: null } }],
        }),
      },
      assignment: { count: vi.fn().mockResolvedValue(0), findMany: vi.fn().mockResolvedValue([]) },
      enrollment: {
        findFirst: vi.fn().mockResolvedValue({ id: 'enrollment-1', studentId: 'student-1', courseId: 'course-1', status: 'ACTIVE', certificateConfirmedName: 'طالب', certificateNameConfirmedAt: new Date(), course: { hasCertificate: true, isFree: true } }),
        update: vi.fn().mockResolvedValue({}),
      },
      lesson: { count: vi.fn().mockResolvedValue(1) },
      lessonProgress: { count: vi.fn().mockResolvedValue(1) },
      user: { findUnique: vi.fn().mockResolvedValue({ fullName: 'طالب', email: '' }) },
    };
    Object.assign(prisma, { $transaction: vi.fn(async (operation: (tx: typeof prisma) => Promise<unknown>) => operation(prisma)) });
    const notifications = { create: vi.fn() };
    const realtime = { emitToUser: vi.fn() };
    const service = new CertificatesService(
      prisma as never,
      notifications as never,
      realtime as never,
      { get: vi.fn() } as never,
      { dispatch: vi.fn().mockResolvedValue(undefined) } as never,
      { send: vi.fn().mockResolvedValue(false) } as never,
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
    // الشريك يُجمَّد لحظة الإصدار، واسمه يُنظَّف كاسم الطالب.
    expect(prisma.certificate.create.mock.calls[0]?.[0].data.partnersSnapshot).toEqual([
      { name: 'جامعة أ', type: 'PARTNERSHIP', logoUrl: null },
    ]);
    expect(realtime.emitToUser).toHaveBeenCalledWith(
      'student-1',
      expect.any(String),
      expect.objectContaining({ pdfUrl: expect.stringContaining('/pdf') }),
    );
  });

  it('sanitizes the student name in the fallback certificate document', async () => {
    const prisma = {
      certificate: {
        findUnique: vi.fn().mockResolvedValue({
          certificateNumber: 'ETRA-1', verificationCode: 'verify-1', issuedAt: new Date('2026-01-01'),
          status: 'ISSUED', templateSnapshot: null,
          student: { fullName: '  محمد\u202E   علي  ' },
          course: { title: 'المعسكر', mentor: null },
        }),
      },
    };
    const service = new CertificatesService(
      prisma as never,
      { create: vi.fn() } as never,
      { emitToUser: vi.fn() } as never,
      { get: vi.fn() } as never,
      { dispatch: vi.fn() } as never,
      { send: vi.fn() } as never,
    );

    const html = await service.renderDocument('verify-1');

    expect(html).toContain('محمد علي');
    expect(html).not.toContain('\u202E');
  });
});

describe('CertificatesService — معسكر بلا شهادة إتمام', () => {
  function serviceWith(prisma: unknown) {
    return new CertificatesService(
      prisma as never,
      { create: vi.fn() } as never,
      { emitToUser: vi.fn() } as never,
      { get: vi.fn() } as never,
      { dispatch: vi.fn() } as never,
      { send: vi.fn() } as never,
    );
  }

  it('الإتمام التلقائي لا يُصدر شهادة ويرمي خطأً يتخطّاه الطابور', async () => {
    const prisma = {
      enrollment: { findFirst: vi.fn().mockResolvedValue({ id: 'e', studentId: 's', courseId: 'course-1', status: 'ACTIVE', course: { hasCertificate: false } }) },
      certificate: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn() },
      course: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'course-1', title: 'Course', certificateTemplate: null, mentor: null,
          partners: [], hasCertificate: false,
        }),
      },
      assignment: { count: vi.fn().mockResolvedValue(0) },
    };

    await expect(
      serviceWith(prisma).generate({ enrollmentId: 'e', studentId: 's', courseId: 'course-1' }),
    ).rejects.toBeInstanceOf(CertificateDisabledError);
    expect(prisma.certificate.create).not.toHaveBeenCalled();
  });

  it('الإصدار اليدوي يُرفض بسببه الحقيقي قبل فحص الدفع', async () => {
    const prisma = {
      enrollment: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'e', studentId: 's', courseId: 'course-1', status: 'ACTIVE',
          course: { mentorId: null, isFree: false, price: 330, hasCertificate: false },
        }),
      },
      payment: { findFirst: vi.fn() },
      certificate: { findUnique: vi.fn(), create: vi.fn() },
    };

    await expect(serviceWith(prisma).issueForEnrollment('e')).rejects.toBeInstanceOf(
      CertificateDisabledError,
    );
    expect(prisma.payment.findFirst).not.toHaveBeenCalled();
    expect(prisma.certificate.create).not.toHaveBeenCalled();
  });
});

describe('CertificatesService.verify — الشركاء', () => {
  function verifying(partnersSnapshot: unknown) {
    const prisma = {
      certificate: {
        findUnique: vi.fn().mockResolvedValue({
          certificateNumber: 'ETRA-1', verificationCode: 'verify-1', issuedAt: new Date('2026-01-01'),
          status: 'ISSUED', templateSnapshot: null, partnersSnapshot,
          student: { fullName: 'طالب' },
          course: { title: 'المعسكر', mentor: null },
        }),
      },
    };
    return new CertificatesService(
      prisma as never, { create: vi.fn() } as never, { emitToUser: vi.fn() } as never,
      { get: vi.fn() } as never, { dispatch: vi.fn() } as never, { send: vi.fn() } as never,
    );
  }

  it('صفحة التحقّق تعرض الشركاء من اللقطة لا من الدورة الحيّة', async () => {
    const result = await verifying([{ name: 'جامعة أ', type: 'ACCREDITATION', logoUrl: null }]).verify('verify-1');

    expect(result.partners).toEqual([{ name: 'جامعة أ', type: 'ACCREDITATION', logoUrl: null }]);
  });

  it('شهادة أقدم من الحقل أو بلقطة تالفة ⇒ بلا شريك لا خطأ', async () => {
    expect((await verifying(null).verify('verify-1')).partners).toEqual([]);
    expect((await verifying({ broken: true }).verify('verify-1')).partners).toEqual([]);
  });

  it('لا يجلب الخادم شعاراً من خارج التخزين (SSRF)', async () => {
    const service = new CertificatesService(
      {} as never, {} as never, {} as never,
      { get: vi.fn((key: string) => (key === 'R2_PUBLIC_URL' ? 'https://files.etra.sa' : undefined)) } as never,
      {} as never, {} as never,
    );
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const fetchLogo = (url: string) =>
      (service as unknown as { fetchPartnerLogo(url: string): Promise<Uint8Array> }).fetchPartnerLogo(url);

    await expect(fetchLogo('http://169.254.169.254/latest/meta-data')).rejects.toThrow();
    await expect(fetchLogo('https://files.etra.sa.evil.com/a.png')).rejects.toThrow();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
