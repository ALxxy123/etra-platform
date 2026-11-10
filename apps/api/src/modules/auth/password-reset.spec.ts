import { createHash } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';

vi.mock('argon2', () => ({ hash: vi.fn().mockResolvedValue('new-password-hash') }));
afterEach(() => { vi.clearAllMocks(); vi.useRealTimers(); });

function setup() {
  const record = { id: 'reset-1', userId: 'user-1', usedAt: null as Date | null, expiresAt: new Date(Date.now() + 60_000) };
  const tx = {
    passwordResetToken: {
      updateMany: vi.fn(async ({ where, data }) => {
        if (record.usedAt || record.expiresAt <= where.expiresAt.gt) return { count: 0 };
        record.usedAt = data.usedAt;
        return { count: 1 };
      }),
    },
    user: { update: vi.fn().mockResolvedValue({}) },
    refreshToken: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) },
  };
  const prisma = {
    passwordResetToken: { findUnique: vi.fn(async () => ({ ...record })) },
    $transaction: vi.fn(async (run: (value: typeof tx) => Promise<void>) => run(tx)),
  };
  const service = new AuthService(prisma as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
  return { service, prisma, tx, record };
}

describe('password reset token consumption', () => {
  it('changes the password and revokes both access and refresh sessions in one transaction', async () => {
    const { service, prisma, tx } = setup();
    await service.resetPassword({ token: 'raw-reset-token', password: 'NewPassword123!' });
    expect(prisma.passwordResetToken.findUnique).toHaveBeenCalledWith({ where: { token: createHash('sha256').update('raw-reset-token').digest('hex') } });
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: 'user-1' }, data: { passwordHash: 'new-password-hash', sessionVersion: { increment: 1 } } });
    expect(tx.refreshToken.updateMany).toHaveBeenCalledWith({ where: { userId: 'user-1', revokedAt: null }, data: { revokedAt: expect.any(Date) } });
  });

  it('allows only one concurrent reset with the same token to change the password', async () => {
    const { service, tx } = setup();
    const results = await Promise.allSettled([
      service.resetPassword({ token: 'same', password: 'PasswordOne123!' }),
      service.resetPassword({ token: 'same', password: 'PasswordTwo123!' }),
    ]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(result => result.status === 'rejected')).toMatchObject({ reason: expect.any(UnauthorizedException) });
    expect(tx.user.update).toHaveBeenCalledOnce();
    expect(tx.refreshToken.updateMany).toHaveBeenCalledOnce();
  });

  it('rejects tokens that expire during password hashing without changing credentials', async () => {
    vi.useFakeTimers();
    const { service, tx } = setup();
    vi.mocked(argon2.hash).mockImplementationOnce(async () => {
      vi.setSystemTime(Date.now() + 60_000);
      return 'new-password-hash';
    });
    await expect(service.resetPassword({ token: 'raw', password: 'Password123!' })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(tx.refreshToken.updateMany).not.toHaveBeenCalled();
  });

  it('rejects an already used token before hashing', async () => {
    const { service, record, tx } = setup();
    record.usedAt = new Date();
    await expect(service.resetPassword({ token: 'raw', password: 'Password123!' })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(argon2.hash).not.toHaveBeenCalled();
    expect(tx.user.update).not.toHaveBeenCalled();
  });
});
