import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import type { AmbassadorApplicationInput } from '@etra/validators';
import { readFileSync } from 'node:fs';
import { PrismaService } from '../src/database/prisma/prisma.service';
import { AmbassadorsService } from '../src/modules/ambassadors/ambassadors.service';
import { SettingsService } from '../src/modules/settings/settings.service';
import { applyTestEnv, hasTestDatabase, resetTestSchema } from './e2e-setup';

const suite = hasTestDatabase ? describe : describe.skip;

/** إجابات نموذج الانضمام الصالحة — يكفي الاسم لتمييز المتقدّم. */
function answers(fullName: string): AmbassadorApplicationInput {
  return {
    fullName,
    phone: '0551234567',
    city: 'الرياض',
    isAdult: true,
    occupation: 'CREATOR',
    topics: ['WEB'],
    platforms: ['X'],
    primaryLink: 'https://x.com/etra_member',
    otherLinks: '',
    followersRange: 'R2K_10K',
    audienceTypes: ['UNIVERSITY'],
    etraRelation: 'STUDIED',
    hasPriorExperience: false,
    priorExperience: '',
    promotionPlan: 'سلسلة أسبوعية عن تعلّم الويب مع رابط المعسكر المناسب لمجتمعي التقني.',
    monthlyGoal: 'G5_9',
    weeklyHours: 'H3_5',
    motivation: 'أريد مشاركة المعسكرات مع مجتمعي التقني.',
    agreedTerms: true,
    agreedHonesty: true,
  };
}
const BANK = {
  payoutAccountName: 'سفير التجربة',
  payoutBankName: 'الراجحي',
  payoutIban: 'SA0380000000608010167519',
};
const TIERS = [
  { minSales: 5, amount: 75 },
  { minSales: 10, amount: 150 },
  { minSales: 20, amount: 300 },
  { minSales: 30, amount: 450 },
];
const PAST = new Date('2026-06-15T10:00:00Z');
const notices = {
  create: vi.fn().mockResolvedValue({}),
  notifyAdmins: vi.fn().mockResolvedValue({}),
};

