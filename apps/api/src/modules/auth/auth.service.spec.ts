import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';

/** بدائل التبعيات الجديدة — هذه الاختبارات لا تفحص مسار الرمز نفسه. */
const otpStub = () =>
  ({ issue: vi.fn().mockResolvedValue({ sent: true }), verify: vi.fn() }) as never;
/** الافتراضي هنا: لا رمز عند الدخول، حتى تبقى اختبارات كلمة المرور مباشرة. */
const settingsStub = () => ({ get: vi.fn().mockResolvedValue(false) }) as never;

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
    const service = new AuthService(
      prisma as never,
      tokens as never,
      config as never,
      { isConfigured: true, send: vi.fn().mockResolvedValue(true) } as never,
      otpStub(),
      settingsStub(),
    );

    const result = await service.register({
      fullName: 'Mentor User',
      email: 'mentor@example.com',
      password: 'Passw0rd',
      role: 'MENTOR',
    });

    // التسجيل لم يعد يمنح جلسة: يرجع تحدّي رمز والحساب يبقى معلّقاً
    expect(result).toMatchObject({ requiresOtp: true, purpose: 'REGISTER' });
    expect(createdUsers[0]).toMatchObject({ role: 'STUDENT', status: 'PENDING' });
    expect(createdUsers[0]).not.toHaveProperty('mentorProfile');
    expect(createdUsers[0]).not.toHaveProperty('ambassadorProfile');
  });
});

describe('AuthService.requestPasswordReset', () => {
  it('fails closed when no mail provider is configured', async () => {
    const prisma = {
      user: { findFirst: vi.fn() },
      passwordResetToken: { create: vi.fn() },
    };
    const service = new AuthService(
      prisma as never,
      {} as never,
      { get: vi.fn().mockReturnValue(undefined) } as never,
      { isConfigured: false, send: vi.fn() } as never,
      otpStub(),
      settingsStub(),
    );

    await expect(service.requestPasswordReset('user@example.com')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
    expect(prisma.passwordResetToken.create).not.toHaveBeenCalled();
  });

  it('stores only a hash of the token and mails the raw reset link', async () => {
    const prisma = {
      user: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'user-1',
          email: 'user@example.com',
        }),
      },
      passwordResetToken: { create: vi.fn().mockResolvedValue({}) },
    };
    const send = vi.fn().mockResolvedValue(true);
    const config = {
      get: vi.fn((key: string) =>
        key === 'PASSWORD_RESET_URL'
          ? 'https://etra.example.com/reset-password'
          : undefined,
      ),
    };
    const service = new AuthService(
      prisma as never,
      {} as never,
      config as never,
      { isConfigured: true, send } as never,
      otpStub(),
      settingsStub(),
    );

    const result = await service.requestPasswordReset('user@example.com');

    expect(result?.token).toHaveLength(64);
    // المخزَّن هاش لا الرمز نفسه — تسريب قاعدة البيانات لا يمنح إعادة تعيين
    expect(prisma.passwordResetToken.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          token: expect.not.stringContaining(result?.token ?? ''),
        }),
      }),
    );
    const message = send.mock.calls[0]?.[0] as { to: string; text: string };
    expect(message.to).toBe('user@example.com');
    expect(message.text).toContain('https://etra.example.com/reset-password?token=');
    expect(message.text).toContain(result?.token);
  });

  it('surfaces a service error when the provider refuses the message', async () => {
    const prisma = {
      user: {
        findFirst: vi.fn().mockResolvedValue({ id: 'u', email: 'u@e.com' }),
      },
      passwordResetToken: { create: vi.fn().mockResolvedValue({}) },
    };
    const service = new AuthService(
      prisma as never,
      {} as never,
      { get: vi.fn().mockReturnValue(undefined) } as never,
      { isConfigured: true, send: vi.fn().mockResolvedValue(false) } as never,
      otpStub(),
      settingsStub(),
    );

    await expect(service.requestPasswordReset('u@e.com')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
