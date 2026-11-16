import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma, type Payment } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  CouponsService,
  type ResolvedCoupon,
} from '../coupons/coupons.service';
import type { PurchaseContext } from '../coupons/coupon-discount';
import { SettingsService } from '../settings/settings.service';
import { lockCourseAccess } from '../enrollments/course-access-lock';
import { isActiveEnrollment } from '../enrollments/enrollment-active';
import { hasAccessExpired } from '../enrollments/enrollment-access-policy';
import { LINK_CHECK_ESCALATE_AFTER } from './link-reconciliation';

/**
 * دورة حياة صفحة الدفع (F-01 / P-01).
 *
 * ```
 * OPEN (checkoutKey) ──paid──────────────────────────────▶ PAID
 *   │  ├─ same terms again ⇒ the SAME link is returned (no new reservation)
 *   │  └─ new terms ⇒ SUPERSEDED: key released, link deactivated
 *   └─ checkoutExpiresAt passes (provider stops new payments: valid_until)
 *        ▼
 * LINK DEACTIVATED (provider confirmed) ──grace──▶ CLOSED: coupon hold released
 *        any payment that settles after CLOSED is a flagged late settlement
 * ```
 *
 * The coupon reservation is the payment row itself (`CouponsService`
 * counts rows); it is never released while the provider may still accept a
 * new payment on its link, and only after a grace period for payments that
 * were already in progress when the link stopped (StreamPay: «existing
 * payments in progress are not affected»).
 */

/** A reused link must remain payable long enough for the buyer to finish. */
export const REUSE_MIN_REMAINING_MS = 5 * 60_000;
/** A row without a link younger than this is a concurrent creation in flight. */
export const IN_FLIGHT_MS = 2 * 60_000;
/** Tabby sessions expire after ~20 minutes and the payment after ~30. */
export const TABBY_SESSION_MS = 30 * 60_000;

export const CHECKOUT_IN_PROGRESS_MESSAGE =
  'طلب دفع لهذا المعسكر قيد الإنشاء الآن — انتظر لحظات ثم أعد المحاولة.';

export function courseCheckoutKey(userId: string, courseId: string): string {
  return `course:${userId}:${courseId}`;
}

export function checkoutNeedsReview(payment: Payment): boolean {
  const metadata = payment.metadata as Record<string, unknown> | null;
  return Boolean(payment.settlementPending || payment.linkDeactivationError ||
    metadata?.walletSettlementReviewAt || metadata?.verifiedProviderPaymentId);
}

/** See `lockCourseAccess`: checkout shares the course-access lock. */
export const lockCourseCheckout = lockCourseAccess;

export type LinkDeactivationMode = 'off' | 'dry-run' | 'live';

export type CheckoutPolicy = {
  ttlMs: number;
  graceMs: number;
  /** Kill switch for every provider call and reservation release by the job. */
  mode: LinkDeactivationMode;
  batchSize: number;
  /** Send `valid_until` to the provider (emergency switch; default on). */
  sendLinkExpiry: boolean;
};

export type LinkAuditEntry = {
  paymentId: string;
  providerLinkId: string | null;
  mode: 'dry-run' | 'live';
  phase: 'deactivate' | 'confirm' | 'release';
  outcome: string;
  providerStatus?: string | null;
  amountCollected?: number | null;
  detail?: string;
};

export type CheckoutLifecycleFields = {
  checkoutKey: string;
  /** `null` when no expiry was sent to the provider (link behaves as pre-1.40). */
  checkoutExpiresAt: Date | null;
};

export type OpenCourseCheckoutInput<T> = {
  userId: string;
  courseId: string;
  /** Gateway that will serve the new link. */
  provider: string;
  /** Whether this gateway's links expire and can be deactivated by us. */
  reusable: boolean;
  couponCode?: string;
  ambassadorCode?: string;
  context: PurchaseContext;
  now: Date;
  expiresAt: Date | null;
  /** The payable total for a given coupon discount — `checkout-pricing`. */
  expectedTotal: (couponDiscount: number) => number;
  /** Creates the reserving payment inside the checkout transaction. */
  create: (
    tx: Prisma.TransactionClient,
    applied: ResolvedCoupon | null,
    lifecycle: CheckoutLifecycleFields,
  ) => Promise<T>;
};

