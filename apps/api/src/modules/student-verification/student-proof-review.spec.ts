import { describe, expect, it, vi } from 'vitest';
import { StudentVerificationService } from './student-verification.service';

function build() {
  const request = {
    id: 'proof-1',
    userId: 'student-1',
    status: 'PENDING',
    universityId: null,
    universityEmail: 'student@university.test',
  };
  const tx = {
    studentProofRequest: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    user: { update: vi.fn().mockResolvedValue({ fullName: 'Student' }) },
  };
  let committed = false;
  const prisma = {
    studentProofRequest: {
      findUnique: vi.fn().mockResolvedValue(request),
      update: vi.fn().mockResolvedValue(request),
    },
    user: { update: vi.fn().mockResolvedValue({ fullName: 'Student' }) },
    studentVerificationAudit: { create: vi.fn().mockResolvedValue({}) },
    $transaction: vi.fn(
      async (work: (client: typeof tx) => Promise<unknown>) => {
        const result = await work(tx);
        committed = true;
        return result;
      },
    ),
  };
  const notifications = {
    create: vi.fn(async () => {
      expect(committed).toBe(true);
    }),
    notifyAdmins: vi.fn(async () => {
      expect(committed).toBe(true);
    }),
  };
  const settings = {
    get: vi.fn((key: string) =>
      Promise.resolve(key === 'student.verificationMonths' ? 12 : 20),
    ),
  };
  const service = new StudentVerificationService(
    prisma as never,
    {} as never,
    notifications as never,
    settings as never,
  );
  return { service, prisma, tx, notifications };
}

describe('manual student proof review', () => {
  it('claims a pending request and grants verification together before notifications', async () => {
    const { service, prisma, tx, notifications } = build();
    await expect(
      service.reviewProof('admin-1', 'proof-1', { approve: true }),
    ).resolves.toEqual({ approved: true });
    expect(tx.studentProofRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 'proof-1', status: 'PENDING' },
      data: expect.objectContaining({
        status: 'APPROVED',
        reviewedById: 'admin-1',
      }),
    });
    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: 'student-1' },
      data: expect.objectContaining({
        studentEmail: 'student@university.test',
        studentVerificationMethod: 'MANUAL_PROOF',
      }),
    });
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(prisma.studentProofRequest.update).not.toHaveBeenCalled();
    expect(notifications.create).toHaveBeenCalledOnce();
    expect(notifications.notifyAdmins).toHaveBeenCalledOnce();
  });

  it('returns an actionable conflict and emits no success effects when the email is taken', async () => {
    const { service, prisma, tx, notifications } = build();
    tx.user.update.mockRejectedValue({ code: 'P2002' });
    await expect(
      service.reviewProof('admin-1', 'proof-1', { approve: true }),
    ).rejects.toThrow('البريد الجامعي');
    expect(prisma.studentProofRequest.update).not.toHaveBeenCalled();
    expect(prisma.studentVerificationAudit.create).not.toHaveBeenCalled();
    expect(notifications.create).not.toHaveBeenCalled();
    expect(notifications.notifyAdmins).not.toHaveBeenCalled();
  });

  it('does not grant or notify when a competing reviewer already claimed the request', async () => {
    const { service, tx, notifications } = build();
    tx.studentProofRequest.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.reviewProof('admin-2', 'proof-1', { approve: true }),
    ).rejects.toThrow('بُتّ في هذا الطلب مسبقاً');
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(notifications.create).not.toHaveBeenCalled();
  });

  it('claims rejections conditionally without granting student status', async () => {
    const { service, tx, notifications } = build();
    await expect(
      service.reviewProof('admin-1', 'proof-1', {
        approve: false,
        note: ' retry ',
      }),
    ).resolves.toEqual({ approved: false });
    expect(tx.studentProofRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 'proof-1', status: 'PENDING' },
      data: expect.objectContaining({
        status: 'REJECTED',
        reviewNote: 'retry',
      }),
    });
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'retry' }),
    );
  });
});
