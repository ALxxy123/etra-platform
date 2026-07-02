import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';

describe('AuthService.register', () => {
  it('creates public registrations as STUDENT even when a privileged role is requested', async () => {
    const createdUsers: unknown[] = [];
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn(async ({ data }) => {
          createdUsers.push(data);
          return {
            id: 'user-1',
            email: data.email,
            fullName: data.fullName,
            role: data.role,
          };
        }),
      },
    };
    const tokens = {
      signAccessToken: vi.fn().mockReturnValue('access-token'),
      issueRefreshToken: vi.fn().mockResolvedValue('refresh-token'),
    };
    const config = { get: vi.fn() };
    const service = new AuthService(prisma as never, tokens as never, config as never);

    const result = await service.register({
      fullName: 'Mentor User',
      email: 'mentor@example.com',
      password: 'Passw0rd',
      role: 'MENTOR',
    });

    expect(result.user.role).toBe('STUDENT');
    expect(createdUsers[0]).toMatchObject({ role: 'STUDENT', status: 'ACTIVE' });
    expect(createdUsers[0]).not.toHaveProperty('mentorProfile');
    expect(createdUsers[0]).not.toHaveProperty('ambassadorProfile');
  });
});

describe('AuthService.requestPasswordReset', () => {
  it('fails closed when password reset delivery is not configured', async () => {
    const prisma = {
      user: { findFirst: vi.fn() },
      passwordResetToken: { create: vi.fn() },
    };
    const service = new AuthService(
      prisma as never,
      {} as never,
      { get: vi.fn().mockReturnValue(undefined) } as never,
    );

    await expect(service.requestPasswordReset('user@example.com')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
    expect(prisma.passwordResetToken.create).not.toHaveBeenCalled();
  });

  it('stores a hashed token and sends the raw reset link through the delivery webhook', async () => {
    const prisma = {
      user: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'user-1',
          email: 'user@example.com',
        }),
      },
      passwordResetToken: { create: vi.fn().mockResolvedValue({}) },
    };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 202 });
    vi.stubGlobal('fetch', fetchMock);
    const config = {
      get: vi.fn((key: string) => {
        const values: Record<string, string> = {
          PASSWORD_RESET_DELIVERY_URL: 'https://mail.example.com/send',
          PASSWORD_RESET_DELIVERY_TOKEN: 'delivery-secret',
          PASSWORD_RESET_URL: 'https://etra.example.com/reset-password',
        };
        return values[key];
      }),
    };
    const service = new AuthService(prisma as never, {} as never, config as never);

    const result = await service.requestPasswordReset('user@example.com');

    expect(result?.token).toHaveLength(64);
    expect(prisma.passwordResetToken.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          token: expect.not.stringContaining(result?.token ?? ''),
        }),
      }),
    );
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.headers).toMatchObject({ authorization: 'Bearer delivery-secret' });
    const body = JSON.parse(String(init.body)) as { to: string; text: string };
    expect(body.to).toBe('user@example.com');
    expect(body.text).toContain('https://etra.example.com/reset-password?token=');
    expect(body.text).toContain(result?.token);
  });
});
