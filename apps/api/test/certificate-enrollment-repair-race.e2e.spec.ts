import type { INestApplication } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { CertificatesService } from '../src/modules/certificates/certificates.service';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema } from './e2e-setup';

const suite = hasTestDatabase ? describe : describe.skip;

suite('persisted existing-certificate enrollment repair boundary', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let service: CertificatesService;
  let sequence = 0;

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    service = app.get(CertificatesService);
  }, 180_000);
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => { await app?.close(); });

  async function fixture() {
    const name = `certificate-repair-${++sequence}`;
    const student = await prisma.user.create({ data: {
      email: `${name}@etra.test`, passwordHash: 'x', fullName: name, role: 'STUDENT',
    } });
    const course = await prisma.course.create({ data: {
      title: name, slug: name, kind: 'BOOTCAMP', deliveryMode: 'RECORDED',
      isFree: true, price: 0, status: 'PUBLISHED',
    } });
    const enrollment = await prisma.enrollment.create({ data: { studentId: student.id, courseId: course.id } });
    const certificate = await prisma.certificate.create({ data: {
      enrollmentId: enrollment.id, studentId: student.id, courseId: course.id,
      certificateNumber: name, verificationCode: name,
    } });
    const issue = () => service.issueForEnrollment(enrollment.id, { id: student.id, role: 'ADMIN' });
    return { enrollment, certificate, issue };
  }

  async function pauseCertificateLookup() {
    let resume!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>((resolve) => { resume = resolve; });
    const paused = new Promise<void>((resolve) => { entered = resolve; });
    const original = prisma.certificate.findUnique.bind(prisma.certificate);
    vi.spyOn(prisma.certificate, 'findUnique').mockImplementationOnce(async (args) => {
      const certificate = await original(args);
      entered();
      await gate;
      return certificate;
    });
    return { paused, resume };
  }

  it.each(['revocation', 'expiry', 'deletion'] as const)(
    'does not repair stale active access after %s', async (boundary) => {
      const f = await fixture();
      const gate = await pauseCertificateLookup();
      const pending = f.issue();
      const rejected = expect(pending).rejects.toThrow();
      await gate.paused;
      try {
        await prisma.enrollment.update({ where: { id: f.enrollment.id }, data:
          boundary === 'revocation' ? { status: 'CANCELLED' }
            : boundary === 'expiry' ? { expiresAt: new Date(Date.now() - 1) }
              : { deletedAt: new Date() },
        });
      } finally {
        gate.resume();
      }
      await rejected;
      expect(await prisma.enrollment.findUniqueOrThrow({ where: { id: f.enrollment.id } }))
        .toMatchObject({ status: boundary === 'revocation' ? 'CANCELLED' : 'ACTIVE', completedAt: null });
      expect(await prisma.certificate.findUniqueOrThrow({ where: { id: f.certificate.id } }))
        .toMatchObject({ status: 'ISSUED', certificateNumber: f.certificate.certificateNumber });
    },
  );

  it('preserves ADMIN repair idempotency and completion time across overlapping requests', async () => {
    const f = await fixture();
    const gate = await pauseCertificateLookup();
    const first = f.issue();
    await gate.paused;
    try {
      await expect(f.issue()).resolves.toMatchObject({ alreadyIssued: true, certificate: { id: f.certificate.id } });
    } finally {
      gate.resume();
    }
    await expect(first).resolves.toMatchObject({ alreadyIssued: true, certificate: { id: f.certificate.id } });
    const repaired = await prisma.enrollment.findUniqueOrThrow({ where: { id: f.enrollment.id } });
    expect(repaired).toMatchObject({ status: 'COMPLETED', completedAt: expect.any(Date) });
    // Expired completed graduation retains access to its already-issued record.
    await prisma.enrollment.update({ where: { id: repaired.id }, data: { expiresAt: new Date(Date.now() - 1) } });
    await expect(f.issue()).resolves.toMatchObject({ alreadyIssued: true, certificate: { id: f.certificate.id } });
    expect((await prisma.enrollment.findUniqueOrThrow({ where: { id: repaired.id } })).completedAt).toEqual(repaired.completedAt);
  });
});
