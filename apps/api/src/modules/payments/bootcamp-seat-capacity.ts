import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

export function lockBootcampCapacity(tx: Prisma.TransactionClient, courseId: string) {
  return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`etra:capacity:${courseId}`}, 0))`;
}

/**
 * One database snapshot: a claimed pack seat changes from remaining capacity
 * to an active enrollment in the same transaction. A payable individual
 * checkout occupies one seat per buyer, even when its link was replaced.
 */
export async function assertBootcampCapacity(
  tx: Prisma.TransactionClient,
  courseId: string,
  quantity: number,
  now: Date,
  individualBuyer?: string,
) {
  const [row] = await tx.$queryRaw<{ seats: number | null; occupied: bigint }[]>`
    WITH active AS (
      SELECT "studentId" FROM enrollments
      WHERE "courseId" = ${courseId}::uuid AND "deletedAt" IS NULL
        AND status IN ('ACTIVE', 'COMPLETED') AND ("expiresAt" IS NULL OR "expiresAt" > ${now})
    )
    SELECT c.seats, (
      (SELECT COUNT(*) FROM active)
      + (SELECT COUNT(DISTINCT p."userId") FROM payments p
         WHERE p."courseId" = c.id AND p.type = 'ONE_TIME'
           AND p."userId" IS DISTINCT FROM ${individualBuyer ?? null}::uuid
           AND NOT EXISTS (SELECT 1 FROM active a WHERE a."studentId" = p."userId")
           AND ((p.status = 'PAID' AND p."accessGrantedAt" IS NULL)
             OR (p.status IN ('PENDING', 'FAILED') AND p."checkoutClosedAt" IS NULL
                 AND (p."checkoutKey" IS NOT NULL OR p."moyasarPaymentId" IS NOT NULL))))
      + (SELECT COALESCE(SUM(o.remaining), 0) FROM bootcamp_seat_orders o JOIN payments p ON p.id = o."paymentId"
         WHERE o."courseId" = c.id AND p.status IN ('PENDING', 'FAILED', 'PAID')
           AND (p."checkoutClosedAt" IS NULL OR (p.status = 'PAID' AND o."readyAt" IS NOT NULL)))
    ) AS occupied
    FROM courses c WHERE c.id = ${courseId}::uuid
  `;
  if (!row || (row.seats !== null && row.occupied + BigInt(quantity) > BigInt(row.seats))) {
    throw new ConflictException('لا تتوفر مقاعد كافية الآن. قد تُحجز بعض المقاعد مؤقتًا أثناء الدفع.');
  }
}
