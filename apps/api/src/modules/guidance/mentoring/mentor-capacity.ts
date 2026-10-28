import type { Prisma } from '@prisma/client';
import { PAID_LIVE_STATUSES } from '../packages/package-rules';

/** A live renewal payment hold reserves the expired learner's mentor seat.
 * Count assignments once (not periods), even if an old duplicate period exists. */
export function occupyingMentorAssignments(now = new Date(), trackId?: string): Prisma.GuidanceMentorAssignmentWhereInput {
  return {
    status: 'ACTIVE',
    enrollment: {
      ...(trackId ? { trackId } : {}),
      OR: [
        { status: { in: [...PAID_LIVE_STATUSES] } },
        { status: 'EXPIRED', billingPeriods: { some: { purpose: 'RENEWAL', status: 'PENDING', holdExpiresAt: { gt: now } } } },
      ],
    },
  };
}
