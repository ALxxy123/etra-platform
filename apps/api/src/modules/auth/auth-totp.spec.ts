import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { describe, expect, it, vi } from 'vitest';
import {
  AuthService,
  isOtpChallenge,
  isTotpChallenge,
  type LoginOutcome,
} from './auth.service';
import { TokensService } from './tokens.service';

const ACCESS_SECRET = 'unit-test-access-secret-0123456789';

async function build(options: {
  totpEnabled: boolean;
  role?: string;
  requireLoginOtp?: boolean;
  userOverrides?: Record<string, unknown>;
}) {
  const user = {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'finance@example.com',
    fullName: 'محاسب',
    role: options.role ?? 'FINANCE',
    status: 'ACTIVE',
    passwordHash: await argon2.hash('Password123'),
    sessionVersion: 3,
    deletedAt: null,
    loginOtpExemptAt: null,
    emailVerifiedAt: new Date(),
    avatarUrl: null,
    googleId: 'google-1',
    ...options.userOverrides,
  };
  const prisma = {
    user: {
      findFirst: vi.fn().mockResolvedValue(user),
      findUnique: vi.fn().mockResolvedValue(user),
      update: vi.fn(async ({ data }) => ({ ...user, ...data })),
    },
    refreshToken: { create: vi.fn().mockResolvedValue({}) },
    emailOtp: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
  };
  const config = {
    get: vi.fn(),
    getOrThrow: (key: string) => {
      if (key === 'JWT_ACCESS_SECRET') return ACCESS_SECRET;
      throw new Error(`missing ${key}`);
    },
  };
  const tokens = new TokensService(
    new JwtService({}),
    config as never,
    prisma as never,
  );
  const otp = {
    issue: vi.fn().mockResolvedValue({ sent: true }),
    verify: vi.fn().mockResolvedValue(undefined),
  };
  const totp = {
    isEnabled: vi.fn().mockResolvedValue(options.totpEnabled),
    verifyLogin: vi.fn().mockResolvedValue(undefined),
  };
  const service = new AuthService(
    prisma as never,
    tokens,
    config as never,
    { isConfigured: true, send: vi.fn().mockResolvedValue(true) } as never,
    otp as never,
    { get: vi.fn().mockResolvedValue(options.requireLoginOtp ?? false) } as never,
    { dispatch: vi.fn().mockResolvedValue(undefined) } as never,
    totp as never,
  );
  return { service, prisma, tokens, otp, totp, user };
}

function challengeOf(result: LoginOutcome): string {
  if (!isTotpChallenge(result)) throw new Error('expected a TOTP challenge');
  return result.challengeToken;
}

const wroteLastLogin = (prisma: { user: { update: ReturnType<typeof vi.fn> } }) =>
  prisma.user.update.mock.calls.some(
    ([args]) => (args as { data?: Record<string, unknown> }).data?.lastLoginAt,
  );

