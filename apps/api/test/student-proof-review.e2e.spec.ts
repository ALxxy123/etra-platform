import type { INestApplication } from '@nestjs/common';
import type { StudentProofRequest } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { StudentVerificationService } from '../src/modules/student-verification/student-verification.service';
import {
  applyTestEnv,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
} from './e2e-setup';

const describeE2E = hasTestDatabase ? describe : describe.skip;

describeE2E('manual student proof review atomicity (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let service: StudentVerificationService;
  let adminId: string;
  let secondAdminId: string;

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    service = app.get(StudentVerificationService);
    const admins = await Promise.all(
      ['first', 'second'].map((name) =>
        prisma.user.create({
          data: {
            email: `proof-${name}-admin@ops.test`,
            fullName: name,
            role: 'ADMIN',
            status: 'ACTIVE',
          },
        }),
      ),
    );
    adminId = admins[0]!.id;
    secondAdminId = admins[1]!.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  async function proof(name: string, universityEmail?: string) {
    const user = await prisma.user.create({
      data: {
        email: `proof-${name}@ops.test`,
        fullName: name,
        status: 'ACTIVE',
      },
    });
    const request = await prisma.studentProofRequest.create({
      data: { userId: user.id, universityEmail },
    });
    return { user, request };
  }

  const readRequest = (request: StudentProofRequest) =>
    prisma.studentProofRequest.findUniqueOrThrow({ where: { id: request.id } });

  it('commits approval and verification together and blocks a second review', async () => {
    const { user, request } = await proof('normal', 'normal@university.test');
    await expect(
      service.reviewProof(adminId, request.id, {
        approve: true,
        note: ' accepted ',
      }),
    ).resolves.toEqual({ approved: true });
    const reviewed = await readRequest(request);
    expect(reviewed).toMatchObject({
      status: 'APPROVED',
      reviewedById: adminId,
      reviewNote: 'accepted',
    });
    expect(reviewed.reviewedAt).toBeInstanceOf(Date);
    const verified = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(verified).toMatchObject({
      studentEmail: request.universityEmail,
      studentVerificationMethod: 'MANUAL_PROOF',
    });
    expect(verified.studentVerifiedAt).toBeInstanceOf(Date);
    expect(verified.studentVerifiedUntil!.getTime()).toBeGreaterThan(
      Date.now(),
    );
    await expect(
      service.reviewProof(secondAdminId, request.id, { approve: false }),
    ).rejects.toThrow('بُتّ في هذا الطلب مسبقاً');
    expect(await readRequest(request)).toEqual(reviewed);
    expect(
      await prisma.studentVerificationAudit.count({
        where: { userId: user.id, action: 'PROOF_APPROVED', success: true },
      }),
    ).toBe(1);
    expect(
      await prisma.notification.count({ where: { userId: user.id } }),
    ).toBe(1);
  });

  it('rolls back the approval on email conflict and allows a retry after release', async () => {
    const universityEmail = 'taken@university.test';
    const owner = await prisma.user.create({
      data: {
        email: 'proof-email-owner@ops.test',
        fullName: 'Owner',
        studentEmail: universityEmail,
      },
    });
    const { user, request } = await proof('conflict', universityEmail);
    await expect(
      service.reviewProof(adminId, request.id, { approve: true }),
    ).rejects.toThrow('البريد الجامعي');
    expect(await readRequest(request)).toEqual(request);
    const unchanged = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(unchanged).toMatchObject({
      studentEmail: null,
      studentVerifiedAt: null,
      studentVerifiedUntil: null,
      studentVerificationMethod: null,
    });
    expect(
      await prisma.user.findUniqueOrThrow({ where: { id: owner.id } }),
    ).toMatchObject({ studentEmail: universityEmail });
    expect(
      await prisma.studentVerificationAudit.count({
        where: { userId: user.id, success: true },
      }),
    ).toBe(0);
    expect(
      await prisma.notification.count({ where: { userId: user.id } }),
    ).toBe(0);

    await prisma.user.update({
      where: { id: owner.id },
      data: { studentEmail: null },
    });
    await expect(
      service.reviewProof(adminId, request.id, { approve: true }),
    ).resolves.toEqual({ approved: true });
    expect(await readRequest(request)).toMatchObject({ status: 'APPROVED' });
    expect(
      await prisma.user.findUniqueOrThrow({ where: { id: user.id } }),
    ).toMatchObject({
      studentEmail: universityEmail,
      studentVerificationMethod: 'MANUAL_PROOF',
    });
  });

  it('allows only one concurrent approval/rejection to take effect', async () => {
    const { user, request } = await proof('concurrent');
    const outcomes = await Promise.allSettled([
      service.reviewProof(adminId, request.id, { approve: true }),
      service.reviewProof(secondAdminId, request.id, { approve: false }),
    ]);
    expect(
      outcomes.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    const loser = outcomes.find(
      (result) => result.status === 'rejected',
    ) as PromiseRejectedResult;
    expect(loser.reason.message).toContain('بُتّ في هذا الطلب مسبقاً');
    const reviewed = await readRequest(request);
    const verified = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    if (reviewed.status === 'APPROVED') {
      expect(reviewed.reviewedById).toBe(adminId);
      expect(verified.studentVerificationMethod).toBe('MANUAL_PROOF');
      expect(verified.studentVerifiedAt).toBeInstanceOf(Date);
    } else {
      expect(reviewed).toMatchObject({
        status: 'REJECTED',
        reviewedById: secondAdminId,
      });
      expect(verified.studentVerifiedAt).toBeNull();
    }
    expect(
      await prisma.studentVerificationAudit.count({
        where: { userId: user.id, success: true },
      }),
    ).toBe(1);
    expect(
      await prisma.notification.count({ where: { userId: user.id } }),
    ).toBe(1);
  });
});