export type OpenCourseCheckoutResult<T> =
  | { kind: 'reused'; payment: Payment & { checkoutUrl: string } }
  | { kind: 'created'; created: T; superseded: Payment | null };

const CLOSABLE_STATUSES = ['PENDING', 'FAILED'] as const;

@Injectable()
export class CheckoutSessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly coupons: CouponsService,
    private readonly settings: SettingsService,
  ) {}

  async policy(): Promise<CheckoutPolicy> {
    const [ttlMinutes, graceHours, mode, batchSize, sendLinkExpiry] = await Promise.all([
      this.settings.get('payments.checkout.ttlMinutes'),
      this.settings.get('payments.checkout.lateSettlementGraceHours'),
      this.settings.get('payments.checkout.linkDeactivationMode'),
      this.settings.get('payments.checkout.linkDeactivationBatchSize'),
      this.settings.get('payments.checkout.sendLinkExpiry'),
    ]);
    return {
      ttlMs: ttlMinutes * 60_000,
      graceMs: graceHours * 3_600_000,
      mode,
      batchSize,
      sendLinkExpiry,
    };
  }

  /**
   * Opens — or reuses — the buyer's single checkout for a course.
   *
   * Everything from «is there an open checkout?» to «the reserving payment
   * exists» runs in one transaction under `lockCourseCheckout`, and the
   * unique `checkoutKey` rejects a second open checkout even if a caller
   * bypassed the lock. Provider calls stay outside: a network call must not
   * hold a database transaction open.
   */
  async openCourseCheckout<T>(
    input: OpenCourseCheckoutInput<T>,
  ): Promise<OpenCourseCheckoutResult<T>> {
    const checkoutKey = courseCheckoutKey(input.userId, input.courseId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockCourseCheckout(tx, input.userId, input.courseId);
        // The early purchase preflight may precede a manual settlement or a
        // grant. Re-read both sources after acquiring their shared access lock,
        // before returning a payable link or reserving another payment.
        const [enrollment, paid] = await Promise.all([
          tx.enrollment.findUnique({
            where: {
              studentId_courseId: { studentId: input.userId, courseId: input.courseId },
            },
            select: { status: true, deletedAt: true, expiresAt: true },
          }),
          tx.payment.findFirst({
            where: {
              userId: input.userId,
              courseId: input.courseId,
              type: 'ONE_TIME',
              status: 'PAID',
            },
            select: { id: true },
          }),
        ]);
        if (hasAccessExpired(enrollment)) {
          throw new ConflictException(
            'انتهت مدة وصولك إلى هذا المعسكر — تواصل مع الدعم قبل الشراء مجدداً',
          );
        }
        if (isActiveEnrollment(enrollment)) {
          throw new ConflictException('أنت مسجّل في هذا المعسكر بالفعل');
        }
        if (paid) {
          throw new ConflictException('لديك دفعة مدفوعة لهذا المعسكر — تواصل مع الدعم قبل الشراء مجدداً');
        }
        const open = await tx.payment.findUnique({ where: { checkoutKey } });
        let superseded: Payment | null = null;

        if (open) {
          if ((open.metadata as Record<string, unknown> | null)?.studentWalletOrderId) {
            throw new ConflictException({ message: 'PAYMENT_UNDER_REVIEW', paymentId: open.id });
          }
          if (
            open.status === 'PENDING' &&
            !open.checkoutUrl &&
            !open.moyasarPaymentId &&
            input.now.getTime() - open.createdAt.getTime() < IN_FLIGHT_MS
          ) {
            throw new ConflictException({ message: CHECKOUT_IN_PROGRESS_MESSAGE, paymentId: open.id });
          }
          if (await this.canReuse(tx, open, input)) {
            return {
              kind: 'reused' as const,
              payment: open as Payment & { checkoutUrl: string },
            };
          }
          // Different terms (or a link that cannot be reused): the old
          // checkout stops being offered. Its link becomes a deactivation
          // candidate; its own provider expiry (`checkoutExpiresAt`) is kept,
          // and its coupon hold remains until the provider confirms it closed.
          superseded = await tx.payment.update({
            where: { id: open.id },
            data: { checkoutKey: null, checkoutSupersededAt: input.now },
          });
        }

        const applied = input.couponCode
          ? await this.coupons.reserveInTransaction(
              tx,
              input.couponCode,
              input.userId,
              input.context,
            )
          : null;
        const created = await input.create(tx, applied, {
          checkoutKey,
          checkoutExpiresAt: input.expiresAt,
        });
        return { kind: 'created' as const, created, superseded };
      });
    } catch (error) {
      // The unique key is the last guard behind the advisory lock.
      if ((error as { code?: string }).code === 'P2002') {
        throw new ConflictException(CHECKOUT_IN_PROGRESS_MESSAGE);
      }
      throw error;
    }
  }

  private async canReuse<T>(
    tx: Prisma.TransactionClient,
    open: Payment,
    input: OpenCourseCheckoutInput<T>,
  ): Promise<boolean> {
    if (!input.reusable || !open.checkoutUrl || !open.moyasarPaymentId) {
      return false;
    }
    if (
      open.provider !== input.provider ||
      open.linkDeactivatedAt ||
      open.checkoutSupersededAt
    ) {
      return false;
    }
    if (open.status !== 'PENDING' && open.status !== 'FAILED') return false;
    if (
      !open.checkoutExpiresAt ||
      open.checkoutExpiresAt.getTime() - input.now.getTime() <
        REUSE_MIN_REMAINING_MS
    ) {
      return false;
    }
    if ((open.ambassadorCode ?? null) !== (input.ambassadorCode ?? null)) {
      return false;
    }
    const discount = await this.coupons.discountForExistingReservation(
      input.couponCode,
      open.couponId,
      input.context,
      tx,
      input.userId,
    );
    if (discount === null) return false;
    // Same price for the same buyer now: a changed list price, student
    // discount or coupon value produces a new link at today's terms.
    return Math.abs(input.expectedTotal(discount) - Number(open.amount)) < 0.005;
  }

  /**
   * Links the provider must be told to stop (PATCH, live mode): those that do
   * not expire by themselves — created before 1.40.0 without `valid_until` —
   * and superseded ones still inside their validity. In dry-run, each is
   * reported once (`would_deactivate`).
   */
  linksToDeactivate(
    now: Date,
    policy: CheckoutPolicy,
    providers: string[],
    options: { skipDryRunReported?: boolean } = {},
  ) {
    if (!providers.length) return Promise.resolve([] as Payment[]);
    return this.prisma.payment.findMany({
      where: {
        ...openLinkWhere(providers),
        AND: [
          dueForCheck(now),
          {
            OR: [
              {
                checkoutExpiresAt: null,
                createdAt: { lte: new Date(now.getTime() - policy.ttlMs) },
              },
              { checkoutSupersededAt: { not: null }, checkoutExpiresAt: { gt: now } },
            ],
          },
        ],
        ...(options.skipDryRunReported
          ? { linkAudits: { none: { outcome: 'would_deactivate' } } }
          : {}),
      },
      orderBy: FAIR_ORDER,
      take: policy.batchSize,
    });
  }

  /**
   * Links whose own `valid_until` has passed: read-only confirmation that the
   * provider agrees before anything is released.
   */
  linksToConfirm(now: Date, policy: CheckoutPolicy, providers: string[]) {
    if (!providers.length) return Promise.resolve([] as Payment[]);
    return this.prisma.payment.findMany({
      where: {
        ...openLinkWhere(providers),
        checkoutExpiresAt: { lte: now },
        ...dueForCheck(now),
      },
      orderBy: FAIR_ORDER,
      take: policy.batchSize,
    });
  }

  /**
   * Checkouts whose reservation may end: the provider CONFIRMED the link
   * stopped AND the late-settlement grace elapsed. Missing-reference rows
   * past that age are selected only for manual reconciliation: an uncertain
   * creation response never proves no money was collected. Flagged rows never qualify.
   */
  checkoutsToClose(now: Date, policy: CheckoutPolicy) {
    const graceEnd = new Date(now.getTime() - policy.graceMs);
    return this.prisma.payment.findMany({
      where: {
        checkoutClosedAt: null,
        linkDeactivationError: null,
        status: { in: [...CLOSABLE_STATUSES] },
        AND: [
          dueForCheck(now),
          {
            OR: [
              { linkDeactivatedAt: { lte: graceEnd } },
              { moyasarPaymentId: null, checkoutExpiresAt: { lte: graceEnd } },
            ],
          },
        ],
      },
      orderBy: FAIR_ORDER,
      take: policy.batchSize,
    });
  }

  /** Append-only record of every lifecycle decision; never throws. */
  async audit(entry: LinkAuditEntry): Promise<void> {
    await this.prisma.paymentLinkAudit
      .create({
        data: {
          paymentId: entry.paymentId,
          providerLinkId: entry.providerLinkId,
          mode: entry.mode,
          phase: entry.phase,
          outcome: entry.outcome,
          providerStatus: entry.providerStatus ?? null,
          amountCollected: entry.amountCollected ?? null,
          detail: entry.detail?.slice(0, 500) ?? null,
        },
      })
      .catch(() => undefined);
  }

  /**
   * Dry-run migration report: what the job would deactivate, what waits for
   * confirmation or grace, what needs a human, and what is excluded.
   */
  async lifecycleReport(now: Date = new Date()) {
    const policy = await this.policy();
    const graceEnd = new Date(now.getTime() - policy.graceMs);
    const ttlAgo = new Date(now.getTime() - policy.ttlMs);
    const withLink: Prisma.PaymentWhereInput = { moyasarPaymentId: { not: null } };
    const unclosed: Prisma.PaymentWhereInput = {
      ...withLink,
      checkoutClosedAt: null,
      status: { in: [...CLOSABLE_STATUSES] },
    };
    const legacy: Prisma.PaymentWhereInput = {
      ...unclosed,
      provider: 'STREAMPAY',
      checkoutExpiresAt: null,
      linkDeactivatedAt: null,
      linkDeactivationError: null,
      createdAt: { lte: ttlAgo },
    };
    const count = (where: Prisma.PaymentWhereInput) => this.prisma.payment.count({ where });
    const [
      legacyTotal,
      legacyRecent,
      legacyWithCoupon,
      supersededOpen,
      awaitingConfirmation,
      awaitingGrace,
      releasable,
      settledExcluded,
      refundedExcluded,
      openCheckouts,
      lateSettlements,
      needsReview,
      outcomes,
      dryRunFindings,
      samples,
    ] = await Promise.all([
      count(legacy),
      // May still be mid-payment (3-D Secure, review): created within the grace.
      count({ ...legacy, createdAt: { lte: ttlAgo, gt: graceEnd } }),
      count({ ...legacy, couponId: { not: null } }),
      count({
        ...unclosed,
        linkDeactivatedAt: null,
        linkDeactivationError: null,
        checkoutSupersededAt: { not: null },
        checkoutExpiresAt: { gt: now },
      }),
      count({
        ...unclosed,
        linkDeactivatedAt: null,
        linkDeactivationError: null,
        checkoutExpiresAt: { lte: now },
      }),
      count({ ...unclosed, linkDeactivationError: null, linkDeactivatedAt: { gt: graceEnd } }),
      count({ ...unclosed, linkDeactivationError: null, linkDeactivatedAt: { lte: graceEnd } }),
      count({ ...withLink, status: 'PAID' }),
      count({ ...withLink, status: 'REFUNDED' }),
      count({ checkoutKey: { not: null } }),
      count({ metadata: { path: ['lateSettlementAt'], not: Prisma.AnyNull } }),
      this.prisma.payment.groupBy({
        by: ['linkDeactivationError'],
        where: { linkDeactivationError: { not: null }, checkoutClosedAt: null },
        _count: { _all: true },
        orderBy: { linkDeactivationError: 'asc' },
      }),
      this.prisma.paymentLinkAudit.groupBy({
        by: ['mode', 'outcome'],
        where: { createdAt: { gte: new Date(now.getTime() - 24 * 3_600_000) } },
        _count: { _all: true },
        orderBy: [{ mode: 'asc' }, { outcome: 'asc' }],
      }),
      this.prisma.paymentLinkAudit.groupBy({
        by: ['outcome'],
        where: { mode: 'dry-run', phase: 'deactivate' },
        _count: { _all: true },
        orderBy: { outcome: 'asc' },
      }),
      this.prisma.payment.findMany({
        where: legacy,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 20,
        select: {
          id: true,
          status: true,
          amount: true,
          couponId: true,
          courseId: true,
          createdAt: true,
          moyasarPaymentId: true,
        },
      }),
    ]);
    return {
      generatedAt: now,
      policy: {
        mode: policy.mode,
        ttlMinutes: policy.ttlMs / 60_000,
        graceHours: policy.graceMs / 3_600_000,
        batchSize: policy.batchSize,
      },
      deactivation: {
        legacyLinks: legacyTotal,
        legacyPossiblyInProgress: legacyRecent,
        legacyHoldingCoupons: legacyWithCoupon,
        supersededStillValid: supersededOpen,
        dryRunFindings: Object.fromEntries(
          dryRunFindings.map((row) => [row.outcome, countOf(row._count)]),
        ),
      },
      release: { awaitingConfirmation, awaitingGrace, releasableNow: releasable },
      needsReview: Object.fromEntries(
        needsReview.map((row) => [row.linkDeactivationError ?? 'unknown', countOf(row._count)]),
      ),
      excluded: { settledPaid: settledExcluded, refunded: refundedExcluded },
      openCheckouts,
      lateSettlements,
      last24h: outcomes.map((row) => ({
        mode: row.mode,
        outcome: row.outcome,
        count: countOf(row._count),
      })),
      legacySamples: samples.map((row) => ({ ...row, amount: Number(row.amount) })),
    };
  }
}