describe('الدخول مع تطبيق المصادقة (TOTP)', () => {
  it('كلمة مرور صحيحة لا تمنح جلسة — تعيد تحدّياً فقط', async () => {
    const { service, prisma } = await build({ totpEnabled: true });

    const result = await service.login({
      email: 'finance@example.com',
      password: 'Password123',
    });

    expect(isTotpChallenge(result)).toBe(true);
    expect(result).not.toHaveProperty('accessToken');
    expect(result).not.toHaveProperty('refreshToken');
    expect(prisma.refreshToken.create).not.toHaveBeenCalled();
    expect(wroteLastLogin(prisma)).toBe(false);
  });

  it('كلمة مرور خاطئة تُرفض قبل أي تحدٍّ', async () => {
    const { service, totp } = await build({ totpEnabled: true });
    await expect(
      service.login({ email: 'finance@example.com', password: 'wrong' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(totp.isEnabled).not.toHaveBeenCalled();
  });

  it('إثبات الخطوة الأولى لا يصلح رمزَ وصول', async () => {
    const { service } = await build({ totpEnabled: true });
    const token = challengeOf(
      await service.login({
        email: 'finance@example.com',
        password: 'Password123',
      }),
    );

    // `JwtStrategy` يتحقق بسرّ الوصول نفسه — يجب أن يفشل التوقيع.
    expect(() =>
      new JwtService({}).verify(token, { secret: ACCESS_SECRET }),
    ).toThrow();
  });

  it('رمز التطبيق الصحيح يكمل الدخول ويصدر الجلسة', async () => {
    const { service, prisma, totp, user } = await build({ totpEnabled: true });
    const token = challengeOf(
      await service.login({
        email: 'finance@example.com',
        password: 'Password123',
      }),
    );

    const session = await service.verifyTotp(token, '123456');

    expect(totp.verifyLogin).toHaveBeenCalledWith(user.id, '123456');
    expect(session.accessToken).toEqual(expect.any(String));
    expect(session.refreshToken).toEqual(expect.any(String));
    expect(session.user).toMatchObject({ id: user.id, role: 'FINANCE' });
    expect(prisma.refreshToken.create).toHaveBeenCalledOnce();
    expect(wroteLastLogin(prisma)).toBe(true);
  });

  it('رمز خاطئ لا يصدر جلسة', async () => {
    const { service, prisma, totp } = await build({ totpEnabled: true });
    totp.verifyLogin.mockRejectedValue(new BadRequestException('الرمز غير صحيح'));
    const token = challengeOf(
      await service.login({
        email: 'finance@example.com',
        password: 'Password123',
      }),
    );

    await expect(service.verifyTotp(token, '000000')).rejects.toThrow(
      'الرمز غير صحيح',
    );
    expect(prisma.refreshToken.create).not.toHaveBeenCalled();
    expect(wroteLastLogin(prisma)).toBe(false);
  });

  it('يرفض غياب الإثبات أو تزويره أو توقيعه بسرّ الوصول', async () => {
    const { service, totp, user } = await build({ totpEnabled: true });
    const forged = new JwtService({}).sign(
      { sub: user.id, sessionVersion: user.sessionVersion },
      { secret: ACCESS_SECRET, expiresIn: 300 },
    );

    for (const token of [undefined, '', 'not-a-jwt', forged]) {
      await expect(service.verifyTotp(token, '123456')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    }
    expect(totp.verifyLogin).not.toHaveBeenCalled();
  });

  it('إثباتٌ قديم لا يتجاوز إبطال الجلسات أو إيقاف الحساب', async () => {
    const { service, prisma, tokens, totp, user } = await build({
      totpEnabled: true,
    });

    const stale = tokens.signTotpChallenge(user.id, user.sessionVersion - 1);
    await expect(service.verifyTotp(stale, '123456')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    const live = tokens.signTotpChallenge(user.id, user.sessionVersion);
    prisma.user.findFirst.mockResolvedValue({ ...user, status: 'SUSPENDED' });
    await expect(service.verifyTotp(live, '123456')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(totp.verifyLogin).not.toHaveBeenCalled();
  });

  it('قوقل لا يتجاوز الخطوة الثانية', async () => {
    const { service, prisma } = await build({ totpEnabled: true, role: 'ADMIN' });

    const result = await service.loginWithGoogle({
      googleId: 'google-1',
      email: 'finance@example.com',
      emailVerified: true,
      fullName: 'محاسب',
      avatarUrl: null,
    } as never);

    expect(isTotpChallenge(result)).toBe(true);
    expect(prisma.refreshToken.create).not.toHaveBeenCalled();
    expect(wroteLastLogin(prisma)).toBe(false);
  });

  it('تطبيق المصادقة يُغني عن رمز البريد ولا يُرسَل الاثنان', async () => {
    const { service, otp } = await build({
      totpEnabled: true,
      requireLoginOtp: true,
    });

    const result = await service.login({
      email: 'finance@example.com',
      password: 'Password123',
    });

    expect(isTotpChallenge(result)).toBe(true);
    expect(isOtpChallenge(result)).toBe(false);
    expect(otp.issue).not.toHaveBeenCalled();
  });

  it('اجتياز رمز البريد لا يتجاوز تطبيق المصادقة', async () => {
    const { service, prisma } = await build({ totpEnabled: true });

    const result = await service.verifyOtp({
      email: 'finance@example.com',
      code: '123456',
      purpose: 'LOGIN',
    });

    expect(isTotpChallenge(result)).toBe(true);
    expect(prisma.refreshToken.create).not.toHaveBeenCalled();
  });

  it('بلا تفعيل يبقى الدخول كما كان', async () => {
    const { service, prisma } = await build({ totpEnabled: false });

    const result = await service.login({
      email: 'finance@example.com',
      password: 'Password123',
    });

    expect(result).toHaveProperty('accessToken');
    expect(prisma.refreshToken.create).toHaveBeenCalledOnce();
  });
});
