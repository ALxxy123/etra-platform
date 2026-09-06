import { describe, expect, it, vi } from 'vitest';
import { TokensService } from './tokens.service';

describe('refresh session revocation', () => {
  it('rejects a refresh token from an earlier session version', async () => {
    const create = vi.fn();
    const service = new TokensService(
      {} as never,
      {} as never,
      {
        user: {
          findUnique: vi
            .fn()
            .mockResolvedValue({ sessionVersion: 1, status: 'ACTIVE' }),
        },
        refreshToken: {
          findUnique: vi
            .fn()
            .mockResolvedValue({
              userId: 'u',
              sessionVersion: 0,
              expiresAt: new Date(Date.now() + 60000),
            }),
          create,
        },
      } as never,
    );
    expect(await service.rotateRefreshToken('raw')).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it('revokes a newly created token when revocation raced with its creation', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const service = new TokensService(
      {} as never,
      {} as never,
      {
        user: {
          findUnique: vi
            .fn()
            .mockResolvedValueOnce({ sessionVersion: 0, status: 'ACTIVE' })
            .mockResolvedValueOnce({ sessionVersion: 1, status: 'ACTIVE' }),
        },
        refreshToken: {
          findUnique: vi
            .fn()
            .mockResolvedValue({
              id: 't',
              userId: 'u',
              sessionVersion: 0,
              expiresAt: new Date(Date.now() + 60000),
            }),
          create: vi.fn().mockResolvedValue({}),
          updateMany,
        },
      } as never,
    );
    await expect(service.rotateRefreshToken('raw')).rejects.toThrow();
    expect(updateMany).toHaveBeenLastCalledWith({
      where: { tokenHash: expect.any(String), revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });
});
