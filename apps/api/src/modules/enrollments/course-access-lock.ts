import type { Prisma } from '@prisma/client';

/**
 * One serialisation point for everything that creates or removes a student's
 * access to one course, for the rest of the caller's transaction, across
 * processes:
 *
 * - opening an online checkout (`CheckoutSessionsService`)
 * - recording a manual bank transfer (`ManualPaymentsService`)
 * - activating the enrollment after a payment (`EnrollmentsService`)
 * - revoking access after a refund (`EnrollmentsService.revokeAfterRefund`)
 * - granting or revoking a complimentary seat (`AccessGrantsService`)
 *
 * Without it a refund could read «no other paid purchase» while a concurrent
 * settlement was activating access, then cancel access that purchase covers.
 *
 * Lock order: this lock first, then any row lock (e.g. the coupon row).
 */
export function lockCourseAccess(
  tx: Prisma.TransactionClient,
  userId: string,
  courseId: string,
) {
  const key = `etra:checkout:course:${userId}:${courseId}`;
  return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}
