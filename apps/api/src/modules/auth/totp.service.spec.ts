import { HttpException, HttpStatus } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TotpService, hashRecoveryCode } from './totp.service';
import { base32Decode, hotp, totpStep } from './totp';

const USER = { id: '11111111-1111-4111-8111-111111111111', email: 'admin@example.com' };
const OTHER = '22222222-2222-4222-8222-222222222222';

type Row = {
  userId: string;
  secretEnc: string;
  enabledAt: Date | null;
  lastUsedStep: number | null;
  failedAttempts: number;
  lockedUntil: Date | null;
  recoveryCodes: string[];
};

/** قاعدة في الذاكرة تحترم الشروط الذرّية التي تعتمد عليها الخدمة. */
function fakePrisma() {
  const rows = new Map<string, Row>();
  const matches = (row: Row, where: Record<string, unknown>): boolean => {
    if ('enabledAt' in where && where.enabledAt === null && row.enabledAt) {
      return false;
    }
    if (Array.isArray(where.OR)) {
      const ok = (where.OR as Array<Record<string, unknown>>).some((cond) => {
        if (cond.lastUsedStep === null) return row.lastUsedStep === null;
        const lt = (cond.lastUsedStep as { lt: number }).lt;
        return row.lastUsedStep !== null && row.lastUsedStep < lt;
      });
      if (!ok) return false;
    }
    if (where.recoveryCodes) {
      const { has } = where.recoveryCodes as { has: string };
      if (!row.recoveryCodes.includes(has)) return false;
    }
    return true;
  };
  const apply = (row: Row, data: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(data)) {
      if (key === 'failedAttempts' && typeof value === 'object' && value) {
        row.failedAttempts += (value as { increment: number }).increment;
      } else {
        (row as Record<string, unknown>)[key] = value;
      }
    }
  };
  const userUpdate = vi.fn().mockResolvedValue({});
  const revoke = vi.fn().mockResolvedValue({ count: 1 });
  const prisma = {
    userTotp: {
      findUnique: vi.fn(async ({ where }: { where: { userId: string } }) => {
        const row = rows.get(where.userId);
        return row ? { ...row, recoveryCodes: [...row.recoveryCodes] } : null;
      }),
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { userId: string };
          create: Partial<Row>;
          update: Record<string, unknown>;
        }) => {
          const existing = rows.get(where.userId);
          if (existing) apply(existing, update);
          else
            rows.set(
              where.userId,
              Object.assign(
                {
                  enabledAt: null,
                  lastUsedStep: null,
                  failedAttempts: 0,
                  lockedUntil: null,
                  recoveryCodes: [],
                },
                create,
              ) as Row,
            );
        },
      ),
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { userId: string };
          data: Record<string, unknown>;
        }) => {
          const row = rows.get(where.userId)!;
          apply(row, data);
          return { ...row };
        },
      ),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { userId: string } & Record<string, unknown>;
          data: Record<string, unknown>;
        }) => {
          const row = rows.get(where.userId);
          if (!row || !matches(row, where)) return { count: 0 };
          apply(row, data);
          return { count: 1 };
        },
      ),
      delete: vi.fn(async ({ where }: { where: { userId: string } }) => {
        rows.delete(where.userId);
      }),
    },
    user: { update: userUpdate },
    refreshToken: { updateMany: revoke },
    $transaction: vi.fn(async (ops: Array<Promise<unknown>>) => Promise.all(ops)),
  };
  return { prisma, rows, userUpdate, revoke };
}

function build(secrets: Record<string, string> = {}) {
  const fake = fakePrisma();
  const env: Record<string, string> = {
    JWT_ACCESS_SECRET: 'unit-test-access-secret-0123456789',
    ...secrets,
  };
  const config = {
    get: (key: string) => env[key],
    getOrThrow: (key: string) => {
      if (!env[key]) throw new Error(`missing ${key}`);
      return env[key];
    },
  };
  const service = new TotpService(fake.prisma as never, config as never);
  return { service, ...fake };
}

const codeAt = (secret: string, nowMs: number, delta = 0) =>
  hotp(base32Decode(secret), totpStep(nowMs) + delta);

/** يفعّل الحساب ويعيد السرّ ورموز الاسترداد. */
async function enabled(ctx: ReturnType<typeof build>) {
  const setup = await ctx.service.beginSetup(USER);
  const { recoveryCodes } = await ctx.service.enable(
    USER.id,
    codeAt(setup.secret, Date.now()),
  );
  return { secret: setup.secret, recoveryCodes };
}