suite('حماية برنامج السفراء على PostgreSQL', () => {
  let prisma: PrismaService;
  let service: AmbassadorsService;
  let settings: SettingsService;
  let sequence = 0;
  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    prisma = new PrismaService();
    await prisma.$connect();
    settings = new SettingsService(prisma, {
      get: () => undefined,
    } as unknown as ConfigService);
    service = new AmbassadorsService(prisma, notices as never);
  });
  afterAll(async () => {
    await prisma?.$disconnect();
  });

  async function member(profile = true) {
    const n = ++sequence;
    const user = await prisma.user.create({
      data: {
        email: `safety-${n}@amb.test`,
        fullName: 'سفير التجربة',
        status: 'ACTIVE',
        role: profile ? 'AMBASSADOR' : 'STUDENT',
      },
    });
    const ambassador = profile
      ? await prisma.ambassadorProfile.create({
          data: { userId: user.id, code: `ETRASAFE${n}`, ...BANK },
        })
      : null;
    return { user, ambassador: ambassador! };
  }
  async function sale(
    ambassador: { id: string; code: string },
    userId: string,
  ) {
    const payment = await prisma.payment.create({
      data: {
        userId,
        type: 'ONE_TIME',
        status: 'PAID',
        amount: 100,
        paidAt: PAST,
        ambassadorCode: ambassador.code,
      },
    });
    await service.recordSale(payment);
    return payment;
  }
  async function sales(n: number, ambassador: { id: string; code: string }) {
    const buyer = await member(false);
    const payments = [];
    for (let i = 0; i < n; i++)
      payments.push(await sale(ambassador, buyer.user.id));
    return payments;
  }
  async function earning(ambassadorId: string, amount = 150) {
    return prisma.ambassadorEarning.create({
      data: { ambassadorId, period: '2026-05', qualifiedSales: 10, amount },
    });
  }

  it('يرجع إلغاء البيع إذا فشل تصحيح العمولة، ثم تنجح إعادة المحاولة', async () => {
    const { ambassador } = await member();
    const payments = await sales(5, ambassador);
    await service.finalizeSettledPeriods();
    await prisma.$executeRawUnsafe(
      `CREATE FUNCTION fail_amb_earning() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test temporary failure'; END $$`,
    );
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER fail_amb_earning BEFORE UPDATE ON ambassador_earnings FOR EACH ROW EXECUTE FUNCTION fail_amb_earning()`,
    );
    try {
      await expect(service.voidSale(payments[0]!.id)).rejects.toThrow();
      expect(
        (
          await prisma.ambassadorSale.findUniqueOrThrow({
            where: { paymentId: payments[0]!.id },
          })
        ).status,
      ).toBe('ACTIVE');
    } finally {
      await prisma.$executeRawUnsafe(
        'DROP TRIGGER fail_amb_earning ON ambassador_earnings',
      );
      await prisma.$executeRawUnsafe('DROP FUNCTION fail_amb_earning()');
    }
    await service.voidSale(payments[0]!.id);
    expect(
      Number(
        (
          await prisma.ambassadorEarning.findUniqueOrThrow({
            where: {
              ambassadorId_period: {
                ambassadorId: ambassador.id,
                period: '2026-06',
              },
            },
          })
        ).amount,
      ),
    ).toBe(0);
  });

  it('يصحح شهر احتسب سابقاً عند وصول بيع متأخر بلا مضاعفة', async () => {
    const { ambassador } = await member();
    await sales(4, ambassador);
    await service.finalizeSettledPeriods();
    await sales(1, ambassador);
    await service.finalizeSettledPeriods();
    const row = await prisma.ambassadorEarning.findUniqueOrThrow({
      where: {
        ambassadorId_period: { ambassadorId: ambassador.id, period: '2026-06' },
      },
    });
    expect(row.qualifiedSales).toBe(5);
    expect(Number(row.amount)).toBe(75);
  });

  it('يراجع صفراً من المبيعات حتى لو كانت كلها ملغاة مسبقاً', async () => {
    const { ambassador } = await member();
    const payments = await sales(5, ambassador);
    await service.finalizeSettledPeriods();
    await prisma.ambassadorSale.updateMany({
      where: { ambassadorId: ambassador.id },
      data: { status: 'VOIDED' },
    });
    await service.voidSale(payments[0]!.id);
    const row = await prisma.ambassadorEarning.findUniqueOrThrow({
      where: {
        ambassadorId_period: { ambassadorId: ambassador.id, period: '2026-06' },
      },
    });
    expect(row.qualifiedSales).toBe(0);
    expect(Number(row.amount)).toBe(0);
  });

  it('يثبت شرائح الشهر فلا يغيرها الاسترداد بعد تعديل الإعدادات', async () => {
    const { ambassador } = await member();
    const config = vi.spyOn(service, 'programConfig').mockResolvedValue({
      open: true,
      minPayout: 100,
      refundWindowDays: 3,
      tiers: [{ minSales: 10, amount: 450 }],
    });
    try {
      const payments = await sales(11, ambassador);
      await service.finalizeSettledPeriods();
      config.mockResolvedValue({
        open: true,
        minPayout: 100,
        refundWindowDays: 3,
        tiers: TIERS,
      });
      await service.voidSale(payments[0]!.id);
      const row = await prisma.ambassadorEarning.findUniqueOrThrow({
        where: {
          ambassadorId_period: {
            ambassadorId: ambassador.id,
            period: '2026-06',
          },
        },
      });
      expect(Number(row.amount)).toBe(450);
      expect(row.qualifiedSales).toBe(10);
    } finally {
      config.mockRestore();
    }
  });

  it('طلبا الصرف المتزامنان يحجزان الرصيد مرة واحدة', async () => {
    const { user, ambassador } = await member();
    await earning(ambassador.id);
    const results = await Promise.allSettled([
      service.requestPayout(user.id),
      service.requestPayout(user.id),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(
      await prisma.ambassadorPayout.count({
        where: { ambassadorId: ambassador.id },
      }),
    ).toBe(1);
  });

  it('التحويل والرفض المتزامنان لا ينجحان معاً ولا يعيدان فتح حالة نهائية', async () => {
    const { user, ambassador } = await member();
    await earning(ambassador.id);
    const payout = await service.requestPayout(user.id);
    const results = await Promise.allSettled([
      service.updatePayoutStatus(payout.id, 'PAID', {
        reference: 'SAFETY-TRANSFER',
      }),
      service.updatePayoutStatus(payout.id, 'FAILED', {
        note: 'سبب رفض متزامن',
      }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const row = await prisma.ambassadorPayout.findUniqueOrThrow({
      where: { id: payout.id },
    });
    expect(['PAID', 'FAILED']).toContain(row.status);
    await expect(
      service.updatePayoutStatus(payout.id, 'PROCESSING'),
    ).rejects.toThrow();
  });

  it('لا يحول طلباً معلقاً بعد أن خفض الاسترداد الاستحقاق', async () => {
    const { user, ambassador } = await member();
    const payments = await sales(10, ambassador);
    await service.finalizeSettledPeriods();
    const payout = await service.requestPayout(user.id);
    await service.voidSale(payments[0]!.id);
    await expect(
      service.updatePayoutStatus(payout.id, 'PAID', { reference: 'OVERDRAWN' }),
    ).rejects.toThrow();
    expect(
      (
        await prisma.ambassadorPayout.findUniqueOrThrow({
          where: { id: payout.id },
        })
      ).status,
    ).toBe('PENDING');
  });

  it('الإرسال المتزامن لا ينشئ أكثر من طلب انضمام معلق', async () => {
    const { user } = await member(false);
    const input = answers(user.fullName);
    const results = await Promise.allSettled([
      service.apply(input, user.id),
      service.apply(input, user.id),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(
      await prisma.ambassadorApplication.count({
        where: { userId: user.id, status: 'PENDING' },
      }),
    ).toBe(1);
  });

  it('القبول والرفض المتزامنان يتركان قراراً واحداً وملفاً متسقاً', async () => {
    const { user } = await member(false);
    const admin = await prisma.user.create({
      data: { email: 'safety-admin@amb.test', fullName: 'أدمن', role: 'ADMIN' },
    });
    const application = await service.apply(answers(user.fullName), user.id);
    const results = await Promise.allSettled([
      service.reviewApplication(
        application.id,
        'APPROVED',
        undefined,
        admin.id,
      ),
      service.reviewApplication(application.id, 'REJECTED', 'اعتذار', admin.id),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const row = await prisma.ambassadorApplication.findUniqueOrThrow({
      where: { id: application.id },
    });
    const profile = await prisma.ambassadorProfile.findUnique({
      where: { userId: user.id },
    });
    expect(Boolean(profile?.isActive)).toBe(row.status === 'APPROVED');
  });

  it('يرفض إعداداً جزئياً يصنع حدوداً مكررة أو مكافأة أقل للشريحة الأعلى', async () => {
    await expect(
      settings.update({ 'ambassadors.tier1.minSales': 10 }),
    ).rejects.toThrow();
    await expect(
      settings.update({ 'ambassadors.tier1.amount': 300 }),
    ).rejects.toThrow();
    expect((await settings.getAll())['ambassadors.tier1.minSales']).toBe(5);
    await settings.update({ 'ambassadors.tier1.amount': 0 });
    expect((await settings.getAll())['ambassadors.tier1.amount']).toBe(0);
  });

  it('ملف مرشد قديم بلا طلب مقبول لا يمنحه عضوية ولا يربط مشتريات', async () => {
    const { user, ambassador } = await member();
    await prisma.user.update({
      where: { id: user.id },
      data: { role: 'MENTOR' },
    });
    expect((await service.myStatus(user.id)).isAmbassador).toBe(false);
    expect(
      await service.attributionFor(ambassador.code, 'buyer', {}),
    ).toBeNull();
    await expect(service.getDashboard(user.id)).rejects.toThrow();
    expect(
      (await service.adminOverview()).some((r) => r.id === ambassador.id),
    ).toBe(false);
    await expect(
      service.apply(answers(user.fullName), user.id),
    ).resolves.toHaveProperty('status', 'PENDING');
  });

  it('المرشد المقبول يبقى مرشداً ويظهر كعضو معتمد بعد الموافقة', async () => {
    const { user } = await member(false);
    await prisma.user.update({
      where: { id: user.id },
      data: { role: 'MENTOR' },
    });
    const application = await service.apply(answers(user.fullName), user.id);
    await service.reviewApplication(
      application.id,
      'APPROVED',
      undefined,
      user.id,
    );
    const row = (await service.adminOverview()).find(
      (r) => r.userId === user.id,
    )!;
    expect(row.user.role).toBe('MENTOR');
    expect((await service.myStatus(user.id)).isAmbassador).toBe(true);
    expect(row).toHaveProperty('membershipSource', 'APPLICATION');
  });

  it('الاحتساب والاسترداد المتزامنان ينتهيان بعدد ورصيد صحيحين', async () => {
    const { ambassador } = await member();
    const payments = await sales(10, ambassador);
    await Promise.all([
      service.finalizeSettledPeriods(),
      service.voidSale(payments[0]!.id),
      service.voidSale(payments[1]!.id),
    ]);
    const row = await prisma.ambassadorEarning.findUniqueOrThrow({
      where: {
        ambassadorId_period: { ambassadorId: ambassador.id, period: '2026-06' },
      },
    });
    expect(row.qualifiedSales).toBe(8);
    expect(Number(row.amount)).toBe(75);
  });

  it('المبلغ المدفوع يبقى خصماً من العمولات القادمة بعد استرداد بيع قديم', async () => {
    const { user, ambassador } = await member();
    const payments = await sales(10, ambassador);
    await service.finalizeSettledPeriods();
    const payout = await service.requestPayout(user.id);
    await service.updatePayoutStatus(payout.id, 'PAID', {
      reference: 'OLD-TRANSFER',
    });
    await service.voidSale(payments[0]!.id);
    const dashboard = await service.getDashboard(user.id);
    expect(dashboard.balance).toMatchObject({
      earned: 75,
      paid: 150,
      available: 0,
    });
    await expect(service.requestPayout(user.id)).rejects.toThrow();
  });

  it('طلب الأدمن لا يتجاوز الاستحقاق ولا يتزامن مع طلب آخر', async () => {
    const { user, ambassador } = await member();
    await earning(ambassador.id);
    await expect(
      service.createPayout({ ambassadorId: ambassador.id, amount: 151 }),
    ).rejects.toThrow();
    const results = await Promise.allSettled([
      service.createPayout({ ambassadorId: ambassador.id, amount: 100 }),
      service.requestPayout(user.id),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(
      await prisma.ambassadorPayout.count({
        where: { ambassadorId: ambassador.id },
      }),
    ).toBe(1);
  });

  it('تحديثا الإعدادات المتزامنان لا يكوّنان ترتيباً غير صالح مجتمعين', async () => {
    await settings.update({ 'ambassadors.tier1.amount': 75 });
    const results = await Promise.allSettled([
      settings.update({ 'ambassadors.tier1.minSales': 9 }),
      settings.update({ 'ambassadors.tier2.minSales': 8 }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const values = await settings.getAll();
    expect(values['ambassadors.tier1.minSales']).toBeLessThan(
      values['ambassadors.tier2.minSales'],
    );
  });

  it('يعيد إشعار الشهر بعد فشل الإرسال دون تكرار الاستحقاق', async () => {
    const { ambassador } = await member();
    await sales(5, ambassador);
    const before = await prisma.ambassadorEarning.count({
      where: { ambassadorId: ambassador.id },
    });
    notices.create.mockRejectedValueOnce(new Error('notification unavailable'));
    await expect(service.finalizeSettledPeriods()).rejects.toThrow(
      'notification unavailable',
    );
    await service.finalizeSettledPeriods();
    const row = await prisma.ambassadorEarning.findUniqueOrThrow({
      where: {
        ambassadorId_period: { ambassadorId: ambassador.id, period: '2026-06' },
      },
    });
    expect(row).toHaveProperty('noticeSentAt', expect.any(Date));
    expect(
      await prisma.ambassadorEarning.count({
        where: { ambassadorId: ambassador.id },
      }),
    ).toBe(before);
  });

  it('يحفظ مبلغ الشريحة التاريخية المعروف عند إنشاء لقطة لسجل قديم', async () => {
    const { ambassador } = await member();
    const payments = await sales(11, ambassador);
    await prisma.ambassadorEarning.update({
      where: {
        ambassadorId_period: { ambassadorId: ambassador.id, period: '2026-06' },
      },
      data: { amount: 450, qualifiedSales: 11, tiersSnapshot: Prisma.DbNull },
    });
    await service.voidSale(payments[0]!.id);
    const row = await prisma.ambassadorEarning.findUniqueOrThrow({
      where: {
        ambassadorId_period: { ambassadorId: ambassador.id, period: '2026-06' },
      },
    });
    expect(Number(row.amount)).toBe(450);
    expect(row.tiersSnapshot).not.toBeNull();
  });

  it('الهجرة تغلق الطلبات القديمة المكررة وتحفظ الملفات والرصيد', async () => {
    const { user, ambassador } = await member();
    await earning(ambassador.id);
    const migration = readFileSync(
      new URL(
        '../prisma/migrations/20261004190000_ambassador_safety/migration.sql',
        import.meta.url,
      ),
      'utf8',
    );
    const rollback = new Error('rollback migration probe');
    await expect(
      prisma.$transaction(
        async (tx) => {
          // Recreate the exact pre-migration conditions in a rollback-only probe.
          await tx.$executeRawUnsafe(
            'DROP INDEX ambassador_applications_one_pending_per_user',
          );
          await tx.$executeRawUnsafe(
            'ALTER TABLE ambassador_earnings DROP COLUMN "tiersSnapshot", DROP COLUMN "noticeSentAt"',
          );
          const input = {
            userId: user.id,
            email: user.email,
            fullName: user.fullName,
            channels: 'مجتمع تقني',
            motivation: 'أريد مشاركة المعسكرات مع مجتمعي التقني.',
          };
          const older = await tx.ambassadorApplication.create({
            data: { ...input, createdAt: new Date('2026-01-01') },
          });
          const newer = await tx.ambassadorApplication.create({
            data: { ...input, createdAt: new Date('2026-01-02') },
          });
          for (const statement of migration
            .replace(/^--.*$/gm, '')
            .split(';')
            .filter((sql) => sql.trim()))
            await tx.$executeRawUnsafe(statement);
          expect(
            (
              await tx.ambassadorApplication.findUniqueOrThrow({
                where: { id: older.id },
              })
            ).status,
          ).toBe('REJECTED');
          expect(
            (
              await tx.ambassadorApplication.findUniqueOrThrow({
                where: { id: newer.id },
              })
            ).status,
          ).toBe('PENDING');
          expect(
            await tx.ambassadorProfile.count({ where: { id: ambassador.id } }),
          ).toBe(1);
          expect(
            Number(
              (
                await tx.ambassadorEarning.findUniqueOrThrow({
                  where: {
                    ambassadorId_period: {
                      ambassadorId: ambassador.id,
                      period: '2026-05',
                    },
                  },
                })
              ).amount,
            ),
          ).toBe(150);
          throw rollback;
        },
        { timeout: 15_000 },
      ),
    ).rejects.toBe(rollback);
  });

  it('يعرض للأدمن الشرائح القديمة غير المتسقة ليصححها مع حماية الحساب العام', async () => {
    await prisma.setting.upsert({ where: { key: 'ambassadors.tier1.amount' },
      create: { key: 'ambassadors.tier1.amount', value: 300, group: 'ambassadors' }, update: { value: 300 },
    });
    settings.invalidate();
    expect((await settings.getAll())['ambassadors.tier1.amount']).toBe(75);
    const admin = await settings.describeForAdmin();
    expect(admin.find((row) => row.key === 'ambassadors.tier1.amount')?.value).toBe(300);
    await settings.update({ 'ambassadors.tier1.amount': 75 });
    expect((await settings.getAll())['ambassadors.tier1.amount']).toBe(75);
  });
});
