import type { Prisma } from '@prisma/client';
import type { GuidanceEntitlementLedger } from '../packages/entitlement-ledger.service';

/**
 * يُلغي جلسات الاشتراك المحجوزة ويحرّر رصيدها — داخل معاملة المتّصل.
 *
 * يُنادى حين يزول سبب الجلسة لا بفعل الطالب: تغيّر المرشد (الموعد كان مع
 * السابق)، أو استرداد الاشتراك. الإلغاء هنا «من الفريق» فلا يُحتسب على الطالب.
 * مفتاح التحرير نفسه في كل مسار (`session:<id>:release`)، فلا يُحرَّر مرتين.
 */
export async function releaseOpenSessionsInTx(
  tx: Prisma.TransactionClient,
  ledger: GuidanceEntitlementLedger,
  input: { enrollmentId: string; reason: string; actorId?: string },
): Promise<number> {
  const open = await tx.$queryRaw<{ id: string; reservationId: string }[]>`
    SELECT id, "reservationId" FROM guidance_sessions
    WHERE "enrollmentId" = ${input.enrollmentId}::uuid AND status = 'BOOKED'
    ORDER BY id FOR UPDATE`;
  for (const session of open) {
    await tx.guidanceSession.update({
      where: { id: session.id },
      data: {
        status: 'CANCELLED_BY_STAFF',
        cancelledAt: new Date(),
        cancelReason: input.reason,
        cancelledById: input.actorId ?? null,
      },
    });
    await ledger.settleInTx(tx, 'RELEASE', {
      reservationId: session.reservationId,
      idempotencyKey: `session:${session.id}:release`,
      reason: input.reason,
      actorId: input.actorId,
    });
  }
  return open.length;
}
