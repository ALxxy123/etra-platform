import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { LifecycleService } from './lifecycle.service';

const USER = '0b6f2c1e-8a1d-4c2b-9f3e-1a2b3c4d5e6f';

function build(env: Record<string, string | undefined> = {}, prisma: Record<string, unknown> = {}) {
  const values: Record<string, string | undefined> = {
    LIFECYCLE_MODE: 'live',
    WEB_ORIGIN: 'https://etra.sa',
    JWT_ACCESS_SECRET: 'jwt-secret-for-tests-only',
    ...env,
  };
  const config = {
    get: (key: string) => values[key],
    getOrThrow: (key: string) => {
      if (!values[key]) throw new Error(`missing ${key}`);
      return values[key];
    },
  };
  const mail = { isConfigured: true, send: vi.fn().mockResolvedValue(true) };
  const service = new LifecycleService(prisma as never, config as never, mail as never);
  return { service, mail };
}

describe('LifecycleService — الوضع والصندوق', () => {
  it('الوضع الافتراضي متوقف، والقيم غير المعروفة متوقفة', () => {
    expect(build({ LIFECYCLE_MODE: undefined }).service.mode).toBe('off');
    expect(build({ LIFECYCLE_MODE: 'yes' }).service.mode).toBe('off');
    expect(build({ LIFECYCLE_MODE: 'dry-run' }).service.mode).toBe('dry-run');
  });

  it('لا يكتب شيئاً والمحرك متوقف — لا تتكدّس رسائل قديمة تنفجر عند التشغيل', async () => {
    const createMany = vi.fn();
    const { service } = build({ LIFECYCLE_MODE: 'off' }, { lifecycleMessage: { createMany } });
    await expect(
      service.enqueueMany([{ userId: USER, kind: 'welcome', dedupeKey: 'k' }]),
    ).resolves.toBe(0);
    expect(createMany).not.toHaveBeenCalled();
  });

  it('يكتب الفئة من السجلّ ويتجاهل المكرّر بقيد التفرّد', async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 1 });
    const { service } = build({}, { lifecycleMessage: { createMany } });
    await service.enqueueMany([{ userId: USER, kind: 'session_reminder', dedupeKey: 'k', data: { a: 1 } }]);
    expect(createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ category: 'REMINDER', kind: 'session_reminder', dedupeKey: 'k', enrollmentId: null }),
      ],
      skipDuplicates: true,
    });
  });

  it('نقطة التفعيل لا ترمي أبداً — تسجيلٌ محفوظ أهم من رسالة', async () => {
    const { service } = build({}, { enrollment: { findUnique: vi.fn().mockRejectedValue(new Error('db down')) } });
    await expect(service.enrollmentActivated('e')).resolves.toBeUndefined();
  });

  it('رسالة التأكيد مفتاحها نافذة الوصول', async () => {
    const expiresAt = new Date('2026-11-10T09:00:00Z');
    const createMany = vi.fn().mockResolvedValue({ count: 1 });
    const { service } = build(
      {},
      {
        enrollment: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'e1',
            studentId: USER,
            courseId: 'c1',
            accessStartsAt: new Date('2026-09-10T09:00:00Z'),
            expiresAt,
            course: { title: 'معسكر', deliveryMode: 'RECORDED' },
          }),
        },
        lifecycleMessage: { createMany },
      },
    );
    await service.enrollmentActivated('e1');
    expect(createMany.mock.calls[0]![0].data[0]).toMatchObject({
      kind: 'welcome',
      dedupeKey: `welcome:e1:${expiresAt.toISOString()}`,
      data: { expiresAt: expiresAt.toISOString(), courseTitle: 'معسكر' },
    });
  });
});

describe('LifecycleService — روابط الإيقاف الموقّعة', () => {
  it('يتحقق من رابطه ويستخرج الفئة', () => {
    const { service } = build();
    expect(service.verifyToken(service.token(USER, 'motivation'))).toEqual({ userId: USER, key: 'motivation' });
  });

  it('يرفض العبث بالحمولة أو التوقيع أو الشكل', () => {
    const { service } = build();
    const [payload, signature] = service.token(USER, 'news').split('.');
    const forged = Buffer.from(JSON.stringify({ u: USER, k: 'reminders', exp: Date.now() + 1e9 })).toString('base64url');
    for (const token of [`${forged}.${signature}`, `${payload}.x${signature}`, `${payload}`, `${payload}.${signature}.extra`, '']) {
      expect(() => service.verifyToken(token!)).toThrow(BadRequestException);
    }
  });

  it('ينتهي بعد مدته', () => {
    const { service } = build();
    const token = service.token(USER, 'news', Date.now() - 200 * 86_400_000);
    expect(() => service.verifyToken(token)).toThrow(BadRequestException);
  });

  it('رابط موقّع بسرّ لا يصلح بسرّ آخر', () => {
    const token = build({ LIFECYCLE_UNSUBSCRIBE_SECRET: 'a'.repeat(40) }).service.token(USER, 'news');
    expect(() => build({ LIFECYCLE_UNSUBSCRIBE_SECRET: 'b'.repeat(40) }).service.verifyToken(token)).toThrow();
    expect(() => build().service.verifyToken(token)).toThrow();
  });

  it('الإيقاف يغيّر الفئة المقصودة وحدها', async () => {
    const upsert = vi.fn().mockResolvedValue({});
    const { service } = build({}, {
      lifecyclePreference: { upsert, findUnique: vi.fn().mockResolvedValue(null) },
    });
    await expect(service.unsubscribe(service.token(USER, 'reminders'))).resolves.toEqual({ key: 'reminders' });
    expect(upsert).toHaveBeenCalledWith({
      where: { userId: USER },
      create: { userId: USER, reminders: false },
      update: { reminders: false },
    });
  });

  it('الرابط يشير إلى صفحة التأكيد في المنصة', () => {
    expect(build().service.unsubscribeUrl(USER, 'news')).toMatch(/^https:\/\/etra\.sa\/email\/unsubscribe\?token=/);
  });
});

describe('LifecycleService — الإدارة', () => {
  it('المعاينة لقاعدة معروفة فقط', () => {
    const { service } = build();
    expect(service.preview('expiry_7').subject).toContain('أسبوع');
    expect(() => service.preview('nope')).toThrow();
  });

  it('الإرسال التجريبي إلى بريد الأدمن وحده وبعنوان تجربة', async () => {
    const { service, mail } = build({}, {
      user: { findUniqueOrThrow: vi.fn().mockResolvedValue({ email: 'admin@etra.sa' }) },
    });
    await expect(service.sendTest('admin', 'welcome')).resolves.toEqual({ sent: true, to: 'admin@etra.sa' });
    expect(mail.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'admin@etra.sa', subject: expect.stringMatching(/^\[تجربة\]/) }),
    );
  });

  it('لا تُعاد إلا الرسائل الفاشلة يقيناً', async () => {
    const tx = {
      lifecycleMessage: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      lifecycleAudit: { create: vi.fn() },
    };
    const { service } = build({}, { $transaction: (work: (t: typeof tx) => unknown) => work(tx) });
    await expect(service.retry('admin', 'id', 'سبب كافٍ')).rejects.toThrow(BadRequestException);
    expect(tx.lifecycleMessage.updateMany.mock.calls[0]![0].where).toEqual({ id: 'id', status: 'FAILED' });
    expect(tx.lifecycleAudit.create).not.toHaveBeenCalled();
  });
});
