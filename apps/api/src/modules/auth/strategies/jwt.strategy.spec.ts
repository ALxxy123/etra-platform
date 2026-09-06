import { describe, expect, it, vi } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { JwtStrategy } from './jwt.strategy';

describe('access token session revocation', () => {
  it('keeps legacy sessions valid until revocation, then rejects the same token immediately', async () => {
    const user = {
      id: 'u',
      email: 'u@test',
      fullName: 'User',
      role: 'STUDENT',
      status: 'ACTIVE',
      sessionVersion: 0,
    };
    const strategy = new JwtStrategy(
      { getOrThrow: vi.fn().mockReturnValue('test-secret') } as never,
      { user: { findFirst: vi.fn(async () => user) } } as never,
    );
    const legacy = {
      sub: 'u',
      email: 'u@test',
      fullName: 'User',
      role: 'STUDENT',
    } as const;
    await expect(strategy.validate(legacy)).resolves.toMatchObject({ id: 'u' });
    user.sessionVersion = 1;
    await expect(strategy.validate(legacy)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(
      strategy.validate({ ...legacy, sessionVersion: 1 }),
    ).resolves.toMatchObject({ id: 'u' });
  });
});