/**
 * Fair selection: a link whose last check failed is deferred
 * (`linkCheckNextAt`), so it cannot be re-selected ahead of newer work;
 * never-checked links come first, then due retries oldest-due first.
 */
function dueForCheck(now: Date): Prisma.PaymentWhereInput {
  return {
    linkCheckAttempts: { lt: LINK_CHECK_ESCALATE_AFTER },
    OR: [{ linkCheckNextAt: null }, { linkCheckNextAt: { lte: now } }],
  };
}

const FAIR_ORDER: Prisma.PaymentOrderByWithRelationInput[] = [
  { linkCheckNextAt: { sort: 'asc', nulls: 'first' } },
  { createdAt: 'asc' },
  { id: 'asc' },
];

/** A link we issued that is neither settled, closed, confirmed stopped nor flagged. */
function openLinkWhere(providers: string[]): Prisma.PaymentWhereInput {
  return {
    provider: { in: providers as Payment['provider'][] },
    moyasarPaymentId: { not: null },
    linkDeactivatedAt: null,
    linkDeactivationError: null,
    checkoutClosedAt: null,
    status: { in: [...CLOSABLE_STATUSES] },
  };
}

function countOf(value: unknown): number {
  return typeof value === 'object' && value !== null
    ? Number((value as { _all?: number })._all ?? 0)
    : 0;
}