describe('TotpService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-10T09:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('الإعداد لا يفعّل شيئاً حتى يُؤكَّد برمز', async () => {
    const ctx = build();
    const setup = await ctx.service.beginSetup(USER);

    expect(setup.keyUri).toContain('otpauth://totp/');
    expect(setup.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    // السرّ لا يُخزَّن نصاً
    expect(ctx.rows.get(USER.id)!.secretEnc).not.toContain(setup.secret);
    expect(await ctx.service.isEnabled(USER.id)).toBe(false);
    expect(await ctx.service.status(USER.id)).toMatchObject({
      enabled: false,
      recoveryCodesLeft: 0,
    });
  });

  it('رمز خاطئ لا يفعّل، والصحيح يفعّل ويعيد عشرة رموز استرداد مخزَّنة بصماتٍ', async () => {
    const ctx = build();
    const setup = await ctx.service.beginSetup(USER);

    await expect(ctx.service.enable(USER.id, '000000')).rejects.toThrow(
      'الرمز غير صحيح',
    );
    expect(await ctx.service.isEnabled(USER.id)).toBe(false);

    const { recoveryCodes } = await ctx.service.enable(
      USER.id,
      codeAt(setup.secret, Date.now()),
    );
    expect(recoveryCodes).toHaveLength(10);
    expect(new Set(recoveryCodes).size).toBe(10);
    for (const code of recoveryCodes) expect(code).toMatch(/^[A-Z2-7]{5}-[A-Z2-7]{5}$/);

    const row = ctx.rows.get(USER.id)!;
    expect(row.enabledAt).toBeInstanceOf(Date);
    expect(row.recoveryCodes).toEqual(recoveryCodes.map(hashRecoveryCode));
    expect(JSON.stringify(row)).not.toContain(recoveryCodes[0]);
    expect(await ctx.service.status(USER.id)).toMatchObject({
      enabled: true,
      recoveryCodesLeft: 10,
    });
  });

  it('لا يبدأ إعداداً جديداً فوق حساب مفعّل', async () => {
    const ctx = build();
    await enabled(ctx);
    await expect(ctx.service.beginSetup(USER)).rejects.toThrow('مفعّل مسبقاً');
  });

  it('الدخول: يقبل رمز النافذة التالية ويرفض إعادة استعماله', async () => {
    const ctx = build();
    const { secret } = await enabled(ctx);

    // رمز التفعيل نفسه لا يصلح للدخول — نافذته استُهلكت.
    await expect(
      ctx.service.verifyLogin(USER.id, codeAt(secret, Date.now())),
    ).rejects.toThrow('الرمز غير صحيح');

    vi.advanceTimersByTime(30_000);
    const code = codeAt(secret, Date.now());
    await expect(ctx.service.verifyLogin(USER.id, code)).resolves.toBeUndefined();
    await expect(ctx.service.verifyLogin(USER.id, code)).rejects.toThrow(
      'الرمز غير صحيح',
    );
  });

  it('يقفل بعد خمس محاولات خاطئة ويرفض حتى الرمز الصحيح أثناء القفل', async () => {
    const ctx = build();
    const { secret } = await enabled(ctx);
    vi.advanceTimersByTime(60_000);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(ctx.service.verifyLogin(USER.id, '000000')).rejects.toThrow(
        'الرمز غير صحيح',
      );
    }

    const locked = await ctx.service
      .verifyLogin(USER.id, codeAt(secret, Date.now()))
      .catch((error: unknown) => error);
    expect(locked).toBeInstanceOf(HttpException);
    expect((locked as HttpException).getStatus()).toBe(
      HttpStatus.TOO_MANY_REQUESTS,
    );

    // بعد انقضاء القفل يعود الرمز الصحيح مقبولاً.
    vi.advanceTimersByTime(15 * 60_000 + 1_000);
    await expect(
      ctx.service.verifyLogin(USER.id, codeAt(secret, Date.now())),
    ).resolves.toBeUndefined();
  });

  it('رمز الاسترداد يُقبل مرة واحدة فقط، بأي حالة أحرف وبلا شرطة', async () => {
    const ctx = build();
    const { recoveryCodes } = await enabled(ctx);
    const typed = recoveryCodes[3]!.toLowerCase().replace('-', ' ');

    await expect(ctx.service.verifyLogin(USER.id, typed)).resolves.toBeUndefined();
    expect((await ctx.service.status(USER.id)).recoveryCodesLeft).toBe(9);
    await expect(ctx.service.verifyLogin(USER.id, typed)).rejects.toThrow(
      'الرمز غير صحيح',
    );
  });

  it('الإيقاف يطلب رمزاً صحيحاً', async () => {
    const ctx = build();
    const { recoveryCodes } = await enabled(ctx);

    await expect(ctx.service.disable(USER.id, '000000')).rejects.toThrow(
      'الرمز غير صحيح',
    );
    expect(await ctx.service.isEnabled(USER.id)).toBe(true);

    await ctx.service.disable(USER.id, recoveryCodes[0]!);
    expect(await ctx.service.isEnabled(USER.id)).toBe(false);
    expect(ctx.rows.has(USER.id)).toBe(false);
  });

  it('تجديد رموز الاسترداد يُبطل القديمة', async () => {
    const ctx = build();
    const { secret, recoveryCodes: old } = await enabled(ctx);
    vi.advanceTimersByTime(30_000);

    const { recoveryCodes: fresh } = await ctx.service.regenerateRecoveryCodes(
      USER.id,
      codeAt(secret, Date.now()),
    );
    expect(fresh).toHaveLength(10);
    await expect(ctx.service.verifyLogin(USER.id, old[0]!)).rejects.toThrow(
      'الرمز غير صحيح',
    );
    await expect(
      ctx.service.verifyLogin(USER.id, fresh[0]!),
    ).resolves.toBeUndefined();
  });

  it('الأدمن يعيد ضبط حساب غيره ويُبطل جلساته، ولا يعيد ضبط نفسه', async () => {
    const ctx = build();
    await enabled(ctx);

    await expect(ctx.service.adminReset(USER.id, USER.id)).rejects.toThrow(
      'لا تعيد ضبط حسابك',
    );
    expect(await ctx.service.isEnabled(USER.id)).toBe(true);

    await ctx.service.adminReset(USER.id, OTHER);
    expect(await ctx.service.isEnabled(USER.id)).toBe(false);
    expect(ctx.userUpdate).toHaveBeenCalledWith({
      where: { id: USER.id },
      data: { sessionVersion: { increment: 1 } },
    });
    expect(ctx.revoke).toHaveBeenCalled();

    await expect(ctx.service.adminReset(USER.id, OTHER)).rejects.toThrow(
      'غير مفعّل',
    );
  });

  it('تغيّر مفتاح التشفير لا يُحتسب محاولة خاطئة، ورموز الاسترداد تبقى صالحة', async () => {
    const ctx = build();
    const { secret, recoveryCodes } = await enabled(ctx);
    vi.advanceTimersByTime(30_000);

    // الخادم نفسه بقاعدته، وقد دُوِّر سرّه بلا TOTP_ENCRYPTION_KEY.
    const rotated = new TotpService(
      ctx.prisma as never,
      {
        get: () => undefined,
        getOrThrow: () => 'a-rotated-access-secret-9876543210',
      } as never,
    );
    await expect(
      rotated.verifyLogin(USER.id, codeAt(secret, Date.now())),
    ).rejects.toThrow('رمز استرداد');
    expect(ctx.rows.get(USER.id)!.failedAttempts).toBe(0);
    await expect(
      rotated.verifyLogin(USER.id, recoveryCodes[0]!),
    ).resolves.toBeUndefined();
  });

  it('TOTP_ENCRYPTION_KEY يفصل التشفير عن سرّ الرموز', async () => {
    const key = { TOTP_ENCRYPTION_KEY: 'a-dedicated-totp-key-0123456789abcdef' };
    const ctx = build(key);
    const { secret } = await enabled(ctx);
    vi.advanceTimersByTime(30_000);

    const rotatedJwt = new TotpService(
      ctx.prisma as never,
      {
        get: (name: string) =>
          name === 'TOTP_ENCRYPTION_KEY' ? key.TOTP_ENCRYPTION_KEY : undefined,
        getOrThrow: () => 'a-rotated-access-secret-9876543210',
      } as never,
    );
    await expect(
      rotatedJwt.verifyLogin(USER.id, codeAt(secret, Date.now())),
    ).resolves.toBeUndefined();
  });
});

describe('TotpService قبل تشغيل الهجرة', () => {
  const config = { get: () => undefined, getOrThrow: () => 'unit-test-access-secret-0123456789' };

  it('جدول غير موجود (P2021) = لا أحد مفعّل، فلا يسقط تسجيل الدخول', async () => {
    const { Prisma } = await import('@prisma/client');
    const missing = new Prisma.PrismaClientKnownRequestError(
      'The table `public.user_totp` does not exist in the current database.',
      { code: 'P2021', clientVersion: 'test' },
    );
    const prisma = { userTotp: { findUnique: vi.fn().mockRejectedValue(missing) } };
    const service = new TotpService(prisma as never, config as never);

    await expect(service.isEnabled(USER.id)).resolves.toBe(false);
  });

  it('أي خطأ آخر في القاعدة يُرمى — لا يُفتح الباب بالشك', async () => {
    const prisma = {
      userTotp: { findUnique: vi.fn().mockRejectedValue(new Error('connection lost')) },
    };
    const service = new TotpService(prisma as never, config as never);

    await expect(service.isEnabled(USER.id)).rejects.toThrow('connection lost');
  });
});
