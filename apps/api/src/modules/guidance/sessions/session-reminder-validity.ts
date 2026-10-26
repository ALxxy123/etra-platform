import type { Prisma } from '@prisma/client';

export interface SessionReminderMetadata {
  enrollmentId: string;
  sessionId: string;
  slotId: string;
  rescheduleCount: number;
  startsAt: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Copy a small, validated booking identity to the mail outbox, never arbitrary notice data. */
export function sessionReminderMetadata(value: unknown): SessionReminderMetadata | null {
  if (!value || typeof value !== 'object') return null;
  const data = value as Record<string, unknown>;
  if (
    typeof data.enrollmentId !== 'string' || !UUID.test(data.enrollmentId) ||
    typeof data.sessionId !== 'string' || !UUID.test(data.sessionId) ||
    typeof data.slotId !== 'string' || !UUID.test(data.slotId) ||
    typeof data.rescheduleCount !== 'number' || !Number.isSafeInteger(data.rescheduleCount) || data.rescheduleCount < 0 ||
    typeof data.startsAt !== 'string' || !Number.isFinite(new Date(data.startsAt).getTime())
  ) return null;
  return {
    enrollmentId: data.enrollmentId,
    sessionId: data.sessionId,
    slotId: data.slotId,
    rescheduleCount: data.rescheduleCount,
    startsAt: new Date(data.startsAt).toISOString(),
  };
}

/** A queued reminder must still describe the exact, authorized future booking at send time. */
export async function isCurrentSessionReminder(
  db: Pick<Prisma.TransactionClient, 'guidanceSession' | 'guidanceMentorAssignment'>,
  metadata: SessionReminderMetadata,
  userId: string,
  now: Date,
): Promise<boolean> {
  const startAt = new Date(metadata.startsAt);
  if (startAt <= now) return false;
  const session = await db.guidanceSession.findFirst({
    where: {
      id: metadata.sessionId,
      enrollmentId: metadata.enrollmentId,
      slotId: metadata.slotId,
      rescheduleCount: metadata.rescheduleCount,
      startAt,
      status: 'BOOKED',
      cancelledAt: null,
      slot: { startAt, cancelledAt: null },
      enrollment: {
        userId,
        status: { in: ['DIAGNOSIS', 'ACTIVE'] },
        cancelledAt: null,
        user: { status: 'ACTIVE', deletedAt: null },
      },
      mentor: {
        status: 'ACTIVE',
        user: { role: 'MENTOR', status: 'ACTIVE', deletedAt: null },
      },
    },
    select: {
      id: true,
      mentorId: true,
      endAt: true,
      slot: { select: { endAt: true } },
      enrollment: { select: { endsAt: true } },
    },
  });
  if (
    !session ||
    session.endAt.getTime() !== session.slot.endAt.getTime() ||
    (session.enrollment.endsAt && startAt >= session.enrollment.endsAt)
  ) return false;
  return !!(await db.guidanceMentorAssignment.findFirst({
    where: { enrollmentId: metadata.enrollmentId, mentorId: session.mentorId, status: 'ACTIVE' },
    select: { id: true },
  }));
}
