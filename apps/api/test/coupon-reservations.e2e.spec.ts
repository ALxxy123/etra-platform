import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { CouponsService } from '../src/modules/coupons/coupons.service';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { GatewayRequestRejectedError } from '../src/modules/payments/providers/gateway-errors';
import {
  PAYMENT_PROVIDER,
  type IPaymentProvider,
  type VerifiedWebhook,
} from '../src/modules/payments/providers/payment-provider.interface';
import {
  applyTestEnv,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
} from './e2e-setup';

const describeE2E = hasTestDatabase ? describe : describe.skip;

describeE2E(
  'coupon reservation concurrency and collected revenue (database)',
  () => {
    let app: INestApplication;
    let prisma: PrismaService;
    let payments: PaymentsService;
    let coupons: CouponsService;
    let provider: IPaymentProvider;
    let createProviderPayment: MockInstance<IPaymentProvider['createPayment']>;

    beforeAll(async () => {
      applyTestEnv();
      resetTestSchema();
      ({ app, prisma } = await createTestApp());
      payments = app.get(PaymentsService);
      coupons = app.get(CouponsService);
      provider = app.get(PAYMENT_PROVIDER);
      // Every provider operation is stubbed before any checkout can run.
      createProviderPayment = vi
        .spyOn(provider, 'createPayment')
        .mockImplementation(async () => {
          const id = randomUUID();
          return {
            providerPaymentId: id,
            paymentUrl: `https://provider.test/${id}`,
          };
        });
      vi.spyOn(provider, 'refund').mockResolvedValue({});
      vi.spyOn(provider, 'verifyWebhook').mockRejectedValue(
        new Error('set a verified event in the test'),
      );
    });

    afterAll(async () => {
      vi.restoreAllMocks();
      await app?.close();
    });

    const buyer = () =>
      prisma.user.create({
        data: {
          email: `${randomUUID()}@etra.test`,
          fullName: 'Buyer',
          status: 'ACTIVE',
        },
      });
    const course = (price = 100, mentorId?: string) =>
      prisma.course.create({
        data: {
          title: 'Reservation test',
          slug: `reservation-${randomUUID()}`,
          price,
          isFree: false,
          status: 'PUBLISHED',
          deliveryMode: 'RECORDED',
          mentorId,
        },
      });
    const coupon = (
      limits: { maxPerUser?: number; maxRedemptions?: number } = {},
    ) =>
      prisma.coupon.create({
        data: {
          code: `C${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`,
          type: 'FIXED',
          value: 10,
          courseIds: [],
          ...limits,
        },
      });

    it('admits only one simultaneous checkout for a per-user limit across different courses', async () => {
      const [user, first, second, limited] = await Promise.all([
        buyer(),
        course(),
        course(),
        coupon({ maxPerUser: 1 }),
      ]);
      const results = await Promise.allSettled(
        [first, second].map((c) =>
          payments.createCoursePayment(user.id, {
            courseId: c.id,
            couponCode: limited.code,
          } as never),
        ),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
      expect(
        await prisma.payment.count({ where: { couponId: limited.id } }),
      ).toBe(1);
    });

    it('admits only one simultaneous checkout for a global limit across different buyers', async () => {
      const [first, second, c, limited] = await Promise.all([
        buyer(),
        buyer(),
        course(),
        coupon({ maxRedemptions: 1 }),
      ]);
      const results = await Promise.allSettled(
        [first, second].map((user) =>
          payments.createCoursePayment(user.id, {
            courseId: c.id,
            couponCode: limited.code,
          } as never),
        ),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(
        await prisma.payment.count({ where: { couponId: limited.id } }),
      ).toBe(1);
    });

    it('retains old payable links and PAID settlements awaiting coupon redemption', async () => {
      const [user, c, limited] = await Promise.all([
        buyer(),
        course(),
        coupon(),
      ]);
      const { payment } = await payments.createCoursePayment(user.id, {
        courseId: c.id,
        couponCode: limited.code,
      } as never);
      await prisma.payment.update({
        where: { id: payment.id },
        data: { createdAt: new Date(Date.now() - 2 * 60 * 60_000) },
      });
      const context = { kind: 'course' as const, courseId: c.id, amount: 100 };
      await expect(
        coupons.resolveForPurchase(limited.code, user.id, context),
      ).rejects.toThrow();
      await prisma.payment.update({
        where: { id: payment.id },
        data: { status: 'PAID' },
      });
      await expect(
        coupons.resolveForPurchase(limited.code, user.id, context),
      ).rejects.toThrow();
      const redemption = {
        couponId: limited.id,
        userId: user.id,
        paymentId: payment.id,
        discountAmount: 10,
      };
      await Promise.all([
        coupons.recordRedemption(redemption),
        coupons.recordRedemption(redemption),
      ]);
      expect(
        await prisma.couponRedemption.count({
          where: { couponId: limited.id },
        }),
      ).toBe(1);
      expect(
        (await prisma.coupon.findUniqueOrThrow({ where: { id: limited.id } }))
          .redemptionCount,
      ).toBe(1);
    });

    it('releases a definitively rejected checkout but retains an uncertain failed request', async () => {
      const [user, c, limited] = await Promise.all([
        buyer(),
        course(),
        coupon(),
      ]);
      const input = { courseId: c.id, couponCode: limited.code } as never;
      createProviderPayment.mockRejectedValueOnce(
        new GatewayRequestRejectedError('provider rejected checkout'),
      );
      await expect(
        payments.createCoursePayment(user.id, input),
      ).rejects.toThrow();
      createProviderPayment.mockRejectedValueOnce(
        new Error('provider request timed out'),
      );
      await expect(
        payments.createCoursePayment(user.id, input),
      ).rejects.toThrow();
      const calls = createProviderPayment.mock.calls.length;
      await expect(
        payments.createCoursePayment(user.id, input),
      ).rejects.toThrow();
      expect(createProviderPayment.mock.calls.length).toBe(calls);
      expect(
        await prisma.payment.count({ where: { couponId: limited.id } }),
      ).toBe(2);
    });

    it('keeps failed StreamPay attempts reserved and handles a later success webhook exactly once', async () => {
      const [user, c, limited] = await Promise.all([
        buyer(),
        course(),
        coupon(),
      ]);
      const { payment } = await payments.createCoursePayment(user.id, {
        courseId: c.id,
        couponCode: limited.code,
      } as never);
      const verified = {
        providerPaymentId: randomUUID(),
        providerLinkId: payment.moyasarPaymentId!,
        providerInvoiceId: randomUUID(),
        metadata: { paymentId: payment.id },
        amount: 90,
        currency: 'SAR',
      };
      vi.mocked(provider.verifyWebhook).mockResolvedValueOnce({
        ...verified,
        status: 'failed',
      } as VerifiedWebhook);
      await payments.handleWebhook('test-only');
      await expect(
        coupons.resolveForPurchase(limited.code, user.id, {
          kind: 'course',
          courseId: c.id,
          amount: 100,
        }),
      ).rejects.toThrow();
      vi.mocked(provider.verifyWebhook).mockResolvedValue({
        ...verified,
        status: 'paid',
      } as VerifiedWebhook);
      await payments.handleWebhook('test-only');
      await payments.handleWebhook('test-only');
      expect(
        await prisma.couponRedemption.count({
          where: { paymentId: payment.id },
        }),
      ).toBe(1);
      expect(
        await prisma.enrollment.count({
          where: { studentId: user.id, courseId: c.id },
        }),
      ).toBe(1);
      expect(
        (await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } }))
          .metadata,
      ).toMatchObject({ invoiceId: verified.providerInvoiceId });
    });

    it('grants a sub-riyal waiver with a zero-revenue invoice and no mentor or ambassador credit', async () => {
      const [user, mentor, ambassador] = await Promise.all([
        buyer(),
        prisma.user.create({
          data: {
            email: `${randomUUID()}@etra.test`,
            fullName: 'Mentor',
            role: 'MENTOR',
            status: 'ACTIVE',
          },
        }),
        prisma.user.create({
          data: {
            email: `${randomUUID()}@etra.test`,
            fullName: 'Ambassador',
            role: 'AMBASSADOR',
            status: 'ACTIVE',
          },
        }),
      ]);
      const profile = await prisma.ambassadorProfile.create({
        data: {
          userId: ambassador.id,
          code: `A${randomUUID().slice(0, 8).replaceAll('-', '').toUpperCase()}`,
        },
      });
      const c = await course(1, mentor.id);
      const half = await prisma.coupon.create({
        data: {
          code: `W${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`,
          type: 'FIXED',
          value: 0.5,
          courseIds: [],
        },
      });
      const before = createProviderPayment.mock.calls.length;
      const { payment } = await payments.createCoursePayment(user.id, {
        courseId: c.id,
        couponCode: half.code,
        ambassadorCode: profile.code,
      } as never);
      expect(createProviderPayment.mock.calls.length).toBe(before);
      expect(Number(payment.amount)).toBe(0);
      expect(Number(payment.mentorShareAmount)).toBe(0);
      expect(
        await prisma.walletTransaction.count({
          where: { referenceId: payment.id },
        }),
      ).toBe(0);
      expect(
        await prisma.ambassadorSale.count({ where: { paymentId: payment.id } }),
      ).toBe(0);
      const invoice = await prisma.invoice.findUniqueOrThrow({
        where: { paymentId: payment.id },
      });
      expect([
        Number(invoice.subtotal),
        Number(invoice.discountAmount),
        Number(invoice.total),
      ]).toEqual([1, 1, 0]);
    });
  },
);
