import type { Prisma } from '@prisma/client';

/** Both intro and paid calendars serialize the same people in a stable order. */
export async function lockGuidanceSchedules(tx: Prisma.TransactionClient, userIds: string[]) {
  for (const id of [...new Set(userIds)].sort()) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`guidance-person-schedule:${id}`}))`;
}

export async function hasGuidanceBookingOverlap(tx: Prisma.TransactionClient, input: { userIds: string[]; startAt: Date; endAt: Date; exceptSessionId?: string }) {
  const ids = input.userIds;
  const [paid, intro] = await Promise.all([
    tx.guidanceSession.count({ where: {
      ...(input.exceptSessionId ? { id: { not: input.exceptSessionId } } : {}),
      status: { in: ['BOOKED', 'COMPLETED', 'STUDENT_NO_SHOW', 'MENTOR_NO_SHOW'] },
      startAt: { lt: input.endAt }, endAt: { gt: input.startAt },
      OR: [{ enrollment: { userId: { in: ids } } }, { mentor: { userId: { in: ids } } }],
    } }),
    tx.guidanceIntroBooking.count({ where: {
      status: { in: ['BOOKED', 'COMPLETED', 'NO_SHOW'] },
      slot: { startAt: { lt: input.endAt }, endAt: { gt: input.startAt } },
      OR: [{ userId: { in: ids } }, { slot: { hostId: { in: ids } } }],
    } }),
  ]);
  return paid > 0 || intro > 0;
}
