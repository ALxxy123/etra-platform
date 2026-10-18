import type { ResolvedCoupon } from '../coupons/coupons.service';
import type { PurchaseContext } from '../coupons/coupon-discount';
import {
  courseCheckoutKey,
  type CheckoutPolicy,
  type OpenCourseCheckoutInput,
  type OpenCourseCheckoutResult,
} from './checkout-sessions.service';

/**
 * Unit-test stand-in for `CheckoutSessionsService`: always opens a NEW
 * checkout inside the supplied fake client, reserving the coupon through the
 * fake coupons service. Locking, reuse and the unique key need PostgreSQL and
 * are covered by `test/checkout-lifecycle.e2e.spec.ts`.
 */
type CouponReservation = {
  reserveInTransaction?: (
    tx: unknown,
    code: string,
    userId: string,
    context: PurchaseContext,
  ) => Promise<ResolvedCoupon>;
};

export function fakeCheckoutSessions(
  prisma: unknown,
  coupons: object,
  policy: CheckoutPolicy = {
    ttlMs: 60 * 60_000,
    graceMs: 24 * 3_600_000,
    mode: 'dry-run',
    batchSize: 25,
    sendLinkExpiry: true,
  },
) {
  const { reserveInTransaction } = coupons as CouponReservation;
  return {
    policy: async () => policy,
    async openCourseCheckout<T>(
      input: OpenCourseCheckoutInput<T>,
    ): Promise<OpenCourseCheckoutResult<T>> {
      const applied =
        input.couponCode && reserveInTransaction
          ? await reserveInTransaction(
              prisma,
              input.couponCode,
              input.userId,
              input.context,
            )
          : null;
      const created = await input.create(prisma as never, applied, {
        checkoutKey: courseCheckoutKey(input.userId, input.courseId),
        checkoutExpiresAt: input.expiresAt,
      });
      return { kind: 'created', created, superseded: null };
    },
    linksToDeactivate: async () => [],
    linksToConfirm: async () => [],
    checkoutsToClose: async () => [],
    audit: async () => undefined,
  };
}
