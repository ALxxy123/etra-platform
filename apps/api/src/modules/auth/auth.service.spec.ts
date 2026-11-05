import {
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ACADEMIC_EMAIL_MESSAGE } from '@etra/validators';
import { AcademicEmailNotAllowedException, AuthService, sameSecret } from './auth.service';

/** بدائل التبعيات الجديدة — هذه الاختبارات لا تفحص مسار الرمز نفسه. */
const otpStub = () =>
  ({ issue: vi.fn().mockResolvedValue({ sent: true }), verify: vi.fn() }) as never;
/** الافتراضي هنا: لا رمز عند الدخول، حتى تبقى اختبارات كلمة المرور مباشرة. */
const settingsStub = () => ({ get: vi.fn().mockResolvedValue(false) }) as never;
/** مُرسِل الأوسمة — يُبثّ إليه عند تفعيل الحساب، ولا يعني هذه الاختبارات. */
const badgesStub = () =>
  ({ dispatch: vi.fn().mockResolvedValue(undefined) }) as never;

describe('AuthService.register', () => {
  it('creates public registrations as STUDENT even when a privileged role is requested', async () => {
    const createdUsers: unknown[] = [];
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue(null),
        // حارس البريد الجامعي يسأل: هل هذا العنوان `studentEmail` لحساب آخر؟
        findFirst: vi.fn().mockResolvedValue(null),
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
      badgesStub(),
    );

    const result = await service.register({
      fullName: 'Mentor User',
      email: 'mentor@etra.sa',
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

/**
 * البريد الجامعي بريد توثيق لا بريد حساب.
 *
 * الفخّ الذي تحرس منه هذه الاختبارات وقع فعلاً على مستخدمين حقيقيين: يسجّل
 * الطالب ببريده الجامعي، فلا يُكمل، فيعيد التسجيل ببريد شخصي — فيصير له
 * حسابان، ويذهب توثيقه وخصمه إلى أحدهما دون الآخر.
 */
describe('AuthService — البريد الجامعي لا يصلح بريد حساب', () => {
  const buildRegisterService = (studentEmailOwner: unknown = null) => {
    const create = vi.fn(async ({ data }) => ({ id: 'user-1', ...data }));
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue(null),
        findFirst: vi.fn().mockResolvedValue(studentEmailOwner),
        create,
      },
    };
    const service = new AuthService(
      prisma as never,
      {
        signAccessToken: vi.fn().mockReturnValue('access-token'),
        issueRefreshToken: vi.fn().mockResolvedValue('refresh-token'),
      } as never,
      { get: vi.fn() } as never,
      { isConfigured: true, send: vi.fn().mockResolvedValue(true) } as never,
      otpStub(),
      settingsStub(),
      badgesStub(),
    );
    return { service, create };
  };

  const register = (service: AuthService, email: string) =>
    service.register({
      fullName: 'طالب',
      email,
      password: 'Passw0rd',
      role: 'STUDENT',
    });

  it.each([
    's44451743@students.tu.edu.sa',
    '444801477@ub.edu.sa',
    '446274621@tvtc.edu.sa',
  ])('يرفض التسجيل بالبريد الجامعي %s ولا ينشئ حساباً', async (email) => {
    const { service, create } = buildRegisterService();

    await expect(register(service, email)).rejects.toBeInstanceOf(
      AcademicEmailNotAllowedException,
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('الرسالة تدلّ على المخرج: بريد شخصي ثم توثيق للخصم', async () => {
    const { service } = buildRegisterService();

    await expect(register(service, 'me@ksu.edu.sa')).rejects.toThrow(
      ACADEMIC_EMAIL_MESSAGE,
    );
  });

  /**
   * معهدٌ نطاقه غير أكاديمي الشكل ووُثّق بالإثبات اليدوي: الحارس الشكلي
   * يمرّره، ويمسكه الحارس الثاني.
   */
  it('يرفض بريداً هو أصلاً بريد توثيق لحساب آخر', async () => {
    const { service, create } = buildRegisterService({ id: 'other-user' });

    await expect(register(service, 'student@institute.org')).rejects.toThrow(
      'البريد الإلكتروني مستخدم مسبقاً',
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('لا يعترض البريد الشخصي', async () => {
    const { service, create } = buildRegisterService();

    await expect(
      register(service, 'ghalaaltwairqi495@gmail.com'),
    ).resolves.toMatchObject({ requiresOtp: true });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('يمنع إنشاء حساب قوقل جديد ببريد جامعي', async () => {
    const create = vi.fn();
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue(null),
        findFirst: vi.fn().mockResolvedValue(null),
        create,
      },
    };
    const service = new AuthService(
      prisma as never,
      {} as never,
      { get: vi.fn() } as never,
      {} as never,
      otpStub(),
      settingsStub(),
      badgesStub(),
    );

    await expect(
      service.loginWithGoogle({
        googleId: 'g-new',
        email: 's230045717@seu.edu.sa',
        fullName: 'طالبة',
        emailVerified: true,
      }),
    ).rejects.toBeInstanceOf(AcademicEmailNotAllowedException);
    expect(create).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ الاختبار الأهمّ هنا. حسابان حقيقيان ببريد جامعي أُنشئا قبل هذه
   * القاعدة، والقاعدة تمنع فخّاً جديداً ولا تطرد من وقع فيه: الحارس في فرع
   * الإنشاء وحده.
   */
  it('لا يمنع حساباً قائماً ببريد جامعي من الدخول', async () => {
    const existing = {
      id: 'user-seu',
      email: 's230045717@seu.edu.sa',
      fullName: 'طالبة',
      role: 'STUDENT',
      status: 'ACTIVE',
      deletedAt: null,
      emailVerifiedAt: new Date(),
      avatarUrl: null,
    };
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue(existing),
        findFirst: vi.fn().mockResolvedValue(existing),
        update: vi.fn(async ({ data }) => ({ ...existing, ...data })),
      },
    };
    const service = new AuthService(
      prisma as never,
      {
        signAccessToken: vi.fn().mockReturnValue('access-token'),
        issueRefreshToken: vi.fn().mockResolvedValue('refresh-token'),
      } as never,
      { get: vi.fn() } as never,
      { isConfigured: true, send: vi.fn().mockResolvedValue(true) } as never,
      otpStub(),
      settingsStub(),
      badgesStub(),
    );

    await expect(
      service.loginWithGoogle({
        googleId: 'g-seu',
        email: 's230045717@seu.edu.sa',
        fullName: 'طالبة',
        emailVerified: true,
      }),
    ).resolves.toMatchObject({ accessToken: 'access-token' });
  });
});

describe('AuthService.verifyOtp', () => {
  it.each(['SUSPENDED', 'INACTIVE']) (
    'does not reactivate a %s account with an old registration OTP',
    async (status) => {
      const update = vi.fn();
      const verify = vi.fn();
      const prisma = {
        user: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'user-1',
            email: 'user@etra.sa',
            status,
            emailVerifiedAt: null,
          }),
          update,
        },
      };
      const service = new AuthService(
        prisma as never,
        {} as never,
        { get: vi.fn() } as never,
        {} as never,
        { issue: vi.fn(), verify } as never,
        settingsStub(),
        badgesStub(),
      );

      await expect(
        service.verifyOtp({
          email: 'user@etra.sa',
          code: '123456',
          purpose: 'REGISTER',
        }),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(verify).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
    },
  );
});

describe('AuthService.loginWithGoogle', () => {
  /** مستخدم قائم مربوط بقوقل — الحالة التي يقع فيها مدير المنصة. */
  const googleUser = {
    id: 'user-g1',
    email: 'admin@etra.sa',
    fullName: 'Admin',
    role: 'ADMIN',
    status: 'ACTIVE',
    deletedAt: null,
    emailVerifiedAt: new Date(),
    avatarUrl: null,
  };
  const profile = {
    googleId: 'g-123',
    email: 'admin@etra.sa',
    fullName: 'Admin',
    emailVerified: true,
    avatarUrl: undefined,
  };

  const buildService = (
    requireLoginOtp: boolean,
    issue = vi.fn(),
    role = 'STUDENT',
    userOverrides: Record<string, unknown> = {},
  ) => {
    const user = { ...googleUser, role, ...userOverrides };
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue(user),
        findFirst: vi.fn().mockResolvedValue(user),
        update: vi.fn(async ({ data }) => ({ ...user, ...data })),
      },
      emailOtp: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const tokens = {
      signAccessToken: vi.fn().mockReturnValue('access-token'),
      issueRefreshToken: vi.fn().mockResolvedValue('refresh-token'),
    };
    const service = new AuthService(
      prisma as never,
      tokens as never,
      { get: vi.fn() } as never,
      { isConfigured: true, send: vi.fn().mockResolvedValue(true) } as never,
      { issue, verify: vi.fn() } as never,
      { get: vi.fn().mockResolvedValue(requireLoginOtp) } as never,
      badgesStub(),
    );
    return { service, prisma, tokens };
  };

  it('يطلب رمز تحقق عند تفعيل الإعداد ولا يمنح جلسة', async () => {
    const issue = vi.fn().mockResolvedValue({ sent: true });
    const { service, tokens } = buildService(true, issue);

    const result = await service.loginWithGoogle(profile);

    expect(result).toMatchObject({
      requiresOtp: true,
      purpose: 'LOGIN',
      email: googleUser.email,
    });
    expect(issue).toHaveBeenCalledWith(
      expect.objectContaining({ id: googleUser.id }),
      'LOGIN',
    );
    // لا جلسة تُصدَر قبل التحقق من الرمز
    expect(tokens.issueRefreshToken).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain('access-token');
  });

  it('يمنح الجلسة مباشرة عند تعطيل الإعداد', async () => {
    const issue = vi.fn();
    const { service, tokens } = buildService(false, issue);

    const result = await service.loginWithGoogle(profile);

    expect(result).toMatchObject({ accessToken: 'access-token' });
    expect(issue).not.toHaveBeenCalled();
    expect(tokens.issueRefreshToken).toHaveBeenCalled();
  });

  it('الإدارة مستثناة من الرمز حتى مع تفعيل الإعداد', async () => {
    // الاستثناء متعمّد: حساب الإدارة على قوقل بلا كلمة مرور، وتعطّل البريد
    // بدونه يقفل اللوحة كلها
    const issue = vi.fn();
    const { service } = buildService(true, issue, 'ADMIN');

    const result = await service.loginWithGoogle(profile);

    expect(result).toMatchObject({ accessToken: 'access-token' });
    expect(issue).not.toHaveBeenCalled();
  });

  it('الحساب المُعفى يدخل بلا رمز رغم تفعيل الإعداد', async () => {
    // الإعفاء استثناء من الإعداد العام لا تابع له: الإعداد `true` هنا
    const issue = vi.fn();
    const { service, tokens } = buildService(true, issue, 'STUDENT', {
      loginOtpExemptAt: new Date(),
    });

    const result = await service.loginWithGoogle(profile);

    expect(result).toMatchObject({ accessToken: 'access-token' });
    expect(issue).not.toHaveBeenCalled();
    expect(tokens.issueRefreshToken).toHaveBeenCalled();
  });

  it('التهدئة (429) تُوصله لشاشة الرمز بدل إسقاط الدخول', async () => {
    // رمز صالح أُرسل قبل أقل من دقيقة ولم يُستهلك — إسقاط الطلب هنا يحبس
    // المستخدم في «فشل الدخول عبر قوقل» رغم أن الرمز في بريده
    const issue = vi
      .fn()
      .mockRejectedValue(
        new HttpException('انتظر 42 ثانية', HttpStatus.TOO_MANY_REQUESTS),
      );
    const { service } = buildService(true, issue);

    const result = await service.loginWithGoogle(profile);

    expect(result).toMatchObject({
      requiresOtp: true,
      purpose: 'LOGIN',
      emailSent: false,
    });
  });

  it('يعيد رمي أخطاء الرمز غير المتعلقة بالتهدئة', async () => {
    const issue = vi.fn().mockRejectedValue(new Error('مزوّد البريد انهار'));
    const { service } = buildService(true, issue);

    await expect(service.loginWithGoogle(profile)).rejects.toThrow(
      'مزوّد البريد انهار',
    );
  });

  /**
   * ⚠️ ثغرة مُصلَحة (pre-account takeover): مهاجمٌ يسجّل ببريد الضحية وكلمة
   * مرور يعرفها، فيبقى الحساب `PENDING` لأنه لا يملك الرمز. ثم تدخل الضحية
   * بقوقل فيُربط الحساب — **وكلمة مرور المهاجم باقية فيه**. فإن فُعّل الحساب
   * لاحقاً دخل المهاجم بكلمة مروره. قوقل أثبت ملكية البريد، فما كتبه طرفٌ لم
   * يثبتها يُمحى.
   */
  it('يمحو كلمة مرور حساب معلّق لم يُثبت أحدٌ بريده ويفعّله عند الربط بقوقل', async () => {
    const { service, prisma } = buildService(false, vi.fn(), 'STUDENT', {
      status: 'PENDING',
      emailVerifiedAt: null,
      passwordHash: 'argon2-hash-set-by-attacker',
      googleId: null,
    });
    prisma.user.findUnique.mockResolvedValueOnce(null);

    const result = await service.loginWithGoogle(profile);

    const linkCall = prisma.user.update.mock.calls[0]![0] as {
      data: Record<string, unknown>;
    };
    expect(linkCall.data).toMatchObject({
      googleId: profile.googleId,
      passwordHash: null,
      status: 'ACTIVE',
    });
    expect(linkCall.data.emailVerifiedAt).toBeInstanceOf(Date);
    expect(result).toMatchObject({ accessToken: 'access-token' });
  });

  it('لا يمسّ كلمة مرور حساب نشط أثبت صاحبه بريده', async () => {
    const { service, prisma } = buildService(false, vi.fn(), 'STUDENT', {
      passwordHash: 'owner-hash',
    });

    await service.loginWithGoogle(profile);

    const linkCall = prisma.user.update.mock.calls[0]![0] as {
      data: Record<string, unknown>;
    };
    expect(linkCall.data).not.toHaveProperty('passwordHash');
    expect(linkCall.data).not.toHaveProperty('status');
  });

  it('لا يسجّل lastLoginAt قبل اجتياز الرمز', async () => {
    const { service, prisma } = buildService(
      true,
      vi.fn().mockResolvedValue({ sent: true }),
    );

    await service.loginWithGoogle(profile);

    const wroteLastLogin = prisma.user.update.mock.calls.some(
      ([args]) => (args as { data?: Record<string, unknown> }).data?.lastLoginAt,
    );
    expect(wroteLastLogin).toBe(false);
  });
});

describe('AuthService.requestPasswordReset', () => {
  it('keeps a programme destination in reset emails but never an external destination', () => {
    const service = new AuthService({} as never, {} as never,
      { get: (key: string) => key === 'WEB_ORIGIN' ? 'https://etra.sa' : undefined } as never,
      {} as never, otpStub(), settingsStub(), badgesStub());
    expect(new URL(service.passwordResetUrl('token', '/bootcamps/network')).searchParams.get('next')).toBe('/bootcamps/network');
    for (const next of ['//evil.test', '/\\evil.test', 'https://evil.test', '/bootcamps/a?redirect=evil']) {
      expect(new URL(service.passwordResetUrl('token', next)).searchParams.has('next')).toBe(false);
    }
  });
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
      badgesStub(),
    );

    await expect(service.requestPasswordReset('user@etra.sa')).rejects.toBeInstanceOf(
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
          email: 'user@etra.sa',
        }),
      },
      passwordResetToken: {
        create: vi.fn().mockResolvedValue({}),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      $transaction: vi.fn().mockResolvedValue([]),
    };
    const send = vi.fn().mockResolvedValue(true);
    const config = {
      get: vi.fn((key: string) =>
        key === 'PASSWORD_RESET_URL'
          ? 'https://etra.sa/reset-password'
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
      badgesStub(),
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
    expect(message.to).toBe('user@etra.sa');
    expect(message.text).toContain('https://etra.sa/reset-password?token=');
    expect(message.text).toContain(result?.token);
  });

  /**
   * إصدار رابط جديد يجب أن يُبطل ما سبقه: بدونه تتعايش عدّة روابط صالحة
   * للمستخدم نفسه، فيكفي تسريب أقدمها لاختطاف الحساب رغم أن صاحبه طلب أحدث.
   */
  it('يُبطل روابط الاستعادة السابقة قبل إصدار رابط جديد', async () => {
    const prisma = {
      user: {
        findFirst: vi.fn().mockResolvedValue({ id: 'user-1', email: 'user@etra.sa' }),
      },
      passwordResetToken: {
        create: vi.fn().mockResolvedValue({}),
        updateMany: vi.fn().mockResolvedValue({ count: 2 }),
      },
      $transaction: vi.fn().mockResolvedValue([]),
    };
    const service = new AuthService(
      prisma as never,
      {} as never,
      { get: vi.fn().mockReturnValue(undefined) } as never,
      { isConfigured: true, send: vi.fn().mockResolvedValue(true) } as never,
      otpStub(),
      settingsStub(),
      badgesStub(),
    );

    await service.requestPasswordReset('u@e.com');

    expect(prisma.passwordResetToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: 'user-1', usedAt: null }),
      }),
    );
    // الإبطال والإنشاء في معاملة واحدة: لا لحظة يبقى فيها المستخدم بلا رمز حيّ
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('surfaces a service error when the provider refuses the message', async () => {
    const prisma = {
      user: {
        findFirst: vi.fn().mockResolvedValue({ id: 'user-1', email: 'user@etra.sa' }),
      },
      passwordResetToken: {
        create: vi.fn().mockResolvedValue({}),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      $transaction: vi.fn().mockResolvedValue([]),
    };
    const service = new AuthService(
      prisma as never,
      {} as never,
      { get: vi.fn().mockReturnValue(undefined) } as never,
      { isConfigured: true, send: vi.fn().mockResolvedValue(false) } as never,
      otpStub(),
      settingsStub(),
      badgesStub(),
    );

    await expect(service.requestPasswordReset('u@e.com')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});

describe('AuthService.login — حدّ الفشل لكل حساب', () => {
  async function serviceWithUser() {
    const argon2 = await import('argon2');
    const passwordHash = await argon2.hash('Correct1pass');
    const user = { id: 'u1', email: 'victim@etra.sa', passwordHash, status: 'ACTIVE', role: 'STUDENT', loginOtpExemptAt: null, sessionVersion: 0, fullName: 'ضحية' };
    const prisma = {
      user: {
        findFirst: vi.fn(async ({ where }: { where: { email: string } }) => (where.email === user.email ? user : null)),
        update: vi.fn().mockResolvedValue(user),
      },
    };
    const tokens = { signAccessToken: vi.fn().mockReturnValue('access'), issueRefreshToken: vi.fn().mockResolvedValue('refresh') };
    const service = new AuthService(prisma as never, tokens as never, { get: vi.fn() } as never,
      { isConfigured: true, send: vi.fn() } as never, otpStub(), settingsStub(), badgesStub());
    return { service, prisma };
  }

  it('locks password login for the account after ten failures, even with the right password', async () => {
    const { service } = await serviceWithUser();
    for (let i = 0; i < 10; i += 1) {
      await expect(service.login({ email: 'victim@etra.sa', password: `wrong${i}` })).rejects.toBeInstanceOf(UnauthorizedException);
    }
    const locked = service.login({ email: 'VICTIM@etra.sa', password: 'Correct1pass' });
    await expect(locked).rejects.toBeInstanceOf(HttpException);
    await expect(locked).rejects.toMatchObject({ status: HttpStatus.TOO_MANY_REQUESTS });
    await expect(locked).rejects.toThrow(/نسيت كلمة المرور/);
  }, 30_000);

  it('counts unknown emails too, so lockout timing does not reveal registered accounts', async () => {
    const { service, prisma } = await serviceWithUser();
    for (let i = 0; i < 10; i += 1) {
      await expect(service.login({ email: 'ghost@etra.sa', password: 'x' })).rejects.toBeInstanceOf(UnauthorizedException);
    }
    await expect(service.login({ email: 'ghost@etra.sa', password: 'x' })).rejects.toMatchObject({ status: HttpStatus.TOO_MANY_REQUESTS });
    // القفل لا يمسّ حساباً آخر.
    prisma.user.update.mockClear();
    await expect(service.login({ email: 'victim@etra.sa', password: 'wrong' })).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

describe('sameSecret', () => {
  it('matches only the identical secret, including missing or empty input', () => {
    expect(sameSecret('bootstrap-token', 'bootstrap-token')).toBe(true);
    expect(sameSecret('bootstrap-tokeN', 'bootstrap-token')).toBe(false);
    expect(sameSecret('bootstrap', 'bootstrap-token')).toBe(false);
    expect(sameSecret(undefined, 'bootstrap-token')).toBe(false);
    expect(sameSecret('', 'bootstrap-token')).toBe(false);
  });
});
